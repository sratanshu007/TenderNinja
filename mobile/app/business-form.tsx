import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Button, Card, Chip, Field, Progress, Screen, Section, Select, Toggle } from '@/components/ui';
import { BIZ_TYPES, CERTS, FIRM_TYPES, k, MSME_CATS, OWNER_CATS, STATES } from '@/lib/constants';
import { digits, list, num, RX, upper } from '@/lib/format';
import { useSession } from '@/lib/session';
import { supabase, type Business, type PastOrder } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

type Form = Record<string, string>;
const TEXT_FIELDS = ['name', 'legal_name', 'gstin', 'pan', 'udyam', 'cin', 'gem_seller_id', 'dpiit_number', 'contact_person', 'designation',
  'email', 'phone_alt', 'address', 'city', 'district', 'pincode', 'products', 'bank_name', 'ifsc', 'notes'] as const;
const NUM_FIELDS = ['max_value_lakh', 'experience_years', 'turnover_y1', 'turnover_y2', 'turnover_y3', 'net_worth_lakh', 'established_year', 'employees'] as const;

/** Poori company profile: naya ya edit (?id=). Pehli baar (registration) me sirf zaroori hisse khule rehte hain. */
export default function BusinessForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { t, profile, session, businesses, refresh, setActive, features } = useSession();
  const kwLimit = features?.keyword_limit ?? 5;
  const editing = businesses.find((b) => b.id === id);
  const isClient = profile?.role === 'consultant';
  const firstEver = !editing && businesses.length === 0;

  const [f, setF] = useState<Form>({});
  const [whatsapp, setWhatsapp] = useState('');
  const [keywords, setKeywords] = useState('');
  const [exclude, setExclude] = useState('');
  const [sources, setSources] = useState<string[]>(['GEM', 'UP']);
  const [firmType, setFirmType] = useState<string | null>(null);
  const [msmeCat, setMsmeCat] = useState<string | null>(null);
  const [ownerCat, setOwnerCat] = useState<string | null>(null);
  const [state, setState] = useState<string | null>(null);
  const [bizTypes, setBizTypes] = useState<string[]>([]);
  const [certs, setCerts] = useState<string[]>([]);
  const [prefStates, setPrefStates] = useState<string[]>([]);
  const [orders, setOrders] = useState<PastOrder[]>([]);
  const [isMse, setIsMse] = useState(true);
  const [isStartup, setIsStartup] = useState(false);
  const [waAlerts, setWaAlerts] = useState(true);
  const [clientAlerts, setClientAlerts] = useState(false);
  const [saving, setSaving] = useState(false);
  const set = (key: string) => (v: string) => setF((cur) => ({ ...cur, [key]: v }));

  useEffect(() => {
    if (editing) {
      const e = editing as unknown as Record<string, unknown>;
      const nf: Form = {};
      for (const key of [...TEXT_FIELDS, ...NUM_FIELDS]) nf[key] = e[key] == null ? '' : String(e[key]);
      setF(nf);
      setWhatsapp(editing.whatsapp?.replace(/^91/, '') ?? '');
      setKeywords(editing.keywords.join(', '));
      setExclude(editing.exclude_words.join(', '));
      setSources(editing.sources);
      setFirmType(editing.firm_type ?? null);
      setMsmeCat(editing.msme_category ?? null);
      setOwnerCat(editing.owner_category ?? null);
      setState(editing.state ?? null);
      setBizTypes(editing.business_types ?? []);
      setCerts(editing.certifications ?? []);
      setPrefStates(editing.preferred_states ?? []);
      setOrders(editing.past_orders ?? []);
      setIsMse(editing.is_mse);
      setIsStartup(editing.is_startup);
      setWaAlerts(editing.whatsapp_alerts);
      setClientAlerts(!!editing.client_alerts);
      if (!editing.turnover_y1 && editing.turnover_lakh) setF((c) => ({ ...c, turnover_y1: String(editing.turnover_lakh) }));
    } else if (!isClient && session?.user.phone) {
      setWhatsapp(digits(session.user.phone).replace(/^91/, ''));
      setF((c) => ({ ...c, contact_person: profile?.full_name ?? '' }));
    }
  }, [editing, isClient, session, profile]);

  const toggle = (arr: string[], setArr: (v: string[]) => void, v: string) => setArr(arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);
  const toggleSource = (s: string) => setSources((cur) => (cur.includes(s) ? (cur.length > 1 ? cur.filter((x) => x !== s) : cur) : [...cur, s]));

  // App me hi completeness dikhao (DB wala formula jaisa)
  const completeness = useMemo(() => {
    const checks = [f.name, f.gstin, f.pan || (RX.gstin.test(upper(f.gstin ?? '')) ? 'x' : ''), f.udyam, firmType, f.established_year, f.contact_person, f.email, f.address,
      state, f.pincode, f.turnover_y1, f.experience_years, list(keywords).length ? 'x' : '', bizTypes.length ? 'x' : '', f.products, whatsapp, f.max_value_lakh, msmeCat, ownerCat];
    return Math.round((100 * checks.filter((x) => x && String(x).trim()).length) / checks.length);
  }, [f, firmType, state, keywords, bizTypes, whatsapp, msmeCat, ownerCat]);

  const avgTurnover = useMemo(() => {
    const v = [num(f.turnover_y1 ?? ''), num(f.turnover_y2 ?? ''), num(f.turnover_y3 ?? '')].filter((x): x is number => x != null);
    return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : null;
  }, [f.turnover_y1, f.turnover_y2, f.turnover_y3]);

  const save = async () => {
    const kws = list(keywords);
    if (!(f.name ?? '').trim() || !kws.length) return Alert.alert(t('error'), t('needNameKw'));
    if (kws.length > kwLimit) return Alert.alert(t('error'), t('keywordLimitErr').replace('{n}', String(kwLimit)));
    const gstin = upper(f.gstin ?? ''), pan = upper(f.pan ?? ''), udyam = upper(f.udyam ?? ''), ifsc = upper(f.ifsc ?? ''), pin = digits(f.pincode ?? '');
    if (gstin && !RX.gstin.test(gstin)) return Alert.alert(t('error'), t('invalidGstin'));
    if (pan && !RX.pan.test(pan)) return Alert.alert(t('error'), t('invalidPan'));
    if (udyam && !RX.udyam.test(udyam)) return Alert.alert(t('error'), t('invalidUdyam'));
    if (pin && !RX.pin.test(pin)) return Alert.alert(t('error'), t('invalidPin'));
    if (ifsc && !RX.ifsc.test(ifsc)) return Alert.alert(t('error'), t('invalidIfsc'));
    const wa = digits(whatsapp);
    if (wa && wa.length !== 10) return Alert.alert(t('error'), t('invalidPhone'));
    const alt = digits(f.phone_alt ?? '');
    if (alt && alt.length !== 10) return Alert.alert(t('error'), t('invalidPhone'));
    const ownerId = profile?.id ?? session?.user?.id;
    if (!ownerId) return Alert.alert(t('error'), t('error'));
    setSaving(true);
    const txt = (key: string) => (f[key] ?? '').trim() || null;
    const row: Partial<Business> & Record<string, unknown> = {
      name: (f.name ?? '').trim(),
      legal_name: txt('legal_name'),
      firm_type: firmType,
      gstin: gstin || null, pan: pan || null, udyam: udyam || null,
      cin: txt('cin') ? upper(f.cin) : null,
      gem_seller_id: txt('gem_seller_id'),
      dpiit_number: txt('dpiit_number'),
      msme_category: msmeCat, owner_category: ownerCat,
      established_year: num(f.established_year ?? ''), employees: num(f.employees ?? ''),
      contact_person: txt('contact_person'), designation: txt('designation'), email: txt('email')?.toLowerCase() ?? null,
      phone_alt: digits(f.phone_alt ?? '') || null,
      address: txt('address'), city: txt('city'), district: txt('district'), state, pincode: pin || null,
      whatsapp: wa ? (wa.length === 10 ? '91' + wa : wa) : null,
      keywords: kws, exclude_words: list(exclude), sources,
      max_value_lakh: num(f.max_value_lakh ?? ''),
      turnover_y1: num(f.turnover_y1 ?? ''), turnover_y2: num(f.turnover_y2 ?? ''), turnover_y3: num(f.turnover_y3 ?? ''),
      turnover_lakh: avgTurnover,
      net_worth_lakh: num(f.net_worth_lakh ?? ''),
      experience_years: num(f.experience_years ?? ''),
      business_types: bizTypes, products: txt('products'), certifications: certs,
      past_orders: orders.filter((o) => o.buyer.trim() || o.item.trim()),
      bank_name: txt('bank_name'), ifsc: ifsc || null,
      preferred_states: prefStates,
      is_mse: isMse, is_startup: isStartup, whatsapp_alerts: waAlerts,
      client_alerts: isClient ? clientAlerts : false,
      notes: txt('notes'),
    };
    let bizId = editing?.id ?? '';
    try {
      if (ownerId === 'dev-user-id') {
        bizId = editing?.id || `dev-biz-${Date.now()}`;
        const savedObj = { ...row, id: bizId, owner_id: ownerId, user_id: ownerId, active: true } as Business;
        const nextList = editing
          ? businesses.map((b) => (b.id === bizId ? savedObj : b))
          : [...businesses, savedObj];
        await AsyncStorage.setItem('ts.devBizList', JSON.stringify(nextList));
        await AsyncStorage.setItem('ts.devBiz', JSON.stringify(savedObj));
      } else {
        let res = editing
          ? await supabase.from('businesses').update(row).eq('id', editing.id).select('id').single()
          : await supabase.from('businesses').insert({ ...row, owner_id: ownerId }).select('id').single();
        // Agar profiles row missing ho to pehle profile bana ke retry karo
        if (!editing && res.error?.message?.includes('foreign key')) {
          await supabase.from('profiles').upsert({
            id: ownerId,
            phone: session?.user?.phone ?? null,
            role: profile?.role ?? 'msme',
            onboarded: true,
          });
          res = await supabase.from('businesses').insert({ ...row, owner_id: ownerId }).select('id').single();
        }
        if (res.error || !res.data?.id) {
          setSaving(false);
          const msg = res.error?.message ?? t('error');
          if (msg.includes('CLIENT_LIMIT')) return Alert.alert(t('error'), t('clientLimit'));
          if (msg.includes('KEYWORD_LIMIT')) return Alert.alert(t('error'), t('keywordLimitErr').replace('{n}', String(kwLimit)));
          return Alert.alert(t('error'), msg);
        }
        bizId = res.data.id as string;
        supabase.functions.invoke('match-now', { body: { business_id: bizId } }).catch(() => null);
      }
      await refresh();
      await setActive(bizId);
      setSaving(false);
      if (firstEver) router.replace('/welcome');     // Seedha trial welcome screen par bhejo (splash nahi)
      else if (router.canGoBack()) router.back();
      else router.replace('/(tabs)');
    } catch (e) {
      setSaving(false);
      Alert.alert(t('error'), (e as Error)?.message ?? t('error'));
    }
  };

  const opt = (arr: readonly string[], prefix: string) => arr.map((v) => ({ value: v, label: t(k(prefix + v)) }));
  const kwCount = list(keywords).length;

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        {firstEver ? <Text style={font.tiny}>{t('regStep')} 3/3</Text> : null}
        <Text style={font.h1}>{isClient ? t('clientTitle') : firstEver ? t('bizTitle') : t('companyProfile')}</Text>
        <Text style={font.small}>{t('bizSub')}</Text>
      </View>
      {!firstEver ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={font.h3}>{t('completeness')}</Text>
            <Text style={[font.h3, { color: completeness >= 80 ? colors.green : colors.amber }]}>{completeness}%</Text>
          </View>
          <Progress value={completeness} />
          <Text style={font.small}>{t('completeHint')}</Text>
        </Card>
      ) : null}

      <Section title={t('secWork')} icon="briefcase-outline" initiallyOpen>
        <Field label={t('bizName')} value={f.name ?? ''} onChangeText={set('name')} placeholder="Sharma Furniture" />
        <Field label={t('whatsapp')} value={whatsapp} onChangeText={(v) => setWhatsapp(digits(v).slice(0, 10))} keyboardType="phone-pad" maxLength={10} placeholder="98XXXXXXXX" />
        <Field label={`${t('keywords')} (${kwCount}/${kwLimit})`} hint={features?.tier === 'trial' ? `${t('keywordsHint')} · ${t('trialKwNote')}` : t('keywordsHint')}
          value={keywords} onChangeText={setKeywords} multiline placeholder="furniture, almirah" />
        {kwCount > kwLimit ? <Text style={{ color: colors.red, fontSize: 13 }}>{t('keywordLimitErr').replace('{n}', String(kwLimit))}</Text> : null}
        <Field label={t('exclude')} hint={t('excludeHint')} value={exclude} onChangeText={setExclude} />
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '600' }}>{t('sources')}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Chip label="GeM" active={sources.includes('GEM')} onPress={() => toggleSource('GEM')} />
            <Chip label="UP e-Tender" active={sources.includes('UP')} onPress={() => toggleSource('UP')} />
          </View>
        </View>
        <Field label={t('maxValue')} hint={t('maxValueHint')} value={f.max_value_lakh ?? ''} onChangeText={set('max_value_lakh')} keyboardType="decimal-pad" placeholder="10" />
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '600' }}>{t('businessTypes')}</Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {BIZ_TYPES.map((b) => <Chip key={b} label={t(k('bt_' + b))} active={bizTypes.includes(b)} onPress={() => toggle(bizTypes, setBizTypes, b)} />)}
          </View>
        </View>
        {firstEver ? (
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ flex: 1 }}><Field label={t('turnover')} value={f.turnover_y1 ?? ''} onChangeText={set('turnover_y1')} keyboardType="decimal-pad" placeholder="50" /></View>
            <View style={{ flex: 1 }}><Field label={t('experience')} value={f.experience_years ?? ''} onChangeText={set('experience_years')} keyboardType="decimal-pad" placeholder="3" /></View>
          </View>
        ) : null}
        {firstEver ? <Toggle label={t('isMse')} value={isMse} onChange={setIsMse} /> : null}
      </Section>

      {firstEver ? <Text style={[font.small, { textAlign: 'center' }]}>{t('laterDetails')}</Text> : (
        <>
          <Section title={t('secBasic')} icon="business-outline">
            <Field label={t('legalName')} value={f.legal_name ?? ''} onChangeText={set('legal_name')} />
            <Select label={t('firmType')} value={firmType} onChange={setFirmType} options={opt(FIRM_TYPES, 'ft_')} placeholder={t('select')} />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label={t('estYear')} value={f.established_year ?? ''} onChangeText={(v) => set('established_year')(digits(v).slice(0, 4))} keyboardType="number-pad" placeholder="2015" /></View>
              <View style={{ flex: 1 }}><Field label={t('employees')} value={f.employees ?? ''} onChangeText={(v) => set('employees')(digits(v))} keyboardType="number-pad" placeholder="12" /></View>
            </View>
            <Field label={t('products')} value={f.products ?? ''} onChangeText={set('products')} multiline placeholder="Steel almirah, racks, office chairs — own factory in Kanpur" />
          </Section>

          <Section title={t('secReg')} icon="document-text-outline">
            <Field label={t('gstin')} value={f.gstin ?? ''} onChangeText={(v) => set('gstin')(v.toUpperCase())} autoCapitalize="characters" maxLength={15} placeholder="09ABCDE1234F1Z5" />
            <Field label={t('pan')} value={f.pan ?? ''} onChangeText={(v) => set('pan')(v.toUpperCase())} autoCapitalize="characters" maxLength={10} placeholder="ABCDE1234F" />
            <Field label={t('udyam')} value={f.udyam ?? ''} onChangeText={(v) => set('udyam')(v.toUpperCase())} autoCapitalize="characters" placeholder="UDYAM-UP-43-0012345" />
            <Select label={t('msmeCategory')} value={msmeCat} onChange={setMsmeCat} options={opt(MSME_CATS, 'mc_')} placeholder={t('select')} />
            <Select label={t('ownerCategory')} value={ownerCat} onChange={setOwnerCat} options={opt(OWNER_CATS, 'oc_')} placeholder={t('select')} />
            <Field label={t('gemSellerId')} value={f.gem_seller_id ?? ''} onChangeText={set('gem_seller_id')} />
            <Field label={t('cin')} value={f.cin ?? ''} onChangeText={(v) => set('cin')(v.toUpperCase())} autoCapitalize="characters" />
            <Field label={t('dpiit')} value={f.dpiit_number ?? ''} onChangeText={set('dpiit_number')} />
            <Toggle label={t('isMse')} value={isMse} onChange={setIsMse} />
            <Toggle label={t('isStartup')} value={isStartup} onChange={setIsStartup} />
          </Section>

          <Section title={t('secContact')} icon="location-outline">
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label={t('contactPerson')} value={f.contact_person ?? ''} onChangeText={set('contact_person')} /></View>
              <View style={{ flex: 1 }}><Field label={t('designation')} value={f.designation ?? ''} onChangeText={set('designation')} placeholder="Proprietor" /></View>
            </View>
            <Field label={t('email')} value={f.email ?? ''} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" />
            <Field label={t('phoneAlt')} value={f.phone_alt ?? ''} onChangeText={(v) => set('phone_alt')(digits(v).slice(0, 10))} keyboardType="phone-pad" maxLength={10} />
            <Field label={t('address')} value={f.address ?? ''} onChangeText={set('address')} multiline />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label={t('city')} value={f.city ?? ''} onChangeText={set('city')} /></View>
              <View style={{ flex: 1 }}><Field label={t('district')} value={f.district ?? ''} onChangeText={set('district')} /></View>
            </View>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 3 }}><Select label={t('state')} value={state} onChange={setState} options={STATES.map((s) => ({ value: s, label: s }))} placeholder={t('select')} searchPlaceholder={t('search')} /></View>
              <View style={{ flex: 2 }}><Field label={t('pincode')} value={f.pincode ?? ''} onChangeText={(v) => set('pincode')(digits(v).slice(0, 6))} keyboardType="number-pad" /></View>
            </View>
          </Section>

          <Section title={t('secFinance')} icon="trending-up-outline">
            <Field label={t('turnoverY1')} value={f.turnover_y1 ?? ''} onChangeText={set('turnover_y1')} keyboardType="decimal-pad" />
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label={t('turnoverY2')} value={f.turnover_y2 ?? ''} onChangeText={set('turnover_y2')} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label={t('turnoverY3')} value={f.turnover_y3 ?? ''} onChangeText={set('turnover_y3')} keyboardType="decimal-pad" /></View>
            </View>
            {avgTurnover != null ? <Text style={font.small}>{t('avgTurnover')}: <Text style={{ fontWeight: '700', color: colors.text }}>₹{avgTurnover} L</Text></Text> : null}
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <View style={{ flex: 1 }}><Field label={t('netWorth')} value={f.net_worth_lakh ?? ''} onChangeText={set('net_worth_lakh')} keyboardType="decimal-pad" /></View>
              <View style={{ flex: 1 }}><Field label={t('experience')} value={f.experience_years ?? ''} onChangeText={set('experience_years')} keyboardType="decimal-pad" /></View>
            </View>
          </Section>

          <Section title={t('secCert')} icon="ribbon-outline" right={certs.length ? String(certs.length) : undefined}>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {CERTS.map((c) => <Chip key={c} label={c} active={certs.includes(c)} onPress={() => toggle(certs, setCerts, c)} />)}
            </View>
          </Section>

          <Section title={t('preferredStates')} icon="map-outline" right={prefStates.length ? String(prefStates.length) : undefined}>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {STATES.map((s) => <Chip key={s} label={s} active={prefStates.includes(s)} onPress={() => toggle(prefStates, setPrefStates, s)} />)}
            </View>
          </Section>

          <Section title={t('secOrders')} icon="trophy-outline" right={orders.length ? String(orders.length) : undefined}>
            {orders.map((o, i) => (
              <View key={i} style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <Field label={t('orderBuyer')} value={o.buyer} onChangeText={(v) => setOrders(orders.map((x, j) => (j === i ? { ...x, buyer: v } : x)))} />
                <Field label={t('orderItem')} value={o.item} onChangeText={(v) => setOrders(orders.map((x, j) => (j === i ? { ...x, item: v } : x)))} />
                <View style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-end' }}>
                  <View style={{ flex: 1 }}><Field label={t('orderValue')} value={o.value_lakh?.toString() ?? ''} keyboardType="decimal-pad" onChangeText={(v) => setOrders(orders.map((x, j) => (j === i ? { ...x, value_lakh: num(v) } : x)))} /></View>
                  <View style={{ flex: 1 }}><Field label={t('orderYear')} value={o.year?.toString() ?? ''} keyboardType="number-pad" onChangeText={(v) => setOrders(orders.map((x, j) => (j === i ? { ...x, year: num(digits(v).slice(0, 4)) } : x)))} /></View>
                  <Pressable accessibilityLabel={t('remove')} onPress={() => setOrders(orders.filter((_, j) => j !== i))} style={{ padding: 12 }}>
                    <Ionicons name="trash-outline" size={20} color={colors.red} />
                  </Pressable>
                </View>
              </View>
            ))}
            <Button title={t('addOrder')} icon="add" variant="secondary" onPress={() => setOrders([...orders, { buyer: '', item: '', value_lakh: null, year: null }])} />
          </Section>

          <Section title={t('secBank')} icon="card-outline">
            <Field label={t('bankName')} value={f.bank_name ?? ''} onChangeText={set('bank_name')} />
            <Field label={t('ifsc')} value={f.ifsc ?? ''} onChangeText={(v) => set('ifsc')(v.toUpperCase())} autoCapitalize="characters" maxLength={11} placeholder="SBIN0001234" />
          </Section>

          <Section title={t('secAlerts')} icon="notifications-outline" initiallyOpen={isClient}>
            <Toggle label={t('waAlerts')} value={waAlerts} onChange={setWaAlerts} />
            {isClient ? (
              <>
                <Toggle label={t('clientAlerts')} value={clientAlerts} onChange={setClientAlerts} />
                <Text style={font.small}>{t('clientAlertsSub')}</Text>
              </>
            ) : null}
            <Field label={t('notes')} hint={t('notesHint')} value={f.notes ?? ''} onChangeText={set('notes')} multiline />
          </Section>
        </>
      )}

      <Button title={t('save')} onPress={save} loading={saving} variant="saffron" icon="checkmark" />
    </Screen>
  );
}
