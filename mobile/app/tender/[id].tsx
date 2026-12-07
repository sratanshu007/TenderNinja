import Ionicons from '@expo/vector-icons/Ionicons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, Text, View } from 'react-native';
import { DaysLeft, parseMatchReason, sourceLabel, VerdictBadge } from '@/components/TenderCard';
import { Badge, Button, Card, Chip, Empty, Field, Loading, Row, Screen, ScoreRing } from '@/components/ui';
import { backendFetch, resolveBackendUrl } from '@/lib/backendApi';
import { baseLang } from '@/lib/languages';
import { fetchServices, requestService, svcName, svcPrice } from '@/lib/services';
import { dateIN, inr } from '@/lib/format';
import { fetchMatch, updateMatchStatusOrNote } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { Features, Match, Service } from '@/lib/supabase';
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
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [pdfDownloadPath, setPdfDownloadPath] = useState<string | null>(null);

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
    const [rq, svc] = await Promise.all([
      backendFetch<{ items: { service_code: string; status: string }[] }>(
        `/api/service-requests?tender_id=${encodeURIComponent(mm.tenders.id)}&business_id=${encodeURIComponent(mm.business_id)}`,
      ).catch(() => ({ items: [] })),
      fetchServices(),
    ]);
    const codes = (rq.items ?? [])
      .filter((r) => ['new', 'contacted', 'in_progress', 'done'].includes(r.status))
      .map((r) => r.service_code);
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
    backendFetch<{ reason: string | null; summary: string | null }>('/api/translate', {
      method: 'POST',
      body: JSON.stringify({ match_id: m.id, lang }),
    })
      .then((data) => { if (alive && data) setTr(data); })
      .catch(() => null)
      .finally(() => alive && setTranslating(false));
    return () => { alive = false; };
  }, [m?.id, lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  const fetchBackendDetails = useCallback(async (tdCur: Match['tenders']) => {
    const tenderKey = tdCur.id || tdCur.external_id;
    if (!tenderKey) return;
    setDetailsLoading(true);
    setDetailsError(null);
    try {
      const d = await backendFetch<{
        est_value?: number | null;
        emd?: number | null;
        turnover_req_lakh?: number | null;
        experience_req_years?: number | null;
        mse_exemption?: boolean | null;
        startup_exemption?: boolean | null;
        mse_preference?: boolean | null;
        past_performance_pct?: number | null;
        bid_offer_validity_days?: number | null;
        ra_qualification_rule?: string | null;
        parent_bid_id?: string | null;
        parent_bid_number?: string | null;
        from_parent_bid?: boolean | null;
        source_pdf_url?: string | null;
        pdf_download_path?: string | null;
        documents?: string[];
        summary_hi?: string | null;
        summary_en?: string | null;
        extraction_meta?: Record<string, unknown> | null;
      }>(`/api/tenders/${encodeURIComponent(tenderKey)}/details`, { timeoutMs: 25000 });

      if (d.pdf_download_path) setPdfDownloadPath(d.pdf_download_path);
      setM((cur) =>
        cur
          ? {
            ...cur,
            tenders: {
              ...cur.tenders,
              est_value: cur.tenders.est_value ?? d.est_value ?? null,
              emd: cur.tenders.emd ?? d.emd ?? null,
              turnover_req_lakh: cur.tenders.turnover_req_lakh ?? d.turnover_req_lakh ?? null,
              experience_req_years: cur.tenders.experience_req_years ?? d.experience_req_years ?? null,
              mse_exemption:
                cur.tenders.mse_exemption !== null && cur.tenders.mse_exemption !== undefined
                  ? cur.tenders.mse_exemption
                  : (d.mse_exemption ?? null),
              startup_exemption:
                cur.tenders.startup_exemption !== null && cur.tenders.startup_exemption !== undefined
                  ? cur.tenders.startup_exemption
                  : (d.startup_exemption ?? null),
              mse_preference:
                cur.tenders.mse_preference !== null && cur.tenders.mse_preference !== undefined
                  ? cur.tenders.mse_preference
                  : (d.mse_preference ?? null),
              past_performance_pct: cur.tenders.past_performance_pct ?? d.past_performance_pct ?? null,
              bid_offer_validity_days: cur.tenders.bid_offer_validity_days ?? d.bid_offer_validity_days ?? null,
              ra_qualification_rule: cur.tenders.ra_qualification_rule ?? d.ra_qualification_rule ?? null,
              parent_bid_id: cur.tenders.parent_bid_id ?? d.parent_bid_id ?? null,
              parent_bid_number: cur.tenders.parent_bid_number ?? d.parent_bid_number ?? null,
              from_parent_bid: cur.tenders.from_parent_bid ?? d.from_parent_bid ?? null,
              source_pdf_url: cur.tenders.source_pdf_url ?? d.source_pdf_url ?? null,
              extraction_meta: d.extraction_meta ?? cur.tenders.extraction_meta ?? null,
              documents: cur.tenders.documents?.length
                ? cur.tenders.documents
                : Array.isArray(d.documents)
                  ? d.documents
                  : [],
              summary_hi: typeof d.summary_hi === 'string' && d.summary_hi ? d.summary_hi : cur.tenders.summary_hi,
              summary_en: typeof d.summary_en === 'string' && d.summary_en ? d.summary_en : cur.tenders.summary_en,
            },
          }
          : cur,
      );
    } catch (err) {
      const msg = (err as Error)?.name === 'AbortError' ? 'Request timed out' : ((err as Error)?.message ?? t('detailsFailed'));
      setDetailsError(msg);
    } finally {
      setDetailsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (!m) return;
    const tdCur = m.tenders;
    const hasGemDoc = Boolean(tdCur.link?.match(/showbidDocument\/(\d+)/) || tdCur.external_id?.startsWith('GEM/'));
    if (!hasGemDoc) return;
    fetchBackendDetails(tdCur);
  }, [m?.id]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const summary = tr?.summary ?? (bl === 'hi' ? (td.summary_hi ?? td.summary_en) : (td.summary_en ?? td.summary_hi));
  const fallbackSummaryLines = [
    td.title ? `• ${bl === 'hi' ? 'सामान/सेवा' : 'Item'}: ${td.title}` : null,
    td.quantity ? `• ${bl === 'hi' ? 'मात्रा' : 'Quantity'}: ${/^\d+$/.test(String(td.quantity).trim()) ? Number(td.quantity).toLocaleString('en-IN') : td.quantity}` : null,
    (td.department || td.organisation) ? `• ${bl === 'hi' ? 'खरीदार' : 'Buyer'}: ${td.department || td.organisation}` : null,
    td.est_value != null ? `• ${bl === 'hi' ? 'अनुमानित मूल्य' : 'Estimated Value'}: ${inr(td.est_value, lang)}` : null,
    td.emd != null ? `• EMD: ${inr(td.emd, lang)}` : null,
  ].filter(Boolean) as string[];
  const displaySummary = summary || (fallbackSummaryLines.length ? fallbackSummaryLines.join('\n') : null);
  const reason = tr?.reason ?? ((bl === 'hi' ? m.reason_hi : m.reason_en) ?? m.reason_hi);
  const parsedReason = parseMatchReason(reason, m.verdict, bl === 'hi');
  const rawPortal = td.link ?? (td.source === 'GEM' ? `https://bidplus.gem.gov.in/all-bids` : td.source === 'UP' ? 'https://etender.up.nic.in/nicgep/app' : null);
  const backendBase = resolveBackendUrl();
  const gemDocLink = td.link?.match(/^https:\/\/bidplus\.gem\.gov\.in\/showbidDocument\/\d+/)?.[0] ?? null;
  const portalUrl = gemDocLink ?? rawPortal;
  // Signed backend link when details loaded; otherwise GeM's own document link
  // (an unsigned backend link opened in a browser has no login token and fails with 401).
  const pdfUrl = backendBase && pdfDownloadPath ? `${backendBase}${pdfDownloadPath}` : gemDocLink;
  const meta = (td.extraction_meta ?? {}) as Record<string, unknown>;
  const pastPerf = td.past_performance_pct ?? (typeof meta.past_performance_pct === 'number' ? meta.past_performance_pct : null);
  const bidValidity = td.bid_offer_validity_days ?? (typeof meta.bid_offer_validity_days === 'number' ? meta.bid_offer_validity_days : null);
  const raQualRule = td.ra_qualification_rule ?? (typeof meta.ra_qualification_rule === 'string' ? meta.ra_qualification_rule : null);
  const parentBidNo = td.parent_bid_number ?? (typeof meta.parent_bid_number === 'string' ? meta.parent_bid_number : null);
  const fromParentBid = Boolean(td.from_parent_bid ?? meta.from_parent_bid);
  const bidSvc = services.find((x) => x.code === 'bid_filing');
  const otherSvc = services.filter((x) => x.code !== 'bid_filing');

  const setStatus = async (status: Match['status']) => {
    const prev = m.status;
    const next = prev === status ? 'new' : status;
    setM({ ...m, status: next });
    try {
      await updateMatchStatusOrNote(m, { status: next });
    } catch {
      setM({ ...m, status: prev });
    }
  };
  const setFeedback = async (f: -1 | 1) => {
    const prev = m.feedback;
    const next = prev === f ? 0 : f;
    setM({ ...m, feedback: next });
    try {
      await updateMatchStatusOrNote(m, { feedback: next });
      if (next !== 0) Alert.alert('🙏', t('feedbackThanks'));
    } catch {
      setM({ ...m, feedback: prev });
    }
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
    try {
      await updateMatchStatusOrNote(m, { note: note.trim() || null });
      Alert.alert('✓', t('noteSaved'));
    } catch (e) {
      Alert.alert(t('error'), (e as Error)?.message ?? t('error'));
    }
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
          <View style={{ flex: 1, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Text style={font.tiny}>{m.score != null ? t('score') : t('whyThis')}</Text>
              {m.score != null ? (
                <Badge
                  label={m.score >= 80 ? 'High Match' : m.score >= 55 ? 'Good Match' : 'Low Match'}
                  tone={m.score >= 70 ? 'green' : m.score >= 45 ? 'amber' : 'red'}
                />
              ) : null}
            </View>
            <Text style={[font.body, { fontWeight: '700', lineHeight: 21, color: colors.navy }]}>{parsedReason.headline}</Text>
            {parsedReason.keywords.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                {parsedReason.keywords.map((kw) => (
                  <View key={kw} style={{ backgroundColor: '#EEF3FA', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: colors.navy2 }}>{kw}</Text>
                  </View>
                ))}
              </View>
            ) : null}
            {translating ? <Text style={font.tiny}>{t('translating')}</Text> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, borderTopWidth: 1, borderTopColor: '#EEF1F6' }}>
          <Text style={font.small}>{t('closes')}: <Text style={{ fontWeight: '700', color: colors.text }}>{dateIN(td.end_date)}</Text></Text>
          <DaysLeft iso={td.end_date} />
        </View>
      </Card>

      {displaySummary ? (
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={font.h3}>{t('summary')}</Text>
            <Badge label={td.source === 'GEM' ? 'GeM Bid' : sourceLabel(td.source)} tone="navy" />
          </View>
          <SummaryContent text={displaySummary} />
        </Card>
      ) : null}

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={font.h3}>{t('conditions')}</Text>
          {detailsLoading ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <ActivityIndicator size="small" color={colors.saffron} />
              <Text style={[font.tiny, { color: colors.sub }]}>{t('loadingDetails')}</Text>
            </View>
          ) : null}
        </View>
        {detailsError ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: colors.saffronSoft, padding: 8, borderRadius: radius.sm }}>
            <Text style={[font.tiny, { flex: 1 }]}>{t('detailsFailed')}: {detailsError}</Text>
            <Pressable onPress={() => fetchBackendDetails(td)}>
              <Text style={[font.tiny, { fontWeight: '700', color: colors.saffron }]}>{t('retry')}</Text>
            </Pressable>
          </View>
        ) : null}
        {fromParentBid || parentBidNo ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.saffronSoft, padding: 8, borderRadius: radius.sm }}>
            <Ionicons name="git-branch-outline" size={16} color={colors.saffron} />
            <Text style={[font.tiny, { flex: 1 }]}>
              {fromParentBid ? t('parentSourceNote') : t('parentBidNo')}
              {parentBidNo ? ` (${parentBidNo})` : ''}
            </Text>
          </View>
        ) : null}
        <Row icon="pricetag-outline" label={t('estValue')} value={td.est_value != null ? inr(td.est_value, lang) : t('notSpecified')} />
        <Row icon="wallet-outline" label={t('emd')} value={td.emd != null ? inr(td.emd, lang) : meta.emd_required === false ? t('no') : t('notSpecified')} />
        <Row icon="trending-up-outline" label={t('turnoverReq')} value={td.turnover_req_lakh != null ? `₹${td.turnover_req_lakh} L` : t('notSpecified')} />
        <Row icon="ribbon-outline" label={t('expReq')} value={td.experience_req_years != null ? `${td.experience_req_years} ${td.experience_req_years === 1 ? 'Year' : 'Years'}` : t('notSpecified')} />
        <Row icon="shield-checkmark-outline" label={t('mseExempt')} value={yn(td.mse_exemption)} />
        <Row icon="rocket-outline" label={t('startupExempt')} value={yn(td.startup_exemption)} />
        <Row icon="star-outline" label={t('msePref')} value={yn(td.mse_preference)} />
        <Row icon="analytics-outline" label={t('pastPerf')} value={pastPerf != null ? `${pastPerf}%` : t('notSpecified')} />
        <Row icon="time-outline" label={t('bidValidity')} value={bidValidity != null ? `${bidValidity} Days` : t('notSpecified')} />
        {raQualRule ? <Row icon="layers-outline" label={t('raQualRule')} value={raQualRule} /> : null}
        {parentBidNo ? <Row icon="git-merge-outline" label={t('parentBidNo')} value={parentBidNo} /> : null}
        {td.quantity ? <Row icon="cube-outline" label={t('quantity')} value={/^\d+$/.test(String(td.quantity).trim()) ? Number(td.quantity).toLocaleString('en-IN') : String(td.quantity)} /> : null}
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

