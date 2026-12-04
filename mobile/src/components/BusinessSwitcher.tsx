import Ionicons from '@expo/vector-icons/Ionicons';
import React, { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { useSession } from '@/lib/session';
import { colors, font, radius } from '@/lib/theme';

/** Consultant ke liye: client dropdown */
export function BusinessSwitcher() {
  const { businesses, active, setActive, t, profile } = useSession();
  const [open, setOpen] = useState(false);
  if (profile?.role !== 'consultant' || businesses.length < 1 || !active) return null;
  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.white, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, paddingVertical: 10 }}
      >
        <Ionicons name="briefcase-outline" size={18} color={colors.navy} />
        <Text style={[font.body, { flex: 1, fontWeight: '700' }]} numberOfLines={1}>{active.name}</Text>
        <Ionicons name="chevron-down" size={18} color={colors.sub} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={{ flex: 1, backgroundColor: 'rgba(11,37,69,0.4)', justifyContent: 'flex-end' }} onPress={() => setOpen(false)}>
          <View style={{ backgroundColor: colors.white, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, gap: 6, maxHeight: '70%' }}>
            <Text style={[font.h3, { marginBottom: 8 }]}>{t('switchClient')}</Text>
            {businesses.map((b) => (
              <Pressable
                key={b.id}
                onPress={() => { setActive(b.id); setOpen(false); }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 }}
              >
                <Ionicons name={b.id === active.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={colors.navy} />
                <Text style={[font.body, { flex: 1 }]}>{b.name}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}
