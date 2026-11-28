-- Subspace Radio — schema (P1, device-first)
-- Run in the Supabase SQL editor for project lgcmbmlapksmdbkhkyyv,
-- AFTER schema.sql (Phase 0: user_roles + has_role) has been applied.
-- Idempotent: safe to re-run.

-- 0. Dependency check
do $$ begin
  if to_regproc('public.has_role') is null then
    raise exception 'Phase 0 missing: run schema.sql first (user_roles + has_role)';
  end if;
end $$;

-- 1. Station singleton
create table if not exists station (
  id boolean primary key default true check (id),
  mode text not null default 'off' check (mode in ('off','live')),
  live_title text check (char_length(live_title) <= 80),
  live_session jsonb,
  slow_mode_s int not null default 3 check (slow_mode_s between 0 and 300),
  locked boolean not null default false,
  updated_at timestamptz not null default now()
);
insert into station (id) values (true) on conflict do nothing;
alter table station enable row level security;

-- 2. Scheduled shows (standby-screen countdown)
create table if not exists scheduled_shows (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 80),
  starts_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table scheduled_shows enable row level security;
-- Set by the host console when a broadcast goes live for this show, so a show that already aired
-- (including one that ended inside its first 30 minutes) never reads STARTING SOON again.
alter table scheduled_shows add column if not exists aired_at timestamptz;
create index if not exists scheduled_shows_starts_idx on scheduled_shows (starts_at);
-- SCHEDULE RUNNER (Release 2): what the neon line shows during an automatic show.
alter table scheduled_shows add column if not exists neon_mode text not null default 'tracks'
  check (neon_mode in ('tracks', 'title'));
-- REPEAT (owner, 2026-11-28): null = play the files once; a time = loop them and end the show then.
-- No check against starts_at on purpose: moving a show's start later must not make its save fail.
-- The console refuses an END AT before the start, and the runner plays such a show once.
alter table scheduled_shows add column if not exists repeat_until timestamptz;

-- 2b. SCHEDULE RUNNER status (singleton). The armed console holds a lease (a random id made per
-- tab, held only in memory) and beats every minute; the host's phone reads it. Writes go only
-- through the runner_* functions below, which use the server clock, so there is no write grant.
-- broadcast_started_at is station.live_session.startedAt, kept as text and compared as text:
-- a host reconnect keeps startedAt but mints a new cfSessionId (spec cycle A9.1).
create table if not exists runner_status (
  id boolean primary key default true check (id),
  lease_id uuid,
  device_label text check (char_length(device_label) <= 40),
  armed boolean not null default false,
  heartbeat_at timestamptz,
  state text not null default 'off'
    check (state in ('off','armed','preflight','starting','on_air','ending','failed')),
  next_show_id uuid,
  broadcast_started_at text check (char_length(broadcast_started_at) <= 40),
  message text check (char_length(message) <= 200),
  updated_at timestamptz not null default now()
);
insert into runner_status (id) values (true) on conflict do nothing;
alter table runner_status enable row level security;

-- 3. Moderation
create table if not exists bans (
  uid uuid primary key,
  device_id text not null,
  reason text,
  created_at timestamptz not null default now()
);
alter table bans enable row level security;
create index if not exists bans_device_idx on bans (device_id);

create table if not exists kicks (
  id uuid primary key default gen_random_uuid(),
  uid uuid not null,
  device_id text not null,
  created_at timestamptz not null default now()
);
alter table kicks enable row level security;

-- 4. Chat
create table if not exists chat_messages (
  id uuid primary key default gen_random_uuid(),
  uid uuid not null,
  device_id text not null,
  display_name text not null check (char_length(display_name) between 1 and 24),
  avatar_id text not null check (char_length(avatar_id) <= 32),
  body text not null check (char_length(body) between 1 and 500),
  is_host boolean not null default false,
  created_at timestamptz not null default now()
);
alter table chat_messages enable row level security;
create index if not exists chat_messages_created_idx on chat_messages (created_at desc);

