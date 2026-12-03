alter table expense_splits add column created_at timestamptz not null default now();
alter table expense_contributions add column created_at timestamptz not null default now();
alter table bill_splits add column created_at timestamptz not null default now();
alter table bill_contributions add column created_at timestamptz not null default now();