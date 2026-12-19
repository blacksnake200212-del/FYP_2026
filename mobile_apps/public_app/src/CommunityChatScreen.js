import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useThemed } from './theme';
import { supabase } from './supabaseClient';
import { shortTime } from './NotificationsScreen';
import { ChatBubbleIcon } from './Icons';

const NEWEST = 50;

// Add or replace rows by id and keep them in time order.
const merge = (list, rows) => {
  const byId = new Map(list.map((m) => [String(m.id), m]));
  rows.forEach((m) => byId.set(String(m.id), m));
  return [...byId.values()].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
};

export default function CommunityChatScreen({ t }) {
  const { styles, c: tc } = useThemed(lightStyles);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState([]);
  const [mine, setMine] = useState([]); // own messages not saved yet: { key, text, at, state }
  const [myIds, setMyIds] = useState([]); // database ids of messages sent from this screen
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const scrollViewRef = useRef();

  const load = async () => {
    try {
      const { data, error } = await supabase
        .from('community_messages')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(NEWEST);
      if (error) throw error;
      setMessages((prev) => merge(prev, data || []));
      setFailed(false);
    } catch (err) {
      console.warn('Chat:', err.message);
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    const channel = supabase
      .channel('public-chat-room')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'community_messages' }, (payload) => {
        if (payload && payload.new) setMessages((prev) => merge(prev, [payload.new]));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') load(); // messages may have been sent while the channel was down
      });
    return () => { supabase.removeChannel(channel); };
  }, []);

  // The message stays marked "not sent" until the database has accepted it.
  const send = async (item) => {
    setMine((prev) => [...prev.filter((m) => m.key !== item.key), { ...item, state: 'sending' }]);
    try {
      const { data, error } = await supabase
        .from('community_messages')
        .insert([{ dam_id: 'TABBOWA-01', sender_name: 'Community Member', sender_role: 'CITIZEN', message: item.text, is_system: false }])
        .select('*');
      if (error) throw error;
      const saved = data && data[0];
      if (saved) {
        setMyIds((prev) => [...prev, String(saved.id)]);
        setMessages((prev) => merge(prev, [saved]));
      }
      setMine((prev) => prev.filter((m) => m.key !== item.key));
    } catch (err) {
      console.warn('Chat send:', err.message);
      setMine((prev) => prev.map((m) => (m.key === item.key ? { ...m, state: 'failed' } : m)));
    }
  };

  const handleSend = () => {
    const text = inputText.trim();
    if (!text) return;
    setInputText('');
    send({ key: `local-${Date.now()}`, text, at: new Date().toISOString() });
  };

  const nothing = messages.length === 0 && mine.length === 0;

  return (
    <KeyboardAvoidingView style={styles.container} behavior="padding" keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.channelTitle}>{t.communityChat}</Text>
          <Text style={styles.channelSub}>{t.chatSub}</Text>
        </View>
        <ChatBubbleIcon size={24} color={tc('#2563EB')} />
      </View>

      <ScrollView
        ref={scrollViewRef}
        style={styles.messagesList}
        contentContainerStyle={styles.messagesContent}
        onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
      >
        {isLoading && <ActivityIndicator style={styles.loadingContainer} size="small" color={tc('#2563EB')} />}
        {failed && (
          <TouchableOpacity onPress={load} style={styles.failedBox}>
            <Text style={styles.failedText}>{t.reportFailedSub}</Text>
            <Text style={styles.failedText}>↻ {t.tryAgain}</Text>
          </TouchableOpacity>
        )}
        {!isLoading && !failed && nothing && (
          <View style={styles.emptyContainer}>
            <ChatBubbleIcon size={40} color={tc('#CBD5E1')} />
            <Text style={styles.emptyTitle}>{t.chatEmpty}</Text>
            <Text style={styles.emptySub}>{t.chatEmptySub}</Text>
          </View>
        )}

        {messages.map((item) => {
          const official = item.sender_role === 'OPERATOR';
          if (item.is_system || official) {
            return (
              <View key={item.id} style={styles.systemMsgContainer}>
                <View style={styles.systemBadge}>
                  <Text style={styles.systemIcon}>📢</Text>
                  <View style={{ flexShrink: 1 }}>
                    <Text style={styles.systemFrom}>{t.operator}  •  {shortTime(item.created_at)}</Text>
                    <Text style={styles.systemText}>{item.message}</Text>
                  </View>
                </View>
              </View>
            );
          }
          const isMe = myIds.includes(String(item.id));
          const name = !item.sender_name || item.sender_name === 'Community Member' ? t.neighbour : item.sender_name;
          return (
            <View key={item.id} style={[styles.msgRow, isMe ? styles.msgRowMe : styles.msgRowOther]}>
              {!isMe && <View style={styles.avatarCircle}><Text style={styles.avatarText}>{Array.from(name)[0]}</Text></View>}
              <View style={[styles.msgBubble, isMe ? styles.bubbleMe : styles.bubbleOther]}>
                {!isMe && <Text style={styles.senderName}>{name}</Text>}
                {item.photo_url ? <Image source={{ uri: item.photo_url }} style={styles.chatImage} resizeMode="cover" /> : null}
                <Text style={[styles.msgText, isMe && styles.msgTextMe]}>{item.message}</Text>
                <Text style={[styles.msgTime, isMe && styles.msgTimeMe]}>{shortTime(item.created_at)}</Text>
              </View>
            </View>
          );
        })}

        {mine.map((m) => (
          <View key={m.key} style={[styles.msgRow, styles.msgRowMe]}>
            <TouchableOpacity
              disabled={m.state !== 'failed'}
              onPress={() => send(m)}
              style={[styles.msgBubble, styles.bubbleMe, m.state === 'failed' && styles.bubbleFailed]}
            >
              <Text style={[styles.msgText, styles.msgTextMe]}>{m.text}</Text>
              <Text style={[styles.msgTime, styles.msgTimeMe]}>{m.state === 'failed' ? t.notSent : t.sending}</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      <View style={styles.inputContainer}>
        <TextInput
          style={styles.input}
          placeholder={t.typeMessage}
          placeholderTextColor={tc('#94A3B8')}
          value={inputText}
          onChangeText={setInputText}
          onSubmitEditing={handleSend}
          maxLength={500}
        />
        <TouchableOpacity style={styles.sendBtn} onPress={handleSend} disabled={!inputText.trim()} accessibilityLabel="Send">
          <Text style={styles.sendIcon}>➤</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const lightStyles = StyleSheet.create({
  failedBox: { backgroundColor: '#FEF3C7', borderRadius: 12, padding: 12, marginBottom: 12 },
  failedText: { color: '#B45309', fontSize: 13, fontWeight: '600', lineHeight: 19 },
  bubbleFailed: { backgroundColor: '#B91C1C' },
  systemFrom: { fontSize: 11, color: '#1D4ED8', fontWeight: '800', marginBottom: 2 },
  container: { flex: 1, backgroundColor: '#F1F5F9' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0'
  },
  channelTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  channelSub: { fontSize: 12, color: '#64748B', marginTop: 1 },

  messagesList: { flex: 1 },
  messagesContent: { padding: 16, paddingBottom: 20 },

  loadingContainer: { alignItems: 'center', paddingVertical: 40 },

  emptyContainer: { alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#64748B', marginTop: 10 },
  emptySub: { fontSize: 12, color: '#94A3B8', textAlign: 'center', marginTop: 4, lineHeight: 18 },

  msgRow: { flexDirection: 'row', marginBottom: 12, alignItems: 'flex-end' },
  msgRowOther: { justifyContent: 'flex-start' },
  msgRowMe: { justifyContent: 'flex-end' },

  avatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#3B82F6',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8
  },
  avatarText: { color: '#FFFFFF', fontWeight: '800', fontSize: 13 },

  msgBubble: {
    maxWidth: '78%',
    borderRadius: 14,
    padding: 10,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 3,
    elevation: 1
  },
  bubbleOther: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderBottomLeftRadius: 2
  },
  bubbleMe: {
    backgroundColor: '#2563EB',
    borderBottomRightRadius: 2
  },
  senderName: { fontSize: 11, fontWeight: '700', color: '#2563EB', marginBottom: 4 },
  chatImage: { width: 200, height: 110, borderRadius: 8, marginBottom: 6 },
  msgText: { fontSize: 15, color: '#1E293B', lineHeight: 21 },
  msgTextMe: { color: '#FFFFFF' },
  msgTime: { fontSize: 11, color: '#94A3B8', marginTop: 4, alignSelf: 'flex-end' },
  msgTimeMe: { color: '#BFDBFE' },

  systemMsgContainer: { alignItems: 'center', marginVertical: 10 },
  systemBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6
  },
  systemIcon: { fontSize: 12 },
  systemText: { fontSize: 13, color: '#1D4ED8', fontWeight: '600' },

  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 8
  },
  input: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    fontSize: 14,
    color: '#0F172A'
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#2563EB',
    justifyContent: 'center',
    alignItems: 'center'
  },
  sendIcon: { color: '#FFFFFF', fontSize: 16, marginLeft: 2 }
});
