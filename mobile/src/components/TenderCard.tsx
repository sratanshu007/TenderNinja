import { baseLang } from '@/lib/languages';
import Ionicons from '@expo/vector-icons/Ionicons';
import React from 'react';
import { Text, View } from 'react-native';
import { dateIN, daysLeft, inr } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { Match } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';
import { Badge, Card, ScoreRing } from './ui';

export const sourceLabel = (s: string) => ({ GEM: 'GeM', UP: 'UP e-Tender', CPPP: 'CPPP', MANUAL: 'Local' }[s] ?? s);

export function VerdictBadge({ verdict }: { verdict: Match['verdict'] }) {
  const { t } = useSession();
  if (verdict === 'eligible') return <Badge label={'✓ ' + t('eligible')} tone="green" />;
  if (verdict === 'maybe') return null; // no "? Check" badge: every shown tender is a match worth opening
  return <Badge label={t('notEligible')} tone="red" />;
}

export function DaysLeft({ iso }: { iso: string | null }) {
  const { t } = useSession();
  const d = daysLeft(iso);
  if (d == null) return null;
  const tone = d <= 0 ? colors.red : d <= 3 ? colors.red : d <= 7 ? colors.amber : colors.green;
  const label = d < 0 ? t('closed') : d === 0 ? t('today') : `${d} ${t('daysLeft')}`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Ionicons name="time-outline" size={14} color={tone} />
      <Text style={{ fontSize: 12, fontWeight: '700', color: tone }}>{label}</Text>
    </View>
  );
}

export function parseMatchReason(raw: string | null | undefined, verdict: Match['verdict'], isHi = false): {
  headline: string;
  keywords: string[];
} {
  const text = (raw ?? '').trim();
  if (!text) return { headline: '', keywords: [] };

  const quoted = text.match(/"([^"]+)"/);
  const keywords = quoted
    ? quoted[1].split(',').map((k) => k.trim()).filter(Boolean)
    : [];

  if (/failed mandatory|अनिवार्य शर्त/i.test(text)) {
    const cleaned = text.replace(/\(\d+\/100\)/g, '').replace(/\s{2,}/g, ' ').trim();
    return { headline: cleaned, keywords };
  }

  if (verdict === 'eligible') {
    return {
      headline: isHi ? 'आपके प्रोफ़ाइल के लिए मजबूत मैच' : 'Strong fit for your business profile',
      keywords,
    };
  }

  if (verdict === 'maybe') {
    return {
      headline: isHi ? 'अच्छा मैच — नीचे पात्रता शर्तें जांचें' : 'Good match — verify a few eligibility details',
      keywords,
    };
  }

  const cleaned = text.replace(/"([^"]+)"/g, '$1').replace(/\(\d+\/100\)/g, '').replace(/\s{2,}/g, ' ').trim();
  return { headline: cleaned, keywords };
}

export function TenderCard({ m, onPress }: { m: Match; onPress: () => void }) {
  const { t, lang } = useSession();
  const td = m.tenders;
  const buyer = [td.department, td.organisation, td.ministry].filter(Boolean)[0] ?? '';
  const isHi = baseLang(lang) === 'hi';
  const rawReason = (isHi ? m.reason_hi : m.reason_en) ?? m.reason_hi ?? '';
  const parsed = parseMatchReason(rawReason, m.verdict, isHi);
  const cardReason = parsed.keywords.length
    ? `${parsed.headline} · ${parsed.keywords.slice(0, 2).join(', ')}`
    : parsed.headline;
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 6 }}>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            <Badge label={sourceLabel(td.source)} tone="navy" />
            <VerdictBadge verdict={m.verdict} />
            {td.corrigendum_at ? <Badge label={t('dateChanged')} tone="saffron" /> : null}
          </View>
          <Text style={[font.h3, { lineHeight: 21 }]} numberOfLines={2}>{td.title}</Text>
          {buyer ? <Text style={font.small} numberOfLines={1}>{buyer}</Text> : null}
        </View>
        {m.score != null ? <ScoreRing score={m.score} /> : null}
      </View>
      {cardReason ? <Text style={[font.small, { color: colors.text }]} numberOfLines={2}>💡 {cardReason}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <DaysLeft iso={td.end_date} />
        <Text style={font.tiny}>{t('closes')}: {dateIN(td.end_date)}</Text>
        {td.est_value ? <Text style={[font.tiny, { fontWeight: '700' }]}>{inr(td.est_value, lang)}</Text> : null}
      </View>
    </Card>
  );
}
