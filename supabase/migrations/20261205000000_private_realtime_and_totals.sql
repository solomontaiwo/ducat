-- Realtime through private per-user broadcast, and category-aware totals.
--
-- Postgres Changes cannot apply row level security to DELETE events: every
-- subscribed client received the primary key of every deleted row, of every
-- user. Transaction ids start with the owner's uid, so that exposed other
-- accounts and their activity. Owned tables now leave the Realtime
-- publication; a statement trigger sends a content-free "change" message on
-- the owner's private topic (`user:<uid>`), which only that user may receive.

create or replace function public.broadcast_owner_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner uuid;
begin
  -- `changed_rows` is the transition table named by each trigger below.
  for owner in select distinct changed_rows.user_id from changed_rows loop
    perform realtime.send(
      jsonb_build_object('table', tg_table_name),
      'change',
      'user:' || owner::text,
      true
    );
  end loop;
  return null;
end;
$$;

revoke execute on function public.broadcast_owner_change() from public, anon, authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array['transactions', 'recurring', 'budgets', 'preferences'] loop
    -- Transition tables allow one event per trigger. `create or replace`
    -- keeps the trigger in place, so replaying the migration changes nothing.
    execute format(
      'create or replace trigger broadcast_insert after insert on public.%I referencing new table as changed_rows '
      'for each statement execute function public.broadcast_owner_change()', table_name);
    execute format(
      'create or replace trigger broadcast_update after update on public.%I referencing new table as changed_rows '
      'for each statement execute function public.broadcast_owner_change()', table_name);
    execute format(
      'create or replace trigger broadcast_delete after delete on public.%I referencing old table as changed_rows '
      'for each statement execute function public.broadcast_owner_change()', table_name);

    if exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = table_name
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', table_name);
    end if;
  end loop;
end;
$$;

-- Only the owner joins and reads their private topic.
drop policy if exists "owner receives own broadcasts" on realtime.messages;
create policy "owner receives own broadcasts" on realtime.messages
  for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'user:' || (select auth.uid())::text
  );

-- Totals for one category, computed by the database instead of downloading
-- every matching row. The old signature is replaced: callers that omit
-- `p_category` keep the previous behaviour through its default.
drop function if exists public.transaction_totals(text, date, date);

create or replace function public.transaction_totals(
  p_type text default 'all',
  p_start date default null,
  p_end date default null,
  p_category text default 'all'
) returns table (count bigint, income_minor bigint, expense_minor bigint)
language sql stable security invoker set search_path = '' as $$
  select
    count(*)::bigint,
    coalesce(sum(amount_minor) filter (where type = 'income'), 0)::bigint,
    coalesce(sum(amount_minor) filter (where type = 'expense'), 0)::bigint
  from public.transactions
  where user_id = auth.uid()
    and (p_type = 'all' or type = p_type)
    and (p_category = 'all' or category = p_category)
    and (p_start is null or date_key >= p_start)
    and (p_end is null or date_key <= p_end);
$$;

revoke execute on function public.transaction_totals(text, date, date, text) from public, anon;
grant execute on function public.transaction_totals(text, date, date, text) to authenticated;
