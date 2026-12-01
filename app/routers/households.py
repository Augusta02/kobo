import secrets
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, status
from app.core.security import get_current_user
from app.db.pool import get_pool
from app.schemas.household import HouseholdCreate, HouseholdOut, InviteAccept, InviteCreate, InviteOut, MemberOut, BalanceOut, OutstandingDebtOut, SettlementCreate
from app.services.balances import simplify_debts
from app.services.splitting import split_amount
from app.services import push


router = APIRouter(tags=['households'])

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
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Both people must be members of this household")

async def _tokens_for_members(conn, member_ids):
    if not member_ids:
        return []
    rows = await conn.fetch(
        "SELECT token FROM device_tokens WHERE member_id = ANY($1::uuid[])", list(member_ids)
    )
    return [r["token"] for r in rows]

@router.get("/households/me", response_model=list[HouseholdOut])
async def list_my_households(uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        rows = await conn.fetch(
            "SELECT h.id, h.name, h.created_at FROM households h "
            "JOIN members m ON m.household_id = h.id WHERE m.firebase_uid = $1",
            uid,
        )
    return [dict(r) for r in rows]

# Create a household and add the creator as an admin member
@router.post("/households", response_model=HouseholdOut, status_code=status.HTTP_201_CREATED)
async def create_household(body: HouseholdCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        household = await conn.fetchrow(
            "insert into households (name) values ($1) returning id, name, created_at",
            body.name,
        )
        await conn.execute(
                "INSERT INTO members (household_id, firebase_uid, display_name, is_admin) VALUES ($1, $2, $3, $4)",
                household["id"], uid,body.display_name, True
            )
        
    return dict(household)

# Create an invite for a household, only accessible to admins of that household
# Create an invite for a household, only accessible to admins of that household
@router.post("/households/{household_id}/invite", response_model=InviteOut)
async def create_invite(household_id: str, body: InviteCreate = InviteCreate(), uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        member = await conn.fetchrow(
            "SELECT is_admin FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid
        )
        if not member or not member["is_admin"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not authorized to create invite")
        
        code = secrets.token_urlsafe(6)
        expires_at = datetime.now(timezone.utc) + timedelta(hours=24)
        await conn.execute(
            "INSERT INTO invites (code, household_id, expires_at, invited_name) VALUES ($1, $2, $3, $4)",
            code, household_id, expires_at, body.invited_name
        )
    return {"code": code, "expires_at": expires_at, "invited_name": body.invited_name}

# List pending (not yet accepted, not expired) invites — any member can see who's been invited
@router.get("/households/{household_id}/invites", response_model=list[InviteOut])
async def list_pending_invites(household_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await conn.fetchrow(
            "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid
        )
        if not requester:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this household")

        rows = await conn.fetch(
            "SELECT code, expires_at, invited_name FROM invites "
            "WHERE household_id=$1 AND used_by IS NULL AND expires_at > now() "
            "ORDER BY created_at DESC",
            household_id
        )
    return [dict(r) for r in rows]

#  Accept an invite to join a household
@router.post("/invites/{code}/accept", response_model=MemberOut)
async def accept_invite(code: str, body: InviteAccept, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        invite = await conn.fetchrow(
            "SELECT household_id, expires_at, used_by FROM invites WHERE code=$1",
            code
        )
        if invite is None: 
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found")
        if invite["used_by"] is not None:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invite already used")
        if invite["expires_at"] < datetime.now(timezone.utc):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found or expired")
        
        member = await conn.fetchrow(
            "INSERT INTO members (household_id, firebase_uid, display_name) VALUES ($1, $2, $3) " 
            "returning id, household_id, display_name, is_admin, joined_at, firebase_uid",
            invite["household_id"], uid, body.display_name
        )
        
        await conn.execute(
            "update invites set used_by = $1 where code = $2", member['id'], code
        )

        # Everyone already in the household, so they know who just moved in —
        # sent after the transaction closes, since it's a network call.
        other_member_rows = await conn.fetch(
            "SELECT id FROM members WHERE household_id=$1 AND left_at IS NULL AND id != $2",
            invite["household_id"], member["id"],
        )
        tokens = await _tokens_for_members(conn, [r["id"] for r in other_member_rows])

    if tokens:
        await push.send_push_notification(
            tokens,
            "New housemate",
            f"{member['display_name']} just joined the household.",
        )

    return dict(member)

# List all members of a household, only accessible to members of that household
@router.get("/households/{household_id}/members", response_model=list[MemberOut])
async def list_members(household_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await conn.fetchrow(
            "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid
        )
        if not requester:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this household")
        
        members = await conn.fetch(
            "SELECT id, household_id, display_name, is_admin, joined_at, firebase_uid, left_at FROM members "
            "WHERE household_id=$1 ORDER BY left_at IS NOT NULL, joined_at",
            household_id
        )
    return [dict(m) for m in members]

# transfer adminship from current admin to another member
# only one admin exists in an household at a time, so this will set the current admin to false and the target member to true
@router.post("/households/{household_id}/members/{member_id}/transfer-admin", response_model=MemberOut)
async def transfer_admin(household_id: str, member_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        requester = await conn.fetchrow(
            "SELECT is_admin FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )
        if requester is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")
        if not requester["is_admin"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the current admin can transfer adminship")

        target = await conn.fetchrow(
            "SELECT id FROM members WHERE id=$1 AND household_id=$2 AND left_at IS NULL", member_id, household_id,
        )
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found in this household")

        await conn.execute(
            "UPDATE members SET is_admin=false WHERE household_id=$1 AND is_admin=true",
            household_id,
        )
        member = await conn.fetchrow(
            "UPDATE members SET is_admin=true WHERE id=$1 "
            "RETURNING id, household_id, display_name, is_admin, joined_at, firebase_uid",
            member_id,
        )
    return dict(member)

# What a member still owes, across unpaid bill and expense splits — used to
# warn an admin before removing them, so the debt isn't silently hidden.
@router.get("/households/{household_id}/members/{member_id}/outstanding-debt", response_model=OutstandingDebtOut)
async def get_outstanding_debt(household_id: str, member_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await conn.fetchrow(
            "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )
        if not requester:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")

        bill_rows = await conn.fetch(
            "SELECT b.name, bs.share_amount FROM bill_splits bs "
            "JOIN bills b ON b.id = bs.bill_id "
            "WHERE b.household_id = $1 AND bs.member_id = $2 AND bs.paid = false",
            household_id, member_id,
        )
        expense_rows = await conn.fetch(
            "SELECT e.name, es.share_amount FROM expense_splits es "
            "JOIN expenses e ON e.id = es.expense_id "
            "WHERE e.household_id = $1 AND es.member_id = $2 AND es.paid = false",
            household_id, member_id,
        )

        items = (
            [{"source": "bill", "name": r["name"], "share_amount": r["share_amount"]} for r in bill_rows]
            + [{"source": "expense", "name": r["name"], "share_amount": r["share_amount"]} for r in expense_rows]
        )
        total = sum((item["share_amount"] for item in items), Decimal("0"))

    return {"total": total, "items": items}


# Remove a member who's moved out — soft-deleted (left_at set), never hard-deleted,
# since every bill/expense/rotation/goal they were ever part of still references
# their row. Admin only. The admin themselves must transfer adminship to someone
# else first — this endpoint refuses to remove whoever currently holds it.
@router.post("/households/{household_id}/members/{member_id}/remove", response_model=MemberOut)
async def remove_member(household_id: str, member_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        requester = await conn.fetchrow(
            "SELECT is_admin FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid,
        )
        if requester is None:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")
        if not requester["is_admin"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the admin can remove a member")

        target = await conn.fetchrow(
            "SELECT id, is_admin, left_at FROM members WHERE id=$1 AND household_id=$2",
            member_id, household_id,
        )
        if target is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found in this household")
        if target["left_at"] is not None:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "This member has already left")
        if target["is_admin"]:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "Transfer adminship to someone else before removing the admin",
            )

        active_count = await conn.fetchval(
            "SELECT count(*) FROM members WHERE household_id=$1 AND left_at IS NULL",
            household_id,
        )
        if active_count <= 1:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "A household needs at least one member")

        member = await conn.fetchrow(
            "UPDATE members SET left_at = now() WHERE id=$1 "
            "RETURNING id, household_id, display_name, is_admin, joined_at, firebase_uid, left_at",
            member_id,
        )

        # What they still owe, so the rest of the household can be notified
        # once they're actually removed (the push send itself happens outside
        # this transaction, since it's a network call, not a database write).
        bill_rows = await conn.fetch(
            "SELECT bs.share_amount FROM bill_splits bs "
            "JOIN bills b ON b.id = bs.bill_id "
            "WHERE b.household_id = $1 AND bs.member_id = $2 AND bs.paid = false",
            household_id, member_id,
        )
        expense_rows = await conn.fetch(
            "SELECT es.share_amount FROM expense_splits es "
            "JOIN expenses e ON e.id = es.expense_id "
            "WHERE e.household_id = $1 AND es.member_id = $2 AND es.paid = false",
            household_id, member_id,
        )
        debt_items = list(bill_rows) + list(expense_rows)
        debt_total = sum((row["share_amount"] for row in debt_items), Decimal("0"))

        remaining_rows = await conn.fetch(
            "SELECT id FROM members WHERE household_id=$1 AND left_at IS NULL AND id != $2",
            household_id, member_id,
        )
        tokens = []
        if remaining_rows:
            token_rows = await conn.fetch(
                "SELECT token FROM device_tokens WHERE member_id = ANY($1::uuid[])",
                [r["id"] for r in remaining_rows],
            )
            tokens = [r["token"] for r in token_rows]

        # Pull them out of every rotation's live turn queue, recompacting positions.
        # Resetting current_position to 0 is the safe simple choice — whoever's
        # first in the new order goes next; nobody's turn is skipped or doubled.
        rotation_rows = await conn.fetch("SELECT id FROM rotations WHERE household_id=$1", household_id)
        for rotation in rotation_rows:
            rotation_id = rotation["id"]
            was_in_rotation = await conn.fetchrow(
                "SELECT 1 FROM rotation_members WHERE rotation_id=$1 AND member_id=$2",
                rotation_id, member_id,
            )
            if was_in_rotation is None:
                continue

            remaining = await conn.fetch(
                "SELECT member_id FROM rotation_members WHERE rotation_id=$1 AND member_id != $2 ORDER BY position",
                rotation_id, member_id,
            )
            await conn.execute("DELETE FROM rotation_members WHERE rotation_id=$1", rotation_id)
            for position, row in enumerate(remaining):
                await conn.execute(
                    "INSERT INTO rotation_members (rotation_id, member_id, position) VALUES ($1, $2, $3)",
                    rotation_id, row["member_id"], position,
                )
            await conn.execute("UPDATE rotations SET current_position = 0 WHERE id=$1", rotation_id)

        # For every goal they're still a participant on and that isn't fully
        # funded yet, drop them and redistribute the goal's target across the
        # remaining participants — same split_amount logic update_goal uses —
        # so the gap they leave behind doesn't just vanish onto nobody. Past
        # contributions (goal_contributions) are untouched either way, so
        # their prior savings still count toward the total, and a goal they
        # already helped finish keeps their segment in the history.
        goal_rows = await conn.fetch(
            "SELECT g.id, g.target_amount FROM goals g "
            "JOIN goal_participants gp ON gp.goal_id = g.id "
            "WHERE g.household_id = $1 AND gp.member_id = $2",
            household_id, member_id,
        )
        for goal in goal_rows:
            goal_id = goal["id"]

            contribution_rows = await conn.fetch(
                "SELECT member_id, amount FROM goal_contributions WHERE goal_id = $1", goal_id
            )
            contributed_by_member = {}
            for row in contribution_rows:
                contributed_by_member[row["member_id"]] = (
                    contributed_by_member.get(row["member_id"], Decimal("0")) + row["amount"]
                )
            total_contributed = sum(contributed_by_member.values(), Decimal("0"))

            if goal["target_amount"] <= total_contributed:
                continue  # already fully funded — leave their segment in the history

            remaining_ids_rows = await conn.fetch(
                "SELECT member_id FROM goal_participants WHERE goal_id = $1 AND member_id != $2",
                goal_id, member_id,
            )
            remaining_ids = [r["member_id"] for r in remaining_ids_rows]

            if not remaining_ids:
                await conn.execute(
                    "DELETE FROM goal_participants WHERE goal_id = $1 AND member_id = $2",
                    goal_id, member_id,
                )
                continue

            shares = split_amount(goal["target_amount"], remaining_ids, contributed_by_member)
            for remaining_member_id, share_amount in shares.items():
                await conn.execute(
                    "UPDATE goal_participants SET share_amount = $1 WHERE goal_id = $2 AND member_id = $3",
                    share_amount, goal_id, remaining_member_id,
                )

            await conn.execute(
                "DELETE FROM goal_participants WHERE goal_id = $1 AND member_id = $2",
                goal_id, member_id,
            )

    if debt_total > 0 and tokens:
        item_count = len(debt_items)
        plural = "item" if item_count == 1 else "items"
        await push.send_push_notification(
            tokens,
            f"{member['display_name']} moved out",
            f"They still owe ₦{debt_total:,.0f} across {item_count} {plural} — settle up outside the app.",
        )

    return dict(member)

# Who owes whom, simplified to the fewest transactions needed to settle up.
# Scoped to ad-hoc expenses only — bills and rotations aren't person-to-person
# debts until someone actually fronts the money, so they don't belong in this ledger.
@router.get("/households/{household_id}/balances", response_model=list[BalanceOut])
async def get_household_balances(household_id: str, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await conn.fetchrow(
            "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid
        )
        if not requester:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this household")

        net: dict = {}

        expense_rows = await conn.fetch("SELECT id FROM expenses WHERE household_id=$1", household_id)
        for expense in expense_rows:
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

            for s in splits:
                contributed = contributed_by.get(s["member_id"], Decimal("0"))
                debt_remaining = Decimal("0") if s["paid"] else max(s["share_amount"] - contributed, Decimal("0"))
                surplus = max(contributed - s["share_amount"], Decimal("0"))
                net[s["member_id"]] = net.get(s["member_id"], Decimal("0")) + surplus - debt_remaining

        # A settlement is "they paid me back in cash" — it doesn't move money
        # in-app, it just tells future balance math that debt is covered.
        settlement_rows = await conn.fetch(
            "SELECT from_member_id, to_member_id, amount FROM settlements WHERE household_id = $1",
            household_id,
        )
        for row in settlement_rows:
            net[row["from_member_id"]] = net.get(row["from_member_id"], Decimal("0")) + row["amount"]
            net[row["to_member_id"]] = net.get(row["to_member_id"], Decimal("0")) - row["amount"]

        return simplify_debts(net)

# Record that a balance was settled outside the app (cash, bank transfer,
# whatever) — folds into future /balances calculations so it doesn't keep
# showing as owed. Doesn't move any money itself.
@router.post("/households/{household_id}/settlements", response_model=BalanceOut, status_code=status.HTTP_201_CREATED)
async def record_settlement(household_id: str, body: SettlementCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        requester = await conn.fetchrow(
            "SELECT 1 FROM members WHERE household_id=$1 AND firebase_uid=$2",
            household_id, uid
        )
        if not requester:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a member of this household")

        await _assert_household_members(conn, household_id, {body.from_member_id, body.to_member_id})

        await conn.execute(
            "INSERT INTO settlements (household_id, from_member_id, to_member_id, amount) VALUES ($1, $2, $3, $4)",
            household_id, body.from_member_id, body.to_member_id, body.amount,
        )

    return {"from_member_id": body.from_member_id, "to_member_id": body.to_member_id, "amount": body.amount}