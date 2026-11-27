import AsyncStorage from '@react-native-async-storage/async-storage';
import { Redirect } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { BrandSplash, Button } from '@/components/ui';
import { useSession } from '@/lib/session';
import { colors, font } from '@/lib/theme';
import { LANG_CHOSEN_KEY } from './language';
import { WELCOMED_KEY } from './welcome';

let splashDone = false;

/** Flow: splash (sirf app open par) → bhasha → registration (login/OTP) → role + naam → business profile → trial welcome → tenders */
export default function Gate() {
  const { ready, session, profile, businesses, loadError, refresh, t } = useSession();
  const [flags, setFlags] = useState<{ lang: boolean; welcomed: boolean } | null>(null);
  const [minSplash, setMinSplash] = useState(!splashDone);
  const [retrying, setRetrying] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([LANG_CHOSEN_KEY, WELCOMED_KEY]).then((r) =>
      setFlags({ lang: !!r[0][1], welcomed: !!r[1][1] }));
    if (splashDone) return;
    const id = setTimeout(() => { splashDone = true; setMinSplash(false); }, 1200); // brand splash sirf pehli baar
    return () => clearTimeout(id);
  }, [session]);

  if (!ready || !flags || minSplash) return <BrandSplash />;
  if (!flags.lang) return <Redirect href="/language" />;
  if (!session) return <Redirect href="/login" />;
  if (!profile) {
    if (!loadError) return <BrandSplash />;
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.bg }}>
        <Text style={[font.h2, { textAlign: 'center' }]}>{t('error')}</Text>
        <Text style={[font.small, { textAlign: 'center' }]}>Internet check karein / Check your internet</Text>
        <Button title={t('retry')} loading={retrying} onPress={async () => { setRetrying(true); await refresh(); setRetrying(false); }} />
      </View>
    );
  }
  // Naye user ke liye sequential step-by-step flow (Section 5.0 ke exact order me):
  if (!profile.onboarded) return <Redirect href="/onboarding" />;
  if (profile.role === 'msme' && businesses.length === 0) return <Redirect href="/business-form" />;
  if (profile.role === 'consultant' && businesses.length === 0) return <Redirect href="/clients" />;
  if (!flags.welcomed) return <Redirect href="/welcome" />;
  return <Redirect href="/(tabs)" />;
}
