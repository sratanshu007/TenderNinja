import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TenderCard } from '@/components/TenderCard';
import { Chip, Empty, Header } from '@/components/ui';
import { fetchFeed } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { Match } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type S = 'all' | 'interested' | 'applied' | 'won' | 'lost';
const SAVED_STATUSES = ['interested', 'applied', 'won', 'lost'] as const;

export default function Saved() {
  const { t, active } = useSession();
  const [status, setStatus] = useState<S>('interested');
  const [allItems, setAllItems] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!active) {
      setAllItems([]);
      return;
    }
    setLoading(true);
    try {
      const res = await fetchFeed(active.id, [...SAVED_STATUSES]);
      setAllItems(res.items);
    } catch {
      setAllItems([]);
    } finally {
      setLoading(false);
    }
  }, [active]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const counts = useMemo(() => {
    const c: Record<S, number> = { all: allItems.length, interested: 0, applied: 0, won: 0, lost: 0 };
    for (const item of allItems) {
      if (item.status === 'interested' || item.status === 'applied' || item.status === 'won' || item.status === 'lost') {
        c[item.status] += 1;
      }
    }
    return c;
  }, [allItems]);

  const items = useMemo(
    () => (status === 'all' ? allItems : allItems.filter((m) => m.status === status)),
    [allItems, status],
  );

  const filterLabel = (k: S) => {
    const base = k === 'all' ? t('all') : t(k);
    return counts[k] > 0 ? `${base} (${counts[k]})` : base;
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'left', 'right']}>
      <FlatList
        data={items}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 20, gap: 12, paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
        ListHeaderComponent={
          <View style={{ gap: 14, marginBottom: 4 }}>
            <Header title={t('myTenders')} sub={active?.name} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(['interested', 'applied', 'won', 'lost', 'all'] as S[]).map((k) => (
                <Chip key={k} label={filterLabel(k)} active={status === k} onPress={() => setStatus(k)} />
              ))}
            </ScrollView>
          </View>
        }
        renderItem={({ item }) => <TenderCard m={item} onPress={() => router.push(`/tender/${item.id}`)} />}
        ListEmptyComponent={loading ? undefined : <Empty icon="bookmark-outline" title={t('emptySaved')} sub={t('emptySavedSub')} />}
      />
    </SafeAreaView>
  );
}
