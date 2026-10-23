create table public.agent_playbooks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  name text not null,
  description text not null default '',
  steps jsonb not null default '[]',
  applies_to jsonb not null default '{}',
  source_mission_id uuid null,
  version int not null default 1,
  archived boolean not null default false,
  used_count int not null default 0,
  last_used_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
grant select on public.agent_playbooks to authenticated;
grant all on public.agent_playbooks to service_role;
alter table public.agent_playbooks enable row level security;
create policy "Owners read their playbooks" on public.agent_playbooks for select to authenticated using (auth.uid() = user_id);

create table public.playbook_versions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  playbook_id uuid not null references public.agent_playbooks(id) on delete cascade,
  version int not null,
  name text not null,
  description text not null,
  steps jsonb not null,
  applies_to jsonb not null,
  created_at timestamptz not null default now(),
  unique (playbook_id, version)
);
grant select on public.playbook_versions to authenticated;
grant all on public.playbook_versions to service_role;
alter table public.playbook_versions enable row level security;
create policy "Owners read their playbook versions" on public.playbook_versions for select to authenticated using (auth.uid() = user_id);

create table public.custom_agents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  slug text not null,
  base_agent text not null,
  name text not null,
  role text not null,
  job text not null default '',
  color text not null,
  avatar_path text null,
  tools jsonb not null default '[]',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (user_id, slug)
);
grant select on public.custom_agents to authenticated;
grant all on public.custom_agents to service_role;
alter table public.custom_agents enable row level security;
create policy "Owners read their custom agents" on public.custom_agents for select to authenticated using (auth.uid() = user_id);

create table public.agent_draft_edits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  agent_id text not null,
  artifact_id uuid null,
  before_body text not null,
  after_body text not null,
  created_at timestamptz not null default now()
);
grant select on public.agent_draft_edits to authenticated;
grant all on public.agent_draft_edits to service_role;
alter table public.agent_draft_edits enable row level security;
create policy "Owners read their draft edits" on public.agent_draft_edits for select to authenticated using (auth.uid() = user_id);

alter table public.agent_routines add column playbook_id uuid null;
alter table public.agent_missions add column playbook_id uuid null;
alter table public.agent_notes add column learned_from_kind text null;
alter table public.agent_notes add column learned_from_id uuid null;
alter table public.desk_settings add column learning_off jsonb not null default '[]';