-- 4a. Reply-to (denormalized snippet: render needs no join, survives the client window)
alter table chat_messages add column if not exists reply_to_id   uuid references chat_messages(id) on delete set null;
alter table chat_messages add column if not exists reply_to_name text check (reply_to_name is null or char_length(reply_to_name) <= 24);
alter table chat_messages add column if not exists reply_to_body text check (reply_to_body is null or char_length(reply_to_body) <= 140);

-- 4a-gif. LATENT / deferred. GIFs are not wired to any provider (Tenor API shut down
-- 2026-06-30; Klipy pending). The column stays so the feature can be re-enabled without a
-- migration; nothing writes it yet. When a provider is chosen, REPLACE the host regex in
-- this CHECK with that provider's image CDN and add a matching client-side isAllowedGifUrl.
alter table chat_messages add column if not exists gif_url text
  check (gif_url is null or gif_url ~ '^https://media[0-9]*\.tenor\.com/');

-- 4b. Reactions (emoji tap on a message; cascades away when the parent message is TTL-deleted)
create table if not exists chat_reactions (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references chat_messages(id) on delete cascade,
  uid uuid not null,
  device_id text not null,
  emoji text not null check (char_length(emoji) between 1 and 8),
  created_at timestamptz not null default now(),
  unique (message_id, uid, emoji)
);
alter table chat_reactions enable row level security;
create index if not exists chat_reactions_msg_idx on chat_reactions (message_id);

