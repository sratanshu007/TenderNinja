import { baseLang } from '@/lib/languages';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { SupportModal } from '@/components/SupportModal';
import { Button, Card, Header, Screen } from '@/components/ui';
import { dateIN } from '@/lib/format';
import { useSession } from '@/lib/session';
import { supabase, type Plan } from '@/lib/supabase';

type PlanRow = Plan & { keyword_limit: number; feat_summary: boolean; feat_score: boolean; feat_corrigendum: boolean };
import { colors, font } from '@/lib/theme';

/**
 * Sirf plan ki jaankari. Google Play policy: app ke andar koi price, buy button ya
 * bahar ke payment ka link NAHI. Renewal ka link WhatsApp pe app ke bahar jaata hai.
 */
export default function MyPlan() {
  const { t, lang, features, hasAccess, refresh, profile } = useSession();
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [supportOpen, setSupportOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    refresh();
    supabase.from('plans').select('code,tier,name_hi,name_en,billing,client_limit,keyword_limit,feat_summary,feat_score,feat_corrigendum,sort')
      .eq('active', true).order('sort').then(({ data }) => setPlans((data ?? []) as PlanRow[]));
  }, [refresh]));

  const plan = plans.find((p) => p.code === features?.plan_code);
  const name = features?.tier === 'trial' ? t('trial') : plan ? (baseLang(lang) === 'hi' ? plan.name_hi : plan.name_en) : features?.tier ?? '—';
  const isConsultant = profile?.role === 'consultant';

  const autopayText = !features?.autopay
    ? t('autopayOff')
    : features.cancel_at_period_end
      ? `${t('autopayCancelled')} ${dateIN(features.ends_at)}`
      : features.autopay_status === 'authenticated'
        ? t('autopayAfterTrial')
        : t('autopayOn');

  const Feat = ({ on, label, value }: { on: boolean; label: string; value?: string }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
      <Ionicons name={on ? 'checkmark-circle' : 'close-circle'} size={20} color={on ? colors.green : '#B5C0CF'} />
      <Text style={[font.body, { flex: 1, color: on ? colors.text : colors.sub }]}>{label}</Text>
      {value ? <Text style={[font.body, { fontWeight: '700' }]}>{value}</Text> : null}
    </View>
  );

  return (
    <Screen>
      <Header title={t('tabPlan')} />
      <Card style={{ backgroundColor: colors.navy }}>
        <Text style={{ color: '#C9D6EA', fontSize: 13 }}>{t('planStatus')}</Text>
        <Text style={{ color: colors.white, fontSize: 24, fontWeight: '800' }}>{name}</Text>
        <Text style={{ color: hasAccess ? colors.saffron : '#FF9B9B', fontWeight: '700' }}>
          {hasAccess ? t('validTill').replace('{d}', dateIN(features?.ends_at)) : t('expired')}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
          <Ionicons name="repeat" size={16} color="#C9D6EA" />
          <Text style={{ color: '#C9D6EA', flex: 1 }}>{autopayText}</Text>
        </View>
      </Card>

      {hasAccess ? (
        <Card>
          <Text style={font.h3}>{t('included')}</Text>
          <Feat on label={t('featAlerts')} />
          <Feat on label={t('featEligibility')} />
          <Feat on label={t('keywordLimit')} value={String(features?.keyword_limit ?? '—')} />
          {isConsultant ? <Feat on label={t('clientLimitLbl')} value={String(features?.client_limit ?? '—')} /> : null}
          <Feat on={!!features?.summary} label={t('featSummary')} />
          <Feat on={!!features?.score} label={t('featScore')} />
          <Feat on={!!features?.corrigendum} label={t('featCorrigendum')} />
        </Card>
      ) : null}

      {/* Sabhi packages: sirf jaankari. Play policy: app me price / buy button / bahar ka link nahi. */}
      <Text style={[font.h2, { marginTop: 4 }]}>{t('allPackages')}</Text>
      {plans.filter((p) => (isConsultant ? p.tier.startsWith('consultant') : !p.tier.startsWith('consultant'))).map((p) => {
        const current = features?.plan_code === p.code && features?.tier !== 'trial';
        return (
          <Card key={p.code} style={current ? { borderWidth: 2, borderColor: colors.saffron } : undefined}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[font.h3, { flex: 1 }]}>{baseLang(lang) === 'hi' ? p.name_hi : p.name_en}</Text>
              {current ? <Text style={{ backgroundColor: colors.saffronSoft, color: colors.navy, fontWeight: '800', fontSize: 12, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }}>{t('currentPkg')}</Text> : null}
            </View>
            <Feat on label={t('featAlerts')} />
            <Feat on label={t('keywordLimit')} value={String(p.keyword_limit)} />
            {isConsultant ? <Feat on label={t('clientLimitLbl')} value={String(p.client_limit)} /> : null}
            <Feat on={p.feat_summary} label={t('featSummary')} />
            <Feat on={p.feat_score} label={t('featScore')} />
            <Feat on={p.feat_corrigendum} label={t('featCorrigendum')} />
          </Card>
        );
      })}

      <Card>
        <Text style={font.small}>{t('planHelp')}</Text>
        <Button title={t('support')} icon="help-circle-outline" variant="secondary" onPress={() => setSupportOpen(true)} />
      </Card>
      <SupportModal visible={supportOpen} onClose={() => setSupportOpen(false)} />
    </Screen>
  );
}
