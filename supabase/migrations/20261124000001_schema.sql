
-- =====================================================================
-- TenderNinja — Phase 1 MVP schema
-- Fresh database setup
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------- Profiles ----------
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'msme'
    CHECK (role IN ('msme','consultant','admin')),
  full_name text,
  phone text,
  language text NOT NULL DEFAULT 'hi'
    CHECK (language IN ('hi','en')),
  onboarded boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- Plans ----------
CREATE TABLE public.plans (
  code text PRIMARY KEY,
  tier text NOT NULL
    CHECK (tier IN ('basic','pro','consultant','consultant_plus')),
  name_hi text NOT NULL,
  name_en text NOT NULL,
  price_inr integer NOT NULL,
  billing text NOT NULL
    CHECK (billing IN ('monthly','yearly')),
  client_limit integer NOT NULL DEFAULT 1,
  razorpay_plan_id text,
  features_hi text[] NOT NULL DEFAULT '{}',
  features_en text[] NOT NULL DEFAULT '{}',
  sort integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true
);

-- ---------- Subscriptions ----------
CREATE TABLE public.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_code text REFERENCES public.plans(code),
  tier text NOT NULL DEFAULT 'trial'
    CHECK (tier IN ('trial','basic','pro','consultant','consultant_plus')),
  status text NOT NULL DEFAULT 'trialing'
    CHECK (status IN ('trialing','created','active','past_due','cancelled','expired')),
  current_period_end timestamptz NOT NULL DEFAULT now() + interval '3 days',
  client_limit integer NOT NULL DEFAULT 1,
  razorpay_subscription_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX subscriptions_profile_created_idx
ON public.subscriptions (profile_id, created_at DESC);

-- ---------- Businesses ----------
CREATE TABLE public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_id uuid
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  name text NOT NULL,
  whatsapp text,
  keywords text[] NOT NULL DEFAULT '{}',
  exclude_words text[] NOT NULL DEFAULT '{}',
  sources text[] NOT NULL DEFAULT '{GEM,UP}',
  districts text[] NOT NULL DEFAULT '{}',
  max_value_lakh numeric,
  turnover_lakh numeric,
  experience_years numeric,
  is_mse boolean NOT NULL DEFAULT true,
  is_startup boolean NOT NULL DEFAULT false,
  whatsapp_alerts boolean NOT NULL DEFAULT true,
  notes text,
  active boolean NOT NULL DEFAULT true,
  last_matched_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX businesses_owner_id_idx ON public.businesses (owner_id);
CREATE INDEX businesses_user_id_idx ON public.businesses (user_id);

-- ---------- Tenders ----------
CREATE TABLE public.tenders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL
    CHECK (source IN ('GEM','UP','CPPP','MANUAL')),
  external_id text NOT NULL,
  title text NOT NULL,
  ministry text,
  department text,
  organisation text,
  location text,
  quantity text,
  start_date timestamptz,
  end_date timestamptz,
  prev_end_date timestamptz,
  corrigendum_at timestamptz,
  est_value numeric,
  emd numeric,
  turnover_req_lakh numeric,
  experience_req_years numeric,
  mse_exemption boolean,
  startup_exemption boolean,
  mse_preference boolean,
  doc_url text,
  link text,
  summary_hi text,
  summary_en text,
  documents text[],
  keywords_hit text[] NOT NULL DEFAULT '{}',
  enriched_at timestamptz,
  enrich_attempts integer NOT NULL DEFAULT 0,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);

CREATE INDEX tenders_end_date_idx ON public.tenders (end_date);
CREATE INDEX tenders_created_at_idx ON public.tenders (created_at DESC);

CREATE INDEX tenders_title_trgm
ON public.tenders USING gin (title gin_trgm_ops);

-- ---------- Matches ----------
CREATE TABLE public.matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL
    REFERENCES public.businesses(id) ON DELETE CASCADE,
  tender_id uuid NOT NULL
    REFERENCES public.tenders(id) ON DELETE CASCADE,
  verdict text NOT NULL
    CHECK (verdict IN ('eligible','maybe','not_eligible')),
  score integer NOT NULL DEFAULT 50,
  reason_hi text,
  reason_en text,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','interested','applied','skipped','won','lost')),
  feedback smallint NOT NULL DEFAULT 0
    CHECK (feedback IN (-1,0,1)),
  notified_at timestamptz,
  reminded_at timestamptz,
  corrigendum_notified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, tender_id)
);

CREATE INDEX matches_business_created_idx
ON public.matches (business_id, created_at DESC);

CREATE INDEX matches_status_idx ON public.matches (status);

