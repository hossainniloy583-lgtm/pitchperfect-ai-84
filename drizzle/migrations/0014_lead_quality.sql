ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS company_key text,
  ADD COLUMN IF NOT EXISTS candidate_status text NOT NULL DEFAULT 'company_found',
  ADD COLUMN IF NOT EXISTS contact_source_url text,
  ADD COLUMN IF NOT EXISTS contact_confidence text,
  ADD COLUMN IF NOT EXISTS match_reason text,
  ADD COLUMN IF NOT EXISTS last_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS enrich_later boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS provenance jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE public.leads SET
  company_key = CASE
    WHEN coalesce(company_domain,'') <> '' THEN 'd:' || lower(regexp_replace(company_domain, '^(https?://)?(www\.)?', ''))
    ELSE 'n:' || lower(regexp_replace(coalesce(company_name,''), '[^a-zA-Z0-9]+', '', 'g')) || '|' || lower(regexp_replace(coalesce(city,''), '[^a-zA-Z0-9]+', '', 'g'))
  END,
  candidate_status = CASE
    WHEN revealed AND email IS NOT NULL AND email_status = 'verified' THEN 'contact_verified'
    WHEN revealed AND email IS NOT NULL THEN 'contact_public_unverified'
    WHEN revealed THEN 'contact_unavailable'
    WHEN coalesce(first_name,'') <> '' THEN 'decision_maker_found'
    ELSE 'company_found' END,
  last_checked_at = updated_at
WHERE company_key IS NULL;

ALTER TABLE public.leads ADD CONSTRAINT leads_candidate_status_chk CHECK (candidate_status IN ('company_found','decision_maker_found','contact_public_unverified','contact_verified','contact_unavailable','stale'));
ALTER TABLE public.leads ADD CONSTRAINT leads_contact_confidence_chk CHECK (contact_confidence IS NULL OR contact_confidence IN ('low','medium','high'));
CREATE INDEX IF NOT EXISTS leads_user_company_key_idx ON public.leads (user_id, company_key);