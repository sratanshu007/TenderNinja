import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import React from 'react';
import { useSession } from '@/lib/session';
import { colors } from '@/lib/theme';

export default function TabsLayout() {
  const { t } = useSession();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.navy,
        tabBarInactiveTintColor: '#8C9AAE',
        tabBarActiveBackgroundColor: colors.saffronSoft,
        tabBarItemStyle: { borderRadius: 16, marginHorizontal: 3, marginVertical: 2 },
        tabBarStyle: { position: 'absolute', left: 12, right: 12, bottom: 16, height: 66, paddingBottom: 8, paddingTop: 6, paddingHorizontal: 4, borderRadius: 24, borderTopWidth: 0, backgroundColor: colors.white, shadowColor: colors.navy, shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: 8 }, elevation: 10 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabFeed'), tabBarIcon: ({ color, size }) => <Ionicons name="document-text-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="saved" options={{ title: t('tabSaved'), tabBarIcon: ({ color, size }) => <Ionicons name="bookmark-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="services" options={{ title: t('tabServices'), tabBarIcon: ({ color, size }) => <Ionicons name="briefcase-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="plans" options={{ title: t('tabPlan'), tabBarIcon: ({ color, size }) => <Ionicons name="diamond-outline" size={size} color={color as string} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('tabProfile'), tabBarIcon: ({ color, size }) => <Ionicons name="person-circle-outline" size={size} color={color as string} /> }} />
    </Tabs>
  );
}
