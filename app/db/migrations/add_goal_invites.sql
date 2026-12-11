create table goal_invites (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references goals(id) on delete cascade,
    member_id uuid not null references members(id),
    invited_by uuid not null references members(id),
    created_at timestamptz not null default now(),
    unique (goal_id, member_id)
);