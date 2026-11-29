-- Recovery options for version 2 archives: a replaceable recovery code,
-- optional passkeys that wrap the archive key, a list of the devices that
-- unlock the archive, and an explicit reset when every credential is lost.
--
-- The server still never sees the archive key. Writes that manage recovery
-- options carry a proof derived from the key (an HMAC only a device holding
-- the key can compute). The server keeps its SHA-256 and compares it, so a
-- stolen login session alone cannot replace the recovery code, add a passkey
-- or remove a device.

-- After the recovery code is replaced, `id` keeps the original wrapped value:
-- devices bind their PIN to it, so they keep working with the new code.
alter table public.vault_accounts drop constraint if exists vault_accounts_keys_check;
alter table public.vault_accounts add constraint vault_accounts_keys_check check (coalesce(
  jsonb_typeof(keys) = 'object' and octet_length(keys::text) < 4096
  and keys->>'recovery' ~ '^[A-Za-z0-9+/]{80}$'
  and (
    (
      keys->'v' = '1'::jsonb
      and keys - array['v', 'salt', 'password', 'recovery'] = '{}'::jsonb
      and keys->>'salt' ~ '^[A-Za-z0-9+/]{22}==$'
      and keys->>'password' ~ '^[A-Za-z0-9+/]{80}$'
    ) or (
      keys->'v' = '2'::jsonb
      and keys - array['v', 'recovery', 'id'] = '{}'::jsonb
      and (not keys ? 'id' or keys->>'id' ~ '^[A-Za-z0-9+/]{80}$')
    )
  ), false
));

alter table public.vault_accounts
  add column if not exists key_proof text check (key_proof ~ '^[0-9a-f]{64}$'),
  add column if not exists recovery_updated_at timestamptz;

