-- Security, concurrency, clock-skew and index hardening from the full audit.

-- 1. Replace the global multi-tenant LOCK TABLE in start_vault with a per-user
--    transactional advisory lock and validate p_keys before locking.
create or replace function public.start_vault(p_user uuid, p_keys jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from auth.uid() or not public.is_verified() then
    raise exception 'verified account required' using errcode = '42501';
  end if;
  if p_keys is null or jsonb_typeof(p_keys) <> 'object' or octet_length(p_keys::text) >= 4096 then
    raise exception 'invalid archive keys' using errcode = '22023';
  end if;
  if exists (select 1 from public.vault_accounts where user_id = p_user) then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 0));
  if exists (select 1 from public.vault_accounts where user_id = p_user) then return false; end if;
  insert into public.vault_accounts (user_id, keys) values (auth.uid(), p_keys)
    on conflict (user_id) do nothing;
  return found;
end;
$$;

-- Coordinate legacy writes with start_vault on the same per-user advisory lock.
create or replace function public.guard_legacy_vault_write() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
begin
  if current_user in ('authenticated', 'anon') then
    if owner_id is not null then
      perform pg_advisory_xact_lock_shared(hashtextextended(owner_id::text, 0));
    end if;
    if exists (
      select 1 from public.vault_accounts
      where user_id in (case when tg_op <> 'INSERT' then old.user_id end,
                        case when tg_op <> 'DELETE' then new.user_id end)
    ) then
      raise exception 'legacy writes disabled for this archive' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- 2. Deduplicate duplicate IDs inside a single write_vault batch to avoid
--    PostgreSQL 21000 ("ON CONFLICT DO UPDATE command cannot affect row a second time").
create or replace function public.write_vault(p_user uuid, p_revision bigint, p_active boolean, p_changes jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  account public.vault_accounts%rowtype;
begin
  if p_user is distinct from auth.uid() or not public.is_verified() then
    raise exception 'verified account required' using errcode = '42501';
  end if;
  select * into account from public.vault_accounts where user_id = auth.uid() for update;
  if not found then raise exception 'archive unavailable' using errcode = '42501'; end if;
  if account.active is distinct from p_active or account.revision is distinct from p_revision then return false; end if;
  if jsonb_typeof(p_changes) is distinct from 'array'
    or jsonb_array_length(p_changes) not between 1 and 110002 then
    raise exception 'invalid archive batch' using errcode = '22023';
  end if;

  update public.vault_accounts set revision = revision + 1 where user_id = account.user_id;
  insert into public.vault_records (user_id, id, revision, ciphertext)
    select account.user_id, dedup.id, account.revision + 1, dedup.ciphertext
    from (
      select distinct on (elem.val->>'id') elem.val->>'id' as id, elem.val->>'ciphertext' as ciphertext
      from jsonb_array_elements(p_changes) with ordinality as elem(val, ord)
      order by elem.val->>'id', elem.ord desc
    ) as dedup
    on conflict (user_id, id) do update set revision = excluded.revision, ciphertext = excluded.ciphertext;
  return true;
end;
$$;

-- 3. Allow small forward clock skew (+30s) between GoTrue and PostgreSQL on
--    recent password authentication checks, and reuse the helper in delete_my_account.
create or replace function public.has_recent_password_authentication() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array'
      then auth.jwt()->'amr' else '[]'::jsonb end) method
    where method->>'method' = 'password'
      and case when method->>'timestamp' ~ '^[0-9]{1,12}$' then
        (method->>'timestamp')::bigint between extract(epoch from now() - interval '2 minutes')
          and extract(epoch from now() + interval '30 seconds')
      else false end
  )
$$;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.has_recent_password_authentication() then
    raise exception 'recent password authentication required' using errcode = '42501';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

-- 4. Avoid persisting key_proof in rotate_vault_recovery if p_expected does not match.
create or replace function public.rotate_vault_recovery(p_user uuid, p_expected text, p_keys jsonb, p_proof text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.vault_accounts
    where user_id = p_user and active and keys->'v' = '2'::jsonb
      and keys->>'recovery' = p_expected
      and p_keys->'v' = '2'::jsonb
      and p_keys->>'recovery' is distinct from p_expected
      and p_keys->>'id' = coalesce(keys->>'id', keys->>'recovery')
  ) then
    return false;
  end if;
  if not public.vault_key_proven(p_user, p_proof) then return false; end if;
  update public.vault_accounts
    set keys = p_keys, recovery_updated_at = now()
    where user_id = p_user and active and keys->'v' = '2'::jsonb
      and keys->>'recovery' = p_expected
      and p_keys->'v' = '2'::jsonb
      and p_keys->>'recovery' is distinct from p_expected
      and p_keys->>'id' = coalesce(keys->>'id', keys->>'recovery');
  return found;
end;
$$;

-- 5. Missing indexes for amount-sorted and category-filtered pagination.
create index if not exists transactions_user_amount_date_idx
  on public.transactions (user_id, amount_minor desc, date_key desc, id desc);
create index if not exists transactions_user_category_date_idx
  on public.transactions (user_id, category, date_key desc, id desc);
