from decimal import Decimal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from app.core.security import get_current_user
from app.db.pool import get_pool
from app.schemas.goal import GoalCreate, GoalUpdate, ContributionCreate, ContributionUpdate, GoalInviteCreate, GoalInviteOut, GoalOut
from app.services.splitting import split_amount
from app.services import push

router = APIRouter(tags=["goals"])


async def _assert_member(conn, household_id, uid):
    member = await conn.fetchrow(
        "select * from members where household_id = $1 and firebase_uid = $2",
        household_id, uid,
    )
    if not member:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Not a member of this household")
    return member

async def _assert_household_members(conn, household_id, member_ids) -> None:
    if not member_ids:
        return
    rows = await conn.fetch(
        "select id from members where household_id = $1 and id = any($2::uuid[])",
        household_id, list(member_ids),
    )
    found_ids = {r["id"] for r in rows}
    missing = set(member_ids) - found_ids
    if missing:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "All participants must be members of this household")


async def _fetch_goal_out(conn, goal_id):
    goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
    if not goal:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")

    participant_rows = await conn.fetch(
        "select member_id, share_amount from goal_participants where goal_id = $1",
        goal_id,
    )
    contribution_rows = await conn.fetch(
        "select id, member_id, amount, contributed_at from goal_contributions "
        "where goal_id = $1 order by contributed_at",
        goal_id,
    )

    contributed_by_member = {}
    for row in contribution_rows:
        contributed_by_member[row["member_id"]] = (
            contributed_by_member.get(row["member_id"], Decimal("0")) + row["amount"]
        )

    participants = []
    for row in participant_rows:
        contributed = contributed_by_member.get(row["member_id"], Decimal("0"))
        participants.append({
            "member_id": row["member_id"],
            "share_amount": row["share_amount"],
            "contributed_so_far": contributed,
            "remaining": row["share_amount"] - contributed,
            "is_complete": contributed >= row["share_amount"],
        })

    total_saved = sum(contributed_by_member.values(), Decimal("0"))

    return {
        "id": goal["id"],
        "name": goal["name"],
        "target_amount": goal["target_amount"],
        "total_saved": total_saved,
        "is_complete": total_saved >= goal["target_amount"],
        "participants": participants,
        "contributions": [dict(r) for r in contribution_rows],
    }


