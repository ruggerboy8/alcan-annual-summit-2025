ALTER TABLE public.email_campaigns ADD COLUMN last_test_hash text, ADD COLUMN last_test_at timestamptz, ADD COLUMN archived_at timestamptz;
CREATE OR REPLACE FUNCTION public.guard_campaign_content() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF (NEW.subject, NEW.html, NEW.preheader, NEW.text_fallback, NEW.recipient_filter, NEW.prompt, NEW.name) IS DISTINCT FROM (OLD.subject, OLD.html, OLD.preheader, OLD.text_fallback, OLD.recipient_filter, OLD.prompt, OLD.name) THEN
  IF OLD.status = 'sent' OR EXISTS (SELECT 1 FROM public.email_sends WHERE template_key = 'campaign:' || OLD.id::text AND send_type = 'broadcast') THEN
   RAISE EXCEPTION 'This email is locked because sending has already started. Duplicate it as a new draft to make changes.';
  END IF;
 END IF;
 IF (NEW.subject, NEW.html, NEW.preheader, NEW.text_fallback, NEW.recipient_filter) IS DISTINCT FROM (OLD.subject, OLD.html, OLD.preheader, OLD.text_fallback, OLD.recipient_filter) THEN
  NEW.last_test_hash := NULL;
  NEW.last_test_at := NULL;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_campaign_content BEFORE UPDATE ON public.email_campaigns FOR EACH ROW EXECUTE FUNCTION public.guard_campaign_content();
UPDATE public.email_campaigns SET archived_at = now() WHERE status = 'draft' AND created_at::date IN ('2026-08-11', '2026-12-02') AND (trim(html) = '' OR html ILIKE '%Start by writing your AI prompt%');