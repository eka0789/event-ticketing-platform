-- ============================================================================
-- 20261231083500_event_cover_url.sql
-- Adds optional cover_url column to public.events for event poster banners
-- hosted in Supabase Storage ('event-media') or validated HTTPS URLs.
-- ============================================================================

begin;

alter table public.events
  add column if not exists cover_url text not null default '';

notify pgrst, 'reload schema';

commit;
