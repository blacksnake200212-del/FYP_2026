// SDAS animated launch screen. It continues from the native splash image (the same sensor mark on
// the same colour as the expo-splash-screen plugin in app.json), then the
// sensor waves start pulsing and the water rises to the level,
// the S-D-A-S letters drop in one by one, the tagline fades up, and a 4-stage loader runs.
// It leaves (fade + slight zoom) once the intro has played AND `ready` is true, then calls onFinish.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useResponsive } from './responsive';
import SdasMark from './SdasMark';

const VARIANTS = {
  // bg must match the splash backgroundColor in app.json so the hand-over is seamless.
  public: { bg: '#0284C7', glow: '#7DD3FC', text: '#FFFFFF', sub: '#E0F2FE', tag: null, line: 'Flood alerts for Tabbowa Dam' },
  operator: { bg: '#0F172A', glow: '#0E7490', text: '#FFFFFF', sub: '#94A3B8', tag: 'OPS', line: 'Operator console  •  Tabbowa Dam' }
};
const LETTERS = ['S', 'D', 'A', 'S'];
const STAGE_DOTS = ['#22C55E', '#FACC15', '#F97316', '#EF4444'];
const INTRO_MS = 2100;

export default function AnimatedSplash({ variant = 'public', ready = true, onFinish }) {
  const v = VARIANTS[variant] || VARIANTS.public;
  const rs = useResponsive();
  const markSize = rs.fit(230, 0.6, 0.3);
  const [level, setLevel] = useState(0);
  const [introDone, setIntroDone] = useState(false);

  const markIn = useRef(new Animated.Value(0)).current;
  const letters = useRef(LETTERS.map(() => new Animated.Value(0))).current;
  const tagline = useRef(new Animated.Value(0)).current;
  const dots = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(markIn, { toValue: 1, speed: 6, bounciness: 10, useNativeDriver: true }).start();
    const t1 = setTimeout(() => setLevel(62), 150);
    Animated.sequence([
      Animated.delay(550),
      Animated.stagger(110, letters.map((l) => Animated.spring(l, { toValue: 1, speed: 14, bounciness: 12, useNativeDriver: true }))),
      Animated.timing(tagline, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true })
    ]).start();
    const dotLoop = Animated.loop(Animated.timing(dots, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }));
    dotLoop.start();
    const glowLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ])
    );
    glowLoop.start();
    const t2 = setTimeout(() => setIntroDone(true), INTRO_MS);
    return () => { clearTimeout(t1); clearTimeout(t2); dotLoop.stop(); glowLoop.stop(); };
  }, []);

  useEffect(() => {
    if (!introDone || !ready) return;
    Animated.timing(exit, { toValue: 1, duration: 380, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(() => onFinish && onFinish());
  }, [introDone, ready]);

  return (
    <Animated.View
      style={[
        styles.root,
        { backgroundColor: v.bg },
        {
          opacity: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
          transform: [{ scale: exit.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08] }) }]
        }
      ]}
    >
      {/* full screen: the splash colour runs behind the (hidden) status bar and the navigation bar */}
      <StatusBar hidden translucent barStyle="light-content" backgroundColor="transparent" />

      {/* soft breathing glow behind the mark */}
      <Animated.View
        style={[
          styles.glow,
          { width: markSize * 1.5, height: markSize * 1.5, borderRadius: markSize * 0.75, marginTop: -markSize * 0.75 - 65 },
          {
            backgroundColor: v.glow,
            opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0.34] }),
            transform: [{ scale: glow.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.06] }) }]
          }
        ]}
      />

      <Animated.View
        style={{
          opacity: markIn.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.6, 1, 1] }),
          transform: [{ scale: markIn.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }) }]
        }}
      >
        <SdasMark size={markSize} level={level} variant={variant} ripple />
      </Animated.View>

      <View style={styles.wordRow}>
        {LETTERS.map((ch, i) => (
          <Animated.Text
            key={`${ch}${i}`}
            style={[
              styles.letter,
              { color: v.text, fontSize: rs.s(54) },
              {
                opacity: letters[i],
                transform: [
                  { translateY: letters[i].interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) },
                  { scale: letters[i].interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }
                ]
              }
            ]}
          >
            {ch}
          </Animated.Text>
        ))}
        {v.tag && (
          <Animated.View style={[styles.tag, { opacity: tagline, transform: [{ scale: tagline }] }]}>
            <Text style={styles.tagText}>{v.tag}</Text>
          </Animated.View>
        )}
      </View>

      <Animated.View
        style={{
          alignItems: 'center',
          opacity: tagline,
          transform: [{ translateY: tagline.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }]
        }}
      >
        <Text style={[styles.tagline, { color: v.sub }]}>Smart Dam Alert System</Text>
        <Text style={[styles.line, { color: v.sub }]}>{v.line}</Text>
      </Animated.View>

      {/* 4-stage loader: the dots light up green -> yellow -> orange -> red in turn */}
      <View style={styles.dotsRow}>
        {STAGE_DOTS.map((c, i) => {
          const a = i / 4;
          const b = (i + 1) / 4;
          const lit = dots.interpolate({
            inputRange: [0, a, a + 0.001, b, b + 0.001, 1].map((x) => Math.min(1, x)),
            outputRange: [0.35, 0.35, 1, 1, 0.35, 0.35],
            extrapolate: 'clamp'
          });
          return (
            <Animated.View
              key={c}
              style={[
                styles.dot,
                { backgroundColor: c, opacity: lit, transform: [{ scale: lit.interpolate({ inputRange: [0.35, 1], outputRange: [0.8, 1.25] }) }] }
              ]}
            />
          );
        })}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: 340, height: 340, borderRadius: 170, top: '50%', marginTop: -240 },
  wordRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 26 },
  letter: { fontSize: 54, fontWeight: '900', letterSpacing: 6, marginHorizontal: 1 },
  tag: { marginLeft: 6, marginTop: 6, backgroundColor: '#FACC15', borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2 },
  tagText: { color: '#0B1220', fontSize: 13, fontWeight: '900', letterSpacing: 1 },
  tagline: { fontSize: 15, fontWeight: '700', letterSpacing: 0.4 },
  line: { fontSize: 12, fontWeight: '500', marginTop: 4, opacity: 0.85 },
  dotsRow: { position: 'absolute', bottom: 70, flexDirection: 'row' },
  dot: { width: 10, height: 10, borderRadius: 5, marginHorizontal: 6 }
});
