ALTER TABLE public.orgs ADD COLUMN IF NOT EXISTS brand_color text;
ALTER TABLE public.orgs ADD COLUMN IF NOT EXISTS brand_logo_path text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orgs_brand_color_chk') THEN
    ALTER TABLE public.orgs ADD CONSTRAINT orgs_brand_color_chk CHECK (brand_color IS NULL OR brand_color ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orgs_brand_logo_chk') THEN
    ALTER TABLE public.orgs ADD CONSTRAINT orgs_brand_logo_chk CHECK (brand_logo_path IS NULL OR length(brand_logo_path) <= 300);
  END IF;
END $$;