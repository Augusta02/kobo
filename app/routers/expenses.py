from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File
from app.core.security import get_current_user
from app.db.pool import get_pool
from app.schemas.expense import ExpenseCreate, ExpenseOut, ExpenseBalanceOut
from app.services.receipts import process_receipt
from app.services.splitting import split_amount
from decimal import Decimal
from app.services import push
from app.services.balances import simplify_debts

router = APIRouter(tags=["expenses"])

async def _assert_member(conn, household_id, uid) -> None:
    requester = await conn.fetchrow(
        "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
        household_id, uid,
    )
    if not requester:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")

async def _assert_household_members(conn, household_id, member_ids) -> None:
    if not member_ids:
        return
    rows = await conn.fetch(
        "SELECT id FROM members WHERE household_id=$1 AND id = ANY($2::uuid[])",
        household_id, list(member_ids),
    )
    found_ids = {r["id"] for r in rows}
    missing = set(member_ids) - found_ids
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "All participants must be members of this household")

async def _tokens_for_members(conn, member_ids):
    if not member_ids:
        return []
    rows = await conn.fetch(
        "SELECT token FROM device_tokens WHERE member_id = ANY($1::uuid[])", list(member_ids)
    )
    return [r["token"] for r in rows]


async def _fetch_expense_out(conn, expense_id) -> dict:
    expense = await conn.fetchrow(
        "SELECT id, name, category, total_amount, s3_key, created_at FROM expenses WHERE id=$1", expense_id
    )
    contributions = await conn.fetch(
        "SELECT member_id, amount_contributed FROM expense_contributions WHERE expense_id=$1", expense_id
    )
    splits = await conn.fetch(
        "SELECT member_id, share_amount, paid FROM expense_splits WHERE expense_id=$1", expense_id
    )
    return {
        **dict(expense),
        "contributions": [dict(c) for c in contributions],
        "splits": [dict(s) for s in splits],
    }

@router.post("/households/{household_id}/expenses/scan-receipt")
async def scan_receipt(household_id: str, file: UploadFile = File(...), uid: str = Depends(get_current_user)):
    images_bytes = await file.read()
    result = process_receipt(images_bytes, filename_hint=file.filename.split(".")[-1])
    return {'total': result['total'], "s3_key": result['s3_key']}

