-- Rover Agency A1a: every core Rover record is EITHER personal (user_id; org_id/space_id null; unchanged behaviour)
-- OR belongs to one client account (org_id + space_id; user_id = creator). Additive and idempotent.

-- 1. Client accounts are spaces: branding, house account, archive
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS is_house boolean NOT NULL DEFAULT false;
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS brand_color text;
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS brand_logo_path text;
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS target_meetings_per_month integer;
ALTER TABLE public.spaces ADD COLUMN IF NOT EXISTS archived_at timestamptz;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spaces_house_kind_chk') THEN
    ALTER TABLE public.spaces ADD CONSTRAINT spaces_house_kind_chk CHECK (NOT is_house OR kind = 'team');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spaces_brand_color_chk') THEN
    ALTER TABLE public.spaces ADD CONSTRAINT spaces_brand_color_chk CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spaces_brand_logo_chk') THEN
    ALTER TABLE public.spaces ADD CONSTRAINT spaces_brand_logo_chk CHECK (brand_logo_path IS NULL OR length(brand_logo_path) <= 300);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'spaces_target_meetings_chk') THEN
    ALTER TABLE public.spaces ADD CONSTRAINT spaces_target_meetings_chk CHECK (target_meetings_per_month IS NULL OR target_meetings_per_month BETWEEN 0 AND 10000);
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS spaces_one_house_per_org ON public.spaces (org_id) WHERE is_house;

