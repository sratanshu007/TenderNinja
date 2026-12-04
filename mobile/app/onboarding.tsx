import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LanguagePicker } from '@/components/LanguagePicker';
import { Button, Field, type IconName } from '@/components/ui';
import { backendFetch } from '@/lib/backendApi';
import { useSession } from '@/lib/session';
import type { Role } from '@/lib/supabase';
import { colors, font, radius } from '@/lib/theme';

function Option({ icon, title, sub, active, onPress }: { icon: IconName; title: string; sub?: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: radius.lg, borderWidth: 2, borderColor: active ? colors.saffron : colors.border, backgroundColor: active ? colors.saffronSoft : colors.white }}
    >
      <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: active ? colors.saffron : '#EEF1F5', alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={22} color={colors.navy} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={font.h3}>{title}</Text>
        {sub ? <Text style={font.small}>{sub}</Text> : null}
      </View>
      <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={active ? colors.saffron : colors.border} />
    </Pressable>
  );
}

/** Step 2/3: Navy header + 3-segment progress bar + role cards + naam + bhasha */
export default function Onboarding() {
  const { t, lang, profile, session, refresh } = useSession();
  const [role, setRole] = useState<Role>(profile?.role === 'consultant' ? 'consultant' : 'msme');
  const [name, setName] = useState(profile?.full_name ?? '');
  const [saving, setSaving] = useState(false);

  const rawPhone = (session?.user.phone || profile?.phone || '').replace(/^\+?91/, '');
  const formattedPhone = rawPhone.length === 10 ? `+91 ${rawPhone.slice(0, 5)} ${rawPhone.slice(5)}` : rawPhone ? `+${rawPhone}` : '';

  const done = async () => {
    if (!profile) return;
    setSaving(true);
    if (profile.id === 'dev-user-id') {
      await AsyncStorage.setItem('ts.devProfileRole', role);
      await AsyncStorage.setItem('ts.devProfileName', name.trim());
    } else {
      try {
        await backendFetch('/api/auth/profile', {
          method: 'PUT',
          body: JSON.stringify({ role, full_name: name.trim() || null, language: lang, onboarded: true }),
        });
      } catch (e) {
        setSaving(false);
        return Alert.alert(t('error'), (e as Error)?.message || t('error'));
      }
    }
    await refresh();
    setSaving(false);
    router.replace(role === 'consultant' ? '/clients' : '/business-form');
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        {/* Dark navy header */}
        <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 22, gap: 12 }}>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.green }} />
            <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.saffron }} />
            <View style={{ flex: 1, height: 5, borderRadius: 3, backgroundColor: '#24365F' }} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <Text style={{ color: '#C9D6EA', fontSize: 12, fontWeight: '700' }}>{t('regStep')} 2/3</Text>
            {formattedPhone ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(30,158,90,0.18)', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(30,158,90,0.4)' }}>
                <Ionicons name="checkmark-circle" size={14} color={colors.green} />
                <Text style={{ color: '#A6F0C6', fontSize: 12, fontWeight: '700' }}>{t('numberVerified')} · {formattedPhone}</Text>
              </View>
            ) : null}
          </View>
          <Text style={{ color: colors.white, fontSize: 28, fontWeight: '900', letterSpacing: -0.5 }}>{t('whoAreYou')}</Text>
          <Text style={{ color: '#C9D6EA', fontSize: 14 }}>{t('onboardingSub')}</Text>
        </View>

        {/* Light sheet */}
        <View style={{ flex: 1, backgroundColor: colors.bg, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl, overflow: 'hidden' }}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 20, gap: 14, paddingBottom: 24 }}>
            <Option icon="storefront-outline" title={t('roleMsme')} sub={t('roleMsmeSub')} active={role === 'msme'} onPress={() => setRole('msme')} />
            <Option icon="people-outline" title={t('roleConsultant')} sub={t('roleConsultantSub')} active={role === 'consultant'} onPress={() => setRole('consultant')} />
            <Field
              label={t('yourName')}
              value={name}
              onChangeText={setName}
              placeholder="Rakesh Sharma"
              autoCapitalize="words"
              returnKeyType="done"
              onSubmitEditing={done}
            />
            <LanguagePicker label={t('chooseLang')} />
          </ScrollView>

          <SafeAreaView edges={['bottom']} style={{ backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 20, paddingVertical: 12 }}>
            <Button title={t('next')} onPress={done} loading={saving} variant="saffron" icon="arrow-forward" />
          </SafeAreaView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
