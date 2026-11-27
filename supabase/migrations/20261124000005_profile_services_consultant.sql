-- =====================================================================
-- TenderNinja — Regional languages, detailed company profile, documents,
-- services (requests go to admin), consultant tools + client daily report
-- =====================================================================

-- ---------- 1. Regional languages ----------
alter table public.profiles drop constraint if exists profiles_language_check;
alter table public.profiles add constraint profiles_language_check
  check (language in ('hi','en','bn','mr','gu','pa','ta','te','kn','ml','or'));

-- ---------- 2. Consultant firm details (profile) ----------
alter table public.profiles
  add column if not exists firm_name text,
  add column if not exists firm_email text,
  add column if not exists firm_phone text,
  add column if not exists firm_city text,
  add column if not exists firm_gstin text;
grant update (firm_name, firm_email, firm_phone, firm_city, firm_gstin) on public.profiles to authenticated;

-- ---------- 3. Detailed company profile ----------
alter table public.businesses
  add column if not exists legal_name text,
  add column if not exists firm_type text check (firm_type in ('proprietorship','partnership','llp','pvt_ltd','public_ltd','opc','trust_society','other')),
  add column if not exists gstin text check (gstin is null or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  add column if not exists pan text check (pan is null or pan ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
  add column if not exists udyam text check (udyam is null or udyam ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'),
  add column if not exists cin text,
  add column if not exists gem_seller_id text,
  add column if not exists dpiit_number text,
  add column if not exists msme_category text check (msme_category in ('micro','small','medium')),
  add column if not exists owner_category text check (owner_category in ('general','sc','st','women','sc_women','st_women')),
  add column if not exists established_year integer check (established_year is null or established_year between 1900 and 2100),
  add column if not exists employees integer check (employees is null or employees >= 0),
  add column if not exists contact_person text,
  add column if not exists designation text,
  add column if not exists email text,
  add column if not exists phone_alt text,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists district text,
  add column if not exists state text,
  add column if not exists pincode text check (pincode is null or pincode ~ '^[1-9][0-9]{5}$'),
  add column if not exists turnover_y1 numeric,   -- pichla FY (lakh)
  add column if not exists turnover_y2 numeric,
  add column if not exists turnover_y3 numeric,
  add column if not exists net_worth_lakh numeric,
  add column if not exists business_types text[] not null default '{}',   -- manufacturer, oem, reseller, trader, service, contractor
  add column if not exists products text,
  add column if not exists certifications text[] not null default '{}',   -- iso9001, iso14001, bis, nsic, zed, ...
  add column if not exists past_orders jsonb not null default '[]'::jsonb, -- [{buyer, item, value_lakh, year}]
  add column if not exists bank_name text,
  add column if not exists ifsc text check (ifsc is null or ifsc ~ '^[A-Z]{4}0[A-Z0-9]{6}$'),
  add column if not exists preferred_states text[] not null default '{}',
  -- consultant: client ko roz report
  add column if not exists client_alerts boolean not null default false,
  add column if not exists report_token uuid not null default gen_random_uuid(),
  add column if not exists updated_at timestamptz not null default now();
create unique index if not exists businesses_report_token on public.businesses (report_token);

-- 3 saal ka turnover diya ho to matching wala turnover_lakh = average; udyam/msme_category → is_mse
create or replace function public.business_derive() returns trigger
language plpgsql as $$
declare vals numeric[];
begin
  vals := array_remove(array[new.turnover_y1, new.turnover_y2, new.turnover_y3], null);
  if cardinality(vals) > 0 then
    new.turnover_lakh := round((select avg(v) from unnest(vals) v), 2);
  end if;
  if new.msme_category is not null or new.udyam is not null then new.is_mse := true; end if;
  if new.dpiit_number is not null and new.dpiit_number <> '' then new.is_startup := true; end if;
  if new.gstin is not null and new.pan is null then new.pan := substr(new.gstin, 3, 10); end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_business_derive on public.businesses;
create trigger t_business_derive before insert or update on public.businesses
for each row execute function public.business_derive();

-- Profile kitna bhara hai (0-100) — app aur consultant dashboard dono me
create or replace function public.profile_completeness(b public.businesses) returns integer
language sql immutable as $$
  select (100 * (
    (b.name is not null)::int + (b.gstin is not null)::int + (b.pan is not null)::int + (b.udyam is not null)::int +
    (b.firm_type is not null)::int + (b.established_year is not null)::int + (b.contact_person is not null)::int +
    (b.email is not null)::int + (b.address is not null)::int + (b.state is not null)::int + (b.pincode is not null)::int +
    (b.turnover_y1 is not null)::int + (b.experience_years is not null)::int + (cardinality(b.keywords) > 0)::int +
    (cardinality(b.business_types) > 0)::int + (b.products is not null)::int + (b.whatsapp is not null)::int +
    (b.max_value_lakh is not null)::int + (b.msme_category is not null)::int + (b.owner_category is not null)::int
  ) / 20)::int;
$$;

-- ---------- 4. Document vault (number + expiry + optional file) ----------
create table if not exists public.business_documents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  doc_type text not null,            -- gst, pan, udyam, iso, bis, nsic, itr, ca_cert, oem_auth, dsc, trade_license, epf, esic, other
  doc_number text,
  valid_till date,
  file_path text,                    -- storage bucket "documents": <business_id>/<file>
  reminded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, doc_type)
);
alter table public.business_documents enable row level security;
create policy p_docs_all on public.business_documents for all
  using (public.can_access_business(business_id) or public.is_admin())
  with check (public.can_access_business(business_id) or public.is_admin());
create trigger t_docs_upd before update on public.business_documents for each row execute function public.touch_updated_at();

-- ---------- 5. Services catalogue + requests (admin panel me aati hain) ----------
create table if not exists public.services (
  code text primary key,
  name_hi text not null,
  name_en text not null,
  desc_hi text,
  desc_en text,
  price_min integer,
  price_max integer,
  unit_hi text,
  unit_en text,
  icon text not null default 'briefcase-outline',
  needs_tender boolean not null default false,
  active boolean not null default true,
  sort integer not null default 0
);
alter table public.services enable row level security;
create policy p_services_read on public.services for select using (active or public.is_admin());
create policy p_services_admin on public.services for all using (public.is_admin()) with check (public.is_admin());

insert into public.services (code, name_hi, name_en, desc_hi, desc_en, price_min, price_max, unit_hi, unit_en, icon, needs_tender, sort) values
 ('bid_filing', 'बिड सेवा: टेंडर हम भरेंगे', 'Bid Seva: we file your bid', 'डॉक्युमेंट जांच, तकनीकी और फाइनेंशियल बिड पोर्टल पर अपलोड', 'Document check, technical and financial bid uploaded on the portal', 1599, 2999, 'प्रति टेंडर', 'per tender', 'hand-left-outline', true, 1),
 ('gem_registration', 'GeM सेलर रजिस्ट्रेशन', 'GeM seller registration', 'GeM पर नया अकाउंट, प्रोफ़ाइल और बैंक वेरिफ़िकेशन', 'New GeM account, profile and bank verification', 999, 1999, 'एक बार', 'one time', 'person-add-outline', false, 2),
 ('gem_catalog', 'GeM प्रोडक्ट कैटलॉग लिस्टिंग', 'GeM product catalogue listing', 'प्रोडक्ट/सर्विस GeM पर लिस्ट और अप्रूव कराना', 'List and get products/services approved on GeM', 499, 999, 'प्रति प्रोडक्ट', 'per product', 'pricetags-outline', false, 3),
 ('vendor_assessment', 'GeM वेंडर असेसमेंट (OEM)', 'GeM vendor assessment (OEM)', 'OEM के लिए QCI वेंडर असेसमेंट की तैयारी और फ़ाइलिंग', 'Prepare and file the QCI vendor assessment for OEMs', 2999, 5999, 'एक बार', 'one time', 'shield-checkmark-outline', false, 4),
 ('portal_registration', 'राज्य / CPPP पोर्टल रजिस्ट्रेशन', 'State / CPPP portal registration', 'UP e-Tender, CPPP और दूसरे पोर्टल पर रजिस्ट्रेशन', 'Registration on UP e-Tender, CPPP and other portals', 999, 1999, 'प्रति पोर्टल', 'per portal', 'globe-outline', false, 5),
 ('dsc', 'डिजिटल सिग्नेचर (DSC Class 3)', 'Digital signature (DSC Class 3)', 'टेंडर के लिए Class 3 DSC, 2 साल वैलिडिटी', 'Class 3 DSC for tenders, 2-year validity', 1499, 2499, 'एक बार', 'one time', 'key-outline', false, 6),
 ('udyam_gst', 'Udyam / GST रजिस्ट्रेशन', 'Udyam / GST registration', 'MSME Udyam सर्टिफ़िकेट और GST रजिस्ट्रेशन', 'MSME Udyam certificate and GST registration', 499, 1999, 'एक बार', 'one time', 'document-text-outline', false, 7),
 ('iso_cert', 'ISO / BIS सर्टिफ़िकेशन सहायता', 'ISO / BIS certification help', 'ISO 9001, 14001, BIS आदि के लिए कंसल्टिंग', 'Consulting for ISO 9001, 14001, BIS and more', 4999, 14999, 'प्रति सर्टिफ़िकेट', 'per certificate', 'ribbon-outline', false, 8),
 ('emd_bg', 'EMD / बैंक गारंटी सहायता', 'EMD / bank guarantee help', 'EMD छूट, बैंक गारंटी फ़ॉर्मेट और बैंक से बात', 'EMD exemption, bank guarantee format and bank coordination', 999, 2499, 'प्रति टेंडर', 'per tender', 'cash-outline', true, 9),
 ('price_analysis', 'L1 प्राइस एनालिसिस', 'L1 price analysis', 'पुराने रिज़ल्ट देखकर सही रेट सुझाव', 'Suggested rate based on past results', 999, 1999, 'प्रति टेंडर', 'per tender', 'stats-chart-outline', true, 10),
 ('expert_call', 'टेंडर एक्सपर्ट से कॉल', 'Call with a tender expert', '30 मिनट कॉल: शर्तें, डॉक्युमेंट, रणनीति', '30-minute call: conditions, documents, strategy', 499, 999, 'प्रति कॉल', 'per call', 'call-outline', false, 11)
on conflict (code) do nothing;

create table if not exists public.service_requests (
  id uuid primary key default gen_random_uuid(),
  service_code text not null references public.services(code),
  business_id uuid not null references public.businesses(id) on delete cascade,
  tender_id uuid references public.tenders(id) on delete set null,
  requested_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'new' check (status in ('new','contacted','in_progress','done','cancelled')),
  quoted_inr integer,
  assigned_to text,
  customer_note text,
  admin_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists service_requests_status on public.service_requests (status, created_at desc);
create unique index if not exists service_requests_open_once
  on public.service_requests (service_code, business_id, coalesce(tender_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('new','contacted','in_progress');
alter table public.service_requests enable row level security;
create policy p_sr_read on public.service_requests for select using (public.can_access_business(business_id) or public.is_admin());
create policy p_sr_insert on public.service_requests for insert
  with check (requested_by = auth.uid() and public.can_access_business(business_id) and status = 'new'
              and quoted_inr is null and admin_note is null and assigned_to is null);
create policy p_sr_admin on public.service_requests for update using (public.is_admin());
create trigger t_sr_upd before update on public.service_requests for each row execute function public.touch_updated_at();

-- Purani Bid Seva requests naye table me
insert into public.service_requests (service_code, business_id, tender_id, requested_by, status, quoted_inr, assigned_to, customer_note, admin_note, created_at)
select 'bid_filing', business_id, tender_id, requested_by,
       case status when 'assigned' then 'contacted' when 'submitted' then 'done' when 'closed' then 'done' else status end,
       fee_inr, assigned_to, customer_note, admin_note, created_at
from public.bid_seva_requests
on conflict do nothing;

-- ---------- 6. Tender par apna note (consultant/MSME) ----------
alter table public.matches add column if not exists note text;
grant update (status, feedback, note) on public.matches to authenticated;

-- ---------- 7. Consultant dashboard ----------
create or replace function public.consultant_overview()
returns table (business_id uuid, name text, city text, whatsapp text, client_alerts boolean, new_today bigint, open_total bigint,
               closing_3d bigint, interested bigint, applied bigint, won bigint, docs_expiring bigint, completeness integer)
language sql stable security definer set search_path = public as $$
  select b.id, b.name, coalesce(b.city, b.district), b.whatsapp, b.client_alerts,
    count(*) filter (where m.created_at > now() - interval '24 hours' and m.status <> 'skipped'),
    count(*) filter (where m.status = 'new' and (t.end_date is null or t.end_date > now())),
    count(*) filter (where m.status in ('new','interested','applied') and t.end_date between now() and now() + interval '3 days'),
    count(*) filter (where m.status = 'interested'),
    count(*) filter (where m.status = 'applied'),
    count(*) filter (where m.status = 'won'),
    (select count(*) from public.business_documents d where d.business_id = b.id and d.valid_till <= current_date + 30),
    public.profile_completeness(b)
  from public.businesses b
  left join public.matches m on m.business_id = b.id and m.verdict in ('eligible','maybe')
  left join public.tenders t on t.id = m.tender_id
  where b.owner_id = auth.uid()
  group by b.id
  order by b.created_at;
$$;
revoke execute on function public.consultant_overview() from public, anon;
grant execute on function public.consultant_overview() to authenticated;

-- Client report link naya banao (purana link band)
create or replace function public.rotate_report_token(p_business uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare tok uuid := gen_random_uuid();
begin
  update public.businesses set report_token = tok where id = p_business and owner_id = auth.uid();
  if not found then raise exception 'NOT_ALLOWED'; end if;
  return tok;
end $$;
revoke execute on function public.rotate_report_token(uuid) from public, anon;
grant execute on function public.rotate_report_token(uuid) to authenticated;

-- ---------- 8. Client ka report page (bina login, sirf token se) ----------
create or replace function public.client_report(p_token uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare b public.businesses; pr public.profiles; f jsonb; items jsonb;
begin
  select * into b from public.businesses where report_token = p_token and active;
  if b.id is null then return null; end if;
  select * into pr from public.profiles where id = b.owner_id;
  f := public.features_of(b.owner_id);
  if not coalesce((f->>'active')::boolean, false) then
    return jsonb_build_object('business', b.name, 'firm', coalesce(pr.firm_name, pr.full_name), 'firm_phone', pr.firm_phone, 'active', false, 'items', '[]'::jsonb);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'title', t.title, 'buyer', coalesce(t.department, t.organisation, t.ministry), 'source', t.source,
      'external_id', t.external_id, 'end_date', t.end_date, 'est_value', t.est_value, 'emd', t.emd,
      'verdict', m.verdict, 'status', m.status, 'link', t.link,
      'score', case when (f->>'score')::boolean then m.score end,
      'reason_hi', m.reason_hi, 'reason_en', m.reason_en,
      'summary_hi', case when (f->>'summary')::boolean then t.summary_hi end,
      'summary_en', case when (f->>'summary')::boolean then t.summary_en end,
      'is_new', m.created_at > now() - interval '24 hours')
    order by m.created_at desc, m.score desc), '[]'::jsonb) into items
  from (select * from public.matches where business_id = b.id and verdict in ('eligible','maybe') and status <> 'skipped'
        order by created_at desc limit 60) m
  join public.tenders t on t.id = m.tender_id
  where t.end_date is null or t.end_date > now();
  return jsonb_build_object('business', b.name, 'city', coalesce(b.city, b.district), 'firm', coalesce(pr.firm_name, pr.full_name),
    'firm_phone', coalesce(pr.firm_phone, pr.phone), 'language', pr.language, 'active', true, 'generated_at', now(), 'items', items);
end $$;
revoke execute on function public.client_report(uuid) from public;
grant execute on function public.client_report(uuid) to anon, authenticated;

-- ---------- 9. Admin: services stats ----------
create or replace function public.admin_service_stats()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_admin() then jsonb_build_object(
    'new', (select count(*) from public.service_requests where status = 'new'),
    'open', (select count(*) from public.service_requests where status in ('new','contacted','in_progress')),
    'done_30d', (select count(*) from public.service_requests where status = 'done' and updated_at > now() - interval '30 days'),
    'revenue_30d', (select coalesce(sum(quoted_inr), 0) from public.service_requests where status = 'done' and updated_at > now() - interval '30 days')
  ) end;
$$;

-- ---------- 10. Regional bhasha translations ka cache (sirf server) ----------
create table if not exists public.text_cache (
  key text primary key,
  lang text not null,
  value jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.text_cache enable row level security;

-- ---------- 11. Naye notification types ----------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('digest','reminder','corrigendum','broadcast','otp','billing','client_report','consultant_digest','doc_expiry','service'));

-- Document renew hua (nayi tareekh) → reminder dobara chalu
create or replace function public.docs_reset_reminder() returns trigger language plpgsql as $$
begin
  if new.valid_till is distinct from old.valid_till then new.reminded_at := null; end if;
  return new;
end $$;
drop trigger if exists t_docs_reset on public.business_documents;
create trigger t_docs_reset before update on public.business_documents for each row execute function public.docs_reset_reminder();

-- ---------- 12. Feed / detail me apna note bhi ----------
create or replace function public._match_json(m public.matches, t public.tenders, f jsonb) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', m.id, 'business_id', m.business_id, 'verdict', m.verdict,
    'score', case when (f->>'score')::boolean then m.score else null end,
    'reason_hi', m.reason_hi, 'reason_en', m.reason_en, 'status', m.status, 'feedback', m.feedback, 'note', m.note,
    'created_at', m.created_at,
    'tenders', jsonb_build_object(
      'id', t.id, 'source', t.source, 'external_id', t.external_id, 'title', t.title, 'ministry', t.ministry,
      'department', t.department, 'organisation', t.organisation, 'location', t.location, 'quantity', t.quantity,
      'end_date', t.end_date, 'prev_end_date', t.prev_end_date, 'corrigendum_at', t.corrigendum_at,
      'est_value', t.est_value, 'emd', t.emd, 'turnover_req_lakh', t.turnover_req_lakh,
      'experience_req_years', t.experience_req_years, 'mse_exemption', t.mse_exemption,
      'startup_exemption', t.startup_exemption, 'mse_preference', t.mse_preference, 'link', t.link,
      'summary_hi', case when (f->>'summary')::boolean then t.summary_hi else null end,
      'summary_en', case when (f->>'summary')::boolean then t.summary_en else null end,
      'documents', case when (f->>'summary')::boolean then to_jsonb(t.documents) else null end));
$$;
