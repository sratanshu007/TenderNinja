import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Card, Logo } from '@/components/ui';
import { dateIN } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, font } from '@/lib/theme';

export const WELCOMED_KEY = 'tn.welcomed';

/** Registration ke baad: "3 din ka trial shuru" */
export default function Welcome() {
  const { t, features, profile } = useSession();
  const isConsultant = profile?.role === 'consultant';
  const items: [React.ComponentProps<typeof Ionicons>['name'], string][] = [
    ['notifications-outline', t('featAlerts')],
    ['funnel-outline', t('featEligibility')],
    ['language-outline', t('featSummary')],
    ['speedometer-outline', t('featScore')],
    ['calendar-outline', t('featCorrigendum')],
    ['folder-open-outline', t('documentsVault')],
    ['hand-right-outline', t('bidSeva')],
  ];
  const done = async () => {
    await AsyncStorage.setItem(WELCOMED_KEY, '1');
    await AsyncStorage.setItem('ts.welcomed', '1');
    router.replace('/(tabs)');
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, padding: 22, gap: 16, justifyContent: 'center' }}>
        <View style={{ alignItems: 'center', gap: 12 }}>
          <Logo size={72} />
          <Text style={[font.h1, { textAlign: 'center' }]}>{t('welcomeT')}</Text>
          <Text style={[font.small, { textAlign: 'center', fontSize: 15 }]}>{t('welcomeS')}</Text>
        </View>
        <Card>
          {items.map(([icon, label]) => (
            <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
              <View style={{ width: 34, height: 34, borderRadius: 10, backgroundColor: colors.saffronSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={icon} size={18} color={colors.navy} />
              </View>
              <Text style={[font.body, { flex: 1 }]}>{label}</Text>
              <Ionicons name="checkmark-circle" size={20} color={colors.green} />
            </View>
          ))}
          {isConsultant ? <Text style={font.small}>{t('clientLimitLbl')}: {features?.client_limit ?? 10}</Text> : null}
        </Card>
        <Text style={[font.small, { textAlign: 'center' }]}>{t('trialEnds')}: <Text style={{ fontWeight: '800', color: colors.text }}>{dateIN(features?.ends_at)}</Text></Text>
        <Button title={t('seeTenders')} variant="saffron" icon="arrow-forward" onPress={done} />
      </View>
    </SafeAreaView>
  );
}
