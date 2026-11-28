import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BusinessSwitcher } from '@/components/BusinessSwitcher';
import { TenderCard } from '@/components/TenderCard';
import { Button, Card, Chip, Empty, Logo } from '@/components/ui';
import { daysLeft } from '@/lib/format';
import { registerPush } from '@/lib/push';
import { fetchFeed, findLiveDevMatches } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { fnError, supabase, type Match } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

type Filter = 'all' | 'eligible' | 'maybe' | 'GEM' | 'UP';

export default function Feed() {
  const { t, active, hasAccess, profile, features, settings } = useSession();
  const [items, setItems] = useState<Match[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [loading, setLoading] = useState(false);
  const [finding, setFinding] = useState(false);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!active) return;
    setLoading(true);
    try {
      const r = await fetchFeed(active.id);
      setItems(r.items);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    setLoading(false);
  }, [active]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Pehli baar tenders screen pe aane pe notification permission (Android 13+)
  useEffect(() => {
    if (!profile) return;
    AsyncStorage.getItem('ts.pushAsked').then((v) => {
      if (v) return;
      AsyncStorage.setItem('ts.pushAsked', '1');
      registerPush(profile.id).catch(() => null);
    });
  }, [profile]);

  const findNow = async () => {
    if (!active) return;
    setFinding(true);
    try {
      if (active.id.startsWith('dev-biz-')) {
        await findLiveDevMatches(active, settings.web_base_url);
        await load();
        return;
      }
      const { data, error } = await supabase.functions.invoke('match-now', { body: { business_id: active.id } });
      if (error) {
        const msg = await fnError(error);
        if (msg === 'PLAN_EXPIRED') {
          Alert.alert(t('error'), t('planExpired'));
          return;
        }
        // Agar match-now Edge Function deploy nahi hai, to local/web live GeM matcher se try karo
        if (msg.toLowerCase().includes('not found') || msg.includes('404') || msg.toLowerCase().includes('failed to send')) {
          await findLiveDevMatches(active, settings.web_base_url).catch(() => null);
          await load();
          return;
        }
        Alert.alert(t('error'), msg);
        return;
      }
      if (data?.skipped) {
        // Cooldown ke bawajood feed refresh karo
        await load();
        return;
      }
      await load();
    } catch (e) {
      Alert.alert(t('error'), (e as Error)?.message || t('error'));
    } finally {
      setFinding(false);
    }
  };

  const shown = items.filter((m) =>
    filter === 'all' ? true : filter === 'eligible' || filter === 'maybe' ? m.verdict === filter : m.tenders.source === filter);

  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0];
  const trialDays = features?.tier === 'trial' && features?.ends_at ? daysLeft(features.ends_at) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }} edges={['top', 'left', 'right']}>
      <FlatList
        style={{ backgroundColor: colors.bg }}
        data={shown}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.navy} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 12 }}>
            {/* Navy rounded hero header (HTML demo jaisa) */}
            <View style={{ backgroundColor: colors.navy, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl, gap: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: '#C9D6EA', fontSize: 13 }}>{firstName ? `${t('hello')}, ${firstName} 👋` : t('hello')}</Text>
                  <Text style={{ color: colors.white, fontSize: 28, fontWeight: '900', letterSpacing: -0.5 }}>{t('todayTenders')}</Text>
                </View>
                <Logo size={44} />
              </View>
              {profile?.role === 'consultant' ? <BusinessSwitcher /> : (
                active?.name ? <Text style={{ color: '#C9D6EA', fontSize: 13 }} numberOfLines={1}>{active.name}</Text> : null
              )}
              {features?.tier === 'trial' && hasAccess ? (
                <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(244,163,0,0.16)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                  <Text style={{ color: colors.saffron, fontSize: 12, fontWeight: '700' }}>
                    ⏳ {t('trial')}{trialDays != null && trialDays >= 0 ? ` · ${trialDays} ${t('daysLeft')}` : ''}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={{ paddingHorizontal: 20, gap: 12 }}>
              {!hasAccess ? (
                <Card style={{ backgroundColor: colors.redSoft }}>
                  <Text style={[font.body, { color: colors.red, fontWeight: '700' }]}>{t('planExpired')}</Text>
                  <Button title={t('tabPlan')} variant="danger" onPress={() => router.push('/(tabs)/plans')} />
                </Card>
              ) : null}
              {failed ? (
                <Card style={{ backgroundColor: colors.amberSoft }}>
                  <Text style={font.body}>{t('error')}</Text>
                  <Button title={t('retry')} variant="secondary" onPress={load} />
                </Card>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {([['all', t('all')], ['eligible', t('eligible')], ['maybe', t('maybe')], ['GEM', 'GeM'], ['UP', 'UP e-Tender']] as [Filter, string][]).map(([k, l]) => (
                  <Chip key={k} label={l} active={filter === k} onPress={() => setFilter(k)} />
                ))}
              </ScrollView>
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
            <TenderCard m={item} onPress={() => router.push(`/tender/${item.id}`)} />
          </View>
        )}
        ListEmptyComponent={
          loading || !hasAccess ? undefined : (
            <View style={{ paddingHorizontal: 20 }}>
              <Empty icon="search-outline" title={t('emptyFeed')} sub={t('emptyFeedSub')}>
                <Button title={finding ? t('finding') : t('findNow')} onPress={findNow} loading={finding} variant="saffron" icon="flash-outline" style={{ marginTop: 8, alignSelf: 'stretch' }} />
              </Empty>
            </View>
          )
        }
        ListFooterComponent={shown.length && hasAccess ? (
          <View style={{ paddingHorizontal: 20 }}>
            <Button title={finding ? t('finding') : t('findNow')} onPress={findNow} loading={finding} variant="secondary" icon="refresh" style={{ marginTop: 8 }} />
          </View>
        ) : undefined}
      />
    </SafeAreaView>
  );
}
