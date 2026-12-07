import Ionicons from '@expo/vector-icons/Ionicons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { Badge, Button, Card } from '@/components/ui';
import { backendFetch, backendPublicFetch } from '@/lib/backendApi';
import { baseLang } from '@/lib/languages';
import { useSession } from '@/lib/session';
import type { Plan } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

export type AppPlan = Omit<Plan, 'features_hi' | 'features_en'> & {
  features_hi?: string[];
  features_en?: string[];
  keyword_limit: number;
  client_limit?: number;
  feat_summary: boolean;
  feat_score: boolean;
  feat_corrigendum: boolean;
  badge?: string;
  razorpay_url?: string;
};

const FALLBACK_PLANS: AppPlan[] = [
  {
    code: 'basic_m',
    tier: 'basic',
    name_hi: 'स्टार्टर',
    name_en: 'Starter',
    price_inr: 299,
    billing: 'monthly',
    client_limit: 1,
    keyword_limit: 5,
    feat_summary: true,
    feat_score: false,
    feat_corrigendum: false,
    badge: '',
    sort: 1,
  },
  {
    code: 'pro_m',
    tier: 'pro',
    name_hi: 'प्रो ग्रोथ',
    name_en: 'Pro Growth',
    price_inr: 799,
    billing: 'monthly',
    client_limit: 3,
    keyword_limit: 15,
    feat_summary: true,
    feat_score: true,
    feat_corrigendum: true,
    badge: 'MOST POPULAR',
    sort: 2,
  },
  {
    code: 'cons_m',
    tier: 'consultant',
    name_hi: 'कंसल्टेंट प्रो',
    name_en: 'Consultant Pro',
    price_inr: 1999,
    billing: 'monthly',
    client_limit: 10,
    keyword_limit: 25,
    feat_summary: true,
    feat_score: true,
    feat_corrigendum: true,
    badge: 'BEST VALUE',
    sort: 3,
  },
];

export function PlansSection({ title = 'Choose Your Plan' }: { title?: string }) {
  const { lang, features } = useSession();
  const isHi = baseLang(lang) === 'hi';
  const [plans, setPlans] = useState<AppPlan[]>(FALLBACK_PLANS);
  const [payingCode, setPayingCode] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      backendPublicFetch<{ items: AppPlan[] }>('/api/plans')
        .then((res) => {
          if (res.items?.length) setPlans(res.items.slice(0, 3));
        })
        .catch(() => null);
    }, []),
  );

  const payWithRazorpay = async (plan: AppPlan) => {
    if (plan.razorpay_url) {
      Linking.openURL(plan.razorpay_url).catch((e) =>
        Alert.alert('Error', (e as Error)?.message || 'Unable to open Razorpay'),
      );
      return;
    }
    setPayingCode(plan.code);
    try {
      const res = await backendFetch<{ url: string }>('/api/billing/razorpay-link', {
        method: 'POST',
        body: JSON.stringify({ plan_code: plan.code }),
      });
      if (!res?.url) throw new Error('Payment link not received');
      await Linking.openURL(res.url);
    } catch (e) {
      Alert.alert('Razorpay', (e as Error)?.message || 'Unable to start Razorpay payment');
    } finally {
      setPayingCode(null);
    }
  };

  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View>
          <Text style={font.h2}>{title}</Text>
          <Text style={font.small}>
            {isHi ? 'Razorpay से तुरंत प्लान अपग्रेड करें' : 'Instant activation via Razorpay'}
          </Text>
        </View>
        <Badge label="3 Plans" tone="saffron" />
      </View>

      {plans.map((p) => {
        const isCurrent = features?.plan_code === p.code && features?.tier !== 'trial' && features?.active;
        const isPopular = Boolean(p.badge) || p.tier === 'pro';
        const name = isHi ? p.name_hi : p.name_en;
        const billLabel = p.billing === 'yearly' ? (isHi ? '/साल' : '/yr') : (isHi ? '/माह' : '/mo');

        return (
          <Card
            key={p.code}
            style={
              isPopular
                ? { borderWidth: 2, borderColor: colors.saffron, backgroundColor: '#FFFDF7' }
                : undefined
            }
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Text style={font.h3}>{name}</Text>
                  {p.badge ? <Badge label={p.badge} tone="saffron" /> : null}
                  {isCurrent ? <Badge label="Active" tone="green" /> : null}
                </View>
              </View>
              <Text style={{ fontSize: 22, fontWeight: '900', color: colors.navy }}>
                ₹{Number(p.price_inr ?? 0).toLocaleString('en-IN')}
                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.sub }}>{billLabel}</Text>
              </Text>
            </View>

            <View style={{ gap: 5, marginTop: 2 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="checkmark-circle" size={16} color={colors.green} />
                <Text style={font.small}>
                  {p.keyword_limit} {isHi ? 'टेंडर कीवर्ड्स' : 'Tender Keywords'} • {p.client_limit ?? 1}{' '}
                  {(p.client_limit ?? 1) > 1 ? (isHi ? 'क्लाइंट्स' : 'Businesses') : (isHi ? 'बिज़नेस' : 'Business')}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="checkmark-circle" size={16} color={colors.green} />
                <Text style={font.small}>
                  {isHi ? 'रोज़ GeM + UP अलर्ट व बिड सारांश' : 'Daily GeM + UP Alerts & Bid Summary'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons
                  name={p.feat_score ? 'checkmark-circle' : 'close-circle'}
                  size={16}
                  color={p.feat_score ? colors.green : '#B5C0CF'}
                />
                <Text style={[font.small, !p.feat_score && { color: '#9AA7B8' }]}>
                  {isHi ? 'मैच स्कोर व तारीख बदलाव अलर्ट' : 'Match Score & Corrigendum Alerts'}
                </Text>
              </View>
            </View>

            <Button
              title={
                isCurrent
                  ? isHi
                    ? 'वर्तमान प्लान'
                    : 'Current Plan'
                  : isHi
                    ? 'Razorpay से भुगतान करें'
                    : 'Pay with Razorpay'
              }
              icon={isCurrent ? 'checkmark-circle-outline' : 'card-outline'}
              variant={isPopular ? 'saffron' : 'primary'}
              disabled={Boolean(isCurrent)}
              loading={payingCode === p.code}
              onPress={() => payWithRazorpay(p)}
              style={{ marginTop: 4 }}
            />
          </Card>
        );
      })}
    </View>
  );
}
