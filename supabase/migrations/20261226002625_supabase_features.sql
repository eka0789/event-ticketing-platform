-- ============================================================================
-- 20261226002625_supabase_features.sql
-- Enables Auth profile sync trigger, Storage bucket + RLS, and Realtime
-- publication for public catalog tables.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. Auth -> public.profiles automatic sync trigger
--    Always sets is_platform_admin = false (never trusts client metadata).
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, is_platform_admin)
  values (
    new.id,
    coalesce(new.email, new.id::text || '@users.local'),
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'name'), ''),
      split_part(coalesce(new.email, 'User'), '@', 1)
    ),
    false
  )
  on conflict (id) do nothing;

  return new;
end $$;

revoke all on function public.handle_new_auth_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ----------------------------------------------------------------------------
-- 2. Storage bucket 'event-media' (public read, owner-scoped write/delete)
--    Max 5 MiB; JPEG, PNG, and WebP only.
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-media',
  'event-media',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists event_media_public_read on storage.objects;
create policy event_media_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'event-media');

drop policy if exists event_media_owner_insert on storage.objects;
create policy event_media_owner_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'event-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists event_media_owner_update on storage.objects;
create policy event_media_owner_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'event-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'event-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists event_media_owner_delete on storage.objects;
create policy event_media_owner_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'event-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- ----------------------------------------------------------------------------
-- 3. Realtime publication for public catalog tables only
--    Sensitive tables (tickets, ledger, webhook_events, audit_logs) stay off.
-- ----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach v_table in array array['events', 'ticket_types', 'products'] loop
      if not exists (
        select 1
          from pg_publication_tables
         where pubname = 'supabase_realtime'
           and schemaname = 'public'
           and tablename = v_table
      ) then
        execute format('alter publication supabase_realtime add table public.%I', v_table);
      end if;
    end loop;
  end if;
end $$;

commit;
