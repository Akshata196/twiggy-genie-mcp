import type { Queryable } from "./client";

// PLAN 2.3. Safe to run again and again: every statement is "if not exists".
// Every table that holds user data has user_id, and deleting a user deletes their rows.
export const SCHEMA_SQL = `
-- Several processes may start at once (parallel tests, parallel deploys); one at a time creates tables.
select pg_advisory_xact_lock(724001);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text,
  name text not null default '',
  diet text not null default 'nonveg' check (diet in ('nonveg','eggetarian','veg','jain')),
  allergens text[] not null default '{}',
  city text,
  address jsonb,
  budget integer check (budget is null or budget > 0),
  is_eval boolean not null default false,
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  user_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('web','mcp','eval')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists tokens_user_idx on tokens(user_id);

create table if not exists carts (
  user_id uuid primary key references users(id) on delete cascade,
  restaurant_id text,
  extra_avoid_allergens text[] not null default '{}',
  diet_override text check (diet_override is null or diet_override in ('nonveg','eggetarian','veg','jain')),
  request_budget integer,
  budget_raised boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists cart_items (
  user_id uuid not null references users(id) on delete cascade,
  dish_id text not null,
  qty integer not null check (qty between 1 and 20),
  unit_price_snapshot integer not null,
  primary key (user_id, dish_id)
);

create table if not exists confirmations (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  cart_hash text not null,
  total integer not null,
  second_confirm_reasons text[] not null default '{}',
  second_confirm_prompted_at timestamptz,
  status text not null default 'ISSUED' check (status in ('ISSUED','CONSUMED','SUPERSEDED')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  order_id text unique
);
create index if not exists confirmations_user_idx on confirmations(user_id, status);

create table if not exists orders (
  id text primary key,
  user_id uuid not null references users(id) on delete cascade,
  restaurant_id text not null,
  confirmation_id text not null unique references confirmations(id) on delete cascade,
  items jsonb not null,
  subtotal integer not null,
  fees integer not null,
  total integer not null,
  address jsonb,
  eta_minutes integer,
  status text not null check (status in ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  placed_at timestamptz not null,
  cancelled_at timestamptz
);
create index if not exists orders_user_idx on orders(user_id, placed_at desc);

create table if not exists order_events (
  order_id text not null references orders(id) on delete cascade,
  status text not null,
  at timestamptz not null,
  primary key (order_id, status)
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('user','assistant','tool')),
  content text not null default '',
  parts jsonb,
  created_at timestamptz not null default now()
);
create index if not exists messages_conversation_idx on messages(conversation_id, created_at);

create table if not exists conversation_state (
  conversation_id uuid primary key references conversations(id) on delete cascade,
  user_id uuid not null references users(id) on delete cascade,
  pending_confirmation_id text,
  pending_shown_at timestamptz,
  second_prompt_shown_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table conversation_state add column if not exists second_total integer;

create table if not exists rate_limits (
  key text not null,
  window_start timestamptz not null,
  count integer not null default 0,
  primary key (key, window_start)
);
`;

/** Creates the tables if they are missing. No parameters, so Postgres accepts the whole script at once. */
export async function applySchema(db: Queryable): Promise<void> {
  await db.query(SCHEMA_SQL);
}
