import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, Modal, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge, Button, Card, Field, Header, Select, type IconName } from '@/components/ui';
import { k } from '@/lib/constants';
import { dateIN } from '@/lib/format';
import { backendFetch } from '@/lib/backendApi';
import { fetchServices, requestService, svcDesc, svcName, svcPrice, svcUnit } from '@/lib/services';
import { useSession } from '@/lib/session';
import type { Service, ServiceRequest } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

const TONE = { new: 'saffron', contacted: 'navy', in_progress: 'amber', done: 'green', cancelled: 'grey' } as const;

/** Sevayein: GeM registration, DSC, Bid Seva... request seedha admin panel me */
export default function Services() {
  const { t, lang, profile, businesses, active } = useSession();
  const [services, setServices] = useState<Service[]>([]);
  const [reqs, setReqs] = useState<ServiceRequest[]>([]);
  const [pick, setPick] = useState<Service | null>(null);
  const [bizId, setBizId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const [s, r] = await Promise.all([
      fetchServices(),
      backendFetch<{ items: ServiceRequest[] }>('/api/service-requests').catch(() => ({ items: [] })),
    ]);
    setServices(s);
    setReqs(r.items ?? []);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const open = (s: Service) => { setPick(s); setBizId(active?.id ?? businesses[0]?.id ?? null); setNote(''); };
  const send = async () => {
    if (!pick || !bizId || !profile) return;
    setBusy(true);
    const r = await requestService({ service_code: pick.code, business_id: bizId, requested_by: profile.id, note });
    setBusy(false);
    if (!r.ok) return Alert.alert(t('error'), r.error === 'DUP' ? t('alreadyRequested') : r.error);
    setPick(null);
    Alert.alert('✓', t('bidSevaDone'));
    load();
  };
  const name = (code: string) => { const s = services.find((x) => x.code === code); return s ? svcName(s, lang) : code; };
  const bizName = (id: string) => businesses.find((b) => b.id === id)?.name ?? '';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <Header title={t('services')} sub={t('servicesSub')} />
        {services.map((s) => (
          <Card key={s.code} onPress={() => open(s)}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <View style={{ width: 46, height: 46, borderRadius: 14, backgroundColor: s.code === 'bid_filing' ? colors.saffron : colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
                {/^[a-z0-9-]+$/.test(s.icon) ? (
                  <Ionicons name={s.icon as IconName} size={22} color={colors.navy} />
                ) : (
                  <Text style={{ fontSize: 20 }}>{s.icon}</Text>
                )}
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={font.h3}>{svcName(s, lang)}</Text>
                <Text style={font.small} numberOfLines={2}>{svcDesc(s, lang)}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.navy }}>{svcPrice(s)} <Text style={font.small}>{svcUnit(s, lang)}</Text></Text>
              <Badge label={t('requestService') + ' →'} tone="saffron" />
            </View>
          </Card>
        ))}

        {reqs.length ? <Text style={[font.h2, { marginTop: 6 }]}>{t('myRequests')}</Text> : null}
        {reqs.map((r) => (
          <Card key={r.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[font.h3, { flex: 1 }]}>{name(r.service_code)}</Text>
              <Badge label={t(k('rs_' + r.status))} tone={TONE[r.status]} />
            </View>
            <Text style={font.small}>{bizName(r.business_id)} · {dateIN(r.created_at)}{r.quoted_inr ? ` · ₹${r.quoted_inr.toLocaleString('en-IN')}` : ''}</Text>
            {r.customer_note ? <Text style={font.small}>📝 {r.customer_note}</Text> : null}
          </Card>
        ))}
      </ScrollView>

      <Modal visible={!!pick} transparent animationType="slide" onRequestClose={() => setPick(null)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(11,21,48,0.5)', justifyContent: 'flex-end' }} onPress={() => setPick(null)}>
          <Pressable onPress={() => null} style={{ backgroundColor: colors.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 20, gap: 12, paddingBottom: 34 }}>
            {pick ? (
              <>
                <Text style={font.h2}>{svcName(pick, lang)}</Text>
                <Text style={font.small}>{svcDesc(pick, lang)}</Text>
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.navy }}>{svcPrice(pick)} <Text style={font.small}>{svcUnit(pick, lang)}</Text></Text>
                {businesses.length > 1 ? (
                  <Select label={t('forBusiness')} value={bizId} onChange={setBizId} options={businesses.map((b) => ({ value: b.id, label: b.name }))} />
                ) : bizId ? (
                  <Text style={[font.small, { fontWeight: '600', color: colors.navy }]}>{t('forBusiness')}: {bizName(bizId)}</Text>
                ) : null}
                <Field label={t('serviceNote')} value={note} onChangeText={setNote} multiline />
                <Text style={font.tiny}>{t('servicesSub')}</Text>
                <Button title={t('sendRequest')} variant="saffron" icon="send" loading={busy} disabled={!bizId} onPress={send} />
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
