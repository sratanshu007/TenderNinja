-- WhatsApp zero dependency + In-app Notification Centre + Consultant-client in-app updates
-- (Existing Storage policies, can_access_business(), MSG91 OTP, aur Razorpay unchanged)

-- 1. Purani whatsapp channel entries ko push par migrate karo aur sirf sms/push allow karo
update public.notifications set channel = 'push' where channel = 'whatsapp';

alter table public.notifications
  drop constraint if exists notifications_channel_check;

alter table public.notifications
  add constraint notifications_channel_check
  check (channel in ('sms', 'push'));

-- 2. App ke andar Notification Centre + Consultant-client updates ke liye user select policy
drop policy if exists p_notif_admin on public.notifications;
drop policy if exists p_notif_read on public.notifications;
create policy p_notif_read on public.notifications for select
  using (profile_id = auth.uid() or public.can_access_business(business_id) or public.is_admin());

grant select on public.notifications to authenticated;

-- 3. support_whatsapp setting hatao (ab in-app support_requests + bot active hai)
delete from public.app_settings where key = 'support_whatsapp';

-- 4. Plans feature text se WhatsApp reference hatao
update public.plans set
  features_hi = array['रोज़ मैच किए गए टेंडर (Push + ऐप)','बजट फ़िल्टर','एलिजिबिलिटी चेक','डेडलाइन रिमाइंडर'],
  features_en = array['Daily matched tenders (Push + app)','Budget filter','Eligibility check','Deadline reminders']
where code = 'basic_m';

update public.plans set
  features_hi = array['10 क्लाइंट तक','हर क्लाइंट के लिए प्रो फ़ीचर','क्लाइंट को ऐप में टेंडर अपडेट भेजें'],
  features_en = array['Up to 10 clients','Pro features for every client','Share tender updates with clients in-app']
where code = 'consultant_m';
