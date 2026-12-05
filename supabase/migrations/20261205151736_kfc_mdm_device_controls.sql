alter table public.mdm_devices
  add column usb_files_blocked boolean not null default false,
  add column external_media_blocked boolean not null default false,
  add column bluetooth_sharing_blocked boolean not null default false,
  add column screen_capture_blocked boolean not null default false,
  add column unknown_apps_blocked boolean not null default false,
  add column uninstall_blocked boolean not null default false,
  add column hotspot_blocked boolean not null default false,
  add column vpn_locked boolean not null default false,
  add column new_users_blocked boolean not null default false,
  add column factory_reset_blocked boolean not null default false,
  add column volume_locked boolean not null default false,
  add column auto_update boolean not null default true,
  add column screen_timeout integer not null default 0 check (screen_timeout in (0, 30, 60, 120, 300, 600));
