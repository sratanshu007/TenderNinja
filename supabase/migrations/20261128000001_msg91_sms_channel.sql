-- MSG91 Real SMS OTP ke liye notifications.channel me 'sms' allow karo
alter table public.notifications
  drop constraint if exists notifications_channel_check;

alter table public.notifications
  add constraint notifications_channel_check
  check (channel in ('sms', 'push', 'whatsapp'));
