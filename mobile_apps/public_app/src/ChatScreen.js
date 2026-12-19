import React, { useState, useRef, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemed } from './theme';
import { ArrowLeftIcon, SendIcon, WaterDropIcon } from './Icons';

// What the question is about. Words in the three languages; the buttons always work.
const WORDS = {
  water: ['water', 'level', 'height', 'ජල', 'මට්ටම', 'நீர்', 'மட்ட'],
  gate: ['gate', 'open', 'close', 'දොර', 'கதவ'],
  safe: ['safe', 'flood', 'danger', 'evacuat', 'ආරක්ෂ', 'ගංවතුර', 'අනතුර', 'பாதுகாப்', 'வெள்ள', 'அபாய', 'ஆபத்'],
  weather: ['weather', 'rain', 'වැස', 'වැසි', 'කාලගුණ', 'மழை', 'வானிலை']
};

export function topicOf(text) {
  const lower = text.toLowerCase();
  // Safety first: "is it safe with this water level" must get the safety answer.
  return ['safe', 'weather', 'gate', 'water'].find((topic) => WORDS[topic].some((w) => lower.includes(w))) || null;
}

// Fixed answers from the dam data. Without live data it never says that it is safe.
export function answer(topic, t, dam, weather) {
  if (topic === 'weather') {
    if (!weather || !weather.condition || weather.tempC === null) return t.noWeather;
    return t.ansWeather(t.condition[weather.condition], weather.tempC, weather.rainChancePct ?? '--');
  }
  if (!topic) return t.ansUnknown;
  if (!dam.isLive) return t.ansOffline;
  if (dam.stage === 'SENSOR_FAULT' && topic !== 'gate') return t.stageSub.SENSOR_FAULT;
  if (topic === 'gate') return dam.gate > 0 ? t.ansGateOpen(dam.gate) : t.ansGateClosed;
  if (topic === 'water') return `${t.ansWater(dam.levelM.toFixed(2), Math.round(dam.level), t.stage[dam.stage])} ${t.stageSub[dam.stage]}`;
  return dam.stage === 'NORMAL' ? t.stageSub.NORMAL : [t.stageSub[dam.stage], ...t.steps[dam.stage]].join('\n• ');
}

const now = () => new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function ChatScreen({ t, dam, weather = null, onBack }) {
  const { styles, c: tc } = useThemed(lightStyles);
  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState([{ id: 'hello', sender: 'BOT', text: t.hello, time: now() }]);
  const scrollViewRef = useRef();

  const ask = (text, topic) => {
    const id = Date.now();
    setMessages((prev) => [
      ...prev,
      { id: `you-${id}`, sender: 'USER', text, time: now() },
      { id: `bot-${id}`, sender: 'BOT', text: answer(topic, t, dam, weather), time: now() }
    ]);
  };

  const handleSend = () => {
    const text = inputText.trim();
    if (!text) return;
    setInputText('');
    ask(text, topicOf(text));
  };

  useEffect(() => {
    scrollViewRef.current?.scrollToEnd({ animated: true });
  }, [messages]);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior="padding"
      >
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={onBack} activeOpacity={0.7}>
            <ArrowLeftIcon size={22} color={tc('#0F172A')} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>{t.assistant}</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Bot Profile Header Banner */}
        <View style={styles.botBanner}>
          <View style={styles.botAvatar}>
            <WaterDropIcon size={22} color={tc('#0284C7')} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.botName}>{t.assistant}</Text>
            <Text style={styles.botStatus}>{t.assistantSub}</Text>
          </View>
        </View>

        {/* Message Stream */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.chatScroll}
          contentContainerStyle={styles.chatContent}
          showsVerticalScrollIndicator={false}
        >
          {messages.map((m) => {
            const isUser = m.sender === 'USER';
            return (
              <View
                key={m.id}
                style={[
                  styles.messageRow,
                  isUser ? styles.messageRowUser : styles.messageRowBot
                ]}
              >
                {!isUser && (
                  <View style={styles.msgAvatar}>
                    <WaterDropIcon size={16} color={tc('#0284C7')} />
                  </View>
                )}

                <View
                  style={[
                    styles.bubble,
                    isUser ? styles.bubbleUser : styles.bubbleBot
                  ]}
                >
                  <Text
                    style={[
                      styles.bubbleText,
                      isUser ? styles.bubbleTextUser : styles.bubbleTextBot
                    ]}
                  >
                    {m.text}
                  </Text>
                  <Text
                    style={[
                      styles.timeText,
                      isUser ? styles.timeTextUser : styles.timeTextBot
                    ]}
                  >
                    {m.time}
                  </Text>
                </View>
              </View>
            );
          })}
        </ScrollView>

        <ScrollView horizontal style={styles.askRow} contentContainerStyle={styles.askContent} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {Object.entries(t.ask).map(([topic, question]) => (
            <TouchableOpacity key={topic} style={styles.askChip} onPress={() => ask(question, topic)} activeOpacity={0.8}>
              <Text style={styles.askText}>{question}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Bottom Input Bar */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.textInput}
            placeholder={t.typeMessage}
            placeholderTextColor={tc('#94A3B8')}
            value={inputText}
            onChangeText={setInputText}
            onSubmitEditing={handleSend}
            returnKeyType="send"
          />
          <TouchableOpacity
            style={[styles.sendButton, !inputText.trim() && { opacity: 0.6 }]}
            onPress={handleSend}
            disabled={!inputText.trim()}
            activeOpacity={0.8}
          >
            <SendIcon size={18} color={tc('#FFFFFF')} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  askRow: { flexGrow: 0, backgroundColor: '#FFFFFF' },
  askContent: { paddingHorizontal: 16, paddingVertical: 10, gap: 8 },
  askChip: { backgroundColor: '#E0F2FE', borderRadius: 18, paddingHorizontal: 14, paddingVertical: 11 },
  askText: { color: '#0369A1', fontSize: 14, fontWeight: '700' },
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A'
  },
  botBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0'
  },
  botAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12
  },
  botName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A'
  },
  botStatus: {
    fontSize: 12,
    color: '#10B981',
    fontWeight: '500'
  },
  chatScroll: {
    flex: 1
  },
  chatContent: {
    padding: 16,
    paddingBottom: 24
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 14,
    alignItems: 'flex-end'
  },
  messageRowBot: {
    justifyContent: 'flex-start'
  },
  messageRowUser: {
    justifyContent: 'flex-end'
  },
  msgAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
    marginBottom: 4
  },
  bubble: {
    maxWidth: '78%',
    borderRadius: 18,
    paddingVertical: 10,
    paddingHorizontal: 14
  },
  bubbleBot: {
    backgroundColor: '#F1F5F9',
    borderBottomLeftRadius: 4
  },
  bubbleUser: {
    backgroundColor: '#0284C7',
    borderBottomRightRadius: 4
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20
  },
  bubbleTextBot: {
    color: '#1E293B'
  },
  bubbleTextUser: {
    color: '#FFFFFF'
  },
  timeText: {
    fontSize: 10,
    marginTop: 4,
    alignSelf: 'flex-end'
  },
  timeTextBot: {
    color: '#94A3B8'
  },
  timeTextUser: {
    color: '#E0F2FE'
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0'
  },
  textInput: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
    marginRight: 10
  },
  sendButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#0284C7',
    alignItems: 'center',
    justifyContent: 'center'
  }
});
