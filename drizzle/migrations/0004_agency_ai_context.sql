ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS ai_context jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.user_services ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.user_services ADD COLUMN IF NOT EXISTS ideal_customer text;
ALTER TABLE public.user_services ADD COLUMN IF NOT EXISTS problems_solved text;
ALTER TABLE public.user_services ADD COLUMN IF NOT EXISTS typical_pricing text;
ALTER TABLE public.user_services ADD COLUMN IF NOT EXISTS proof text;