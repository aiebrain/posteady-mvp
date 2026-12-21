create table if not exists app_document (
  id text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists app_secret (
  id text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

create table if not exists blob_store (
  storage_key text primary key,
  bytes bytea not null,
  updated_at timestamptz not null default now()
);
