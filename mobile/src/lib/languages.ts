import type { Lang } from './supabase';

/** App ki saari bhashayein (dropdown me isi order me) */
export const LANGUAGES: { code: Lang; native: string; english: string; sample: string }[] = [
  { code: 'hi', native: 'हिंदी', english: 'Hindi', sample: 'आज आपके लिए 4 नए टेंडर' },
  { code: 'en', native: 'English', english: 'English', sample: '4 new tenders for you today' },
  { code: 'bn', native: 'বাংলা', english: 'Bengali', sample: 'আজ আপনার জন্য ৪টি নতুন টেন্ডার' },
  { code: 'mr', native: 'मराठी', english: 'Marathi', sample: 'आज तुमच्यासाठी 4 नवीन टेंडर' },
  { code: 'gu', native: 'ગુજરાતી', english: 'Gujarati', sample: 'આજે તમારા માટે 4 નવા ટેન્ડર' },
  { code: 'pa', native: 'ਪੰਜਾਬੀ', english: 'Punjabi', sample: 'ਅੱਜ ਤੁਹਾਡੇ ਲਈ 4 ਨਵੇਂ ਟੈਂਡਰ' },
  { code: 'ta', native: 'தமிழ்', english: 'Tamil', sample: 'இன்று உங்களுக்கு 4 புதிய டெண்டர்கள்' },
  { code: 'te', native: 'తెలుగు', english: 'Telugu', sample: 'ఈ రోజు మీ కోసం 4 కొత్త టెండర్లు' },
  { code: 'kn', native: 'ಕನ್ನಡ', english: 'Kannada', sample: 'ಇಂದು ನಿಮಗಾಗಿ 4 ಹೊಸ ಟೆಂಡರ್‌ಗಳು' },
  { code: 'ml', native: 'മലയാളം', english: 'Malayalam', sample: 'ഇന്ന് നിങ്ങൾക്കായി 4 പുതിയ ടെൻഡറുകൾ' },
  { code: 'or', native: 'ଓଡ଼ିଆ', english: 'Odia', sample: 'ଆଜି ଆପଣଙ୍କ ପାଇଁ 4ଟି ନୂଆ ଟେଣ୍ଡର' },
];
export const LANG_CODES = LANGUAGES.map((l) => l.code);
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && (LANG_CODES as string[]).includes(v);
export const langName = (c: Lang) => LANGUAGES.find((l) => l.code === c)?.native ?? c;
/** Summary / reason: Hindi ya English me se kaunsa pehle dikhaye (translation aane tak) */
export const baseLang = (c: Lang): 'hi' | 'en' => (c === 'hi' || c === 'mr' || c === 'pa' ? 'hi' : 'en');
