import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Badge, Button, Card, Field } from '@/components/ui';
import { k } from '@/lib/constants';
import { dateIN } from '@/lib/format';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

interface SupportReq {
  id: string;
  subject: string;
  message: string;
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  admin_note: string | null;
  created_at: string;
}

const TONE = { open: 'saffron', in_progress: 'amber', resolved: 'green', closed: 'grey' } as const;
const DEV_KEY = 'ts.devSupportReqs';

/** Help & Support modal: user ki request seedha admin panel (/admin/support) me jaati hai */
export function SupportModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, profile, active } = useSession();
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [reqs, setReqs] = useState<SupportReq[]>([]);

  const load = useCallback(async () => {
    if (!profile) return;
    if (profile.id === 'dev-user-id') {
      const raw = await AsyncStorage.getItem(DEV_KEY);
      setReqs(raw ? (JSON.parse(raw) as SupportReq[]) : []);
      return;
    }
    const { data } = await supabase
      .from('support_requests')
      .select('id,subject,message,status,admin_note,created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    setReqs((data ?? []) as SupportReq[]);
  }, [profile]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const send = async () => {
    if (!profile) return Alert.alert(t('error'), t('error'));
    if (!subject.trim() || !message.trim()) return Alert.alert(t('error'), t('supportNeedFields'));
    setBusy(true);
    try {
      if (profile.id === 'dev-user-id') {
        const item: SupportReq = {
          id: `dev-sup-${Date.now()}`,
          subject: subject.trim(),
          message: message.trim(),
          status: 'open',
          admin_note: null,
          created_at: new Date().toISOString(),
        };
        const next = [item, ...reqs];
        await AsyncStorage.setItem(DEV_KEY, JSON.stringify(next));
        setReqs(next);
        setBusy(false);
        setSubject('');
        setMessage('');
        return Alert.alert('✓', `${t('supportSent')} (Demo Mode: local save)`);
      }
      const bizId = active?.id && /^[0-9a-f-]{36}$/i.test(active.id) ? active.id : null;
      const { error } = await supabase.from('support_requests').insert({
        profile_id: profile.id,
        business_id: bizId,
        subject: subject.trim(),
        message: message.trim(),
        status: 'open',
      });
      if (error) {
        setBusy(false);
        return Alert.alert(t('error'), error.message);
      }
      await load();
      setBusy(false);
      setSubject('');
      setMessage('');
      Alert.alert('✓', t('supportSent'));
    } catch (e) {
      setBusy(false);
      Alert.alert(t('error'), (e as Error)?.message ?? t('error'));
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, backgroundColor: 'rgba(11,21,48,0.5)', justifyContent: 'flex-end' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 26, borderTopRightRadius: 26, maxHeight: '85%', paddingTop: 12, paddingHorizontal: 20, paddingBottom: 24, gap: 10 }}>
          <View style={{ alignItems: 'center' }}><View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: colors.border }} /></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={font.h2}>{t('supportTitle')}</Text>
            <Button title="✕" variant="ghost" onPress={onClose} style={{ minHeight: 36, paddingHorizontal: 10 }} />
          </View>
          <Text style={font.small}>{t('supportSub')}</Text>
          <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
            <Field label={t('supportSubject')} value={subject} onChangeText={setSubject} placeholder={t('supportSubjectPh')} />
            <Field label={t('supportMessage')} value={message} onChangeText={setMessage} placeholder={t('supportMessagePh')} multiline />
            <Button title={t('sendRequest')} variant="saffron" icon="send" loading={busy} onPress={send} />
            <Button title="support@tenderninja.in" icon="mail-outline" variant="ghost" onPress={() => Linking.openURL('mailto:support@tenderninja.in')} />

            {reqs.length ? <Text style={[font.h3, { marginTop: 4 }]}>{t('myRequests')}</Text> : null}
            {reqs.map((r) => (
              <Card key={r.id} style={{ backgroundColor: colors.bg }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[font.h3, { flex: 1 }]}>{r.subject}</Text>
                  <Badge label={t(k('sup_' + r.status))} tone={TONE[r.status]} />
                </View>
                <Text style={font.small}>{r.message}</Text>
                <Text style={font.tiny}>{dateIN(r.created_at)}</Text>
                {r.admin_note ? <Text style={[font.small, { color: colors.navy, fontWeight: '600' }]}>💬 {r.admin_note}</Text> : null}
              </Card>
            ))}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
