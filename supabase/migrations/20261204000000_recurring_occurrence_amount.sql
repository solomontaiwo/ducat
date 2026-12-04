-- Allow recording a single recurring occurrence with a custom amount (e.g. rent
-- with variable utilities or bills) without altering the recurring rule itself.

drop function if exists public.register_recurring_occurrence(uuid, integer);

create or replace function public.register_recurring_occurrence(
  p_rule_id uuid,
  p_index integer,
  p_amount_minor bigint default null
)
returns boolean
language plpgsql security invoker set search_path = '' as $$
declare
  rule public.recurring%rowtype;
  occurrence_date date;
  transaction_id text;
  effective_amount bigint;
  inserted integer;
begin
  select * into rule from public.recurring where id = p_rule_id and user_id = auth.uid() for update;
  if not found then
    raise exception 'recurring rule unavailable' using errcode = '42501';
  end if;
  if p_index is null or p_index < 0 or p_index >= 10000 then
    raise exception 'invalid occurrence index' using errcode = '22023';
  end if;
  if p_amount_minor is not null and (p_amount_minor <= 0 or p_amount_minor > 100000000000000) then
    raise exception 'invalid amount' using errcode = '22023';
  end if;
  -- A retry (or a stale device) must not produce an occurrence already consumed.
  if p_index < rule.next_index then return false; end if;
  if rule.paused or p_index <> rule.next_index then
    raise exception 'recurring rule changed' using errcode = '22023';
  end if;
  occurrence_date := case rule.frequency
    when 'weekly' then rule.anchor_date_key + p_index * 7
    when 'monthly' then (rule.anchor_date_key + pg_catalog.make_interval(months => p_index))::date
    when 'yearly' then (rule.anchor_date_key + pg_catalog.make_interval(years => p_index))::date
  end;
  effective_amount := coalesce(p_amount_minor, rule.amount_minor);
  transaction_id := auth.uid()::text || '_rec-' || rule.id::text || '-' || occurrence_date::text;
  insert into public.transactions (id, user_id, type, amount_minor, currency, description, category, date_key)
  values (transaction_id, auth.uid(), rule.type, effective_amount, rule.currency,
    rule.description, rule.category, occurrence_date)
  on conflict (id) do nothing;
  get diagnostics inserted = row_count;
  if not exists (select 1 from public.transactions where id = transaction_id and user_id = auth.uid()) then
    raise exception 'transaction unavailable' using errcode = '42501';
  end if;
  update public.recurring set next_index = p_index + 1 where id = rule.id;
  return inserted > 0;
end;
$$;

revoke execute on function public.register_recurring_occurrence(uuid, integer, bigint) from public, anon;
grant execute on function public.register_recurring_occurrence(uuid, integer, bigint) to authenticated;
