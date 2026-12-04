import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, Linking, Pressable, Switch, Text, View } from 'react-native';
import { Button, Card, Empty, Header, Progress, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';
import { supabase, type ClientOverview } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

function Stat({ n, label, tone }: { n: number; label: string; tone?: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: radius.md, backgroundColor: '#F6F8FC' }}>
      <Text style={{ fontSize: 20, fontWeight: '800', color: tone ?? colors.navy }}>{n}</Text>
      <Text style={[font.tiny, { textAlign: 'center' }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** Consultant: saare clients ka dashboard */
export default function Clients() {
  const { t, profile, businesses, features, setActive, settings, refresh } = useSession();
  const limit = features?.client_limit ?? 1;
  const [rows, setRows] = useState<ClientOverview[]>([]);
  const base = settings.web_base_url.replace(/\/$/, '');

  const load = useCallback(async () => {
    if (profile?.id === 'dev-user-id') {
      setRows(businesses.map((b) => ({
        business_id: b.id,
        name: b.name,
        city: b.city ?? b.district ?? null,
        whatsapp: b.whatsapp,
        client_alerts: !!b.client_alerts,
        new_today: 1,
        open_total: 4,
        closing_3d: 1,
        interested: 1,
        applied: 1,
        won: 1,
        docs_expiring: 0,
        completeness: 60,
      })));
      return;
    }
    const { data } = await supabase.rpc('consultant_overview');
    setRows(((data ?? []) as ClientOverview[]).map((r) => ({
      ...r,
      new_today: Number(r.new_today), open_total: Number(r.open_total), closing_3d: Number(r.closing_3d),
      interested: Number(r.interested), applied: Number(r.applied), won: Number(r.won), docs_expiring: Number(r.docs_expiring)
    })));
  }, [profile?.id, businesses]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const totals = rows.reduce((a, r) => ({ n: a.n + r.new_today, c: a.c + r.closing_3d, ap: a.ap + r.applied, w: a.w + r.won }), { n: 0, c: 0, ap: 0, w: 0 });
  const tokenOf = (id: string) => businesses.find((b) => b.id === id)?.report_token;

  const setAlerts = async (r: ClientOverview, v: boolean) => {
    if (v && !r.whatsapp) return Alert.alert(t('error'), t('needWhatsapp'));
    setRows(rows.map((x) => (x.business_id === r.business_id ? { ...x, client_alerts: v } : x)));
    if (profile?.id === 'dev-user-id') {
      const nextList = businesses.map((b) => (b.id === r.business_id ? { ...b, client_alerts: v } : b));
      await AsyncStorage.setItem('ts.devBizList', JSON.stringify(nextList));
      await refresh();
      return;
    }
    const { error } = await supabase.from('businesses').update({ client_alerts: v }).eq('id', r.business_id);
    if (error) { Alert.alert(t('error'), error.message); load(); }
  };
  const share = (r: ClientOverview) => {
    const tok = tokenOf(r.business_id);
    if (!r.whatsapp) return Alert.alert(t('error'), t('needWhatsapp'));
    if (!tok) return;
    const msg = t('reportMsg').replace('{name}', r.name).replace('{url}', `${base}/r/${tok}`);
    Linking.openURL(`https://wa.me/${r.whatsapp}?text=${encodeURIComponent(msg)}`);
  };
  const rotate = (r: ClientOverview) => {
    Alert.alert(t('newLink'), t('newLinkConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('newLink'), onPress: async () => {
          const { error } = await supabase.rpc('rotate_report_token', { p_business: r.business_id });
          if (error) return Alert.alert(t('error'), error.message);
          await refresh();
          Alert.alert('✓', t('savedOk'));
        }
      },
    ]);
  };
  const openClient = async (id: string, path: '/(tabs)' | '/documents') => { await setActive(id); router.push(path); };

  return (
    <Screen>
      <Header title={t('dashboard')} sub={`${businesses.length} / ${limit} ${t('clientsUpTo')}`} />
      {rows.length ? (
        <Card style={{ backgroundColor: colors.navy }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[[totals.n, t('newToday')], [totals.c, t('closingSoon')], [totals.ap, t('applied')], [totals.w, t('won')]].map(([n, l]) => (
              <View key={String(l)} style={{ flex: 1, alignItems: 'center' }}>
                <Text style={{ fontSize: 24, fontWeight: '900', color: colors.saffron }}>{n}</Text>
                <Text style={{ fontSize: 11, color: '#C9D6EA', textAlign: 'center' }} numberOfLines={2}>{l}</Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {rows.length === 0 ? (
        <Empty icon="people-outline" title={t('noClients')} sub={t('noClientsSub')} />
      ) : rows.map((r) => (
        <Card key={r.business_id}>
          <Pressable onPress={() => openClient(r.business_id, '/(tabs)')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontWeight: '800', color: colors.navy, fontSize: 18 }}>{r.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={font.h3}>{r.name}</Text>
              <Text style={font.small}>{r.city ?? ''}{r.whatsapp ? ` · +${r.whatsapp}` : ''}</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.sub} />
          </Pressable>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Stat n={r.new_today} label={t('newToday')} tone={r.new_today ? colors.green : undefined} />
            <Stat n={r.closing_3d} label={t('closingSoon')} tone={r.closing_3d ? colors.red : undefined} />
            <Stat n={r.applied} label={t('applied')} />
            <Stat n={r.won} label={t('won')} tone={r.won ? colors.green : undefined} />
          </View>
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={font.small}>{t('completeness')}</Text>
              <Text style={[font.small, { fontWeight: '700' }]}>{r.completeness}%</Text>
            </View>
            <Progress value={r.completeness} />
          </View>
          {r.docs_expiring ? (
            <Pressable onPress={() => openClient(r.business_id, '/documents')} style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <Ionicons name="alert-circle-outline" size={16} color={colors.amber} />
              <Text style={{ color: colors.amber, fontWeight: '700', fontSize: 13 }}>{t('docsExpiring')}: {r.docs_expiring}</Text>
            </Pressable>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={[font.body, { fontWeight: '600' }]}>{t('clientAlerts')}</Text>
              <Text style={font.tiny}>{t('clientAlertsSub')}</Text>
            </View>
            <Switch value={r.client_alerts} onValueChange={(v) => setAlerts(r, v)} trackColor={{ true: colors.saffron, false: colors.border }} thumbColor={colors.white} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={t('shareReport')} icon="logo-whatsapp" variant="secondary" style={{ flex: 1 }} onPress={() => share(r)} />
            <Pressable accessibilityLabel={t('newLink')} onPress={() => rotate(r)} style={{ width: 52, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="refresh-outline" size={20} color={colors.navy} />
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={t('companyProfile')} icon="create-outline" variant="ghost" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/business-form', params: { id: r.business_id } })} />
            <Button title={t('documentsVault')} icon="folder-open-outline" variant="ghost" style={{ flex: 1 }} onPress={() => openClient(r.business_id, '/documents')} />
          </View>
        </Card>
      ))}
      <Button title={t('addClient')} icon="person-add-outline" variant="saffron" disabled={businesses.length >= limit} onPress={() => router.push('/business-form')} />
      {businesses.length >= limit ? <Text style={[font.small, { textAlign: 'center' }]}>{t('clientLimit')}</Text> : null}
    </Screen>
  );
}
