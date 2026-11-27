import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, Text, View } from 'react-native';
import { DaysLeft, sourceLabel, VerdictBadge } from '@/components/TenderCard';
import { Badge, Button, Card, Chip, Empty, Field, Loading, Row, Screen, ScoreRing } from '@/components/ui';
import { baseLang } from '@/lib/languages';
import { fetchServices, requestService, svcName, svcPrice } from '@/lib/services';
import { dateIN, inr } from '@/lib/format';
import { fetchMatch } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { supabase, type Features, type Match, type Service } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

const STATUS_KEY = { new: 'interested', interested: 'interested', applied: 'applied', skipped: 'skip', won: 'won', lost: 'lost' } as const;

export default function TenderDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang, profile, businesses } = useSession();
  const [m, setM] = useState<Match | null>(null);
  const [bidSent, setBidSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [features, setFeatures] = useState<Features | null>(null);
  const [services, setServices] = useState<Service[]>([]);
  const [sent, setSent] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [tr, setTr] = useState<{ reason: string | null; summary: string | null } | null>(null);
  const [translating, setTranslating] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    let mm: Match | null = null;
    try {
      const r = await fetchMatch(id);
      mm = r.item;
      setFeatures(r.features);
      if (!mm) setFailed(true);
    } catch {
      mm = null;
      setFailed(true);
    }
    setM(mm);
    if (!mm) return;
    setNote(mm.note ?? '');
    const [{ data: rq }, svc] = await Promise.all([
      supabase.from('service_requests').select('service_code').eq('tender_id', mm.tenders.id).eq('business_id', mm.business_id).in('status', ['new', 'contacted', 'in_progress', 'done']),
      fetchServices(),
    ]);
    const codes = (rq ?? []).map((r) => r.service_code as string);
    setSent(codes);
    setBidSent(codes.includes('bid_filing'));
    setServices(svc.filter((x) => x.needs_tender));
  }, [id]);

  // Regional bhasha: summary + reason us bhasha me (server pe cache)
  useEffect(() => {
    setTr(null);
    if (!m || lang === 'hi' || lang === 'en') return;
    if (!m.reason_en && !m.reason_hi && !m.tenders.summary_en && !m.tenders.summary_hi) return;
    let alive = true;
    setTranslating(true);
    supabase.functions.invoke('translate', { body: { match_id: m.id, lang } })
      .then(({ data }) => { if (alive && data) setTr(data as { reason: string | null; summary: string | null }); })
      .finally(() => alive && setTranslating(false));
    return () => { alive = false; };
  }, [m?.id, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);
  if (failed) {
    return (
      <Screen>
        <Empty icon="alert-circle-outline" title={t('error')}>
          <Button title={t('retry')} onPress={load} variant="saffron" style={{ alignSelf: 'stretch' }} />
          <Button title={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} variant="secondary" style={{ alignSelf: 'stretch' }} />
        </Empty>
      </Screen>
    );
  }
  if (!m) return <Loading />;
  const td = m.tenders;
  const biz = businesses.find((b) => b.id === m.business_id);
  const yn = (v: boolean | null) => (v == null ? t('unknown') : v ? t('yes') : t('no'));
  const bl = baseLang(lang);
  const summary = tr?.summary ?? ((bl === 'hi' ? td.summary_hi : td.summary_en) ?? td.summary_hi ?? td.summary_en);
  const reason = tr?.reason ?? ((bl === 'hi' ? m.reason_hi : m.reason_en) ?? m.reason_hi);
  const rawPortal = td.link ?? (td.source === 'GEM' ? `https://bidplus.gem.gov.in/all-bids` : td.source === 'UP' ? 'https://etender.up.nic.in/nicgep/app' : null);
  const gemBidId = rawPortal?.match(/showbidDocument\/(\d+)/)?.[1];
  const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
  const portalUrl = td.source === 'GEM' ? 'https://bidplus.gem.gov.in/all-bids' : rawPortal;
  const pdfUrl = gemBidId
    ? (devHost ? `http://${devHost}:3000/api/tenders/pdf?id=${gemBidId}&download=1` : rawPortal)
    : null;
  const bidSvc = services.find((x) => x.code === 'bid_filing');
  const otherSvc = services.filter((x) => x.code !== 'bid_filing');

  const setStatus = async (status: Match['status']) => {
    const next = m.status === status ? 'new' : status;
    setM({ ...m, status: next });
    await supabase.from('matches').update({ status: next }).eq('id', m.id);
  };
  const setFeedback = async (f: -1 | 1) => {
    const next = m.feedback === f ? 0 : f;
    setM({ ...m, feedback: next });
    await supabase.from('matches').update({ feedback: next }).eq('id', m.id);
    if (next !== 0) Alert.alert('🙏', t('feedbackThanks'));
  };
  const askService = async (code: string) => {
    if (!profile) return;
    setBusy(true);
    const r = await requestService({ service_code: code, business_id: m.business_id, tender_id: td.id, requested_by: profile.id });
    setBusy(false);
    if (!r.ok && r.error !== 'DUP') return Alert.alert(t('error'), r.error);
    setSent((c) => [...c, code]);
    if (code === 'bid_filing') setBidSent(true);
    Alert.alert('✓', r.ok ? t('bidSevaDone') : t('alreadyRequested'));
  };
  const saveNote = async () => {
    const { error } = await supabase.from('matches').update({ note: note.trim() || null }).eq('id', m.id);
    Alert.alert(error ? t('error') : '✓', error ? error.message : t('noteSaved'));
  };
  const sendToClient = () => {
    if (!biz?.whatsapp) return;
    const msg = `${td.title}\n${[td.department, td.organisation].filter(Boolean).join(' / ')}\n${t('closes')}: ${dateIN(td.end_date)}\n${t('tenderId')}: ${td.external_id}\n${rawPortal ?? ''}`;
    Linking.openURL(`https://wa.me/${biz.whatsapp}?text=${encodeURIComponent(msg)}`);
  };

  const StatusBtn = ({ s, icon }: { s: Match['status']; icon: React.ComponentProps<typeof Ionicons>['name'] }) => (
    <Pressable onPress={() => setStatus(s)} style={{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 12, borderRadius: radius.md, borderWidth: 1, borderColor: m.status === s ? colors.navy : colors.border, backgroundColor: m.status === s ? colors.navy : colors.white }}>
      <Ionicons name={icon} size={20} color={m.status === s ? colors.white : colors.navy} />
      <Text style={{ fontSize: 12, fontWeight: '700', color: m.status === s ? colors.white : colors.navy }}>{t(STATUS_KEY[s])}</Text>
    </Pressable>
  );

  return (
    <Screen>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        <Badge label={sourceLabel(td.source)} />
        <VerdictBadge verdict={m.verdict} />
        {td.corrigendum_at ? <Badge label={`${t('dateChanged')}: ${dateIN(td.prev_end_date)} → ${dateIN(td.end_date)}`} tone="saffron" /> : null}
      </View>
      <Text style={[font.h2, { lineHeight: 27 }]}>{td.title}</Text>
      <Text style={font.small}>{[td.ministry, td.department, td.organisation].filter(Boolean).join(' / ')}</Text>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          {m.score != null ? <ScoreRing score={m.score} size={64} /> : null}
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={font.tiny}>{m.score != null ? t('score') : t('whyThis')}</Text>
            <Text style={[font.body, { fontWeight: '600' }]}>{reason}</Text>
            {translating ? <Text style={font.tiny}>{t('translating')}</Text> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={font.small}>{t('closes')}: <Text style={{ fontWeight: '700', color: colors.text }}>{dateIN(td.end_date)}</Text></Text>
          <DaysLeft iso={td.end_date} />
        </View>
      </Card>

      {summary ? (
        <Card>
          <Text style={font.h3}>{t('summary')}</Text>
          <Text style={font.body}>{summary}</Text>
        </Card>
      ) : features && !features.summary ? (
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="lock-closed-outline" size={20} color={colors.sub} />
          <Text style={[font.small, { flex: 1 }]}>{t('lockedSummary')}</Text>
        </Card>
      ) : null}

      <Card>
        <Text style={font.h3}>{t('conditions')}</Text>
        <Row icon="pricetag-outline" label={t('estValue')} value={inr(td.est_value, lang)} />
        <Row icon="wallet-outline" label={t('emd')} value={inr(td.emd, lang)} />
        <Row icon="trending-up-outline" label={t('turnoverReq')} value={td.turnover_req_lakh != null ? `₹${td.turnover_req_lakh} L` : '—'} />
        <Row icon="ribbon-outline" label={t('expReq')} value={td.experience_req_years != null ? `${td.experience_req_years}` : '—'} />
        <Row icon="shield-checkmark-outline" label={t('mseExempt')} value={yn(td.mse_exemption)} />
        <Row icon="star-outline" label={t('msePref')} value={yn(td.mse_preference)} />
        {td.quantity ? <Row icon="cube-outline" label={t('quantity')} value={td.quantity} /> : null}
        <Row icon="barcode-outline" label={t('tenderId')} value={td.external_id} />
      </Card>

      {td.documents?.length ? (
        <Card>
          <Text style={font.h3}>{t('documents')}</Text>
          {td.documents.map((d) => (
            <View key={d} style={{ flexDirection: 'row', gap: 8 }}>
              <Ionicons name="document-outline" size={16} color={colors.sub} />
              <Text style={[font.body, { flex: 1 }]}>{d}</Text>
            </View>
          ))}
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <StatusBtn s="interested" icon="bookmark-outline" />
        <StatusBtn s="applied" icon="checkmark-done-outline" />
        <StatusBtn s="skipped" icon="close-outline" />
      </View>
      {m.status === 'applied' || m.status === 'won' || m.status === 'lost' ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <StatusBtn s="won" icon="trophy-outline" />
          <StatusBtn s="lost" icon="sad-outline" />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title={'👍 ' + t('useful')} variant={m.feedback === 1 ? 'primary' : 'secondary'} onPress={() => setFeedback(1)} style={{ flex: 1 }} />
        <Button title={'👎 ' + t('notUseful')} variant={m.feedback === -1 ? 'primary' : 'secondary'} onPress={() => setFeedback(-1)} style={{ flex: 1 }} />
      </View>

      {portalUrl ? (
        <Button
          title={`${t('openTender')} · ${sourceLabel(td.source)}`}
          icon="open-outline"
          onPress={() =>
            Linking.openURL(portalUrl).catch((e) =>
              Alert.alert(t('error'), (e as Error)?.message ?? portalUrl)
            )
          }
        />
      ) : null}
      {pdfUrl ? (
        <Button
          title={t('downloadPdf')}
          icon="download-outline"
          variant="secondary"
          onPress={() =>
            Linking.openURL(pdfUrl).catch((e) =>
              Alert.alert(t('error'), (e as Error)?.message ?? pdfUrl)
            )
          }
        />
      ) : null}
      {profile?.role === 'consultant' && biz?.whatsapp ? (
        <Button title={t('sendToClient')} icon="logo-whatsapp" variant="secondary" onPress={sendToClient} />
      ) : null}

      <Card>
        <Text style={font.h3}>{t('note')}</Text>
        <Field label="" value={note} onChangeText={setNote} placeholder={t('notePh')} multiline />
        <Button title={t('save')} variant="secondary" icon="create-outline" onPress={saveNote} />
      </Card>

      <Card style={{ backgroundColor: colors.saffronSoft }}>
        <Text style={font.h3}>{t('bidSeva')}</Text>
        <Text style={font.small}>{bidSvc ? t('bidSevaSub').replace(/₹[\d,]+–[\d,]+/, svcPrice(bidSvc)) : t('bidSevaSub')}</Text>
        <Button title={bidSent ? '✓ ' + t('requested') : t('bidSeva')} disabled={bidSent} loading={busy} variant="saffron" icon="hand-right-outline" onPress={() => askService('bid_filing')} />
        {otherSvc.length ? (
          <>
            <Text style={[font.small, { fontWeight: '700', marginTop: 4 }]}>{t('moreHelp')}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {otherSvc.map((x) => (
                <Chip key={x.code} label={`${sent.includes(x.code) ? '✓ ' : ''}${svcName(x, lang)} · ${svcPrice(x)}`} active={sent.includes(x.code)}
                  onPress={() => !sent.includes(x.code) && askService(x.code)} />
              ))}
            </View>
          </>
        ) : null}
      </Card>
    </Screen>
  );
}
