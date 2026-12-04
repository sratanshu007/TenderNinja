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
import Ionicons from '@expo/vector-icons/Ionicons';
import { backendFetch } from '../lib/backendApi';
import { useSession } from '../lib/session';
import { colors, font, radius, shadow, space } from '../lib/theme';

type ChatMsg = {
  id: string;
  role: 'user' | 'bot';
  text: string;
};

const DEV_TICKETS_KEY = 'ts.devSupportReqs';

export function SupportModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, lang, profile, active } = useSession();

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

    await backendFetch('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        business_id: active?.id || null,
        subject,
        message: transcript,
      }),
    });
  };

  const [convId, setConvId] = useState<string | null>(null);
  const [ticketNo, setTicketNo] = useState<string | null>(null);

  // Bot ko query bhejo (own backend /api/support/conversations/:id/messages)
  const askBot = async (
    userText: string,
    _history: ChatMsg[],
  ): Promise<{ reply: string; escalate: boolean; subject?: string }> => {
    let cid = convId;
    if (!cid) {
      const created = await backendFetch<{ conversation: { id: string } }>('/api/support/conversations', {
        method: 'POST',
        body: JSON.stringify({
          subject: userText.slice(0, 80) || 'TenderNinja Support',
          business_id: active?.id && !active.id.startsWith('dev-') ? active.id : null,
          language: lang === 'hi' ? 'hi' : lang === 'en' ? 'en' : 'hinglish',
        }),
      });
      cid = created.conversation.id;
      setConvId(cid);
    }

    const res = await backendFetch<{
      ai_message: { message: string };
      ai: { needs_human_escalation?: boolean; should_offer_ticket?: boolean; suggested_subject?: string };
    }>(`/api/support/conversations/${encodeURIComponent(cid)}/messages`, {
      method: 'POST',
      timeoutMs: 25_000,
      body: JSON.stringify({ message: userText }),
    });

    return {
      reply: res.ai_message?.message || t('botEscalated'),
      escalate: Boolean(res.ai?.needs_human_escalation),
      subject: res.ai?.suggested_subject,
    };
  };

  const escalateToBackend = async () => {
    if (convId && profile?.id !== 'dev-user-id') {
      const res = await backendFetch<{ ticket: { ticket_number?: string } }>(
        `/api/support/conversations/${encodeURIComponent(convId)}/escalate`,
        { method: 'POST', body: '{}' },
      );
      if (res.ticket?.ticket_number) setTicketNo(res.ticket.ticket_number);
      return;
    }
    await createAdminTicket(messages, ticketNo ? `Ticket ${ticketNo}` : undefined);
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
        await escalateToBackend();
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Request failed';
      console.warn('[SupportModal] askBot failed:', reason);
      const fallbackMsg: ChatMsg = {
        id: `b-${Date.now()}`,
        role: 'bot',
        text: __DEV__ ? `${t('botEscalated')}\n\n(Debug: ${reason})` : t('botEscalated'),
      };
      const updated = [...nextHistory, fallbackMsg];
      setMessages(updated);
      if (!escalated) {
        setEscalated(true);
        await escalateToBackend().catch(() => null);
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
      await escalateToBackend();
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
