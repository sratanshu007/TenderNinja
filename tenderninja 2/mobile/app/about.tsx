import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import React from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { Card, Screen } from '@/components/ui';
import { useSession } from '@/lib/session';
import { colors, font } from '@/lib/theme';

function LinkRow({ label, url }: { label: string; url: string }) {
  return (
    <Pressable onPress={() => Linking.openURL(url)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 }}>
      <Ionicons name="open-outline" size={18} color={colors.navy} />
      <Text style={[font.body, { flex: 1, color: colors.navy2 }]}>{label}</Text>
    </Pressable>
  );
}

/** About + government disclaimer (Google Play: government information apps ke liye zaroori) */
export default function About() {
  const { t, settings } = useSession();
  const base = settings.web_base_url.replace(/\/$/, '');
  return (
    <Screen>
      <Text style={font.h1}>{t('about')}</Text>
      <Card style={{ backgroundColor: colors.amberSoft }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Ionicons name="information-circle" size={22} color={colors.amber} />
          <Text style={[font.body, { flex: 1 }]}>{t('disclaimer')}</Text>
        </View>
      </Card>
      <Card>
        <Text style={font.h3}>{t('sourcesInfo')}</Text>
        <LinkRow label="GeM BidPlus — bidplus.gem.gov.in" url="https://bidplus.gem.gov.in/all-bids" />
        <LinkRow label="UP e-Tender — etender.up.nic.in" url="https://etender.up.nic.in/nicgep/app" />
      </Card>
      <Card>
        <LinkRow label={t('privacy')} url={`${base}/privacy`} />
        <LinkRow label={t('terms')} url={`${base}/terms`} />
        <LinkRow label={t('deleteAccount')} url={`${base}/delete-account`} />
      </Card>
      <Text style={[font.tiny, { textAlign: 'center' }]}>
        TenderNinja v{Constants.expoConfig?.version} · Deific Enterprises (Deific Digital), Kanpur
      </Text>
    </Screen>
  );
}
