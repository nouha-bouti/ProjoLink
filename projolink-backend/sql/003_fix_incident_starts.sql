-- =====================================================================
-- ProjoLink · one-off repair of incidents re-opened after "Mark fixed"
-- Before the fix, a fault that came back got the OLD start time again
-- (same "Started", huge "Detected after"). This moves each such start
-- to the moment the previous incident of the same room + fault closed.
-- Run once in Supabase SQL Editor. Safe to run twice.
-- =====================================================================
set search_path to projolink;

with prev as (
  select id,
         max(resolved_at) over (
           partition by room_id, fault_type
           order by detected_at, id
           rows between unbounded preceding and 1 preceding
         ) as prev_resolved
  from incidents
)
update incidents i
set started_at = least(prev.prev_resolved, i.detected_at)
from prev
where prev.id = i.id
  and prev.prev_resolved is not null
  and i.started_at < prev.prev_resolved;
