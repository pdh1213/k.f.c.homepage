alter table public.mdm_devices
  add column wifi_locked boolean not null default false,
  add column bluetooth_blocked boolean not null default false,
  add column files_restricted boolean not null default false,
  add column kiosk_enabled boolean not null default false,
  add column agent_version integer check (agent_version between 2 and 1000),
  add column telemetry jsonb check (jsonb_typeof(telemetry) = 'object'),
  add column lock_request uuid,
  add column lock_requested_at timestamptz,
  add column lock_applied_at timestamptz,
  add constraint mdm_lock_request_has_date check ((lock_request is null) = (lock_requested_at is null));