function cleanSummaryText(s: string) {
  return s
    .replace(/\*\*/g, '')
    .replace(/^#{1,4}\s*/gm, '')
    .replace(/\s+,/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function SummaryContent({ text }: { text: string }) {
  const [expandedItems, setExpandedItems] = useState(false);
  const [expandedText, setExpandedText] = useState(false);

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^📋\s*(GeM bid summary|GeM बिड सारांश)$/i.test(l));

  if (!lines.length) {
    const clean = cleanSummaryText(text);
    const isLong = clean.length > 280;
    const shown = isLong && !expandedText ? `${clean.slice(0, 260).trim()}…` : clean;
    return (
      <View style={{ gap: 6 }}>
        <Text style={[font.body, { fontSize: 13.5, lineHeight: 20, color: colors.text }]}>{shown}</Text>
        {isLong ? (
          <Pressable onPress={() => setExpandedText((v) => !v)} style={{ alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.navy2 }}>
              {expandedText ? 'Show less ▴' : 'Read more ▾'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const maxLines = 8;
  const hasManyLines = lines.length > maxLines;
  const visibleLines = hasManyLines && !expandedText ? lines.slice(0, maxLines) : lines;

  return (
    <View style={{ gap: 8, marginTop: 4 }}>
      {visibleLines.map((rawLine, idx) => {
        const line = cleanSummaryText(rawLine.replace(/^[•\-–*]\s*/, ''));
        const colonIdx = line.indexOf(':');
        const hasKeyVal = colonIdx > 0 && colonIdx < 28 && !/^https?$/i.test(line.slice(0, colonIdx).trim());

        if (hasKeyVal) {
          const label = line.slice(0, colonIdx).trim();
          const val = line.slice(colonIdx + 1).trim();
          const isItemRow = /^(item|items|सामान\/सेवा|सामान)$/i.test(label);
          const itemParts = isItemRow ? val.split(/,\s+/).map((p) => p.trim()).filter(Boolean) : [];

          if (isItemRow && itemParts.length > 1) {
            const limit = 5;
            const hasMoreItems = itemParts.length > limit;
            const visibleParts = hasMoreItems && !expandedItems ? itemParts.slice(0, limit) : itemParts;
            return (
              <View key={idx} style={{ backgroundColor: '#F6F8FC', borderRadius: radius.md, padding: 11, gap: 6, borderWidth: 1, borderColor: colors.border }}>
                <Text style={[font.tiny, { textTransform: 'uppercase', letterSpacing: 0.4, color: colors.navy }]}>
                  {label} ({itemParts.length})
                </Text>
                <View style={{ gap: 4 }}>
                  {visibleParts.map((part, pIdx) => (
                    <View key={pIdx} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 7 }}>
                      <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: colors.saffron, marginTop: 6.5 }} />
                      <Text style={[font.body, { flex: 1, fontSize: 13, lineHeight: 19, color: colors.text }]}>{part}</Text>
                    </View>
                  ))}
                </View>
                {hasMoreItems ? (
                  <Pressable onPress={() => setExpandedItems((v) => !v)} style={{ alignSelf: 'flex-start', paddingTop: 2 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.navy2 }}>
                      {expandedItems ? 'Show fewer items ▴' : `+ ${itemParts.length - limit} more items ▾`}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            );
          }

          if (val.length > 30) {
            return (
              <View key={idx} style={{ gap: 3, paddingVertical: 6, borderBottomWidth: idx < visibleLines.length - 1 ? 1 : 0, borderBottomColor: '#EEF1F6' }}>
                <Text style={[font.small, { fontSize: 12.5, color: colors.sub }]}>{label}</Text>
                <Text style={[font.body, { fontSize: 13.5, lineHeight: 19, fontWeight: '600', color: colors.navy }]}>{val}</Text>
              </View>
            );
          }

          return (
            <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, paddingVertical: 6, borderBottomWidth: idx < visibleLines.length - 1 ? 1 : 0, borderBottomColor: '#EEF1F6' }}>
              <Text style={[font.small, { fontSize: 13, color: colors.sub, minWidth: 90 }]}>{label}</Text>
              <Text style={[font.body, { flex: 1, fontSize: 13.5, lineHeight: 19, fontWeight: '600', textAlign: 'right', color: colors.navy }]}>{val}</Text>
            </View>
          );
        }

        const emdMatch = line.match(/^(EMD)\s+(.+)$/i);
        if (emdMatch) {
          return (
            <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 6, borderBottomWidth: idx < visibleLines.length - 1 ? 1 : 0, borderBottomColor: '#EEF1F6' }}>
              <Text style={[font.small, { fontSize: 13, color: colors.sub }]}>EMD</Text>
              <Text style={[font.body, { fontSize: 13.5, fontWeight: '700', color: colors.navy }]}>{emdMatch[2]}</Text>
            </View>
          );
        }

        return (
          <View key={idx} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Ionicons name="checkmark-circle-outline" size={15} color={colors.navy2} style={{ marginTop: 3 }} />
            <Text style={[font.body, { flex: 1, fontSize: 13.5, lineHeight: 20, color: colors.text }]}>{line}</Text>
          </View>
        );
      })}
      {hasManyLines ? (
        <Pressable onPress={() => setExpandedText((v) => !v)} style={{ alignSelf: 'flex-start', paddingTop: 2 }}>
          <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.navy2 }}>
            {expandedText ? 'Show less ▴' : `Show all (${lines.length}) ▾`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}
