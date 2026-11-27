import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TenderCard } from '@/components/TenderCard';
import { Chip, Empty, Header } from '@/components/ui';
import { fetchFeed } from '@/lib/queries';
import { useSession } from '@/lib/session';
import type { Match } from '@/lib/supabase';
import { colors } from '@/lib/theme';

type S = 'interested' | 'applied' | 'won' | 'lost';

export default function Saved() {
  const { t, active } = useSession();
  const [status, setStatus] = useState<S>('interested');
  const [items, setItems] = useState<Match[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!active) return;
    setLoading(true);
    try {
      setItems((await fetchFeed(active.id, [status])).items);
    } catch {
      setItems([]);
    }
    setLoading(false);
  }, [active, status]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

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
              {(['interested', 'applied', 'won', 'lost'] as S[]).map((k) => (
                <Chip key={k} label={t(k)} active={status === k} onPress={() => setStatus(k)} />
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
