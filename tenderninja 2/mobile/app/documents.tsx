import Ionicons from '@expo/vector-icons/Ionicons';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Text, View } from 'react-native';
import { Badge, Button, Card, Empty, Field, Header, Loading, Screen, Section } from '@/components/ui';
import { DOC_TYPES, k } from '@/lib/constants';
import { daysLeft, parseDMY, toDMY } from '@/lib/format';
import { useSession } from '@/lib/session';
import { fnError, supabase, type BusinessDocument } from '@/lib/supabase';
import { colors, font } from '@/lib/theme';

const MAX = 5 * 1024 * 1024;

/** Document vault: har business ke GST/PAN/ISO... number, validity aur file */
export default function Documents() {
  const { t, active, businesses, profile } = useSession();
  const biz = active ?? businesses[0] ?? null;
  const [docs, setDocs] = useState<Record<string, BusinessDocument>>({});
  const [draft, setDraft] = useState<Record<string, { num: string; date: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    if (!biz) return;
    const { data } = await supabase.from('business_documents').select('*').eq('business_id', biz.id);
    const map: Record<string, BusinessDocument> = {};
    for (const d of (data ?? []) as BusinessDocument[]) map[d.doc_type] = d;
    setDocs(map);
    setDraft(Object.fromEntries(DOC_TYPES.map((d) => [d, { num: map[d]?.doc_number ?? '', date: toDMY(map[d]?.valid_till) }])));
    setLoaded(true);
  }, [biz]);
  useEffect(() => { load(); }, [load]);

  if (!biz) {
    return (
      <Screen>
        <Header title={t('documentsVault')} />
        <Empty icon="folder-open-outline" title={t('noClients')} sub={t('noClientsSub')}>
          <Button title={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} variant="secondary" />
        </Empty>
      </Screen>
    );
  }
  if (!loaded) return <Loading />;

  const upsert = async (type: string, extra: Partial<BusinessDocument> = {}) => {
    const d = draft[type];
    const valid = d.date.trim() ? parseDMY(d.date) : null;
    if (d.date.trim() && !valid) { Alert.alert(t('error'), t('invalidDate')); return false; }
    const { error } = await supabase.from('business_documents').upsert(
      { business_id: biz.id, doc_type: type, doc_number: d.num.trim() || null, valid_till: valid, ...extra },
      { onConflict: 'business_id,doc_type' });
    if (error) { Alert.alert(t('error'), error.message); return false; }
    return true;
  };

  const save = async (type: string) => {
    setBusy(type);
    if (await upsert(type)) { await load(); Alert.alert('✓', t('savedOk')); }
    setBusy(null);
  };

  const upload = async (type: string) => {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    if ((a.size ?? 0) > MAX) return Alert.alert(t('error'), t('fileTooBig'));
    setBusy(type);
    try {
      const ext = (a.name.split('.').pop() ?? 'pdf').toLowerCase().replace(/[^a-z]/g, '') || 'pdf';
      const path = `${biz.id}/${type}-${Date.now()}.${ext}`;
      const body = await (await fetch(a.uri)).arrayBuffer();
      const { error } = await supabase.storage.from('documents').upload(path, body, { contentType: a.mimeType ?? 'application/pdf', upsert: false });
      if (error) throw error;
      const old = docs[type]?.file_path;
      if (await upsert(type, { file_path: path })) {
        if (old) await supabase.storage.from('documents').remove([old]);
        await load();
      }
    } catch (e) {
      Alert.alert(t('error'), await fnError(e));
    }
    setBusy(null);
  };

  const view = async (path: string) => {
    const { data, error } = await supabase.storage.from('documents').createSignedUrl(path, 300);
    if (error || !data) return Alert.alert(t('error'), error?.message ?? '');
    Linking.openURL(data.signedUrl);
  };

  return (
    <Screen>
      <Header title={t('documentsVault')} sub={profile?.role === 'consultant' ? biz.name : t('docsSub')} />
      {profile?.role === 'consultant' ? <Text style={font.small}>{t('docsSub')}</Text> : null}
      {DOC_TYPES.map((type) => {
        const d = docs[type];
        const left = daysLeft(d?.valid_till);
        const status = d?.valid_till
          ? left != null && left < 0 ? <Badge label={t('expiredLbl')} tone="red" />
            : left != null && left <= 30 ? <Badge label={t('expiresIn').replace('{n}', String(left))} tone="amber" />
            : <Badge label={toDMY(d.valid_till)} tone="green" />
          : d?.doc_number || d?.file_path ? <Badge label="✓" tone="green" /> : null;
        return (
          <Section key={type} title={t(k('doc_' + type))} icon={d?.file_path ? 'document-attach-outline' : 'document-outline'} right={undefined}>
            <View style={{ flexDirection: 'row', gap: 6 }}>{status}</View>
            <Field label={t('docNumber')} value={draft[type]?.num ?? ''} onChangeText={(v) => setDraft({ ...draft, [type]: { ...draft[type], num: v } })} />
            <Field label={t('validTillDate')} value={draft[type]?.date ?? ''} placeholder="31-03-2027" keyboardType="numbers-and-punctuation"
              onChangeText={(v) => setDraft({ ...draft, [type]: { ...draft[type], date: v } })} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button title={t('save')} onPress={() => save(type)} loading={busy === type} style={{ flex: 1 }} />
              <Button title={d?.file_path ? t('replaceFile') : t('upload')} icon="cloud-upload-outline" variant="secondary" onPress={() => upload(type)} style={{ flex: 1 }} />
            </View>
            {d?.file_path ? <Button title={t('viewFile')} icon="eye-outline" variant="ghost" onPress={() => view(d.file_path!)} /> : null}
          </Section>
        );
      })}
      <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
        <Ionicons name="lock-closed-outline" size={18} color={colors.sub} />
        <Text style={[font.small, { flex: 1 }]}>PDF / JPG / PNG · 5 MB</Text>
      </Card>
    </Screen>
  );
}