@router.post("/households/{household_id}/goals", response_model=GoalOut, status_code=201)
async def create_goal(household_id: UUID, payload: GoalCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        requester = await _assert_member(conn, household_id, uid)
        await _assert_household_members(conn, household_id, payload.participant_ids)

        shares = split_amount(payload.target_amount, payload.participant_ids, {})
        goal = await conn.fetchrow(
            "insert into goals (household_id, name, target_amount) values ($1, $2, $3) returning id",
            household_id, payload.name, payload.target_amount,
        )
        goal_id = goal["id"]
        for member_id, share_amount in shares.items():
            await conn.execute(
                "insert into goal_participants (goal_id, member_id, share_amount) values ($1, $2, $3)",
                goal_id, member_id, share_amount,
            )
        goal_out = await _fetch_goal_out(conn, goal_id)
        notify_ids = [pid for pid in payload.participant_ids if str(pid) != str(requester["id"])]
        tokens = []
        if notify_ids:
            token_rows = await conn.fetch(
                "select token from device_tokens where member_id = any($1::uuid[])", notify_ids
            )
            tokens = [r["token"] for r in token_rows]
    if tokens:
        await push.send_push_notification(
            tokens,
            "New goal",
            f"{payload.name} was added — target ₦{payload.target_amount:,.0f}.",
        )
    return goal_out


@router.get("/households/{household_id}/goals", response_model=list[GoalOut])
async def list_goals(household_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await _assert_member(conn, household_id, uid)

        rows = await conn.fetch(
            "select id from goals where household_id = $1 "
            "and exists (select 1 from goal_participants where goal_id = goals.id and member_id = $2) "
            "order by created_at",
            household_id, requester["id"],
        )
        return [await _fetch_goal_out(conn, r["id"]) for r in rows]


@router.post("/goals/{goal_id}/contributions", response_model=GoalOut, status_code=201)
async def add_contribution(goal_id: UUID, payload: ContributionCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")

        await _assert_member(conn, goal["household_id"], uid)

        participant = await conn.fetchrow(
            "select 1 from goal_participants where goal_id = $1 and member_id = $2",
            goal_id, payload.member_id,
        )
        if not participant:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Member is not a participant in this goal")
        before_total = await conn.fetchval(
            "select coalesce(sum(amount), 0) from goal_contributions where goal_id = $1", goal_id
        )
        await conn.execute(
            "insert into goal_contributions (goal_id, member_id, amount) values ($1, $2, $3)",
            goal_id, payload.member_id, payload.amount,
        )
        goal_out = await _fetch_goal_out(conn, goal_id)
        after_total = before_total + payload.amount
        target = goal["target_amount"]
        contributor = await conn.fetchrow("select display_name from members where id = $1", payload.member_id)
        contributor_name = contributor["display_name"] if contributor else "Someone"

        participant_rows = await conn.fetch(
            "select member_id from goal_participants where goal_id = $1", goal_id
        )
        all_participant_ids = [r["member_id"] for r in participant_rows]
        other_ids = [pid for pid in all_participant_ids if str(pid) != str(payload.member_id)]

        other_tokens = []
        if other_ids:
            token_rows = await conn.fetch(
                "select token from device_tokens where member_id = any($1::uuid[])", other_ids
            )
            other_tokens = [r["token"] for r in token_rows]

        milestone_pct = None
        if target > 0:
            before_pct = (before_total / target) * 100
            after_pct = (after_total / target) * 100
            for threshold in (100, 75, 50, 25):
                if before_pct < threshold <= after_pct:
                    milestone_pct = threshold
                    break

        all_tokens = []
        if milestone_pct is not None and all_participant_ids:
            token_rows = await conn.fetch(
                "select token from device_tokens where member_id = any($1::uuid[])", all_participant_ids
            )
            all_tokens = [r["token"] for r in token_rows]

    if other_tokens:
        await push.send_push_notification(
            other_tokens,
            goal["name"],
            f"{contributor_name} added ₦{payload.amount:,.0f} to {goal['name']}.",
        )

    if milestone_pct is not None and all_tokens:
        message = (
            f"{goal['name']} is fully funded! 🎉" if milestone_pct == 100
            else f"{goal['name']} just hit {milestone_pct}% of its target."
        )
        await push.send_push_notification(all_tokens, goal["name"], message)

    return goal_out

@router.patch("/goals/{goal_id}/contributions/{contribution_id}", response_model=GoalOut)
async def update_contribution(goal_id: UUID, contribution_id: UUID, payload: ContributionUpdate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")
        requester = await _assert_member(conn, goal["household_id"], uid)

        contribution = await conn.fetchrow(
            "select member_id from goal_contributions where id = $1 and goal_id = $2",
            contribution_id, goal_id,
        )
        if not contribution:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Contribution not found")
        if str(contribution["member_id"]) != str(requester["id"]) and not requester["is_admin"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the person who made this contribution or a household admin can edit it")

        await conn.execute(
            "update goal_contributions set amount = $1 where id = $2 and goal_id = $3",
            payload.amount, contribution_id, goal_id,
        )
        return await _fetch_goal_out(conn, goal_id)


@router.delete("/goals/{goal_id}/contributions/{contribution_id}", response_model=GoalOut)
async def delete_contribution(goal_id: UUID, contribution_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")
        requester = await _assert_member(conn, goal["household_id"], uid)

        contribution = await conn.fetchrow(
            "select member_id from goal_contributions where id = $1 and goal_id = $2",
            contribution_id, goal_id,
        )
        if not contribution:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Contribution not found")
        if str(contribution["member_id"]) != str(requester["id"]) and not requester["is_admin"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the person who made this contribution or a household admin can delete it")

        result = await conn.execute(
            "delete from goal_contributions where id = $1 and goal_id = $2",
            contribution_id, goal_id,
        )
        if result == "DELETE 0":
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Contribution not found")
        return await _fetch_goal_out(conn, goal_id)


@router.patch("/goals/{goal_id}", response_model=GoalOut)
async def update_goal(goal_id: UUID, payload: GoalUpdate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")

        await _assert_member(conn, goal["household_id"], uid)

        if payload.name is not None:
            await conn.execute("update goals set name = $1 where id = $2", payload.name, goal_id)

        if payload.target_amount is not None:
            participant_rows = await conn.fetch(
                "select member_id from goal_participants where goal_id = $1", goal_id
            )
            participant_ids = [r["member_id"] for r in participant_rows]

            contribution_rows = await conn.fetch(
                "select member_id, amount from goal_contributions where goal_id = $1", goal_id
            )
            contributed_by_member = {}
            for row in contribution_rows:
                contributed_by_member[row["member_id"]] = (
                    contributed_by_member.get(row["member_id"], Decimal("0")) + row["amount"]
                )

            shares = split_amount(payload.target_amount, participant_ids, contributed_by_member)

            for member_id, share_amount in shares.items():
                await conn.execute(
                    "update goal_participants set share_amount = $1 where goal_id = $2 and member_id = $3",
                    share_amount, goal_id, member_id,
                )

            await conn.execute(
                "update goals set target_amount = $1 where id = $2", payload.target_amount, goal_id
            )

        return await _fetch_goal_out(conn, goal_id)


@router.post("/goals/{goal_id}/invite", response_model=GoalInviteOut, status_code=201)
async def invite_to_goal(goal_id: UUID, payload: GoalInviteCreate, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")

        requester = await _assert_member(conn, goal["household_id"], uid)
        if not requester["is_admin"]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the household admin can invite someone to a goal")

        target = await conn.fetchrow(
            "select id, display_name from members where id = $1 and household_id = $2 and left_at is null",
            payload.member_id, goal["household_id"],
        )
        if not target:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Member not found in this household")

        already_participant = await conn.fetchrow(
            "select 1 from goal_participants where goal_id = $1 and member_id = $2",
            goal_id, payload.member_id,
        )
        if already_participant:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Already a participant in this goal")

        contributed_total = await conn.fetchval(
            "select coalesce(sum(amount), 0) from goal_contributions where goal_id = $1", goal_id
        )
        if contributed_total >= goal["target_amount"]:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "This goal is already complete")

        existing_invite = await conn.fetchrow(
            "select 1 from goal_invites where goal_id = $1 and member_id = $2",
            goal_id, payload.member_id,
        )
        if existing_invite:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Already invited to this goal")

        invite = await conn.fetchrow(
            "insert into goal_invites (goal_id, member_id, invited_by) values ($1, $2, $3) "
            "returning id, goal_id, member_id, invited_by, created_at",
            goal_id, payload.member_id, requester["id"],
        )

        token_rows = await conn.fetch(
            "select token from device_tokens where member_id = $1", payload.member_id
        )
        tokens = [r["token"] for r in token_rows]

    if tokens:
        await push.send_push_notification(
            tokens,
            "Goal invite",
            f"{requester['display_name']} invited you to join {goal['name']}.",
        )

    return {
        "id": invite["id"],
        "goal_id": invite["goal_id"],
        "goal_name": goal["name"],
        "invited_by_name": requester["display_name"],
        "created_at": invite["created_at"],
    }


@router.get("/households/{household_id}/goal-invites", response_model=list[GoalInviteOut])
async def list_my_goal_invites(household_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn:
        requester = await _assert_member(conn, household_id, uid)

        rows = await conn.fetch(
            "select gi.id, gi.goal_id, g.name as goal_name, m.display_name as invited_by_name, gi.created_at "
            "from goal_invites gi "
            "join goals g on g.id = gi.goal_id "
            "join members m on m.id = gi.invited_by "
            "where gi.member_id = $1 and g.household_id = $2 "
            "order by gi.created_at desc",
            requester["id"], household_id,
        )
        return [dict(r) for r in rows]


@router.post("/goal-invites/{invite_id}/accept", response_model=GoalOut)
async def accept_goal_invite(invite_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        invite = await conn.fetchrow("select * from goal_invites where id = $1", invite_id)
        if not invite:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Invite not found")

        goal = await conn.fetchrow("select * from goals where id = $1", invite["goal_id"])
        requester = await _assert_member(conn, goal["household_id"], uid)

        if str(invite["member_id"]) != str(requester["id"]):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "This invite isn't yours")

        participant_rows = await conn.fetch(
            "select member_id from goal_participants where goal_id = $1", goal["id"]
        )
        participant_ids = [r["member_id"] for r in participant_rows] + [requester["id"]]

        contribution_rows = await conn.fetch(
            "select member_id, amount from goal_contributions where goal_id = $1", goal["id"]
        )
        contributed_by_member = {}
        for row in contribution_rows:
            contributed_by_member[row["member_id"]] = (
                contributed_by_member.get(row["member_id"], Decimal("0")) + row["amount"]
            )

        shares = split_amount(goal["target_amount"], participant_ids, contributed_by_member)
        for member_id, share_amount in shares.items():
            await conn.execute(
                "insert into goal_participants (goal_id, member_id, share_amount) values ($1, $2, $3) "
                "on conflict (goal_id, member_id) do update set share_amount = excluded.share_amount",
                goal["id"], member_id, share_amount,
            )

        await conn.execute("delete from goal_invites where id = $1", invite_id)

        other_ids = [pid for pid in participant_ids if str(pid) != str(requester["id"])]
        tokens = []
        if other_ids:
            token_rows = await conn.fetch(
                "select token from device_tokens where member_id = any($1::uuid[])", other_ids
            )
            tokens = [r["token"] for r in token_rows]

        goal_out = await _fetch_goal_out(conn, goal["id"])

    if tokens:
        await push.send_push_notification(
            tokens,
            goal["name"],
            f"{requester['display_name']} joined {goal['name']}.",
        )

    return goal_out


@router.post("/goal-invites/{invite_id}/decline", status_code=204)
async def decline_goal_invite(invite_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        invite = await conn.fetchrow("select * from goal_invites where id = $1", invite_id)
        if not invite:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Invite not found")

        goal = await conn.fetchrow("select household_id from goals where id = $1", invite["goal_id"])
        requester = await _assert_member(conn, goal["household_id"], uid)

        if str(invite["member_id"]) != str(requester["id"]):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "This invite isn't yours")

        await conn.execute("delete from goal_invites where id = $1", invite_id)



@router.delete("/goals/{goal_id}", status_code=204)
async def delete_goal(goal_id: UUID, uid: str = Depends(get_current_user)):
    async with get_pool().acquire() as conn, conn.transaction():
        goal = await conn.fetchrow("select * from goals where id = $1", goal_id)
        if not goal:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Goal not found")

        await _assert_member(conn, goal["household_id"], uid)

        await conn.execute("delete from goals where id = $1", goal_id)