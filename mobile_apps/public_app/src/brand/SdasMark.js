// The SDAS mark, drawn live: the 4-stage ring (green NORMAL, yellow PRE-WARNING,
// orange CLEAR AREA, red DANGER) around a white wave. Same artwork as the app icon and splash
// (mobile_apps/brand/logo_marks.py, option B). A white knob rides the ring to `level` (0-100 %),
// so the logo itself shows the live reservoir stage.
// Built from React Native views + react-native-svg only. Keep this file identical in both apps.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export const SDAS_THEMES = {
  public: { wave: '#FFFFFF', ripple: '#7DD3FC' },
  operator: { wave: '#FFFFFF', ripple: '#2DD4BF' }
};

// Geometry in the logo's 1024-unit art frame; the view box is cropped to the ring.
const CX = 512;
const CY = 548; // ring centre (the logo drops the ring 36 units so it looks centred)
const R = 270;
const STROKE = 72;
const VIEW = 660; // crop: ring outer diameter 612 + margin
const VIEWBOX = `${CX - VIEW / 2} ${CY - VIEW / 2} ${VIEW} ${VIEW}`;
const WAVE = 'M352 576q40-72 80 0t80 0 80 0 80 0';

const STAGES = ['#22C55E', '#FACC15', '#F97316', '#EF4444'];
// Four equal arcs from 135 deg to 405 deg (open at the bottom), with small gaps between them.
const RING = STAGES.map((color, i) => ({ color, a0: 135 + 67.5 * i + 4, a1: 135 + 67.5 * i + 63.5 }));
// The stages are not equal in size (0-60, 60-80, 80-85, 85-100 %), so the knob angle is mapped
// piecewise: it always sits in the arc of the current stage.
const KNOB_IN = [0, 59.99, 60, 79.99, 80, 84.99, 85, 100];
const KNOB_DEG = RING.flatMap((s) => [s.a0, s.a1]);

function arcPath(a0, a1) {
  const p = (a) => [CX + R * Math.cos((a * Math.PI) / 180), CY + R * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

export function stageColor(level) {
  return level >= 85 ? STAGES[3] : level >= 80 ? STAGES[2] : level >= 60 ? STAGES[1] : STAGES[0];
}

export default function SdasMark({ size = 120, level = 62, variant = 'public', animated = true, ripple = false }) {
  const th = SDAS_THEMES[variant] || SDAS_THEMES.public;
  const k = size / VIEW; // art units -> px

  const lv = useRef(new Animated.Value(0)).current; // animated level 0..100
  const bob = useRef(new Animated.Value(0)).current; // wave bob 0..1..0
  const rip = useRef(new Animated.Value(0)).current;

  const clamped = Math.max(0, Math.min(100, Number(level) || 0));
  useEffect(() => {
    Animated.timing(lv, { toValue: clamped, duration: 1300, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [clamped]);

  useEffect(() => {
    if (!animated) return undefined;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(bob, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(bob, { toValue: 0, duration: 1300, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [animated]);

  useEffect(() => {
    if (!ripple) return undefined;
    const loop = Animated.loop(Animated.timing(rip, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [ripple]);

  const knobRotate = lv.interpolate({ inputRange: KNOB_IN, outputRange: KNOB_DEG.map((d) => `${d}deg`) });
  const ringPx = 2 * R * k; // ring centre-line diameter in px
  const knob = Math.max(8, 96 * k); // knob diameter: a little wider than the ring stroke
  const dot = knob * 0.46;

  const rippleRing = (phase) => {
    const p = Animated.modulo(Animated.add(rip, phase), 1);
    return (
      <Animated.View
        key={phase}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (size - ringPx) / 2,
          top: (size - ringPx) / 2,
          width: ringPx,
          height: ringPx,
          borderRadius: ringPx / 2,
          borderWidth: Math.max(2, 10 * k),
          borderColor: th.ripple,
          opacity: p.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] }),
          transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [1, 1.4] }) }]
        }}
      />
    );
  };

  return (
    <View style={{ width: size, height: size }}>
      {ripple && [0, 0.5].map(rippleRing)}

      {/* 4-stage ring */}
      <Svg width={size} height={size} viewBox={VIEWBOX} style={{ position: 'absolute' }}>
        {RING.map((s) => (
          <Path key={s.color} d={arcPath(s.a0, s.a1)} stroke={s.color} strokeWidth={STROKE} strokeLinecap="round" fill="none" />
        ))}
      </Svg>

      {/* Wave, gently bobbing */}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: size,
          height: size,
          transform: [{ translateY: bob.interpolate({ inputRange: [0, 1], outputRange: [6 * k, -14 * k] }) }]
        }}
      >
        <Svg width={size} height={size} viewBox={VIEWBOX}>
          <Path d={WAVE} stroke={th.wave} strokeWidth={84} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      </Animated.View>

      {/* Level knob riding the ring (rotates about the ring centre = centre of this box) */}
      <Animated.View
        pointerEvents="none"
        style={{ position: 'absolute', left: 0, top: 0, width: size, height: size, transform: [{ rotate: knobRotate }] }}
      >
        <View
          style={{
            position: 'absolute',
            left: size / 2 + R * k - knob / 2,
            top: size / 2 - knob / 2,
            width: knob,
            height: knob,
            borderRadius: knob / 2,
            backgroundColor: '#FFFFFF',
            alignItems: 'center',
            justifyContent: 'center'
          }}
        >
          <View style={{ width: dot, height: dot, borderRadius: dot / 2, backgroundColor: stageColor(clamped) }} />
        </View>
      </Animated.View>
    </View>
  );
}
