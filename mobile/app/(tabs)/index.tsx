import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BusinessSwitcher } from '@/components/BusinessSwitcher';
import { TenderCard } from '@/components/TenderCard';
import { Button, Card, Chip, Empty, Logo } from '@/components/ui';
import { daysLeft } from '@/lib/format';
import { backendFetch } from '@/lib/backendApi';
import { registerPush } from '@/lib/push';
import { fetchFeed, findLiveDevMatches } from '@/lib/queries';
import { useSession } from '@/lib/session';
import { fnError, supabase, type Match } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

type Filter = 'all' | 'eligible' | 'maybe' | 'GEM' | 'UP';

type AppNotif = {
  id: string;
  type: string;
  payload?: { title?: string; body?: string } | null;
  created_at: string;
};

export default function Feed() {
  const { t, active, hasAccess, profile, features, settings } = useSession();
  const [items, setItems] = useState<Match[]>([]);
  const [notifs, setNotifs] = useState<AppNotif[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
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

  const syncNotifs = useCallback(async () => {
    if (!profile || profile.id === 'dev-user-id') return;
    try {
      const res = await backendFetch<{ items: AppNotif[] }>('/api/notifications');
      const list = res.items ?? [];
      setNotifs(list);
      const latest = list[0];
      if (latest) {
        const lastSeen = await AsyncStorage.getItem('tn.lastNotifId');
        if (lastSeen !== latest.id) {
          await AsyncStorage.setItem('tn.lastNotifId', latest.id);
          if (lastSeen !== null) {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: latest.payload?.title || 'TenderNinja Alert',
                body: latest.payload?.body || 'New notification received',
              },
              trigger: null,
            }).catch(() => null);
          }
        }
      }
    } catch {
      // ignore
    }
  }, [profile]);

  useFocusEffect(useCallback(() => {
    load();
    syncNotifs();
  }, [load, syncNotifs]));

  useEffect(() => {
    if (!profile || profile.id === 'dev-user-id') return;
    const id = setInterval(() => { syncNotifs(); }, 15000);
    return () => clearInterval(id);
  }, [profile, syncNotifs]);

  // Tenders screen pe aane pe notification permission & token register (retry until registered)
  useEffect(() => {
    if (!profile || profile.id === 'dev-user-id') return;
    AsyncStorage.getItem('ts.pushAsked').then(async (v) => {
      if (v === 'ok') return;
      const ok = await registerPush(profile.id).catch(() => false);
      if (ok) await AsyncStorage.setItem('ts.pushAsked', 'ok');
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
      await backendFetch<{ ok: boolean; matched: number }>('/api/tenders/match-now', {
        method: 'POST',
        timeoutMs: 45_000,
        body: JSON.stringify({ business_id: active.id }),
      });
      await load();
    } catch (e) {
      const msg = (e as Error)?.message || t('error');
      if (msg === 'PLAN_EXPIRED') {
        Alert.alert(t('error'), t('planExpired'));
      } else {
        Alert.alert(t('error'), msg);
      }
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
                <Pressable
                  onPress={() => setNotifOpen(true)}
                  style={{ padding: 8, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', position: 'relative' }}
                >
                  <Ionicons name="notifications-outline" size={22} color={colors.white} />
                  {notifs.length > 0 ? (
                    <View style={{ position: 'absolute', top: 4, right: 4, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.saffron }} />
                  ) : null}
                </Pressable>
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
      <Modal visible={notifOpen} animationType="slide" transparent onRequestClose={() => setNotifOpen(false)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: colors.white, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, padding: 20, maxHeight: '75%' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <Text style={font.h2}>Notifications ({notifs.length})</Text>
              <Pressable onPress={() => setNotifOpen(false)} style={{ padding: 6 }}>
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ gap: 10 }}>
              {notifs.length ? notifs.map((n) => (
                <Card key={n.id}>
                  <Text style={[font.body, { fontWeight: '700' }]}>{n.payload?.title || n.type}</Text>
                  {n.payload?.body ? <Text style={[font.small, { marginTop: 4 }]}>{n.payload.body}</Text> : null}
                </Card>
              )) : (
                <Text style={font.small}>Abhi koi notification nahi hai.</Text>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
