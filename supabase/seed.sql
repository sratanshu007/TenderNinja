-- Plans (price GST ke bina). Razorpay plan ID baad me admin panel se daalein.
insert into public.plans (code, tier, name_hi, name_en, price_inr, billing, client_limit, sort, features_hi, features_en) values
('basic_m','basic','बेसिक','Basic',299,'monthly',1,1,
  array['रोज़ मैच किए गए टेंडर (WhatsApp + ऐप)','बजट फ़िल्टर','एलिजिबिलिटी चेक','डेडलाइन रिमाइंडर'],
  array['Daily matched tenders (WhatsApp + app)','Budget filter','Eligibility check','Deadline reminders']),
('basic_y','basic','बेसिक (सालाना)','Basic (Yearly)',2999,'yearly',1,2,
  array['बेसिक के सारे फ़ीचर','2 महीने मुफ़्त'],
  array['All Basic features','2 months free']),
('pro_m','pro','प्रो','Pro',799,'monthly',1,3,
  array['बेसिक के सारे फ़ीचर','हिंदी समरी','मैच स्कोर','कोरिजेंडम अलर्ट','बिड सेवा में प्राथमिकता'],
  array['Everything in Basic','Hindi summary','Match Score','Corrigendum alerts','Priority Bid Seva']),
('pro_y','pro','प्रो (सालाना)','Pro (Yearly)',7999,'yearly',1,4,
  array['प्रो के सारे फ़ीचर','2 महीने मुफ़्त'],
  array['All Pro features','2 months free']),
('consultant_m','consultant','कंसल्टेंट','Consultant',1999,'monthly',10,5,
  array['10 क्लाइंट तक','हर क्लाइंट के लिए प्रो फ़ीचर','क्लाइंट को WhatsApp पर टेंडर भेजें'],
  array['Up to 10 clients','Pro features for every client','Forward tenders to clients on WhatsApp']),
('consultant_plus_m','consultant_plus','कंसल्टेंट प्लस','Consultant Plus',3999,'monthly',30,6,
  array['30 क्लाइंट तक','कंसल्टेंट के सारे फ़ीचर'],
  array['Up to 30 clients','All Consultant features'])
on conflict (code) do nothing;