-- ---------- Bid Seva ----------
CREATE TABLE public.bid_seva_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL
    REFERENCES public.businesses(id) ON DELETE CASCADE,
  tender_id uuid NOT NULL
    REFERENCES public.tenders(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','assigned','in_progress','submitted','closed','cancelled')),
  assigned_to text,
  fee_inr integer,
  customer_note text,
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- Notifications ----------
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid
    REFERENCES public.businesses(id) ON DELETE CASCADE,
  profile_id uuid
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL
    CHECK (type IN ('digest','reminder','corrigendum','broadcast','otp')),
  channel text NOT NULL
    CHECK (channel IN ('whatsapp','push')),
  status text NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent','failed')),
  payload jsonb,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notifications_created_at_idx
ON public.notifications (created_at DESC);

-- ---------- Push tokens ----------
CREATE TABLE public.push_tokens (
  token text PRIMARY KEY,
  profile_id uuid NOT NULL
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ---------- Run logs ----------
CREATE TABLE public.run_logs (
  id bigserial PRIMARY KEY,
  job text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  stats jsonb,
  errors text
);

CREATE INDEX run_logs_job_started_at_idx
ON public.run_logs (job, started_at DESC);

-- ---------- Job state ----------
CREATE TABLE public.job_state (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.job_state ENABLE ROW LEVEL SECURITY;

-- =====================================================================
-- Helper functions
-- =====================================================================

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_access_business(b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.businesses
    WHERE id = b
      AND (owner_id = auth.uid() OR user_id = auth.uid())
  );
$$;

-- Current subscription
CREATE OR REPLACE FUNCTION public.current_subscription(p uuid)
RETURNS public.subscriptions
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM public.subscriptions
  WHERE profile_id = p
    AND (p = auth.uid() OR auth.uid() IS NULL OR public.is_admin())
  ORDER BY
    (status IN ('trialing','active','past_due','cancelled')
      AND current_period_end > now()) DESC,
    (tier <> 'trial') DESC,
    current_period_end DESC,
    created_at DESC
  LIMIT 1;
$$;

-- Active access
CREATE OR REPLACE FUNCTION public.has_active_access(p uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.subscriptions s
    WHERE s.profile_id = p
      AND (p = auth.uid() OR auth.uid() IS NULL OR public.is_admin())
      AND s.status IN ('trialing','active','past_due','cancelled')
      AND s.current_period_end > now()
  );
$$;

-- Updated timestamp
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- =====================================================================
-- Table triggers
-- =====================================================================

CREATE TRIGGER t_tenders_upd
BEFORE UPDATE ON public.tenders
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER t_matches_upd
BEFORE UPDATE ON public.matches
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER t_bidseva_upd
BEFORE UPDATE ON public.bid_seva_requests
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TRIGGER t_subs_upd
BEFORE UPDATE ON public.subscriptions
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- =====================================================================
-- Auth: new user -> profile + 3-day trial
-- =====================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, phone)
  VALUES (NEW.id, NEW.phone)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.subscriptions (
    profile_id,
    tier,
    status,
    current_period_end,
    client_limit
  )
  VALUES (
    NEW.id,
    'trial',
    'trialing',
    now() + interval '3 days',
    1
  );

  RETURN NEW;
END;
$$;

-- Replace existing Auth trigger safely
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW
EXECUTE FUNCTION public.handle_new_user();

-- =====================================================================
-- Role change: consultant -> 10 trial clients
-- =====================================================================

CREATE OR REPLACE FUNCTION public.on_role_change()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'consultant'
     AND OLD.role IS DISTINCT FROM 'consultant' THEN

    UPDATE public.subscriptions
    SET client_limit = greatest(client_limit, 10)
    WHERE profile_id = NEW.id
      AND tier = 'trial';

  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER t_profile_role
AFTER UPDATE OF role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.on_role_change();

-- =====================================================================
-- Prevent self-admin role assignment
-- =====================================================================

CREATE OR REPLACE FUNCTION public.guard_profile_role()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role = 'admin'
     AND OLD.role IS DISTINCT FROM 'admin'
     AND NOT public.is_admin()
     AND current_setting('request.jwt.claim.role', true)
         IS DISTINCT FROM 'service_role'
     AND auth.uid() IS NOT NULL THEN

    RAISE EXCEPTION 'Admin role sirf admin de sakta hai';

  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER t_profile_guard
BEFORE UPDATE OF role ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.guard_profile_role();

-- =====================================================================
-- Client limit
-- =====================================================================

CREATE OR REPLACE FUNCTION public.enforce_client_limit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lim int;
  cnt int;
BEGIN
  SELECT coalesce(
    (
      SELECT max(client_limit)
      FROM public.subscriptions
      WHERE profile_id = NEW.owner_id
        AND status IN ('trialing','active','past_due','cancelled')
        AND current_period_end > now()
    ),
    1
  )
  INTO lim;

  SELECT count(*)
  INTO cnt
  FROM public.businesses
  WHERE owner_id = NEW.owner_id
    AND active;

  IF cnt >= lim
     AND NOT public.is_admin()
     AND auth.uid() IS NOT NULL THEN

    RAISE EXCEPTION
      'CLIENT_LIMIT: Aapke plan me % business/client tak allowed hain',
      lim;

  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER t_business_limit
BEFORE INSERT ON public.businesses
FOR EACH ROW EXECUTE FUNCTION public.enforce_client_limit();

-- =====================================================================
-- Active businesses for background jobs
-- =====================================================================

CREATE OR REPLACE FUNCTION public.active_businesses()
RETURNS SETOF public.businesses
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT b.*
  FROM public.businesses b
  WHERE b.active
    AND public.has_active_access(b.owner_id);
$$;

REVOKE EXECUTE
ON FUNCTION public.active_businesses()
FROM public, anon, authenticated;

GRANT EXECUTE
ON FUNCTION public.active_businesses()
TO service_role;

-- =====================================================================
-- My subscription
-- =====================================================================

CREATE OR REPLACE FUNCTION public.my_subscription()
RETURNS public.subscriptions
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT *
  FROM public.current_subscription(auth.uid());
$$;

-- =====================================================================
-- Row Level Security
-- =====================================================================

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tenders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bid_seva_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.run_logs ENABLE ROW LEVEL SECURITY;

-- Profiles
CREATE POLICY p_profiles_self_sel
ON public.profiles
FOR SELECT
USING (id = auth.uid() OR public.is_admin());

CREATE POLICY p_profiles_self_upd
ON public.profiles
FOR UPDATE
USING (id = auth.uid() OR public.is_admin());

-- Plans
CREATE POLICY p_plans_read
ON public.plans
FOR SELECT
USING (true);

CREATE POLICY p_plans_admin
ON public.plans
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Subscriptions
CREATE POLICY p_subs_read
ON public.subscriptions
FOR SELECT
USING (profile_id = auth.uid() OR public.is_admin());

CREATE POLICY p_subs_admin
ON public.subscriptions
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Businesses
CREATE POLICY p_biz_read
ON public.businesses
FOR SELECT
USING (
  owner_id = auth.uid()
  OR user_id = auth.uid()
  OR public.is_admin()
);

CREATE POLICY p_biz_insert
ON public.businesses
FOR INSERT
WITH CHECK (owner_id = auth.uid() OR public.is_admin());

CREATE POLICY p_biz_update
ON public.businesses
FOR UPDATE
USING (
  owner_id = auth.uid()
  OR user_id = auth.uid()
  OR public.is_admin()
);

CREATE POLICY p_biz_delete
ON public.businesses
FOR DELETE
USING (owner_id = auth.uid() OR public.is_admin());

-- Tenders
CREATE POLICY p_tenders_read
ON public.tenders
FOR SELECT
USING (auth.role() = 'authenticated');

CREATE POLICY p_tenders_admin
ON public.tenders
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- Matches
CREATE POLICY p_match_read
ON public.matches
FOR SELECT
USING (
  public.can_access_business(business_id)
  OR public.is_admin()
);

CREATE POLICY p_match_update
ON public.matches
FOR UPDATE
USING (
  public.can_access_business(business_id)
  OR public.is_admin()
);

-- Bid Seva
CREATE POLICY p_bs_read
ON public.bid_seva_requests
FOR SELECT
USING (
  public.can_access_business(business_id)
  OR public.is_admin()
);

CREATE POLICY p_bs_insert
ON public.bid_seva_requests
FOR INSERT
WITH CHECK (
  requested_by = auth.uid()
  AND public.can_access_business(business_id)
);

CREATE POLICY p_bs_admin
ON public.bid_seva_requests
FOR UPDATE
USING (public.is_admin());

-- Notifications and run logs
CREATE POLICY p_notif_admin
ON public.notifications
FOR SELECT
USING (public.is_admin());

CREATE POLICY p_runs_admin
ON public.run_logs
FOR SELECT
USING (public.is_admin());

-- Push tokens
CREATE POLICY p_push_own
ON public.push_tokens
FOR ALL
USING (profile_id = auth.uid())
WITH CHECK (profile_id = auth.uid());

-- =====================================================================
-- Column-level permissions
-- =====================================================================

REVOKE UPDATE ON public.matches FROM authenticated;

GRANT UPDATE (status, feedback)
ON public.matches TO authenticated;

REVOKE UPDATE ON public.profiles FROM authenticated;

GRANT UPDATE (role, full_name, language, onboarded)
ON public.profiles TO authenticated;

-- =====================================================================
-- End of TenderNinja Phase 1 schema
-- =====================================================================
