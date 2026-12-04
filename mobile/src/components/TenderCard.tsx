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
  if (verdict === 'maybe') return <Badge label={'? ' + t('maybe')} tone="amber" />;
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

export function TenderCard({ m, onPress }: { m: Match; onPress: () => void }) {
  const { t, lang } = useSession();
  const td = m.tenders;
  const buyer = [td.department, td.organisation, td.ministry].filter(Boolean)[0] ?? '';
  const reason = (baseLang(lang) === 'hi' ? m.reason_hi : m.reason_en) ?? m.reason_hi ?? '';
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
      {reason ? <Text style={[font.small, { color: colors.text }]} numberOfLines={2}>💡 {reason}</Text> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
        <DaysLeft iso={td.end_date} />
        <Text style={font.tiny}>{t('closes')}: {dateIN(td.end_date)}</Text>
        {td.est_value ? <Text style={[font.tiny, { fontWeight: '700' }]}>{inr(td.est_value, lang)}</Text> : null}
      </View>
    </Card>
  );
}
