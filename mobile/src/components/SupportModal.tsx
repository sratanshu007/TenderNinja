import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/session';
import { colors, font, radius, shadow, space } from '../lib/theme';

type ChatMsg = {
  id: string;
  role: 'user' | 'bot';
  text: string;
};

const DEV_TICKETS_KEY = 'ts.devSupportReqs';

export function SupportModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, lang, profile, active, settings } = useSession();

  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [escalated, setEscalated] = useState(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    if (visible) {
      setMessages([{ id: 'welcome', role: 'bot', text: t('botWelcome') }]);
      setEscalated(false);
    }
  }, [visible, t]);

  // Poori chat transcript ko ticket ke roop mein save karo (Admin panel par dikhne ke liye)
  const createAdminTicket = async (
    chatHistory: ChatMsg[],
    subjectOverride?: string,
  ) => {
    if (!profile) return;
    const firstUserMsg = chatHistory.find((m) => m.role === 'user')?.text || 'Support Query';
    const subject = (subjectOverride || firstUserMsg).slice(0, 80);
    const transcript = chatHistory
      .filter((m) => m.id !== 'welcome')
      .map((m) => `${m.role === 'user' ? 'User' : 'Bot'}: ${m.text}`)
      .join('\n\n');

    if (profile.id === 'dev-user-id') {
      const raw = await AsyncStorage.getItem(DEV_TICKETS_KEY);
      const prev = raw ? JSON.parse(raw) : [];
      const next = {
        id: `dev-${Date.now()}`,
        subject,
        message: transcript,
        status: 'open',
        admin_note: null,
        created_at: new Date().toISOString(),
      };
      await AsyncStorage.setItem(DEV_TICKETS_KEY, JSON.stringify([next, ...prev]));
      return;
    }

    await supabase.from('support_requests').insert({
      profile_id: profile.id,
      business_id: active?.id || null,
      subject,
      message: transcript,
      status: 'open',
    });
  };

  // Bot ko query bhejo (pehle Supabase Edge Function, fallback mein Next.js /api/support-bot)
  const askBot = async (
    userText: string,
    history: ChatMsg[],
  ): Promise<{ reply: string; escalate: boolean; subject?: string }> => {
    const compactHistory = history
      .filter((m) => m.id !== 'welcome')
      .slice(-8)
      .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));

    if (profile?.id !== 'dev-user-id') {
      try {
        const { data, error } = await supabase.functions.invoke('support-bot', {
          body: {
            message: userText,
            history: compactHistory,
            lang,
            business_name: active?.name || '',
          },
        });
        if (!error && data && typeof data.reply === 'string') {
          return {
            reply: data.reply,
            escalate: Boolean(data.escalate),
            subject: data.subject,
          };
        }
      } catch {
        // Edge Function abhi deploy nahi hui ho toh fallback par jao
      }
    }

    const host = Constants.expoConfig?.hostUri?.split(':')[0];
    const base = host
      ? `http://${host}:3000`
      : settings.web_base_url.replace(/\/$/, '');

    const res = await fetch(`${base}/api/support-bot`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: userText,
        history: compactHistory,
        lang,
        business_name: active?.name || '',
      }),
    });
    if (!res.ok) {
      throw new Error('bot_unavailable');
    }
    const json = await res.json();
    return {
      reply: String(json.reply || t('botEscalated')),
      escalate: Boolean(json.escalate),
      subject: json.subject,
    };
  };

  const handleSend = async () => {
    const text = input.trim();
    if (!text || sending) return;

    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', text };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const result = await askBot(text, nextHistory);
      const botMsg: ChatMsg = {
        id: `b-${Date.now()}`,
        role: 'bot',
        text: result.reply,
      };
      const updated = [...nextHistory, botMsg];
      setMessages(updated);

      if (result.escalate && !escalated) {
        setEscalated(true);
        await createAdminTicket(updated, result.subject);
      }
    } catch {
      const fallbackMsg: ChatMsg = {
        id: `b-${Date.now()}`,
        role: 'bot',
        text: t('botEscalated'),
      };
      const updated = [...nextHistory, fallbackMsg];
      setMessages(updated);
      if (!escalated) {
        setEscalated(true);
        await createAdminTicket(updated);
      }
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  // Manual escalate button agar user seedhe admin ko bhejna chahe
  const handleManualEscalate = async () => {
    if (sending || escalated) return;
    setSending(true);
    try {
      const botMsg: ChatMsg = {
        id: `b-${Date.now()}`,
        role: 'bot',
        text: t('botEscalated'),
      };
      const updated = [...messages, botMsg];
      setMessages(updated);
      setEscalated(true);
      await createAdminTicket(updated);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={font.h2}>{t('supportTitle')}</Text>
              <Text style={[font.small, { marginTop: 2 }]}>{t('supportSub')}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.scroll}
            contentContainerStyle={{ paddingBottom: space(4) }}
            showsVerticalScrollIndicator={false}
          >
            {/* Chat Bubbles */}
            <View style={styles.chatBox}>
              {messages.map((m) => (
                <View
                  key={m.id}
                  style={[
                    styles.bubble,
                    m.role === 'user' ? styles.userBubble : styles.botBubble,
                  ]}
                >
                  <Text
                    style={[
                      styles.bubbleText,
                      m.role === 'user' ? styles.userText : styles.botText,
                    ]}
                  >
                    {m.text}
                  </Text>
                </View>
              ))}
              {sending && (
                <View style={[styles.bubble, styles.botBubble, styles.thinkingRow]}>
                  <ActivityIndicator size="small" color={colors.navy} />
                  <Text style={[font.small, { marginLeft: space(2) }]}>{t('botThinking')}</Text>
                </View>
              )}
            </View>

            {/* Manual Escalate Button */}
            {!escalated && messages.some((m) => m.role === 'user') && (
              <TouchableOpacity
                onPress={handleManualEscalate}
                disabled={sending}
                style={styles.escalateBtn}
              >
                <Ionicons name="paper-plane-outline" size={16} color={colors.navy} />
                <Text style={styles.escalateText}>{t('botEscalateBtn')}</Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Input Bar */}
          <View style={styles.inputBar}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={t('botPlaceholder')}
              placeholderTextColor={colors.sub}
              style={styles.input}
              multiline
              maxLength={600}
              editable={!sending}
            />
            <TouchableOpacity
              onPress={handleSend}
              disabled={sending || !input.trim()}
              style={[
                styles.sendBtn,
                (!input.trim() || sending) && { opacity: 0.45 },
              ]}
            >
              <Ionicons name="send" size={18} color={colors.white} />
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(11,21,48,0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: '90%',
    minHeight: '72%',
    paddingTop: space(4),
    ...shadow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space(5),
    paddingBottom: space(3),
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
    paddingHorizontal: space(4),
    paddingTop: space(3),
  },
  chatBox: {
    gap: space(2.5),
  },
  bubble: {
    maxWidth: '84%',
    paddingVertical: space(2.5),
    paddingHorizontal: space(3.5),
    borderRadius: radius.md,
  },
  botBubble: {
    alignSelf: 'flex-start',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.navy,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  botText: {
    color: colors.text,
  },
  userText: {
    color: colors.white,
  },
  thinkingRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  escalateBtn: {
    marginTop: space(3),
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space(1.5),
    paddingVertical: space(2),
    paddingHorizontal: space(3),
    borderRadius: radius.sm,
    backgroundColor: colors.saffronSoft,
    borderWidth: 1,
    borderColor: colors.saffron,
  },
  escalateText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.navy,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: space(2),
    paddingHorizontal: space(4),
    paddingVertical: space(3),
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 100,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    paddingHorizontal: space(3),
    paddingVertical: space(2.5),
    fontSize: 14,
    color: colors.text,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
