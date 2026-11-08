-- Serialize card posting per user so concurrent events cannot exceed the 30-per-day cap.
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
 PERFORM pg_advisory_xact_lock(hashtextextended('update_share:' || _user::text, 0));
 SELECT count(*) INTO n FROM public.update_share_log WHERE user_id = _user AND created_at >= date_trunc('day', now());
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

REVOKE ALL ON FUNCTION public.share_post(uuid, text, uuid, text, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.share_post(uuid, text, uuid, text, jsonb) TO service_role;