@router.post("/households/{household_id}/expenses", response_model=ExpenseOut, status_code=status.HTTP_201_CREATED)
async def create_expense(household_id: str, body: ExpenseCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        await _assert_member(conn, household_id, uid)
        member_ids = set(body.participant_ids) | {c.member_id for c in body.contributions}
        await _assert_household_members(conn, household_id, member_ids)

        requester = await conn.fetchrow(
            "SELECT id FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )

        expense = await conn.fetchrow(
            "INSERT INTO expenses (household_id, name, category, total_amount, s3_key)"
            "VALUES ($1, $2, $3, $4, $5) RETURNING id",
            household_id, body.name, body.category, body.total_amount, body.s3_key
        )

        expense_id = expense["id"]
        for contribution in body.contributions:
            await conn.execute(
                "INSERT INTO expense_contributions (expense_id, member_id, amount_contributed) VALUES ($1, $2, $3)",
                expense_id, contribution.member_id, contribution.amount_contributed
            )
        contributions_by_member = {str(c.member_id): c.amount_contributed for c in body.contributions}

        shares = split_amount(
            body.total_amount, [str(pid) for pid in body.participant_ids], contributions_by_member
            )
        for member_id, share_amount in shares.items():
            already_contributed = contributions_by_member.get(member_id, Decimal("0.00")) >= share_amount
            await conn.execute(
                "INSERT INTO expense_splits (expense_id, member_id, share_amount, paid) VALUES ($1, $2, $3, $4)",
                expense_id, member_id, share_amount, already_contributed
            )

        expense_out = await _fetch_expense_out(conn, expense_id)

        notify_ids = [pid for pid in body.participant_ids if str(pid) != str(requester["id"])]
        tokens = await _tokens_for_members(conn, notify_ids)

    if tokens:
        await push.send_push_notification(
            tokens,
            "New expense",
            f"{body.name} was added — ₦{body.total_amount:,.0f} split among the household.",
        )

    return expense_out

@router.get("/households/{household_id}/expenses", response_model=list[ExpenseOut])
async def list_expenses(household_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await conn.fetchrow(
            "SELECT id, joined_at FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )
        if not requester:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")

        expenses = await conn.fetch(
            "SELECT e.id FROM expenses e WHERE e.household_id=$1 "
            "AND (e.created_at >= $2 OR EXISTS ("
            "  SELECT 1 FROM expense_splits es WHERE es.expense_id = e.id AND es.member_id = $3"
            ")) ORDER BY e.created_at DESC",
            household_id, requester["joined_at"], requester["id"],
        )
        return [await _fetch_expense_out(conn, expense["id"]) for expense in expenses]

    
@router.get("/households/{household_id}/expense-balances", response_model=list[ExpenseBalanceOut])
async def get_expense_balances(household_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        await _assert_member(conn, household_id, uid)

        expenses = await conn.fetch("SELECT id, name FROM expenses WHERE household_id=$1", household_id)

        results = []
        for expense in expenses:
            splits = await conn.fetch(
                "SELECT member_id, share_amount, paid FROM expense_splits WHERE expense_id=$1", expense["id"]
            )
            contributions = await conn.fetch(
                "SELECT member_id, amount_contributed FROM expense_contributions WHERE expense_id=$1", expense["id"]
            )
            contributed_by: dict = {}
            for c in contributions:
                contributed_by[c["member_id"]] = (
                    contributed_by.get(c["member_id"], Decimal("0")) + c["amount_contributed"]
                )

            net: dict = {}
            for s in splits:
                contributed = contributed_by.get(s["member_id"], Decimal("0"))
                debt_remaining = Decimal("0") if s["paid"] else max(s["share_amount"] - contributed, Decimal("0"))
                surplus = max(contributed - s["share_amount"], Decimal("0"))
                net[s["member_id"]] = net.get(s["member_id"], Decimal("0")) + surplus - debt_remaining

            for txn in simplify_debts(net):
                results.append({
                    "expense_id": expense["id"],
                    "expense_name": expense["name"],
                    "from_member_id": txn["from_member_id"],
                    "to_member_id": txn["to_member_id"],
                    "amount": txn["amount"],
                })

        return results

@router.patch("/households/{household_id}/expenses/{expense_id}/splits/{member_id}/settle", response_model=ExpenseOut)
async def settle_expense_split(household_id: str, expense_id: str, member_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        requester = await conn.fetchrow(
            "SELECT id FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )
        if not requester:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")

        result = await conn.execute(
            "UPDATE expense_splits SET paid=true WHERE expense_id=$1 AND member_id=$2",
            expense_id, member_id,
        )
        if result == "UPDATE 0":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Split not found")

        expense = await conn.fetchrow("SELECT name FROM expenses WHERE id=$1", expense_id)
        settled_member = await conn.fetchrow("SELECT display_name FROM members WHERE id=$1", member_id)

        splits = await conn.fetch("SELECT member_id FROM expense_splits WHERE expense_id=$1", expense_id)
        contributions = await conn.fetch("SELECT member_id FROM expense_contributions WHERE expense_id=$1", expense_id)
        involved_ids = {s["member_id"] for s in splits} | {c["member_id"] for c in contributions}
        notify_ids = [mid for mid in involved_ids if str(mid) != str(requester["id"])]
        tokens = await _tokens_for_members(conn, notify_ids)

        expense_out = await _fetch_expense_out(conn, expense_id)

    if tokens:
        settled_name = settled_member["display_name"] if settled_member else "Someone"
        await push.send_push_notification(
            tokens,
            "Expense settled",
            f"{settled_name}'s share of {expense['name']} was marked as settled.",
        )

    return expense_out