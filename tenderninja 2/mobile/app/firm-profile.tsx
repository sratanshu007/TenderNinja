import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import { Button, Card, Field, Header, Screen } from '@/components/ui';
import { backendFetch } from '@/lib/backendApi';
import { digits, RX, upper } from '@/lib/format';
import { useSession } from '@/lib/session';
import { font } from '@/lib/theme';

/** Consultant ki firm: yahi naam client ki roz ki report pe dikhta hai */
export default function FirmProfile() {
  const { t, profile, refresh } = useSession();
  const [f, setF] = useState({
    firm_name: profile?.firm_name ?? '',
    firm_phone: digits(profile?.firm_phone ?? profile?.phone ?? '').replace(/^91/, '').slice(0, 10),
    firm_email: profile?.firm_email ?? '', firm_city: profile?.firm_city ?? '', firm_gstin: profile?.firm_gstin ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  const save = async () => {
    if (!profile) return;
    const fp = digits(f.firm_phone);
    if (fp && fp.length !== 10) return Alert.alert(t('error'), t('invalidPhone'));
    const g = upper(f.firm_gstin);
    if (g && !RX.gstin.test(g)) return Alert.alert(t('error'), t('invalidGstin'));
    setBusy(true);
    try {
      await backendFetch('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          firm_name: f.firm_name.trim() || null,
          firm_phone: fp ? '91' + fp : null,
          firm_email: f.firm_email.trim().toLowerCase() || null,
          firm_city: f.firm_city.trim() || null,
          firm_gstin: g || null,
        }),
      });
    } catch (e) {
      setBusy(false);
      return Alert.alert(t('error'), (e as Error)?.message || t('error'));
    }
    setBusy(false);
    await refresh();
    Alert.alert('✓', t('savedOk'));
    if (router.canGoBack()) router.back();
  };

  return (
    <Screen>
      <Header title={t('firmProfile')} sub={t('firmHint')} />
      <Card>
        <Field label={t('firmName')} value={f.firm_name} onChangeText={set('firm_name')} placeholder="Gupta & Associates" />
        <Field label={t('firmPhone')} value={f.firm_phone} onChangeText={(v) => set('firm_phone')(digits(v).slice(0, 10))} keyboardType="phone-pad" maxLength={10} />
        <Field label={t('firmEmail')} value={f.firm_email} onChangeText={set('firm_email')} keyboardType="email-address" autoCapitalize="none" />
        <Field label={t('firmCity')} value={f.firm_city} onChangeText={set('firm_city')} />
        <Field label={t('firmGstin')} value={f.firm_gstin} onChangeText={(v) => set('firm_gstin')(v.toUpperCase())} autoCapitalize="characters" maxLength={15} />
      </Card>
      <Text style={font.small}>{t('clientAlertsSub')}</Text>
      <Button title={t('save')} variant="saffron" icon="checkmark" loading={busy} onPress={save} />
    </Screen>
  );
}
