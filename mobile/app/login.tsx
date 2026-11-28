import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Logo } from '@/components/ui';
import { digits } from '@/lib/format';
import { useSession } from '@/lib/session';
import { langName } from '@/lib/languages';
import { supabase } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

export default function Login() {
  const { t, lang, settings, refresh } = useSession();
  const base = settings.web_base_url.replace(/\/$/, '');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const valid = digits(phone).length === 10;

  const send = async () => {
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({ phone: '+91' + digits(phone) });
      if (error) console.warn('[Test Mode] signInWithOtp:', error.message);
    } catch (e) {
      console.warn('[Test Mode] signInWithOtp exception:', e);
    }
    setLoading(false);
    router.push({ pathname: '/verify', params: { phone: digits(phone) } });
  };

  // Demo login: number (9876543210), OTP bypass, profile & business pre-filled
  const demoLogin = async () => {
    setDemoLoading(true);
    const demoPhone = digits(phone).length === 10 ? digits(phone) : '9876543210';
    await AsyncStorage.setItem('ts.devSession', demoPhone);
    await AsyncStorage.setItem('ts.devProfileRole', 'msme');
    await AsyncStorage.setItem('ts.devProfileName', 'Rakesh Sharma');
    await AsyncStorage.setItem('ts.devBiz', JSON.stringify({
      id: 'dev-biz-1',
      owner_id: 'dev-user-id',
      user_id: 'dev-user-id',
      name: 'Sharma Furniture Pvt Ltd',
      legal_name: 'Sharma Furniture Private Limited',
      firm_type: 'pvt_ltd',
      gstin: '09AABCS1234F1Z5',
      pan: 'AABCS1234F',
      udyam: 'UDYAM-UP-43-0012345',
      msme_category: 'small',
      owner_category: 'general',
      contact_person: 'Rakesh Sharma',
      email: 'rakesh@sharmafurniture.in',
      city: 'Kanpur',
      state: 'Uttar Pradesh',
      pincode: '208024',
      whatsapp: '91' + demoPhone,
      keywords: ['steel almirah', 'office chair', 'library rack'],
      exclude_words: ['toner', 'cartridge'],
      sources: ['GEM', 'UP'],
      max_value_lakh: 25,
      turnover_lakh: 18,
      turnover_y1: 18,
      experience_years: 3,
      business_types: ['manufacturer', 'oem'],
      products: 'Steel almirah, office chairs, library racks',
      is_mse: true,
      is_startup: false,
      whatsapp_alerts: true,
      notes: 'Supply across Uttar Pradesh',
      active: true,
    }));
    await AsyncStorage.setItem('tn.welcomed', '1');
    await AsyncStorage.setItem('ts.welcomed', '1');
    await refresh();
    setDemoLoading(false);
    router.replace('/(tabs)');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'space-between', gap: 16 }}>
          <View style={{ alignItems: 'flex-end' }}>
            <Pressable accessibilityRole="button" onPress={() => router.push('/language')} style={{ flexDirection: 'row', gap: 6, alignItems: 'center', padding: 8, borderRadius: 20, backgroundColor: '#111E40' }}>
              <Ionicons name="language" size={18} color={colors.saffron} />
              <Text style={{ color: colors.white, fontWeight: '700' }}>{langName(lang)}</Text>
              <Ionicons name="chevron-down" size={16} color={colors.saffron} />
            </Pressable>
          </View>

          <View style={{ gap: 10 }}>
            <Logo size={68} />
            <Text style={{ fontSize: 34, fontWeight: '900', color: colors.white }}>{t('appName')}</Text>
            <Text style={{ fontSize: 17, color: '#C9D6EA' }}>{t('tagline')}</Text>
          </View>

          <View style={{ backgroundColor: colors.white, borderRadius: radius.xl, padding: 22, gap: 14 }}>
            <Text style={font.tiny}>{t('regStep')} 1/3 · {t('registerT')}</Text>
            <Text style={font.h2}>{t('loginTitle')}</Text>
            <Text style={font.small}>{t('loginSub')}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14 }}>
              <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text, marginRight: 8 }}>+91</Text>
              <TextInput
                value={phone}
                onChangeText={(v) => setPhone(digits(v).slice(0, 10))}
                keyboardType="phone-pad"
                placeholder="98XXXXXXXX"
                placeholderTextColor="#9AA7B8"
                style={{ flex: 1, fontSize: 18, paddingVertical: 14, color: colors.text, letterSpacing: 1 }}
                maxLength={10}
                autoFocus
              />
            </View>
            <Button title={t('sendOtp')} onPress={send} disabled={!valid || demoLoading} loading={loading} variant="saffron" icon="chatbubble-ellipses-outline" />
            <Button title={t('demoLogin')} onPress={demoLogin} disabled={loading} loading={demoLoading} variant="secondary" icon="flash-outline" />
            <Text style={[font.tiny, { textAlign: 'center' }]}>
              {t('agreeNote')}:{' '}
              <Text style={{ color: colors.navy2, fontWeight: '700' }} onPress={() => Linking.openURL(`${base}/terms`)}>{t('terms')}</Text>
              {' · '}
              <Text style={{ color: colors.navy2, fontWeight: '700' }} onPress={() => Linking.openURL(`${base}/privacy`)}>{t('privacy')}</Text>
            </Text>
          </View>
          <Text style={{ color: '#8FA3C0', fontSize: 11, textAlign: 'center', lineHeight: 16 }}>{t('disclaimer')}</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
