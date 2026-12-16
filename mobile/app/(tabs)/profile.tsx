import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { Badge, Card, Header, Progress, Screen, type IconName } from '@/components/ui';
import { LanguagePicker } from '@/components/LanguagePicker';
import { SupportModal } from '@/components/SupportModal';
import { k } from '@/lib/constants';
import { registerPush } from '@/lib/push';
import { useSession } from '@/lib/session';
import { fnError, supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

/** Same slabs as the business form: the number stored in the database is only a stand-in for the chosen range. */
function turnoverLabel(lakh: number): string {
  const slabs: [number, string][] = [
    [25, 'Under ₹50 Lakh'], [75, '₹50 Lakh – ₹1 Cr'], [300, '₹1 Cr – ₹5 Cr'],
    [1500, '₹5 Cr – ₹25 Cr'], [3750, '₹25 Cr – ₹50 Cr'], [6000, '₹50 Cr+'],
  ];
  const hit = slabs.find(([v]) => v === lakh);
  if (hit) return hit[1];
  return lakh >= 100 ? `₹${(lakh / 100).toFixed(2).replace(/\.?0+$/, '')} Cr` : `₹${lakh} Lakh`;
}

function Item({ icon, label, onPress, right, danger }: { icon: IconName; label: string; onPress: () => void; right?: string; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }}>
      <Ionicons name={icon} size={22} color={danger ? colors.red : colors.navy} />
      <Text style={[font.body, { flex: 1, color: danger ? colors.red : colors.text }]}>{label}</Text>
      {right ? <Text style={font.small}>{right}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color="#B5C0CF" />
    </Pressable>
  );
}

/** App me profile completeness (DB ke formula jaisa) */
function completeness(b: import('@/lib/supabase').Business) {
  const c = [b.name, b.gstin, b.pan, b.udyam, b.firm_type, b.established_year, b.contact_person, b.email, b.address, b.state, b.pincode,
    b.turnover_y1, b.experience_years, b.keywords.length ? 1 : null, (b.business_types ?? []).length ? 1 : null, b.products, b.whatsapp,
    b.max_value_lakh, b.msme_category, b.owner_category];
  return Math.round((100 * c.filter((x) => x != null && x !== '').length) / c.length);
}

export default function Profile() {
  const { t, profile, session, active, businesses, signOut, settings, features } = useSession();
  const [pushOn, setPushOn] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const isConsultant = profile?.role === 'consultant';
  const base = settings.web_base_url.replace(/\/$/, '');

  const deleteAccount = () => {
    Alert.alert(t('deleteAccount'), t('deleteConfirm'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('deleteAccount'), style: 'destructive',
        onPress: async () => {
          const { error } = await supabase.functions.invoke('delete-account', { body: {} });
          if (error) return Alert.alert(t('error'), await fnError(error));
          await signOut();
          Alert.alert('✓', t('deleteDone'));
          router.replace('/login');
        },
      },
    ]);
  };

  return (
    <Screen topSafe>
      <Header title={t('profile')} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: colors.saffron, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 22, fontWeight: '900', color: colors.navy }}>{(profile?.full_name ?? 'T').slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={font.h3}>{profile?.full_name ?? '—'}</Text>
            <Text style={font.small}>{session?.user.phone ? '+' + session.user.phone : ''}</Text>
            <Text style={[font.tiny, { marginTop: 2 }]}>{isConsultant ? t('roleConsultantSub') : t('roleMsmeSub')}</Text>
          </View>
        </View>
      </Card>

      {!isConsultant && active ? (
        <Card onPress={() => router.push({ pathname: '/business-form', params: { id: active.id } })}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Ionicons name="business-outline" size={22} color={colors.navy} />
            <Text style={[font.h3, { flex: 1 }]}>{active.legal_name || active.name}</Text>
            <Ionicons name="create-outline" size={20} color={colors.sub} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {active.firm_type ? <Badge label={t(k('ft_' + active.firm_type))} tone="grey" /> : null}
            {active.msme_category ? <Badge label={`MSME · ${t(k('mc_' + active.msme_category))}`} tone="green" /> : active.is_mse ? <Badge label="MSME" tone="green" /> : null}
            {active.is_startup ? <Badge label="Startup" tone="saffron" /> : null}
            {(active.certifications ?? []).slice(0, 3).map((c) => <Badge key={c} label={c} />)}
          </View>
          {[[t('gstin'), active.gstin], [t('udyam'), active.udyam], [t('city'), [active.city, active.state].filter(Boolean).join(', ')],
            [t('turnover'), active.turnover_lakh != null ? turnoverLabel(Number(active.turnover_lakh)) : null], [t('experience'), active.experience_years]].map(([l, v]) =>
            v ? <View key={String(l)} style={{ flexDirection: 'row' }}><Text style={[font.small, { flex: 1 }]}>{l}</Text><Text style={[font.body, { fontWeight: '600' }]}>{String(v)}</Text></View> : null)}
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={font.small}>{t('completeness')}</Text>
              <Text style={[font.small, { fontWeight: '700' }]}>{completeness(active)}%</Text>
            </View>
            <Progress value={completeness(active)} />
          </View>
        </Card>
      ) : null}

      <Card style={{ paddingVertical: 4 }}>
        {isConsultant ? (
          <>
            <Item icon="grid-outline" label={t('dashboard')} right={`${businesses.length} / ${features?.client_limit ?? 1}`} onPress={() => router.push('/clients')} />
            <Item icon="briefcase-outline" label={t('firmProfile')} right={profile?.firm_name ?? undefined} onPress={() => router.push('/firm-profile')} />
          </>
        ) : (
          <Item icon="business-outline" label={t('companyProfile')} right={active ? `${completeness(active)}%` : undefined} onPress={() => router.push({ pathname: '/business-form', params: active ? { id: active.id } : {} })} />
        )}
        <Item icon="folder-open-outline" label={t('documentsVault')} right={isConsultant ? active?.name : undefined} onPress={() => router.push('/documents')} />
        <Item icon="hand-left-outline" label={t('myRequests')} onPress={() => router.push('/(tabs)/services')} />
      </Card>

      <Card>
        <LanguagePicker label={t('language')} />
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        <Item icon="person-outline" label={t('editProfile')} onPress={() => router.push('/onboarding')} />
        <Item
          icon="notifications-outline"
          label={pushOn ? t('notifOn') : t('notifications')}
          onPress={async () => {
            if (!profile) return;
            const ok = await registerPush(profile.id);
            setPushOn(ok);
            if (!ok) Linking.openSettings();
          }}
        />
        <Item icon="help-circle-outline" label={t('support')} onPress={() => setSupportOpen(true)} />
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        <Item icon="information-circle-outline" label={t('about')} onPress={() => router.push('/about')} />
        <Item icon="shield-checkmark-outline" label={t('privacy')} onPress={() => Linking.openURL(`${base}/privacy`)} />
        <Item icon="document-text-outline" label={t('terms')} onPress={() => Linking.openURL(`${base}/terms`)} />
      </Card>

      <Card style={{ paddingVertical: 4 }}>
        <Item icon="log-out-outline" label={t('logout')} danger onPress={async () => { await signOut(); router.replace('/login'); }} />
        <Item icon="trash-outline" label={t('deleteAccount')} danger onPress={deleteAccount} />
      </Card>
      <Text style={[font.tiny, { textAlign: 'center' }]}>TenderNinja v{Constants.expoConfig?.version} · Deific Digital</Text>
      <SupportModal visible={supportOpen} onClose={() => setSupportOpen(false)} />
    </Screen>
  );
}
