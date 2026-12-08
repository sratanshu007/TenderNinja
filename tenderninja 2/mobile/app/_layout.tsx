import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Stack, router, type ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { Linking, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button } from '@/components/ui';
import { versionLess } from '@/lib/queries';
import { SessionProvider, useSession } from '@/lib/session';
import { colors, font } from '@/lib/theme';

/** App crash ho to safed screen ki jagah ye dikhe */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.bg }}>
      <Ionicons name="warning-outline" size={48} color={colors.amber} />
      <Text style={[font.h2, { textAlign: 'center' }]}>कुछ गड़बड़ हो गई / Something went wrong</Text>
      {error?.message ? <Text style={[font.small, { textAlign: 'center', color: colors.sub }]}>{error.message}</Text> : null}
      <Button title="फिर से कोशिश करें / Try again" onPress={retry} />
    </View>
  );
}

function useNotificationRouting() {
  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((r) => {
      const data = r.notification.request.content.data as { screen?: string; match_id?: string };
      if (data?.screen === 'tender' && data.match_id) router.push(`/tender/${data.match_id}`);
      else if (data?.screen === 'documents') router.push('/documents');
      else if (data?.screen === 'plans') router.push('/(tabs)/plans');
      else if (data?.screen === 'services') router.push('/(tabs)/services');
      else router.push('/');
    });
    return () => sub.remove();
  }, []);
}

/** Force update / maintenance — admin panel → Settings se control */
function AppGate({ children }: { children: React.ReactNode }) {
  const { settings, t } = useSession();
  const current = Constants.expoConfig?.version ?? '0.0.0';
  const pkg = Constants.expoConfig?.android?.package ?? 'com.tenderninja.app';
  if (versionLess(current, settings.min_app_version || '0.0.0')) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.bg }}>
        <Ionicons name="cloud-download-outline" size={52} color={colors.navy} />
        <Text style={[font.h2, { textAlign: 'center' }]}>{t('updateTitle')}</Text>
        <Text style={[font.small, { textAlign: 'center' }]}>{t('updateSub')}</Text>
        <Button title={t('updateBtn')} variant="saffron" onPress={() => Linking.openURL(`market://details?id=${pkg}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${pkg}`))} />
      </View>
    );
  }
  if (settings.maintenance_message) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: colors.bg }}>
        <Ionicons name="construct-outline" size={52} color={colors.amber} />
        <Text style={[font.h2, { textAlign: 'center' }]}>{t('maintenance')}</Text>
        <Text style={[font.body, { textAlign: 'center' }]}>{settings.maintenance_message}</Text>
      </View>
    );
  }
  return <>{children}</>;
}

export default function RootLayout() {
  useNotificationRouting();
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <StatusBar style="dark" />
        <AppGate>
          <Stack
            screenOptions={{
              headerShadowVisible: false,
              headerStyle: { backgroundColor: colors.bg },
              headerTintColor: colors.navy,
              headerTitleStyle: { fontWeight: '700' },
              contentStyle: { backgroundColor: colors.bg },
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="language" options={{ headerShown: false }} />
            <Stack.Screen name="welcome" options={{ headerShown: false }} />
            <Stack.Screen name="login" options={{ headerShown: false }} />
            <Stack.Screen name="verify" options={{ title: '' }} />
            <Stack.Screen name="onboarding" options={{ headerShown: false }} />
            <Stack.Screen name="business-form" options={{ headerShown: false }} />
            <Stack.Screen name="clients" options={{ title: '' }} />
            <Stack.Screen name="about" options={{ title: '' }} />
            <Stack.Screen name="documents" options={{ title: '' }} />
            <Stack.Screen name="firm-profile" options={{ title: '' }} />
            <Stack.Screen name="tender/[id]" options={{ title: '' }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          </Stack>
        </AppGate>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
