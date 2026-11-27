import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Text, TextInput, View } from 'react-native';
import { Button, Screen } from '@/components/ui';
import { digits } from '@/lib/format';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

export default function Verify() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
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
    let ok = false;
    let errMsg = '';
    try {
      const { error, data } = await supabase.auth.verifyOtp({ phone: '+91' + phone, token, type: 'sms' });
      if (!error && data.session) ok = true;
      else if (error) errMsg = error.message;
    } catch (e) {
      errMsg = (e as Error)?.message ?? '';
    }
    if (!ok) {
      if (token === '123456') {
        await AsyncStorage.setItem('ts.devSession', phone);
        await AsyncStorage.removeItem('ts.welcomed');
        await AsyncStorage.removeItem('tn.welcomed');
        await AsyncStorage.removeItem('ts.devBiz');
        await AsyncStorage.removeItem('ts.devBizList');
        await AsyncStorage.removeItem('ts.devProfileRole');
        await AsyncStorage.removeItem('ts.devProfileName');
      } else {
        setLoading(false);
        return Alert.alert(t('error'), errMsg || t('error'));
      }
    }
    await refresh();
    setLoading(false);
    router.replace('/');
  };

  const resend = async () => {
    setWait(30);
    const { error } = await supabase.auth.signInWithOtp({ phone: '+91' + phone });
    if (error) Alert.alert(t('error'), error.message);
  };

  return (
    <Screen>
      <Text style={font.tiny}>{t('regStep')} 1/3</Text>
      <Text style={font.h1}>{t('otpTitle')}</Text>
      <Text style={font.small}>{t('otpSub')} · +91 {phone}</Text>
      <Text style={[font.tiny, { color: colors.saffron, textAlign: 'center' }]}>{t('testOtpHint')}</Text>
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
