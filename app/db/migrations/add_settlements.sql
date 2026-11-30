create table settlements (
    id uuid primary key default gen_random_uuid(),
    household_id uuid not null references households(id) on delete cascade,
    from_member_id uuid not null references members(id),
    to_member_id uuid not null references members(id),
    amount numeric(12,2) not null,
    settled_at timestamptz not null default now()
);