-- 5. Admin audit (rows written only by the station trigger)
create table if not exists admin_audit (
  id uuid primary key default gen_random_uuid(),
  action text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
alter table admin_audit enable row level security;

create or replace function log_station_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into admin_audit (action, detail)
  values ('station_update', jsonb_build_object(
    'mode', new.mode, 'locked', new.locked,
    'slow_mode_s', new.slow_mode_s, 'live_title', new.live_title));
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists station_audit on station;
create trigger station_audit before update on station
  for each row execute function log_station_change();

-- 6. Helpers
create or replace function get_server_time() returns timestamptz
language sql stable set search_path = public as $$ select now() $$;

-- Step-up auth: admin writes require an MFA-elevated session (aal2).
create or replace function is_admin_aal2() returns boolean
language sql stable security definer set search_path = public as $$
  select has_role(auth.uid(), 'admin')
     and coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
$$;

-- 6b. SCHEDULE RUNNER lease. Security definer with an explicit gate: the host with 2FA, or the
-- service role (which can write the table directly anyway; allowing it here is what lets
-- `rls-probe.mjs --selftest` prove the probe can catch a call that went through).
create or replace function runner_caller_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin_aal2() or coalesce(auth.jwt()->>'role', '') = 'service_role'
$$;

-- Arm: succeeds only if the lease is free, disarmed, already this tab's, or its holder has not
-- beaten for 3 minutes. False means another console holds it.
create or replace function runner_claim(_lease_id uuid, _label text) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not runner_caller_ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  update runner_status
     set lease_id = _lease_id, device_label = left(coalesce(_label, ''), 40), armed = true,
         heartbeat_at = now(), state = 'armed', message = null, updated_at = now()
   where id and (lease_id is null or lease_id = _lease_id or not armed
                 or heartbeat_at is null or heartbeat_at < now() - interval '3 minutes');
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Heartbeat, once a minute from the armed tab. False means the lease was lost: disarm.
create or replace function runner_beat(_lease_id uuid, _state text, _next uuid, _broadcast text, _message text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not runner_caller_ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  update runner_status
     set heartbeat_at = now(), state = _state, next_show_id = _next,
         broadcast_started_at = left(_broadcast, 40), message = left(_message, 200), updated_at = now()
   where id and armed and lease_id = _lease_id;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- DISARM (and best effort on page unload).
create or replace function runner_release(_lease_id uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not runner_caller_ok() then raise exception 'not allowed' using errcode = '42501'; end if;
  update runner_status
     set armed = false, lease_id = null, state = 'off', next_show_id = null, updated_at = now()
   where id and lease_id = _lease_id;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Watchdog (pg_cron, every minute, section 11). Ends a show only when the runner said it was on
-- air, has not beaten for 5 minutes, and the station still holds the runner's OWN broadcast, so a
-- manual show is never touched. Same row change as END BROADCAST. Not callable from the browser.
create or replace function runner_watchdog() returns void
language plpgsql security definer set search_path = public as $$
declare stale runner_status;
begin
  select * into stale from runner_status
   where id and state in ('starting','on_air','ending')
     and broadcast_started_at is not null
     and heartbeat_at < now() - interval '5 minutes';
  if not found then return; end if;
  update station set mode = 'off', live_session = null
   where id and mode = 'live' and live_session->>'startedAt' = stale.broadcast_started_at;
  if found then
    update runner_status
       set state = 'failed', armed = false, updated_at = now(),
           message = 'Watchdog ended the show: no heartbeat for 5 min'
     where id;
  end if;
end $$;

create or replace function chat_allowed(_device_id text, _is_host boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select
    -- Implication, not equality: only an admin may claim the HOST badge, but an admin may
    -- also post without it. The host moderates from inside the guest room and blends in as a
    -- normal listener, so his messages carry is_host = false. An equality check here silently
    -- rejected every message he sent while signed in as admin.
    (not _is_host or has_role(auth.uid(), 'admin'))
    and not exists (
      select 1 from bans b where b.uid = auth.uid() or b.device_id = _device_id)
    and exists (
      select 1 from station s
      where s.mode <> 'off'
        and (not s.locked or has_role(auth.uid(), 'admin')))
    and (
      has_role(auth.uid(), 'admin')
      or not exists (
        select 1 from chat_messages m
        where m.uid = auth.uid()
          and m.created_at > now() - make_interval(secs =>
                (select slow_mode_s from station))))
$$;

-- Reactions gate: no slow-mode, just ban + station-live (mirrors chat_allowed's non-rate parts).
create or replace function reaction_allowed(_device_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select
    not exists (select 1 from bans b where b.uid = auth.uid() or b.device_id = _device_id)
    and exists (
      select 1 from station s
      where s.mode <> 'off'
        and (not s.locked or has_role(auth.uid(), 'admin')))
$$;

-- Chat is retained after a broadcast (48h TTL below), so read access must be scoped:
-- listeners may only ever read the CURRENT live session's messages; the admin reads all
-- (for the host's download / moderation). Off air, non-admins see nothing.
create or replace function chat_visible(_created_at timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select has_role(auth.uid(), 'admin')
      or exists (
        select 1 from station s
        where s.mode <> 'off'
          and _created_at >= coalesce((s.live_session->>'startedAt')::timestamptz, 'epoch'))
$$;

-- 7. RLS policies (drop-then-create: valid Postgres, idempotent)

-- Same trap as the chat policies below, found by pg_policies audit on 2026-07-26: the live DB
-- carried two hand-added station policies that were never in this file. `station_admin_write`
-- (for all, has_role(admin) only) OR'd with station_write and cancelled its is_admin_aal2()
-- requirement, so an admin session without MFA step-up could flip the station live/off or
-- rewrite live_session. `station_public_read` merely duplicated station_read. Nothing needs
-- either: the browser only SELECTs this row (useStation.ts), and every write comes from
-- api/rtc-session.ts or the restreamer on the service key, which bypasses RLS entirely.
drop policy if exists station_admin_write on station;
drop policy if exists station_public_read on station;

drop policy if exists station_read on station;
create policy station_read on station for select using (true);
drop policy if exists station_write on station;
create policy station_write on station for update
  using (is_admin_aal2()) with check (is_admin_aal2());

drop policy if exists runner_read on runner_status;
create policy runner_read on runner_status for select using (is_admin_aal2());

drop policy if exists shows_read on scheduled_shows;
create policy shows_read on scheduled_shows for select using (true);
drop policy if exists shows_write on scheduled_shows;
create policy shows_write on scheduled_shows for all
  using (is_admin_aal2()) with check (is_admin_aal2());

-- What the standby screen shows. The server clock decides what is upcoming, so a phone with a
-- wrong clock cannot hide or resurrect a show. Security invoker: RLS still applies. The limit is
-- clamped so no caller can ask for the whole table. The host console reads the table directly,
-- so this clamp never hides a show from the host.
create or replace function upcoming_shows(_limit int default 3)
returns table (id uuid, title text, starts_at timestamptz)
language sql stable security invoker set search_path = public as $$
  select s.id, s.title, s.starts_at
  from scheduled_shows s
  where s.starts_at > now() - interval '30 minutes' and s.aired_at is null
  order by s.starts_at, s.id
  limit least(greatest(coalesce(_limit, 3), 1), 10)
$$;

drop policy if exists bans_read_own on bans;
create policy bans_read_own on bans for select
  using (uid = auth.uid() or has_role(auth.uid(), 'admin'));
drop policy if exists bans_write on bans;
create policy bans_write on bans for all
  using (is_admin_aal2()) with check (is_admin_aal2());

drop policy if exists kicks_read_own on kicks;
create policy kicks_read_own on kicks for select
  using (uid = auth.uid() or has_role(auth.uid(), 'admin'));
drop policy if exists kicks_write on kicks;
create policy kicks_write on kicks for all
  using (is_admin_aal2()) with check (is_admin_aal2());

-- Loosened policies from past debugging sessions. PERMISSIVE policies are OR'd, so a single
-- policy with a `true` qual/with_check silently cancels every strict policy on this table.
-- On 2026-07-26 `chat_insert_own` (with_check true) let a BANNED listener keep posting through
-- a live broadcast: bans, slow mode and lock all live inside chat_allowed(), which that policy
-- never consulted. `chat_read_all` (qual true) likewise exposed every past broadcast's chat,
-- defeating chat_visible(). Neither was in this file, so re-running it never removed them.
-- Dropped explicitly so applying this schema RESTORES enforcement instead of leaving a
-- hand-added hole in place. Audit with:
--   select policyname, cmd, permissive, qual, with_check from pg_policies where tablename = 'chat_messages';
drop policy if exists chat_insert_own on chat_messages;
drop policy if exists chat_read_all on chat_messages;

drop policy if exists chat_read on chat_messages;
create policy chat_read on chat_messages for select using (chat_visible(created_at));
drop policy if exists chat_insert on chat_messages;
create policy chat_insert on chat_messages for insert to authenticated
  with check (uid = auth.uid() and chat_allowed(device_id, is_host));
drop policy if exists chat_delete on chat_messages;
create policy chat_delete on chat_messages for delete using (is_admin_aal2());

-- Reactions follow the visibility of the message they hang on. `using (true)` shipped here by
-- mistake: message BODIES were protected by chat_visible(), but every reaction row (message_id,
-- uid, device_id, emoji) from every past broadcast stayed readable by any signed-in listener.
-- chat_reactions_msg_idx keeps this exists() cheap.
drop policy if exists reactions_read on chat_reactions;
create policy reactions_read on chat_reactions for select using (
  exists (
    select 1 from chat_messages m
    where m.id = chat_reactions.message_id and chat_visible(m.created_at)
  )
);
drop policy if exists reactions_insert on chat_reactions;
create policy reactions_insert on chat_reactions for insert to authenticated
  with check (uid = auth.uid() and reaction_allowed(device_id));
drop policy if exists reactions_delete on chat_reactions;
create policy reactions_delete on chat_reactions for delete to authenticated
  using (uid = auth.uid() or is_admin_aal2());

drop policy if exists audit_read on admin_audit;
create policy audit_read on admin_audit for select
  using (has_role(auth.uid(), 'admin'));

-- 8. postgres_changes publication
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'station') then
    alter publication supabase_realtime add table station;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'chat_messages') then
    alter publication supabase_realtime add table chat_messages;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'chat_reactions') then
    alter publication supabase_realtime add table chat_reactions;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'kicks') then
    alter publication supabase_realtime add table kicks;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'bans') then
    alter publication supabase_realtime add table bans;
  end if;
end $$;

-- 9. Private channel authorization (room:main; JWT required to subscribe;
--    clients may write presence only, never broadcast)
drop policy if exists room_read on realtime.messages;
create policy room_read on realtime.messages for select to authenticated
  using (realtime.topic() = 'room:main');
drop policy if exists room_presence_write on realtime.messages;
create policy room_presence_write on realtime.messages for insert to authenticated
  with check (realtime.topic() = 'room:main' and extension = 'presence');

-- 10. Table-level grants (newer Supabase does not auto-grant on new tables)
grant select on station, scheduled_shows, chat_messages to anon, authenticated;
-- The host console writes the schedule from the browser (RLS: admin with 2FA only).
grant insert, update, delete on scheduled_shows to authenticated;
-- Listeners POST from the browser (useChat.ts) on an anonymous sign-in, which carries the
-- `authenticated` role; `anon` only ever reads. Without this grant the chat_insert policy is
-- moot: on a fresh project chat is readable and nobody can send, host included. A policy and
-- a grant are two separate gates, and the missing grant is the silent one.
grant insert on chat_messages to authenticated;
grant select on chat_reactions to anon, authenticated;
grant insert, delete on chat_reactions to authenticated;
grant select on bans, kicks to authenticated;
grant select on admin_audit to authenticated;
grant all on station, scheduled_shows, bans, kicks, chat_messages, chat_reactions, admin_audit to service_role;
grant execute on function get_server_time() to anon, authenticated;
grant execute on function upcoming_shows(int) to anon, authenticated;
grant execute on function chat_allowed(text, boolean) to authenticated;
grant execute on function reaction_allowed(text) to authenticated;
grant execute on function chat_visible(timestamptz) to anon, authenticated;
grant execute on function is_admin_aal2() to authenticated;
-- SCHEDULE RUNNER: the host's phone and console read the row (RLS: admin with 2FA). No write
-- grant: the lease changes only through the functions. New functions are executable by PUBLIC
-- by default, so each one is revoked first and granted back only where it is meant to be.
grant select on runner_status to authenticated;
grant all on runner_status to service_role;
revoke all on function runner_caller_ok() from public, anon;
revoke all on function runner_claim(uuid, text) from public, anon;
revoke all on function runner_beat(uuid, text, uuid, text, text) from public, anon;
revoke all on function runner_release(uuid) from public, anon;
revoke all on function runner_watchdog() from public, anon, authenticated;
grant execute on function runner_caller_ok() to authenticated, service_role;
grant execute on function runner_claim(uuid, text) to authenticated, service_role;
grant execute on function runner_beat(uuid, text, uuid, text, text) to authenticated, service_role;
grant execute on function runner_release(uuid) to authenticated, service_role;
grant execute on function runner_watchdog() to service_role;

-- 11. TTL cleanup (pg_cron when available; admin console runs a fallback cleanup)
do $$ begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron unavailable: %', sqlerrm;
  end;
end $$;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and not exists (select 1 from cron.job where jobname = 'radio_ttl') then
    perform cron.schedule('radio_ttl', '17 * * * *', $job$
      delete from chat_messages where created_at < now() - interval '48 hours';
      delete from kicks where created_at < now() - interval '1 hour';
    $job$);
  end if;
end $$;

-- SCHEDULE RUNNER watchdog, every minute (spec 6.2). Nested so cron.job is only read when
-- pg_cron exists, and loud when it does not: without it a crashed console leaves a silent live room.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'runner_watchdog') then
      perform cron.schedule('runner_watchdog', '* * * * *', 'select public.runner_watchdog()');
    end if;
  else
    raise notice 'pg_cron is not enabled: the SCHEDULE RUNNER watchdog is NOT scheduled';
  end if;
end $$;
