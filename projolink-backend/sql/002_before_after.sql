-- =====================================================================
-- ProjoLink · "Before vs After" banner on the Statistics page
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run
-- Safe to run twice (if not exists).
-- =====================================================================
set search_path to projolink;

-- "Before" = the pre-ProjoLink baseline, measured by hand (stopwatch / teacher survey).
-- Edit these two values in Table Editor -> projolink -> system_settings (row id = 1).
alter table system_settings add column if not exists baseline_first_image_min numeric(5,1) not null default 14;
alter table system_settings add column if not exists baseline_first_try_pct  numeric(4,1) not null default 71;
alter table system_settings add column if not exists baseline_note text not null
  default 'Pre-gateway HDMI & Wi-Fi baseline';

-- "After" = measured by the gateways: seconds from the teacher connecting to the first image on screen.
-- Saved on the "Teacher session started" event. NULL = no image (projector did not answer).
alter table room_events add column if not exists image_ready_sec integer;
