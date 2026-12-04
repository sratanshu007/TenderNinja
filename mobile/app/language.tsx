import AsyncStorage from '@react-native-async-storage/async-storage';
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Logo } from '@/components/ui';
import { useSession } from '@/lib/session';
import { LANGUAGES } from '@/lib/languages';
import { colors, radius } from '@/lib/theme';

export const LANG_CHOSEN_KEY = 'tn.langChosen';

/** Pehli baar app khule: bhasha chuno */
export default function LanguageScreen() {
  const { lang, setLang, t } = useSession();
  const next = async () => {
    await AsyncStorage.setItem(LANG_CHOSEN_KEY, '1');
    if (router.canGoBack()) router.back();
    else router.replace('/login');
  };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.navy }}>
      <View style={{ flex: 1, padding: 20 }}>
        <View style={{ gap: 10, marginTop: 8 }}>
          <Logo size={52} />
          <Text style={{ color: colors.white, fontSize: 30, fontWeight: '900', letterSpacing: -0.5 }}>{t('langTitle')}</Text>
          <Text style={{ color: '#C9D6EA', fontSize: 15 }}>Choose your language · भाषा चुनें</Text>
        </View>
        <ScrollView style={{ flex: 1, marginVertical: 16 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingBottom: 8 }}>
          {LANGUAGES.map((o) => {
            const on = lang === o.code;
            return (
              <Pressable
                key={o.code}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setLang(o.code)}
                style={{ width: '48%', flexGrow: 1, gap: 4, padding: 14, borderRadius: radius.lg, borderWidth: 2, borderColor: on ? colors.saffron : '#24365F', backgroundColor: on ? '#1B2C5A' : '#111E40' }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ flex: 1, color: colors.white, fontSize: 20, fontWeight: '800' }}>{o.native}</Text>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={on ? colors.saffron : '#4A5E86'} />
                </View>
                <Text style={{ color: '#9FB1CC', fontSize: 12 }} numberOfLines={2}>{o.sample}</Text>
              </Pressable>
            );
          })}
          <Text style={{ width: '100%', color: '#8FA3C0', fontSize: 12, textAlign: 'center', marginTop: 4 }}>{t('langSub')}</Text>
        </ScrollView>
        <Button title={t('continue')} variant="saffron" icon="arrow-forward" onPress={next} />
      </View>
    </SafeAreaView>
  );
}
