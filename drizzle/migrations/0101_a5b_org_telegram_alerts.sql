CREATE TABLE public.org_telegram_links(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  external_chat_id text NOT NULL,
  username text,
  notifications jsonb NOT NULL DEFAULT '{"approval_waiting":true,"client_decision":true,"sla_at_risk":true,"sync_failed":true}'::jsonb,
  linked_by uuid NOT NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz,
  revoked_at timestamptz,
  CHECK(jsonb_typeof(notifications)='object')
);
REVOKE ALL ON public.org_telegram_links FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_telegram_links TO service_role;
ALTER TABLE public.org_telegram_links ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX org_telegram_one_active_org ON public.org_telegram_links(org_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX org_telegram_one_active_chat ON public.org_telegram_links(external_chat_id) WHERE revoked_at IS NULL;

CREATE TABLE public.org_telegram_link_codes(
  code_hash text PRIMARY KEY CHECK(code_hash ~ '^[a-f0-9]{64}$'),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  created_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
REVOKE ALL ON public.org_telegram_link_codes FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_telegram_link_codes TO service_role;
ALTER TABLE public.org_telegram_link_codes ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.org_telegram_notifications(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  link_id uuid NOT NULL REFERENCES public.org_telegram_links(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('approval_waiting','client_decision','sla_at_risk','sync_failed')),
  target_id text,
  dedupe_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  claim_until timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
  UNIQUE(link_id,dedupe_key)
);
REVOKE ALL ON public.org_telegram_notifications FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_telegram_notifications TO service_role;
ALTER TABLE public.org_telegram_notifications ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_telegram_notifications_due ON public.org_telegram_notifications(created_at) WHERE delivered_at IS NULL;

CREATE FUNCTION public.redeem_org_telegram_link(_hash text,_chat text,_username text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE o uuid; l uuid;
BEGIN
  SELECT org_id INTO o FROM public.org_telegram_link_codes WHERE code_hash=_hash AND consumed_at IS NULL AND expires_at>now() FOR UPDATE;
  IF o IS NULL THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(o::text,1));
  IF EXISTS(SELECT 1 FROM public.org_telegram_links WHERE revoked_at IS NULL AND (org_id=o OR external_chat_id=_chat)) THEN RETURN NULL; END IF;
  UPDATE public.org_telegram_link_codes SET consumed_at=now() WHERE code_hash=_hash;
  INSERT INTO public.org_telegram_links(org_id,external_chat_id,username,linked_by,last_seen_at)
  SELECT o,_chat,_username,created_by,now() FROM public.org_telegram_link_codes WHERE code_hash=_hash RETURNING id INTO l;
  RETURN l;
END $$;
REVOKE ALL ON FUNCTION public.redeem_org_telegram_link(text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_org_telegram_link(text,text,text) TO service_role;

CREATE FUNCTION public.queue_org_telegram_alert(_org uuid,_kind text,_target text,_dedupe text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
  INSERT INTO public.org_telegram_notifications(org_id,link_id,kind,target_id,dedupe_key)
  SELECT org_id,id,_kind,left(_target,100),left(_dedupe,180) FROM public.org_telegram_links
  WHERE org_id=_org AND revoked_at IS NULL AND coalesce((notifications->>_kind)::boolean,true)
  ON CONFLICT(link_id,dedupe_key) DO NOTHING
$$;
REVOKE ALL ON FUNCTION public.queue_org_telegram_alert(uuid,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_org_telegram_alert(uuid,text,text,text) TO service_role;

CREATE FUNCTION public.queue_org_telegram_request_alert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.status='pending' AND NEW.manager_required THEN
    PERFORM public.queue_org_telegram_alert(NEW.org_id,'approval_waiting',NEW.id::text,'approval:'||NEW.id::text);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.queue_org_telegram_request_alert() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_org_telegram_request_alert() TO service_role;
CREATE TRIGGER org_telegram_approval_waiting AFTER INSERT ON public.client_share_requests
FOR EACH ROW EXECUTE FUNCTION public.queue_org_telegram_request_alert();

CREATE FUNCTION public.queue_org_telegram_event_alert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
  IF NEW.event_type='approval.decided' THEN
    PERFORM public.queue_org_telegram_alert(NEW.org_id,'client_decision',NEW.target_id,'decision:'||NEW.id::text);
  ELSIF NEW.event_type='hubspot.sync.finished' AND coalesce((NEW.counts->>'errors')::integer,0)>0 THEN
    PERFORM public.queue_org_telegram_alert(NEW.org_id,'sync_failed',NEW.target_id,'sync:'||NEW.id::text);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.queue_org_telegram_event_alert() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.queue_org_telegram_event_alert() TO service_role;
CREATE TRIGGER org_telegram_event_alert AFTER INSERT ON public.org_webhook_events
FOR EACH ROW EXECUTE FUNCTION public.queue_org_telegram_event_alert();