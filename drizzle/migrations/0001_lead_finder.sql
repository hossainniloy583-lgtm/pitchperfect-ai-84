ALTER TABLE public.usage_periods
  ADD COLUMN lead_reveals_used integer NOT NULL DEFAULT 0,
  ADD COLUMN lead_reveal_limit integer NOT NULL DEFAULT 10;

CREATE TABLE public.lead_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'New lead search',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_chats TO authenticated;
GRANT ALL ON public.lead_chats TO service_role;
ALTER TABLE public.lead_chats ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own lead chats" ON public.lead_chats FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.lead_chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES public.lead_chats(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL,
  filters jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.lead_chat_messages TO authenticated;
GRANT ALL ON public.lead_chat_messages TO service_role;
ALTER TABLE public.lead_chat_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own lead messages" ON public.lead_chat_messages FOR ALL TO authenticated
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX ON public.lead_chat_messages(chat_id, created_at);

CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chat_id uuid REFERENCES public.lead_chats(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.lead_chat_messages(id) ON DELETE SET NULL,
  apollo_person_id text NOT NULL,
  first_name text,
  last_name text,
  title text,
  company_name text,
  company_domain text,
  company_website text,
  industry text,
  employee_count integer,
  city text,
  country text,
  linkedin_url text,
  email text,
  email_status text,
  phone text,
  revealed boolean NOT NULL DEFAULT false,
  prospect_id uuid REFERENCES public.prospects(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, apollo_person_id)
);
GRANT SELECT, DELETE ON public.leads TO authenticated;
GRANT ALL ON public.leads TO service_role;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "read own leads" ON public.leads FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "delete own leads" ON public.leads FOR DELETE TO authenticated USING (auth.uid() = user_id);