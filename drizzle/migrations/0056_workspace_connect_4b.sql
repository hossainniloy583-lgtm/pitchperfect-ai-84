-- Phase 4b: connect pipeline, Verifier Court, link previews, daily briefs and old Agency workspaces to the shared workspace.
-- Pattern: explicit REVOKE ALL from PUBLIC/anon/authenticated, then narrow grants; client writes only through connect_command.

-- 1. Opt-in update sharing (one channel per user, off by default)
CREATE TABLE public.update_shares (
  user_id uuid PRIMARY KEY,
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.channels(id) ON DELETE CASCADE,
  events text[] NOT NULL DEFAULT '{}' CHECK (events <@ ARRAY['stage_changed','deal_won','deal_lost','reply_received','court_verdict']::text[]),
  include_deal_value boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.update_shares FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.update_shares TO authenticated;
GRANT ALL ON public.update_shares TO service_role;
ALTER TABLE public.update_shares ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own update sharing" ON public.update_shares FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE public.update_share_log (
  user_id uuid NOT NULL,
  dedupe_key text NOT NULL,
  message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dedupe_key)
);
CREATE INDEX update_share_log_day ON public.update_share_log(user_id, created_at);
REVOKE ALL ON public.update_share_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.update_share_log TO service_role;
ALTER TABLE public.update_share_log ENABLE ROW LEVEL SECURITY;

-- 2. Message additions: system cards and server-written link previews (plain text JSON)
ALTER TABLE public.messages
  ADD COLUMN card jsonb,
  ADD COLUMN link_previews jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN previews_removed boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD CONSTRAINT messages_card_author CHECK (card IS NULL OR author_kind IN ('system','agent'));

