create table public.mdm_devices (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(label) between 1 and 60),
  created_by bigint references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  code_hash text unique check (code_hash ~ '^[0-9a-f]{64}$'),
  token_hash text unique check (token_hash ~ '^[0-9a-f]{64}$'),
  model text check (char_length(model) between 1 and 100),
  sdk integer check (sdk between 34 and 100),
  owner boolean not null default false,
  disable_camera boolean not null default false,
  camera_applied boolean not null default false,
  paired_at timestamptz,
  last_seen timestamptz,
  revoked_at timestamptz,
  check ((paired_at is null) = (token_hash is null)),
  check (token_hash is null or code_hash is null)
);

create index mdm_devices_active_created_idx on public.mdm_devices (created_at desc)
  where revoked_at is null;
create index mdm_devices_created_by_idx on public.mdm_devices (created_by);

alter table public.mdm_devices enable row level security;
revoke all on table public.mdm_devices from public, anon, authenticated;
grant select, insert, update on table public.mdm_devices to service_role;