-- 2. Staff read helpers: owners/admins see every client, managers/members only their client spaces, guests nothing.
CREATE OR REPLACE FUNCTION public.rover_scope_readable(_org uuid, _space uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _org IS NOT NULL AND _space IS NOT NULL
    AND coalesce(public.workspace_role(_org) IN ('owner','admin','manager','member'), false)
    AND public.workspace_access(_org, _space)
$$;
REVOKE ALL ON FUNCTION public.rover_scope_readable(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_scope_readable(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.rover_scope_role(_org uuid, _space uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN public.rover_scope_readable(_org, _space)
    AND EXISTS (SELECT 1 FROM public.spaces s WHERE s.id = _space AND s.org_id = _org AND s.archived_at IS NULL)
    THEN public.workspace_role(_org) END
$$;
REVOKE ALL ON FUNCTION public.rover_scope_role(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_scope_role(uuid, uuid) TO authenticated, service_role;

-- 3. Child rows must share their parent's scope; scope only changes inside the move RPCs.
CREATE OR REPLACE FUNCTION public.rover_scope_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j jsonb := to_jsonb(NEW); _o uuid := (j->>'org_id')::uuid; _s uuid := (j->>'space_id')::uuid; po uuid; ps uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND ((to_jsonb(OLD)->>'org_id') IS DISTINCT FROM (j->>'org_id') OR (to_jsonb(OLD)->>'space_id') IS DISTINCT FROM (j->>'space_id'))
     AND coalesce(current_setting('rover.scope_move', true), '') <> 'on' THEN
    RAISE EXCEPTION 'Record scope can only change through the move tool' USING ERRCODE = '42501';
  END IF;
  IF TG_ARGV[0] IN ('prospect','prospect_mission') AND (j->>'prospect_id') IS NOT NULL THEN
    SELECT org_id, space_id INTO po, ps FROM public.prospects WHERE id = (j->>'prospect_id')::uuid;
    IF FOUND AND (po IS DISTINCT FROM _o OR ps IS DISTINCT FROM _s) THEN
      RAISE EXCEPTION 'Record scope must match its prospect' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_ARGV[0] IN ('mission','prospect_mission') AND (j->>'mission_id') IS NOT NULL THEN
    SELECT org_id, space_id INTO po, ps FROM public.agent_missions WHERE id = (j->>'mission_id')::uuid;
    IF FOUND AND (po IS DISTINCT FROM _o OR ps IS DISTINCT FROM _s) THEN
      RAISE EXCEPTION 'Record scope must match its mission' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF TG_ARGV[0] = 'chat' AND (j->>'chat_id') IS NOT NULL THEN
    SELECT org_id, space_id INTO po, ps FROM public.lead_chats WHERE id = (j->>'chat_id')::uuid;
    IF FOUND AND (po IS DISTINCT FROM _o OR ps IS DISTINCT FROM _s) THEN
      RAISE EXCEPTION 'Record scope must match its lead chat' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.rover_scope_guard() FROM PUBLIC, anon, authenticated;

-- Owner columns, FKs (RESTRICT), the one-owner CHECK, scope index, guard trigger and client read policy on every core table.
DO $$
DECLARE t text; k text;
  parents jsonb := '{"analyses":"prospect","outreach_messages":"prospect","prospect_notes":"prospect","prospect_activities":"prospect","deals":"prospect","contacts":"prospect","signals":"prospect","signal_monitors":"prospect","desk_alerts":"prospect","agent_missions":"prospect","verifications":"prospect_mission","agent_tasks":"mission","agent_messages":"mission","agent_artifacts":"mission","leads":"chat","lead_search_jobs":"chat"}';
  cols jsonb := '{"prospect":", prospect_id","mission":", mission_id","prospect_mission":", prospect_id, mission_id","chat":", chat_id","none":""}';
BEGIN
  FOREACH t IN ARRAY ARRAY['prospects','analyses','outreach_messages','prospect_notes','prospect_activities','deals','contacts','leads','lead_search_jobs','lead_chats','offers','proof_items','signals','signal_monitors','desk_alerts','verifications','agent_missions','agent_tasks','agent_messages','agent_artifacts','import_runs'] LOOP
    k := coalesce(parents->>t, 'none');
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN IF NOT EXISTS org_id uuid, ADD COLUMN IF NOT EXISTS space_id uuid', t);
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_org_fk') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (org_id) REFERENCES public.orgs(id) ON DELETE RESTRICT', t, t || '_org_fk');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_space_fk') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (org_id, space_id) REFERENCES public.spaces(org_id, id) ON DELETE RESTRICT', t, t || '_space_fk');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = t || '_scope_chk') THEN
      EXECUTE format('ALTER TABLE public.%I ADD CONSTRAINT %I CHECK ((org_id IS NULL AND space_id IS NULL) OR (org_id IS NOT NULL AND space_id IS NOT NULL AND user_id IS NOT NULL))', t, t || '_scope_chk');
    END IF;
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (org_id, space_id) WHERE org_id IS NOT NULL', t || '_scope_idx', t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.%I', t || '_rover_scope', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF org_id, space_id%s ON public.%I FOR EACH ROW EXECUTE FUNCTION public.rover_scope_guard(%L)', t || '_rover_scope', cols->>k, t, k);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_client_read', t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (org_id IS NOT NULL AND public.rover_scope_readable(org_id, space_id))', t || '_client_read', t);
  END LOOP;
END $$;

-- 4. Personal policies stay owner-only and now explicitly exclude client rows.
ALTER POLICY "read own artifacts" ON public.agent_artifacts USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "read own agent messages" ON public.agent_messages USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "read own missions" ON public.agent_missions USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "read own agent tasks" ON public.agent_tasks USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own analyses" ON public.analyses USING (auth.uid() = user_id AND org_id IS NULL) WITH CHECK (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read contacts" ON public.contacts USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read deals" ON public.deals USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read desk alerts" ON public.desk_alerts USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read import runs" ON public.import_runs USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own lead chats" ON public.lead_chats USING (auth.uid() = user_id AND org_id IS NULL) WITH CHECK (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read own lead search jobs" ON public.lead_search_jobs USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "delete own leads" ON public.leads USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "read own leads" ON public.leads USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read own offers" ON public.offers USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own outreach" ON public.outreach_messages USING (auth.uid() = user_id AND org_id IS NULL) WITH CHECK (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read proof" ON public.proof_items USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own notes" ON public.prospect_notes USING (auth.uid() = user_id AND org_id IS NULL) WITH CHECK (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own prospects" ON public.prospects USING (auth.uid() = user_id AND org_id IS NULL) WITH CHECK (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read monitors" ON public.signal_monitors USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read signals" ON public.signals USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "Owners read verifications" ON public.verifications USING (auth.uid() = user_id AND org_id IS NULL);
ALTER POLICY "own prospect activities" ON public.prospect_activities
  USING (auth.uid() = user_id AND org_id IS NULL AND EXISTS (SELECT 1 FROM public.prospects p WHERE p.id = prospect_activities.prospect_id AND p.user_id = auth.uid() AND p.org_id IS NULL))
  WITH CHECK (auth.uid() = user_id AND org_id IS NULL AND EXISTS (SELECT 1 FROM public.prospects p WHERE p.id = prospect_activities.prospect_id AND p.user_id = auth.uid() AND p.org_id IS NULL));

-- 5. Personal automations (routine events, update cards, Telegram notices) never fire for client rows in A1.
DROP TRIGGER IF EXISTS rover_stage_event ON public.prospects;
CREATE TRIGGER rover_stage_event AFTER UPDATE ON public.prospects FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.emit_rover_event();
DROP TRIGGER IF EXISTS share_prospect_event ON public.prospects;
CREATE TRIGGER share_prospect_event AFTER UPDATE OF status, outcome ON public.prospects FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.share_prospect_event();
DROP TRIGGER IF EXISTS rover_analysis_event ON public.analyses;
CREATE TRIGGER rover_analysis_event AFTER INSERT ON public.analyses FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.emit_rover_event();
DROP TRIGGER IF EXISTS rover_reply_event ON public.prospect_activities;
CREATE TRIGGER rover_reply_event AFTER INSERT ON public.prospect_activities FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.emit_rover_event();
DROP TRIGGER IF EXISTS share_reply_event ON public.prospect_activities;
CREATE TRIGGER share_reply_event AFTER INSERT ON public.prospect_activities FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.share_reply_event();
DROP TRIGGER IF EXISTS rover_blocked_event ON public.agent_missions;
CREATE TRIGGER rover_blocked_event AFTER UPDATE ON public.agent_missions FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.emit_rover_event();
DROP TRIGGER IF EXISTS telegram_mission ON public.agent_missions;
CREATE TRIGGER telegram_mission AFTER UPDATE ON public.agent_missions FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.queue_channel_notice();
DROP TRIGGER IF EXISTS telegram_artifact ON public.agent_artifacts;
CREATE TRIGGER telegram_artifact AFTER INSERT OR UPDATE ON public.agent_artifacts FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.queue_channel_notice();
DROP TRIGGER IF EXISTS rover_signal_event ON public.signals;
CREATE TRIGGER rover_signal_event AFTER INSERT ON public.signals FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.emit_rover_event();
DROP TRIGGER IF EXISTS share_court_event ON public.verifications;
CREATE TRIGGER share_court_event AFTER INSERT OR UPDATE OF verdict, version ON public.verifications FOR EACH ROW WHEN (NEW.org_id IS NULL) EXECUTE FUNCTION public.share_court_event();

-- 6. Explicit copies of personal offers/proof into a client (idempotent per source row and client)
ALTER TABLE public.offers ADD COLUMN IF NOT EXISTS copied_from uuid;
ALTER TABLE public.proof_items ADD COLUMN IF NOT EXISTS copied_from uuid;
CREATE UNIQUE INDEX IF NOT EXISTS offers_client_copy_uq ON public.offers (space_id, copied_from) WHERE copied_from IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS proof_items_client_copy_uq ON public.proof_items (space_id, copied_from) WHERE copied_from IS NOT NULL;

-- 7. The agency's own internal account ("Our agency"), created on first use; calling staff get access to it.
CREATE OR REPLACE FUNCTION public.rover_house_space(_org uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; sid uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  SELECT role INTO r FROM public.members WHERE org_id = _org AND user_id = uid;
  IF r IS NULL OR r NOT IN ('owner','admin','manager','member') THEN RAISE EXCEPTION 'Workspace staff only' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_org::text, 91));
  SELECT id INTO sid FROM public.spaces WHERE org_id = _org AND is_house;
  IF sid IS NULL THEN
    INSERT INTO public.spaces (org_id, name, kind, is_house) VALUES (_org, 'Our agency', 'team', true) RETURNING id INTO sid;
    INSERT INTO public.space_activity (org_id, space_id, actor_id, detail) VALUES (_org, sid, uid, 'Agency account created');
  END IF;
  IF r NOT IN ('owner','admin') THEN
    INSERT INTO public.space_members (org_id, space_id, user_id) VALUES (_org, sid, uid) ON CONFLICT DO NOTHING;
  END IF;
  RETURN sid;
END $$;
REVOKE ALL ON FUNCTION public.rover_house_space(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_house_space(uuid) TO authenticated, service_role;

-- 8. Move tool. One transaction per call, up to 500 prospects, children follow, idempotent, body-free activity.
CREATE OR REPLACE FUNCTION public.rover_move_set_scope(_ids uuid[], _org uuid, _space uuid, _owner uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mids uuid[];
BEGIN
  PERFORM set_config('rover.scope_move', 'on', true);
  SELECT coalesce(array_agg(id), '{}') INTO mids FROM public.agent_missions WHERE prospect_id = ANY(_ids);
  IF _owner IS NOT NULL THEN
    -- per-user rows that would collide once they all belong to the creator
    DELETE FROM public.desk_alerts WHERE prospect_id = ANY(_ids) AND user_id <> _owner;
    DELETE FROM public.signal_monitors sm WHERE sm.prospect_id = ANY(_ids) AND sm.user_id <> _owner
      AND EXISTS (SELECT 1 FROM public.signal_monitors o WHERE o.user_id = _owner AND o.prospect_id = sm.prospect_id);
    DELETE FROM public.signals sg WHERE sg.prospect_id = ANY(_ids) AND sg.user_id <> _owner
      AND EXISTS (SELECT 1 FROM public.signals o WHERE o.user_id = _owner AND o.dedupe_key = sg.dedupe_key);
  END IF;
  UPDATE public.prospects SET org_id = _org, space_id = _space WHERE id = ANY(_ids);
  UPDATE public.agent_missions SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE id = ANY(mids);
  UPDATE public.agent_tasks SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE mission_id = ANY(mids);
  UPDATE public.agent_messages SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE mission_id = ANY(mids);
  UPDATE public.agent_artifacts SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE mission_id = ANY(mids);
  UPDATE public.verifications SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids) OR mission_id = ANY(mids);
  UPDATE public.analyses SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.outreach_messages SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.prospect_notes SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.prospect_activities SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.deals SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.contacts SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.signals SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.signal_monitors SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  UPDATE public.desk_alerts SET org_id = _org, space_id = _space, user_id = coalesce(_owner, user_id) WHERE prospect_id = ANY(_ids);
  PERFORM set_config('rover.scope_move', 'off', true);
END $$;
REVOKE ALL ON FUNCTION public.rover_move_set_scope(uuid[], uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- Caller moves their OWN personal prospects into a client account where they are owner/admin/manager.
CREATE OR REPLACE FUNCTION public.rover_move_to_client(_ids uuid[], _org uuid, _space uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r text; ids uuid[]; already int; total int := coalesce(cardinality(_ids), 0);
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF total = 0 OR total > 500 THEN RAISE EXCEPTION 'Move between 1 and 500 prospects at a time' USING ERRCODE = '22023'; END IF;
  SELECT role INTO r FROM public.members WHERE org_id = _org AND user_id = uid;
  IF r IS NULL OR r NOT IN ('owner','admin','manager') OR NOT public.workspace_access(_org, _space) THEN
    RAISE EXCEPTION 'You need to be a manager, admin or owner on that client' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.spaces WHERE id = _space AND org_id = _org AND archived_at IS NULL AND (kind = 'client' OR is_house)) THEN
    RAISE EXCEPTION 'Choose an active client account' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(uid::text, 92));
  SELECT coalesce(array_agg(id), '{}') INTO ids FROM public.prospects WHERE id = ANY(_ids) AND user_id = uid AND org_id IS NULL;
  SELECT count(*) INTO already FROM public.prospects WHERE id = ANY(_ids) AND user_id = uid AND org_id = _org AND space_id = _space;
  IF EXISTS (SELECT 1 FROM public.agent_missions WHERE prospect_id = ANY(ids) AND status IN ('running','planning')) THEN
    RAISE EXCEPTION 'Stop the running Rover Team mission on these prospects first' USING ERRCODE = '55000';
  END IF;
  IF cardinality(ids) > 0 THEN
    PERFORM public.rover_move_set_scope(ids, _org, _space, NULL);
    INSERT INTO public.prospect_activities (user_id, prospect_id, kind, detail, org_id, space_id)
      SELECT uid, id, 'scope_moved', 'Moved from personal to a client account', _org, _space FROM unnest(ids) AS id;
    INSERT INTO public.space_activity (org_id, space_id, actor_id, detail) VALUES (_org, _space, uid, format('%s prospects moved in', cardinality(ids)));
  END IF;
  RETURN jsonb_build_object('moved', cardinality(ids), 'already', already, 'skipped', total - cardinality(ids) - already);
END $$;
REVOKE ALL ON FUNCTION public.rover_move_to_client(uuid[], uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_move_to_client(uuid[], uuid, uuid) TO authenticated, service_role;

-- Owners/admins of the org return client prospects to their ORIGINAL creator's personal scope (children become the creator's).
CREATE OR REPLACE FUNCTION public.rover_move_to_personal(_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); p record; moved int := 0; already int; total int := coalesce(cardinality(_ids), 0); allowed uuid[];
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE = '42501'; END IF;
  IF total = 0 OR total > 500 THEN RAISE EXCEPTION 'Move between 1 and 500 prospects at a time' USING ERRCODE = '22023'; END IF;
  SELECT count(*) INTO already FROM public.prospects WHERE id = ANY(_ids) AND org_id IS NULL AND user_id = uid;
  SELECT coalesce(array_agg(pr.id), '{}') INTO allowed FROM public.prospects pr JOIN public.members m ON m.org_id = pr.org_id AND m.user_id = uid
    WHERE pr.id = ANY(_ids) AND pr.org_id IS NOT NULL AND m.role IN ('owner','admin');
  IF cardinality(allowed) < total - already THEN
    RAISE EXCEPTION 'Only owners and admins of that workspace can move prospects back' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.agent_missions WHERE prospect_id = ANY(allowed) AND status IN ('running','planning')) THEN
    RAISE EXCEPTION 'Stop the running Rover Team mission on these prospects first' USING ERRCODE = '55000';
  END IF;
  FOR p IN SELECT id, user_id, org_id, space_id FROM public.prospects WHERE id = ANY(allowed) FOR UPDATE LOOP
    INSERT INTO public.space_activity (org_id, space_id, actor_id, detail) VALUES (p.org_id, p.space_id, uid, 'A prospect moved back to its creator');
    PERFORM public.rover_move_set_scope(ARRAY[p.id], NULL, NULL, p.user_id);
    INSERT INTO public.prospect_activities (user_id, prospect_id, kind, detail) VALUES (p.user_id, p.id, 'scope_moved', 'Moved from a client account back to personal');
    moved := moved + 1;
  END LOOP;
  RETURN jsonb_build_object('moved', moved, 'already', already, 'skipped', 0);
END $$;
REVOKE ALL ON FUNCTION public.rover_move_to_personal(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rover_move_to_personal(uuid[]) TO authenticated, service_role;