-- Archives have no stored proof until the first write that needs one: each
-- updated client registers its device right after unlocking, which stores it.
create or replace function public.vault_key_proven(p_user uuid, p_proof text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  stored text;
  computed text;
begin
  if p_user is distinct from auth.uid() or not public.is_verified() then
    raise exception 'verified account required' using errcode = '42501';
  end if;
  if p_proof is null or p_proof !~ '^[0-9a-f]{64}$' then return false; end if;
  select key_proof into stored from public.vault_accounts
    where user_id = p_user and active and keys->'v' = '2'::jsonb for update;
  if not found then return false; end if;
  computed := encode(sha256(convert_to(p_proof, 'UTF8')), 'hex');
  if stored is null then
    update public.vault_accounts set key_proof = computed where user_id = p_user;
    return true;
  end if;
  return stored = computed;
end;
$$;

create or replace function public.rotate_vault_recovery(p_user uuid, p_expected text, p_keys jsonb, p_proof text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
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

-- Devices that unlock the archive. The description is encrypted with the
-- archive key; the server only sees an opaque ID and the last unlock time.
create table if not exists public.vault_devices (
  user_id uuid not null references public.vault_accounts(user_id) on delete cascade,
  id text not null check (id ~ '^[0-9a-f]{32}$'),
  ciphertext text not null check (ciphertext ~ '^[A-Za-z0-9+/]+={0,2}$' and octet_length(ciphertext) between 40 and 2048),
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (user_id, id)
);

-- Passkeys whose PRF output wraps the archive key. The label is encrypted
-- with the archive key; the salt and the wrapped key are useless without the
-- passkey itself.
create table if not exists public.vault_passkeys (
  user_id uuid not null references public.vault_accounts(user_id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]+$' and length(id) between 16 and 1366),
  rp_id text not null check (rp_id ~ '^[a-z0-9.-]{1,253}$'),
  salt text not null check (salt ~ '^[A-Za-z0-9+/]{43}=$'),
  wrapped text not null check (wrapped ~ '^[A-Za-z0-9+/]{80}$'),
  label text not null check (label ~ '^[A-Za-z0-9+/]+={0,2}$' and octet_length(label) between 40 and 2048),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.vault_devices enable row level security;
alter table public.vault_passkeys enable row level security;
revoke all on public.vault_devices, public.vault_passkeys from public, anon, authenticated;
grant select on public.vault_devices, public.vault_passkeys to authenticated;
drop policy if exists own_vault_device on public.vault_devices;
create policy own_vault_device on public.vault_devices for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified()));
drop policy if exists own_vault_passkey on public.vault_passkeys;
create policy own_vault_passkey on public.vault_passkeys for select to authenticated
  using (user_id = (select auth.uid()) and (select public.is_verified()));

create or replace function public.register_vault_device(p_user uuid, p_id text, p_ciphertext text, p_proof text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.vault_key_proven(p_user, p_proof) then return false; end if;
  if not exists (select 1 from public.vault_devices where user_id = p_user and id = p_id)
     and (select count(*) from public.vault_devices where user_id = p_user) >= 50 then
    return false;
  end if;
  insert into public.vault_devices (user_id, id, ciphertext) values (p_user, p_id, p_ciphertext)
    on conflict (user_id, id) do update set ciphertext = excluded.ciphertext, last_seen_at = now();
  return true;
end;
$$;

create or replace function public.remove_vault_device(p_user uuid, p_id text, p_proof text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.vault_key_proven(p_user, p_proof) then return false; end if;
  delete from public.vault_devices where user_id = p_user and id = p_id;
  return found;
end;
$$;

create or replace function public.add_vault_passkey(
  p_user uuid, p_id text, p_rp_id text, p_salt text, p_wrapped text, p_label text, p_proof text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.vault_key_proven(p_user, p_proof) then return false; end if;
  if (select count(*) from public.vault_passkeys where user_id = p_user) >= 10 then return false; end if;
  insert into public.vault_passkeys (user_id, id, rp_id, salt, wrapped, label)
    values (p_user, p_id, p_rp_id, p_salt, p_wrapped, p_label)
    on conflict do nothing;
  return found;
end;
$$;

create or replace function public.remove_vault_passkey(p_user uuid, p_id text, p_proof text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.vault_key_proven(p_user, p_proof) then return false; end if;
  delete from public.vault_passkeys where user_id = p_user and id = p_id;
  return found;
end;
$$;

-- Same rule as account deletion: Supabase signs the password authentication
-- time, and refreshing a token does not reset it.
create or replace function public.has_recent_password_authentication() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array'
      then auth.jwt()->'amr' else '[]'::jsonb end) method
    where method->>'method' = 'password'
      and case when method->>'timestamp' ~ '^[0-9]{1,12}$' then
        (method->>'timestamp')::bigint between extract(epoch from now() - interval '2 minutes') and extract(epoch from now())
      else false end
  )
$$;

-- The last resort when the recovery code, every passkey and every device are
-- lost: the encrypted archive is deleted for good (records, pairing requests,
-- devices and passkeys cascade) and the account can start a new archive.
-- Data still waiting in the legacy tables during an unfinished migration
-- stays there and is migrated again by the new archive.
create or replace function public.reset_vault(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from auth.uid() or not public.is_verified() then
    raise exception 'verified account required' using errcode = '42501';
  end if;
  if not public.has_recent_password_authentication() then
    raise exception 'recent password authentication required' using errcode = '42501';
  end if;
  delete from public.vault_accounts where user_id = p_user;
  return found;
end;
$$;

revoke execute on function public.vault_key_proven(uuid, text) from public, anon, authenticated;
revoke execute on function public.has_recent_password_authentication() from public, anon;
revoke execute on function public.rotate_vault_recovery(uuid, text, jsonb, text),
  public.register_vault_device(uuid, text, text, text), public.remove_vault_device(uuid, text, text),
  public.add_vault_passkey(uuid, text, text, text, text, text, text), public.remove_vault_passkey(uuid, text, text),
  public.reset_vault(uuid) from public, anon;
grant execute on function public.has_recent_password_authentication() to authenticated;
grant execute on function public.rotate_vault_recovery(uuid, text, jsonb, text),
  public.register_vault_device(uuid, text, text, text), public.remove_vault_device(uuid, text, text),
  public.add_vault_passkey(uuid, text, text, text, text, text, text), public.remove_vault_passkey(uuid, text, text),
  public.reset_vault(uuid) to authenticated;
