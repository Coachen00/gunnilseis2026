-- ============================================================================
-- Aktivera `player_status` (skadade/sjuka på /truppen) i Supabase Dashboard
-- ============================================================================
--
-- ANVÄNDNING:
--   1. Öppna https://supabase.com/dashboard/project/fojviymdmhjlpyrpjexp/sql/new
--   2. SQL Editor → New query → klistra in HELA innehållet nedanför
--   3. Run
--
-- Efter detta kan admins markera spelare som skadade eller sjuka direkt på
-- /truppen, och alla inloggade ser statusen.
--
-- Identisk med supabase/migrations/20261203120000_player_status.sql — denna
-- fil finns bara för manuell dashboard-paste. Säker att köra flera gånger.
--
-- Förutsätter att public.touch_updated_at(), public.has_role() och
-- public.is_approved_user() redan finns
-- (skapade av tidigare migrationer — de gör de i din DB).
-- ============================================================================

-- player_status: skadad/sjuk per spelare på /truppen.
--
-- Egen tabell, inte kolumner i public.players: edge-funktionen
-- sync-gunnilse-squad upsertar players från svenskalag.se och skulle annars
-- kunna skriva över statusen. Kopplas på spelarnamn (players.name och
-- fallbacken i src/data/squad.ts saknar gemensamt id).
--
-- Tillgänglig spelare = ingen rad. Raden tas bort när spelaren är tillbaka.

create table if not exists public.player_status (
  player_name     text primary key check (char_length(btrim(player_name)) between 1 and 120),
  status          text not null check (status in ('injured', 'sick')),
  note            text check (note is null or char_length(note) <= 80),
  expected_return date,
  updated_by      uuid references auth.users(id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

drop trigger if exists trg_player_status_updated on public.player_status;
create trigger trg_player_status_updated
  before update on public.player_status
  for each row execute function public.touch_updated_at();

-- RLS: godkända användare läser (samma krav som AuthGuard på /truppen),
-- bara admin (user_roles.role = 'admin') skriver. Noterna är hälsouppgifter.
alter table public.player_status enable row level security;

drop policy if exists "Read player_status" on public.player_status;
create policy "Read player_status"
  on public.player_status for select
  to authenticated
  using (public.is_approved_user() or public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins insert player_status" on public.player_status;
create policy "Admins insert player_status"
  on public.player_status for insert
  to authenticated
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins update player_status" on public.player_status;
create policy "Admins update player_status"
  on public.player_status for update
  to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins delete player_status" on public.player_status;
create policy "Admins delete player_status"
  on public.player_status for delete
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- Realtime: övriga tränare ser ändringen direkt. Idempotent.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'player_status'
  ) then
    alter publication supabase_realtime add table public.player_status;
  end if;
end$$;
