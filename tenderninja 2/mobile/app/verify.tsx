import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { Button, Screen } from '@/components/ui';
import { backendPublicFetch, setBackendTokens } from '@/lib/backendApi';
import { digits } from '@/lib/format';
import { useSession } from '@/lib/session';
import { colors, font, radius } from '@/lib/theme';

export default function Verify() {
  const { phone, devOtp } = useLocalSearchParams<{ phone: string; devOtp?: string }>();
  const { t, refresh } = useSession();
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [wait, setWait] = useState(30);

  useEffect(() => {
    const id = setInterval(() => setWait((w) => (w > 0 ? w - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, []);

  const verify = async (token = code) => {
    if (token.length !== 6) return;
    setLoading(true);
    try {
      const data = await backendPublicFetch<{ access_token: string; refresh_token: string }>(
        '/api/auth/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({ phone: '+91' + phone, otp: token, device_info: 'mobile' }),
        },
      );
      await setBackendTokens(data.access_token, data.refresh_token);
      await AsyncStorage.removeItem('ts.devSession');
      await AsyncStorage.removeItem('ts.devBiz');
      await AsyncStorage.removeItem('ts.devBizList');
      await AsyncStorage.removeItem('ts.devProfileRole');
      await AsyncStorage.removeItem('ts.devProfileName');
      await refresh();
      setLoading(false);
      router.replace('/');
    } catch (e) {
      setLoading(false);
      Alert.alert(t('error'), (e as Error)?.message || t('error'));
    }
  };

  const resend = async () => {
    setWait(30);
    try {
      await backendPublicFetch('/api/auth/send-otp', {
        method: 'POST',
        body: JSON.stringify({ phone: '+91' + phone }),
      });
    } catch (e) {
      Alert.alert(t('error'), (e as Error)?.message || t('error'));
    }
  };

  return (
    <Screen>
      <Text style={font.tiny}>{t('regStep')} 1/3</Text>
      <Text style={font.h1}>{t('otpTitle')}</Text>
      <Text style={font.small}>{t('otpSub')} · +91 {phone}</Text>
      <Text style={[font.tiny, { color: colors.saffron, textAlign: 'center' }]}>
        {devOtp ? `Dev OTP: ${devOtp} (or 123456)` : t('testOtpHint')}
      </Text>
      <TextInput
        value={code}
        onChangeText={(v) => {
          const c = digits(v).slice(0, 6);
          setCode(c);
          if (c.length === 6) verify(c);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        maxLength={6}
        autoFocus
        placeholder="••••••"
        placeholderTextColor="#B5C0CF"
        style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, fontSize: 30, letterSpacing: 14, textAlign: 'center', paddingVertical: 16, color: colors.text }}
      />
      <Button title={t('verify')} onPress={() => verify()} disabled={code.length !== 6} loading={loading} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Button title={t('wrongNumber')} variant="ghost" onPress={() => router.back()} />
        <Button title={wait ? `${t('resend')} (${wait})` : t('resend')} variant="ghost" disabled={wait > 0} onPress={resend} />
      </View>
    </Screen>
  );
}
