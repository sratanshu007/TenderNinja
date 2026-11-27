import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { getLocales } from 'expo-localization';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { ALL_KEYS, EN, translate, type TKey } from './i18n';
import { REGIONAL } from './i18n-regional';
import { isLang } from './languages';
import { supabase, type AppSettings, type Business, type Features, type Lang, type Profile, type Role } from './supabase';

interface Ctx {
  ready: boolean;
  loadError: boolean;
  session: Session | null;
  profile: Profile | null;
  features: Features | null;
  settings: AppSettings;
  businesses: Business[];
  active: Business | null;
  lang: Lang;
  t: (k: TKey) => string;
  hasAccess: boolean;
  setLang: (l: Lang) => Promise<void>;
  setActive: (id: string) => Promise<void>;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);
const ACTIVE_KEY = 'ts.activeBusiness';
const DEFAULT_SETTINGS: AppSettings = {
  support_whatsapp: process.env.EXPO_PUBLIC_SUPPORT_WHATSAPP || '',
  web_base_url: process.env.EXPO_PUBLIC_WEB_BASE_URL || 'https://tenderninja.in',
  min_app_version: '0.0.0',
  maintenance_message: null,
};

async function loadSettings(): Promise<AppSettings> {
  const { data } = await supabase.from('app_settings').select('key,value');
  const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const r of data ?? []) out[r.key as string] = r.value;
  return out as unknown as AppSettings;
}
const LANG_KEY = 'ts.lang';

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [features, setFeatures] = useState<Features | null>(null);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const dl = getLocales()[0]?.languageCode;
  const deviceLang: Lang = isLang(dl) ? dl : 'hi';
  const [extra, setExtra] = useState<Partial<Record<TKey, string>> | null>(null);
  const [localLang, setLocalLang] = useState<Lang>(deviceLang);

  const load = useCallback(async (s: Session | null) => {
    const devPhone = await AsyncStorage.getItem('ts.devSession');
    if ((!s || s.user?.id === 'dev-user-id') && devPhone) {
      const devRole = ((await AsyncStorage.getItem('ts.devProfileRole')) as Role) || null;
      const devName = (await AsyncStorage.getItem('ts.devProfileName')) || null;
      const devListRaw = await AsyncStorage.getItem('ts.devBizList');
      const devBizRaw = await AsyncStorage.getItem('ts.devBiz');
      const bizList: Business[] = devListRaw
        ? (JSON.parse(devListRaw) as Business[])
        : devBizRaw
          ? [JSON.parse(devBizRaw) as Business]
          : [];
      const saved = await AsyncStorage.getItem(ACTIVE_KEY);

      const devProf: Profile = {
        id: 'dev-user-id',
        role: devRole || 'msme',
        full_name: devName,
        phone: devPhone.startsWith('+91') ? devPhone : '+91' + devPhone,
        language: localLang,
        onboarded: !!devRole,
      };
      const devFeatures: Features = {
        active: true,
        tier: 'trial',
        status: 'trialing',
        keyword_limit: 3,
        client_limit: devProf.role === 'consultant' ? 10 : 1,
        summary: true,
        score: true,
        corrigendum: true,
        ends_at: new Date(Date.now() + 3 * 86400000).toISOString(),
      };
      setProfile(devProf);
      setFeatures(devFeatures);
      setBusinesses(bizList);
      setActiveId(bizList.find((b) => b.id === saved)?.id ?? bizList[0]?.id ?? null);
      setSession({ user: { id: 'dev-user-id', phone: devProf.phone } } as Session);
      setLoadError(false);
      return;
    }
    if (!s) {
      setProfile(null); setFeatures(null); setBusinesses([]);
      return;
    }
    const [p, sub, biz, saved] = await Promise.all([
      supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle(),
      supabase.rpc('my_features'),
      supabase.from('businesses').select('*').eq('active', true).order('created_at'),
      AsyncStorage.getItem(ACTIVE_KEY),
    ]);
    setLoadError(!!p.error && !p.data);
    setProfile((p.data as Profile) ?? null);
    setFeatures((sub.data as Features) ?? null);
    const list = (biz.data as Business[]) ?? [];
    setBusinesses(list);
    setActiveId(list.find((b) => b.id === saved)?.id ?? list[0]?.id ?? null);
  }, [localLang]);

  useEffect(() => {
    loadSettings().then(setSettings).catch(() => null);
    AsyncStorage.getItem(LANG_KEY).then((l) => { if (isLang(l)) setLocalLang(l); });
    supabase.auth.getSession()
      .then(async ({ data }) => {
        setSession(data.session);
        await load(data.session);
      })
      .catch(() => load(null).catch(() => null))
      .finally(() => setReady(true));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      load(s).catch(() => null);
    });
    return () => sub.subscription.unsubscribe();
  }, [load]);

  const lang: Lang = profile?.language ?? localLang;

  // Regional bhasha: jo strings haath se translate nahi hain, unhe server se laao (ek baar) aur phone me cache
  useEffect(() => {
    let alive = true;
    setExtra(null);
    if (lang === 'hi' || lang === 'en') return;
    const cacheKey = `tn.ui.${lang}`;
    (async () => {
      const cached = JSON.parse((await AsyncStorage.getItem(cacheKey)) ?? '{}') as Partial<Record<TKey, string>>;
      if (alive) setExtra(cached);
      const missing = ALL_KEYS.filter((k) => !REGIONAL[lang]?.[k] && !cached[k]);
      if (!missing.length || !session) return;
      const { data } = await supabase.functions.invoke('ui-strings', { body: { lang, strings: Object.fromEntries(missing.map((k) => [k, EN[k]])) } });
      const got = (data?.strings ?? {}) as Partial<Record<TKey, string>>;
      if (!Object.keys(got).length) return;
      const merged = { ...cached, ...got };
      await AsyncStorage.setItem(cacheKey, JSON.stringify(merged));
      if (alive) setExtra(merged);
    })().catch(() => null);
    return () => { alive = false; };
  }, [lang, session]);

  const value = useMemo<Ctx>(() => {
    const hasAccess = !!features?.active;
    return {
      ready, loadError, session, profile, features, settings, businesses,
      active: businesses.find((b) => b.id === activeId) ?? null,
      lang,
      t: (k: TKey) => translate(lang, k, extra),
      hasAccess,
      setLang: async (l: Lang) => {
        setLocalLang(l);
        await AsyncStorage.setItem(LANG_KEY, l);
        if (profile) {
          await supabase.from('profiles').update({ language: l }).eq('id', profile.id);
          setProfile({ ...profile, language: l });
        }
      },
      setActive: async (id: string) => {
        setActiveId(id);
        await AsyncStorage.setItem(ACTIVE_KEY, id);
      },
      refresh: async () => {
        setSettings(await loadSettings().catch(() => settings));
        const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
        await load(data.session ?? (session?.user?.id === 'dev-user-id' ? null : session));
      },
      signOut: async () => {
        await supabase.auth.signOut();
        await AsyncStorage.removeItem(ACTIVE_KEY);
        await AsyncStorage.removeItem('ts.devSession');
        await AsyncStorage.removeItem('ts.devProfileRole');
        await AsyncStorage.removeItem('ts.devProfileName');
        await AsyncStorage.removeItem('ts.devBiz');
        await AsyncStorage.removeItem('ts.devBizList');
        await AsyncStorage.removeItem('ts.welcomed');
        await AsyncStorage.removeItem('tn.welcomed');
        setSession(null);
        setProfile(null);
        setBusinesses([]);
      },
    };
  }, [ready, loadError, session, profile, features, settings, businesses, activeId, lang, load, extra]);

  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession must be inside SessionProvider');
  return c;
}
