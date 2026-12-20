-- Grants are encrypted by the Edge Function with a key not held in Postgres.
create table if not exists public.apple_oauth_grants (
  user_id uuid not null references auth.users (id) on delete cascade,
  apple_subject text not null,
  sealed_grant text not null,
  primary key (user_id, apple_subject)
);

alter table public.apple_oauth_grants enable row level security;
revoke all on public.apple_oauth_grants from public, anon, authenticated;
grant select, insert, update, delete on public.apple_oauth_grants to service_role;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not public.has_recent_password_authentication() then
    raise exception 'recent password authentication required' using errcode = '42501';
  end if;
  -- Serialize deletion with registration of a grant for this account.
  perform 1 from auth.users where id = auth.uid() for update;
  if exists (select 1 from public.apple_oauth_grants where user_id = auth.uid()) then
    raise exception 'Apple authorization must be revoked first' using errcode = '55000';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
