CREATE TABLE public.org_api_keys(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK(char_length(name) BETWEEN 1 AND 80),
  key_hash text NOT NULL UNIQUE CHECK(key_hash ~ '^[a-f0-9]{64}$'),
  scopes text[] NOT NULL CHECK(scopes <@ ARRAY['clients','prospects','deals','reports']::text[]),
  expires_at timestamptz,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.org_api_keys FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_api_keys TO service_role;
ALTER TABLE public.org_api_keys ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_api_keys_org_idx ON public.org_api_keys(org_id,created_at DESC);

CREATE TABLE public.org_api_key_usage(
  key_id uuid NOT NULL REFERENCES public.org_api_keys(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0 CHECK(request_count BETWEEN 0 AND 60),
  PRIMARY KEY(key_id,window_start)
);
REVOKE ALL ON public.org_api_key_usage FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_api_key_usage TO service_role;
ALTER TABLE public.org_api_key_usage ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.org_webhook_endpoints(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  url text NOT NULL CHECK(url ~ '^https://' AND position('?' in url)=0 AND position('#' in url)=0),
  secret_ciphertext text NOT NULL CHECK(secret_ciphertext LIKE 'v1.%'),
  events text[] NOT NULL CHECK(events <@ ARRAY['client.created','approval.decided','report.shared','meeting.booked','hubspot.sync.finished']::text[]),
  consecutive_failures integer NOT NULL DEFAULT 0 CHECK(consecutive_failures BETWEEN 0 AND 5),
  disabled_at timestamptz,
  disabled_reason text CHECK(disabled_reason IS NULL OR char_length(disabled_reason)<=80),
  created_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.org_webhook_endpoints FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_webhook_endpoints TO service_role;
ALTER TABLE public.org_webhook_endpoints ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_webhook_endpoints_org_idx ON public.org_webhook_endpoints(org_id,created_at DESC);

CREATE TABLE public.org_webhook_events(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  space_id uuid REFERENCES public.spaces(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK(event_type IN ('client.created','approval.decided','report.shared','meeting.booked','hubspot.sync.finished')),
  target_id text,
  counts jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(counts)='object' AND octet_length(counts::text)<=1024),
  created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON public.org_webhook_events FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_webhook_events TO service_role;
ALTER TABLE public.org_webhook_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_webhook_events_org_idx ON public.org_webhook_events(org_id,created_at DESC);

CREATE TABLE public.org_webhook_dispatches(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.org_webhook_events(id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES public.org_webhook_endpoints(id) ON DELETE CASCADE,
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 4),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_expires_at timestamptz,
  delivered_at timestamptz,
  failed_at timestamptz,
  last_status_code integer CHECK(last_status_code IS NULL OR last_status_code BETWEEN 100 AND 599),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(event_id,endpoint_id)
);
REVOKE ALL ON public.org_webhook_dispatches FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_webhook_dispatches TO service_role;
ALTER TABLE public.org_webhook_dispatches ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_webhook_due_idx ON public.org_webhook_dispatches(next_attempt_at) WHERE delivered_at IS NULL AND failed_at IS NULL;

CREATE TABLE public.org_webhook_delivery_logs(
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES public.orgs(id) ON DELETE CASCADE,
  dispatch_id uuid NOT NULL REFERENCES public.org_webhook_dispatches(id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES public.org_webhook_endpoints(id) ON DELETE CASCADE,
  event_id uuid NOT NULL REFERENCES public.org_webhook_events(id) ON DELETE CASCADE,
  attempt integer NOT NULL CHECK(attempt BETWEEN 1 AND 4),
  status_code integer CHECK(status_code IS NULL OR status_code BETWEEN 100 AND 599),
  error_code text CHECK(error_code IS NULL OR char_length(error_code)<=80),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(dispatch_id,attempt)
);
REVOKE ALL ON public.org_webhook_delivery_logs FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.org_webhook_delivery_logs TO service_role;
ALTER TABLE public.org_webhook_delivery_logs ENABLE ROW LEVEL SECURITY;
CREATE INDEX org_webhook_logs_org_idx ON public.org_webhook_delivery_logs(org_id,created_at DESC);

CREATE FUNCTION public.org_api_key_authenticate(_hash text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  k public.org_api_keys%rowtype;
  u public.org_api_key_usage%rowtype;
BEGIN
  SELECT * INTO k FROM public.org_api_keys WHERE key_hash=_hash FOR UPDATE;
  IF NOT FOUND OR k.revoked_at IS NOT NULL OR (k.expires_at IS NOT NULL AND k.expires_at<=now()) THEN
    RETURN jsonb_build_object('error','invalid');
  END IF;
  INSERT INTO public.org_api_key_usage(key_id,window_start,request_count)
  VALUES(k.id,date_trunc('minute',now()),1)
  ON CONFLICT(key_id,window_start) DO UPDATE SET request_count=public.org_api_key_usage.request_count+1
  WHERE public.org_api_key_usage.request_count<60
  RETURNING * INTO u;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','rate_limited'); END IF;
  UPDATE public.org_api_keys SET last_used_at=now() WHERE id=k.id;
  RETURN jsonb_build_object('id',k.id,'orgId',k.org_id,'spaceId',k.space_id,'scopes',k.scopes,'remaining',60-u.request_count);
END $$;
REVOKE ALL ON FUNCTION public.org_api_key_authenticate(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.org_api_key_authenticate(text) TO service_role;