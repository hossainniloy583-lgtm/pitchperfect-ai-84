DROP POLICY IF EXISTS "Anyone can submit an enquiry" ON public.contact_messages;
CREATE POLICY "Anyone can submit a valid enquiry" ON public.contact_messages
FOR INSERT TO anon, authenticated
WITH CHECK (
  char_length(btrim(name)) BETWEEN 1 AND 120
  AND char_length(email) BETWEEN 3 AND 254
  AND email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  AND (company IS NULL OR char_length(company) <= 160)
  AND topic IN ('general','sales','support','partnership','billing','privacy','other')
  AND char_length(btrim(message)) BETWEEN 10 AND 5000
);