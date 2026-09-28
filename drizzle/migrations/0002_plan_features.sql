CREATE TYPE public.app_role AS ENUM ('admin', 'moderator', 'user');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role) $$;

CREATE TABLE public.client_workspaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  name text NOT NULL,
  color text NOT NULL DEFAULT '#102d65',
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_workspaces TO authenticated;
GRANT ALL ON public.client_workspaces TO service_role;
ALTER TABLE public.client_workspaces ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own workspaces" ON public.client_workspaces FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER client_workspaces_updated BEFORE UPDATE ON public.client_workspaces FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.agency_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE SET NULL,
  prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL,
  title text NOT NULL,
  status text NOT NULL DEFAULT 'todo',
  due_date date,
  assignee text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agency_tasks TO authenticated;
GRANT ALL ON public.agency_tasks TO service_role;
ALTER TABLE public.agency_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own tasks" ON public.agency_tasks FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER agency_tasks_updated BEFORE UPDATE ON public.agency_tasks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.prospects ADD COLUMN starred boolean NOT NULL DEFAULT false;
ALTER TABLE public.prospects ADD COLUMN workspace_id uuid REFERENCES public.client_workspaces(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN brand_color text;
ALTER TABLE public.profiles ADD COLUMN brand_logo_url text;
ALTER TABLE public.usage_periods ADD COLUMN outreach_used integer NOT NULL DEFAULT 0;