CREATE TABLE public.org_settings (
  org_id uuid PRIMARY KEY REFERENCES public.orgs(id) ON DELETE CASCADE,
  link_previews boolean NOT NULL DEFAULT true,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.org_settings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.org_settings TO authenticated;
GRANT ALL ON public.org_settings TO service_role;
ALTER TABLE public.org_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read org settings" ON public.org_settings FOR SELECT TO authenticated USING (public.workspace_role(org_id) IS NOT NULL);

CREATE TABLE public.link_preview_cache (
  url_hash text PRIMARY KEY,
  url text NOT NULL,
  ok boolean NOT NULL,
  title text,
  description text,
  site_name text,
  image_url text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.link_preview_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.link_preview_cache TO service_role;
ALTER TABLE public.link_preview_cache ENABLE ROW LEVEL SECURITY;

-- 3. Daily brief in a Rover DM
ALTER TABLE public.notification_settings ADD COLUMN daily_brief boolean NOT NULL DEFAULT true;
CREATE TABLE public.workspace_brief_log (
  user_id uuid NOT NULL,
  brief_date date NOT NULL,
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  message_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, brief_date)
);
REVOKE ALL ON public.workspace_brief_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.workspace_brief_log TO service_role;
ALTER TABLE public.workspace_brief_log ENABLE ROW LEVEL SECURITY;

-- 4. Old Agency client workspaces moved into client spaces
ALTER TABLE public.client_workspaces
  ADD COLUMN moved_org_id uuid,
  ADD COLUMN moved_space_id uuid,
  ADD COLUMN moved_at timestamptz;
ALTER TABLE public.tasks ADD COLUMN legacy_agency_task_id uuid;
CREATE UNIQUE INDEX tasks_legacy_agency_task ON public.tasks(legacy_agency_task_id) WHERE legacy_agency_task_id IS NOT NULL;

-- Chat guard: Rover DMs are read-only for people (reactions still go through message_reactions);
-- edited text drops its previews so they are re-fetched for the new links.
CREATE OR REPLACE FUNCTION public.chat_message_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$ DECLARE p public.messages; c public.channels; BEGIN SELECT * INTO c FROM public.channels WHERE id=NEW.channel_id; IF c.archived_at IS NOT NULL THEN RAISE EXCEPTION 'Archived channels are read-only'; END IF; IF TG_OP='INSERT' AND NEW.author_kind='user' AND c.dm_key LIKE 'rover:%' THEN RAISE EXCEPTION 'Rover DMs are read-only'; END IF; NEW.body:=trim(regexp_replace(regexp_replace(NEW.body,'<[^>]*>','','g'),'[\x01-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]','','g')); IF TG_OP='UPDATE' AND NEW.body IS DISTINCT FROM OLD.body THEN NEW.link_previews:='[]'::jsonb; END IF; IF NEW.parent_id IS NOT NULL THEN SELECT * INTO p FROM public.messages WHERE id=NEW.parent_id; IF p.id IS NULL OR p.channel_id<>NEW.channel_id OR p.parent_id IS NOT NULL OR p.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Invalid thread parent'; END IF; END IF; IF EXISTS(SELECT 1 FROM unnest(NEW.mentions) u WHERE NOT EXISTS(SELECT 1 FROM public.channel_members cm WHERE cm.channel_id=NEW.channel_id AND cm.user_id=u)) THEN RAISE EXCEPTION 'Mentions must be channel members'; END IF; RETURN NEW; END $function$;

-- A share channel: public/private (never a DM), not archived, the user is a non-guest member of the org
-- and of the channel, and no guest is in the channel.
CREATE OR REPLACE FUNCTION public.share_channel_allowed(_user uuid, _channel uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT EXISTS (
  SELECT 1 FROM public.channels c
  JOIN public.members m ON m.org_id = c.org_id AND m.user_id = _user AND m.role <> 'guest'
  WHERE c.id = _channel AND c.kind IN ('public','private') AND c.archived_at IS NULL
    AND EXISTS (SELECT 1 FROM public.channel_members cm WHERE cm.channel_id = c.id AND cm.user_id = _user)
    AND NOT EXISTS (SELECT 1 FROM public.channel_members cm JOIN public.members g ON g.org_id = c.org_id AND g.user_id = cm.user_id WHERE cm.channel_id = c.id AND g.role = 'guest')
 )
$function$;

-- Posts one compact card. Only names, the event, the stage, a Court verdict and (when ticked) the deal value.
CREATE OR REPLACE FUNCTION public.share_post(_user uuid, _event text, _prospect uuid, _key text, _extra jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE s public.update_shares; n integer; p record; label text; card jsonb; body text; mid uuid; dv numeric; cur text; k text := left(_key, 300);
BEGIN
 SELECT * INTO s FROM public.update_shares WHERE user_id = _user AND enabled;
 IF s.user_id IS NULL OR NOT (_event = ANY(s.events)) THEN RETURN NULL; END IF;
 IF NOT public.share_channel_allowed(_user, s.channel_id) THEN RETURN NULL; END IF;
 SELECT count(*) INTO n FROM public.update_share_log WHERE user_id = _user AND message_id IS NOT NULL AND created_at >= date_trunc('day', now());
 IF n >= 30 THEN RETURN NULL; END IF;
 INSERT INTO public.update_share_log(user_id, dedupe_key) VALUES (_user, k) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT business_name, status INTO p FROM public.prospects WHERE id = _prospect AND user_id = _user;
 label := coalesce(left(p.business_name, 120), 'A prospect');
 card := jsonb_build_object('type','pipeline_update','event',_event,'owner_id',_user,'prospect_id',CASE WHEN p.business_name IS NOT NULL THEN _prospect END,'company',label,'stage',p.status);
 IF _event IN ('deal_won','deal_lost') AND s.include_deal_value THEN
  SELECT value, currency INTO dv, cur FROM public.deals WHERE prospect_id = _prospect AND user_id = _user ORDER BY updated_at DESC LIMIT 1;
  IF dv IS NOT NULL THEN card := card || jsonb_build_object('deal_value', dv, 'currency', left(coalesce(cur,'USD'),3)); END IF;
 END IF;
 IF _event = 'court_verdict' THEN card := card || jsonb_build_object('verdict', left(_extra->>'verdict',40), 'draft_kind', left(_extra->>'kind',40)); END IF;
 body := CASE _event
  WHEN 'stage_changed' THEN label || ' moved to ' || coalesce(p.status, 'a new stage')
  WHEN 'deal_won' THEN 'Deal won: ' || label
  WHEN 'deal_lost' THEN 'Deal lost: ' || label
  WHEN 'reply_received' THEN 'Reply received: ' || label
  ELSE 'Verifier Court verdict for ' || label || ': ' || replace(coalesce(_extra->>'verdict','checked'), '_', ' ') END;
 INSERT INTO public.messages(org_id, channel_id, author_id, author_kind, agent_id, body, card)
  VALUES (s.org_id, s.channel_id, NULL, 'system', 'pipeline_updates', body, card) RETURNING id INTO mid;
 UPDATE public.update_share_log SET message_id = mid WHERE user_id = _user AND dedupe_key = k;
 RETURN mid;
END $function$;

-- Event triggers. Any failure is swallowed so the pipeline action itself always succeeds.
CREATE OR REPLACE FUNCTION public.share_prospect_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE ev text; k text;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.update_shares WHERE user_id = NEW.user_id AND enabled) THEN RETURN NULL; END IF;
 IF (NEW.status = 'Won' AND OLD.status IS DISTINCT FROM 'Won') OR (NEW.outcome = 'won' AND OLD.outcome IS DISTINCT FROM 'won') THEN ev := 'deal_won';
 ELSIF (NEW.status = 'Lost' AND OLD.status IS DISTINCT FROM 'Lost') OR (NEW.outcome = 'lost' AND OLD.outcome IS DISTINCT FROM 'lost') THEN ev := 'deal_lost';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN ev := 'stage_changed';
 ELSE RETURN NULL; END IF;
 k := ev || ':' || NEW.id || ':' || CASE WHEN ev = 'stage_changed' THEN coalesce(NEW.status,'') || ':' || coalesce(NEW.stage_changed_at, NEW.updated_at)::text ELSE coalesce(NEW.stage_changed_at::text, '') END;
 BEGIN PERFORM public.share_post(NEW.user_id, ev, NEW.id, k, '{}'::jsonb); EXCEPTION WHEN OTHERS THEN NULL; END;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.share_reply_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF NEW.kind NOT IN ('reply','replied') OR NOT EXISTS (SELECT 1 FROM public.update_shares WHERE user_id = NEW.user_id AND enabled) THEN RETURN NULL; END IF;
 BEGIN PERFORM public.share_post(NEW.user_id, 'reply_received', NEW.prospect_id, 'reply:' || NEW.id, '{}'::jsonb); EXCEPTION WHEN OTHERS THEN NULL; END;
 RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.share_court_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
 IF NEW.verdict IS NULL OR (TG_OP = 'UPDATE' AND NEW.verdict IS NOT DISTINCT FROM OLD.verdict AND NEW.version IS NOT DISTINCT FROM OLD.version) THEN RETURN NULL; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.update_shares WHERE user_id = NEW.user_id AND enabled) THEN RETURN NULL; END IF;
 BEGIN PERFORM public.share_post(NEW.user_id, 'court_verdict', NEW.prospect_id, 'court:' || NEW.id || ':' || NEW.version || ':' || NEW.verdict, jsonb_build_object('verdict', NEW.verdict, 'kind', NEW.kind)); EXCEPTION WHEN OTHERS THEN NULL; END;
 RETURN NULL;
END $function$;

CREATE TRIGGER share_prospect_event AFTER UPDATE OF status, outcome ON public.prospects FOR EACH ROW EXECUTE FUNCTION public.share_prospect_event();
CREATE TRIGGER share_reply_event AFTER INSERT ON public.prospect_activities FOR EACH ROW EXECUTE FUNCTION public.share_reply_event();
CREATE TRIGGER share_court_event AFTER INSERT OR UPDATE OF verdict, version ON public.verifications FOR EACH ROW EXECUTE FUNCTION public.share_court_event();

-- Caller-own settings and the author-only "remove preview" action.
CREATE OR REPLACE FUNCTION public.connect_command(_action text, _data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE u uuid := auth.uid(); c public.channels; ev text[]; m public.messages; rate jsonb; o uuid;
BEGIN
 IF u IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;
 SELECT public.consume_rate_limit(u::text, 'connect_write', 30, 60) INTO rate;
 IF NOT coalesce((rate->>'allowed')::boolean, false) THEN RAISE EXCEPTION 'Too many changes, try again in a minute'; END IF;
 IF _action = 'share_set' THEN
  SELECT * INTO c FROM public.channels WHERE id = nullif(_data->>'channelId','')::uuid;
  IF c.id IS NULL OR NOT public.share_channel_allowed(u, c.id) THEN RAISE EXCEPTION 'Choose a channel you can post in that has no guests'; END IF;
  SELECT coalesce(array_agg(DISTINCT value), '{}') INTO ev FROM jsonb_array_elements_text(coalesce(_data->'events', '[]'::jsonb));
  IF NOT ev <@ ARRAY['stage_changed','deal_won','deal_lost','reply_received','court_verdict']::text[] THEN RAISE EXCEPTION 'Unknown update type'; END IF;
  INSERT INTO public.update_shares(user_id, org_id, channel_id, events, include_deal_value, enabled, updated_at)
   VALUES (u, c.org_id, c.id, ev, coalesce((_data->>'includeDealValue')::boolean, false), true, now())
   ON CONFLICT (user_id) DO UPDATE SET org_id = EXCLUDED.org_id, channel_id = EXCLUDED.channel_id, events = EXCLUDED.events, include_deal_value = EXCLUDED.include_deal_value, enabled = true, updated_at = now();
 ELSIF _action = 'share_off' THEN
  UPDATE public.update_shares SET enabled = false, updated_at = now() WHERE user_id = u;
 ELSIF _action = 'org_settings' THEN
  o := nullif(_data->>'orgId','')::uuid;
  IF coalesce(public.workspace_role(o), '') NOT IN ('owner','admin') THEN RAISE EXCEPTION 'Only owners and admins can change this'; END IF;
  INSERT INTO public.org_settings(org_id, link_previews, updated_by, updated_at) VALUES (o, coalesce((_data->>'linkPreviews')::boolean, true), u, now())
   ON CONFLICT (org_id) DO UPDATE SET link_previews = EXCLUDED.link_previews, updated_by = u, updated_at = now();
 ELSIF _action = 'remove_preview' THEN
  SELECT * INTO m FROM public.messages WHERE id = nullif(_data->>'messageId','')::uuid;
  IF m.id IS NULL OR m.author_kind <> 'user' OR m.author_id IS DISTINCT FROM u OR m.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'Only the author can remove a preview'; END IF;
  UPDATE public.messages SET link_previews = '[]'::jsonb, previews_removed = true WHERE id = m.id;
 ELSIF _action = 'brief' THEN
  INSERT INTO public.notification_settings(user_id, daily_brief, updated_at) VALUES (u, coalesce((_data->>'enabled')::boolean, true), now())
   ON CONFLICT (user_id) DO UPDATE SET daily_brief = EXCLUDED.daily_brief, updated_at = now();
 ELSE RAISE EXCEPTION 'Unknown action'; END IF;
 RETURN jsonb_build_object('ok', true);
END $function$;

REVOKE ALL ON FUNCTION public.share_channel_allowed(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_post(uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_prospect_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_reply_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.share_court_event() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.connect_command(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.share_channel_allowed(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.share_post(uuid, text, uuid, text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.connect_command(text, jsonb) TO authenticated, service_role;