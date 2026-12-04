import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { backendFetch } from './backendApi';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Push permission lo aur Expo/FCM token Supabase me save karo. true = chalu */
export async function registerPush(profileId: string): Promise<boolean> {
  if (!Device.isDevice || profileId === 'dev-user-id') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('tenders', {
      name: 'Tenders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return false;

  const rawId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const projectId = rawId && !rawId.startsWith('YAHAN_') ? rawId : undefined;
  try {
    let token = '';
    if (projectId) {
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    } else {
      token = String((await Notifications.getDevicePushTokenAsync()).data ?? '');
    }
    if (!token) return false;
    await backendFetch('/api/notifications/token', {
      method: 'POST',
      body: JSON.stringify({ token, platform: Platform.OS }),
    });
    return true;
  } catch (err) {
    console.warn('[Push] registerPush failed:', (err as Error)?.message || err);
    return false;
  }
}
