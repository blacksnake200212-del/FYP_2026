// The SDAS mark, drawn live: the ultrasonic level sensor mounted on the dam sends colour-coded
// waves (green, yellow, red) down to the reservoir the dam holds back. Same artwork as the app
// icon and splash (mobile_apps/brand/logo_marks.py, option F). In the app the waves pulse like a
// sonar ping and the water rises to `level` (0-100 %), so the logo shows the live reservoir level.
// Built from React Native views + react-native-svg only. Keep this file identical in both apps.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export const SDAS_THEMES = {
  public: { water: '#7DD3FC', cut: '#0369A1', body: '#FFFFFF', ripple: '#BAE6FD' },
  // on white or light backgrounds, where a white dam wall would disappear
  publicLight: { water: '#38BDF8', cut: '#FFFFFF', body: '#0C4A6E', ripple: '#BAE6FD' },
  operator: { water: '#2DD4BF', cut: '#0B1220', body: '#FFFFFF', ripple: '#5EEAD4' }
};

const STAGES = ['#22C55E', '#FACC15', '#F97316', '#EF4444'];

// Geometry in the logo's 1024-unit art frame; the view box is a square around the artwork.
const VIEW = 790;
const VX = 117;
const VY = 135;
const VIEWBOX = `${VX} ${VY} ${VIEW} ${VIEW}`;

// Sensor waves: arcs around the sensor face, pointing down at the water.
const PING_CX = 452;
const PING_CY = 330;
const WAVES = [
  { r: 108, color: STAGES[0] },
  { r: 178, color: STAGES[1] },
  { r: 248, color: STAGES[3] }
];

// Reservoir box (behind the dam). Water top: 860 at level 0, 560 (dam crest) at level 100.
const WATER_X = 140;
const WATER_Y = 520;
const WATER_W = 608;
const WATER_H = 364;
const waterTopFor = (level) => 860 - level * 3;
const WAVE_LEN = 88;
const WATER_D = (() => {
  let d = 'M0 30';
  for (let i = 0; i < 10; i += 1) d += ` q${WAVE_LEN / 2} -30 ${WAVE_LEN} 0`;
  return `${d} V420 H0 Z`;
})();

function arcPath(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0);
  const [x1, y1] = p(a1);
  return `M${x0.toFixed(1)} ${y0.toFixed(1)} A${r} ${r} 0 0 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`;
}

export function stageColor(level) {
  return level >= 85 ? STAGES[3] : level >= 80 ? STAGES[2] : level >= 60 ? STAGES[1] : STAGES[0];
}

export default function SdasMark({ size = 120, level = 62, variant = 'public', animated = true, ripple = false }) {
  const th = SDAS_THEMES[variant] || SDAS_THEMES.public;
  const k = size / VIEW; // art units -> px

  const lv = useRef(new Animated.Value(0)).current; // animated level 0..100
  const drift = useRef(new Animated.Value(0)).current; // water surface drift 0..1
  const ping = useRef(new Animated.Value(0)).current; // sonar ping 0..1

  const clamped = Math.max(0, Math.min(100, Number(level) || 0));
  useEffect(() => {
    Animated.timing(lv, { toValue: clamped, duration: 1300, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [clamped]);

  useEffect(() => {
    if (!animated) return undefined;
    const d = Animated.loop(Animated.timing(drift, { toValue: 1, duration: 2600, easing: Easing.linear, useNativeDriver: true }));
    const p = Animated.loop(Animated.timing(ping, { toValue: 1, duration: 1800, easing: Easing.linear, useNativeDriver: true }));
    d.start();
    p.start();
    return () => { d.stop(); p.stop(); };
  }, [animated]);

  // Water layer offset inside the reservoir box (the path's surface sits 30 units below its top).
  const waterY = lv.interpolate({
    inputRange: [0, 100],
    outputRange: [(waterTopFor(0) - 30 - WATER_Y) * k, (waterTopFor(100) - 30 - WATER_Y) * k]
  });

  // Each wave lights up in turn, nearest first, like a sonar ping travelling down.
  const waveOpacity = (i) => {
    if (!animated) return 1;
    const a = i * 0.22;
    return ping.interpolate({ inputRange: [0, a, a + 0.12, a + 0.45, 1], outputRange: [0.35, 0.35, 1, 0.35, 0.35] });
  };
  const echoOpacity = ping.interpolate({ inputRange: [0, 0.6, 0.75, 1], outputRange: [0, 0, 0.6, 0] });

  const layer = { position: 'absolute', left: 0, top: 0, width: size, height: size };

  return (
    <View style={{ width: size, height: size }}>
      {/* Reservoir water, rising to the level */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (WATER_X - VX) * k,
          top: (WATER_Y - VY) * k,
          width: WATER_W * k,
          height: WATER_H * k,
          overflow: 'hidden'
        }}
      >
        <Animated.View
          style={{
            width: (WATER_W + WAVE_LEN * 2) * k,
            height: 420 * k,
            transform: [
              { translateY: waterY },
              { translateX: animated ? drift.interpolate({ inputRange: [0, 1], outputRange: [0, -WAVE_LEN * 2 * k] }) : 0 }
            ]
          }}
        >
          <Svg width={(WATER_W + WAVE_LEN * 2) * k} height={420 * k} viewBox={`0 0 ${WATER_W + WAVE_LEN * 2} 420`}>
            <Path d={WATER_D} fill={th.water} />
          </Svg>
        </Animated.View>
      </View>

      {/* Dam, gate, sensor pole and the sensor itself */}
      <Svg width={size} height={size} viewBox={VIEWBOX} style={{ position: 'absolute' }}>
        <Path d="M664 548h76l144 336H640Z" fill={th.body} />
        <Rect x={654} y={800} width={58} height={46} rx={8} fill={th.cut} />
        <Rect x={680} y={226} width={30} height={330} rx={12} fill={th.body} />
        <Rect x={600} y={226} width={110} height={30} rx={12} fill={th.body} />
        <Rect x={256} y={180} width={392} height={156} rx={38} fill={th.body} />
        {[362, 542].map((cx) => (
          <React.Fragment key={cx}>
            <Circle cx={cx} cy={258} r={50} fill={th.cut} />
            <Circle cx={cx} cy={258} r={28} stroke="#94A3B8" strokeWidth={10} fill="none" />
          </React.Fragment>
        ))}
      </Svg>

      {/* Sensor waves (one layer each so they can pulse separately) */}
      {WAVES.map((w, i) => (
        <Animated.View key={w.r} pointerEvents="none" style={[layer, { opacity: waveOpacity(i) }]}>
          <Svg width={size} height={size} viewBox={VIEWBOX}>
            <Path d={arcPath(PING_CX, PING_CY, w.r, 52, 128)} stroke={w.color} strokeWidth={42} strokeLinecap="round" fill="none" />
          </Svg>
        </Animated.View>
      ))}

      {/* Optional echo: a faint outer wave on the splash and welcome screens */}
      {ripple && animated && (
        <Animated.View pointerEvents="none" style={[layer, { opacity: echoOpacity }]}>
          <Svg width={size} height={size} viewBox={VIEWBOX}>
            <Path d={arcPath(PING_CX, PING_CY, 318, 58, 122)} stroke={th.ripple} strokeWidth={26} strokeLinecap="round" fill="none" />
          </Svg>
        </Animated.View>
      )}
    </View>
  );
}
