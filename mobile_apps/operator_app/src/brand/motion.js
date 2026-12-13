// SDAS motion kit: small, reusable animations built only on React Native's Animated API
// (no extra packages, so nothing new to install before an EAS build).
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';

// Fades and slides its children in when it mounts. Use `delay` to stagger cards.
export function FadeInView({ delay = 0, from = 16, duration = 420, style, children }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true
    }).start();
  }, []);
  return (
    <Animated.View
      style={[
        style,
        { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [from, 0] }) }] }
      ]}
    >
      {children}
    </Animated.View>
  );
}

// A button that springs down slightly when pressed (replaces TouchableOpacity where it matters).
// `containerStyle` sizes the touch area (e.g. { flex: 1 } inside a row); `style` styles the button itself.
export function PressableScale({ onPress, style, containerStyle, children, scaleTo = 0.96, disabled = false, hitSlop }) {
  const s = useRef(new Animated.Value(1)).current;
  const to = (value) => Animated.spring(s, { toValue: value, speed: 40, bounciness: 6, useNativeDriver: true }).start();
  return (
    <Pressable
      style={containerStyle}
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
    >
      <Animated.View style={[style, containerStyle && containerStyle.flex ? { flex: 1 } : null, { transform: [{ scale: s }] }]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

// A "live" dot with an expanding halo. Set `active={false}` to stop the halo (e.g. offline).
export function PulseDot({ color = '#22C55E', size = 8, active = true, style }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!active) { v.stopAnimation(); v.setValue(0); return undefined; }
    const loop = Animated.loop(
      Animated.timing(v, { toValue: 1, duration: 1400, easing: Easing.out(Easing.quad), useNativeDriver: true })
    );
    loop.start();
    return () => loop.stop();
  }, [active]);
  const halo = size * 2.6;
  return (
    <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
      {active && (
        <Animated.View
          style={{
            position: 'absolute',
            width: halo,
            height: halo,
            borderRadius: halo / 2,
            backgroundColor: color,
            opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 0] }),
            transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }]
          }}
        />
      )}
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

// Bottom-bar tab: the icon springs up and a soft pill fades in behind it when active.
export function TabItem({ active, onPress, label, renderIcon, activeColor, inactiveColor, pillColor }) {
  const v = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    Animated.spring(v, { toValue: active ? 1 : 0, speed: 18, bounciness: 9, useNativeDriver: true }).start();
  }, [active]);
  const color = active ? activeColor : inactiveColor;
  return (
    <Pressable style={tabStyles.tab} onPress={onPress} hitSlop={6}>
      <View style={tabStyles.iconWrap}>
        <Animated.View
          style={[
            tabStyles.pill,
            { backgroundColor: pillColor, opacity: v, transform: [{ scaleX: v.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }
          ]}
        />
        <Animated.View
          style={{
            transform: [
              { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -2] }) },
              { scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }
            ]
          }}
        >
          {renderIcon(color)}
        </Animated.View>
      </View>
      <Text style={[tabStyles.label, { color, fontWeight: active ? '800' : '600' }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const tabStyles = StyleSheet.create({
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 2 },
  iconWrap: { width: 58, height: 32, alignItems: 'center', justifyContent: 'center' },
  pill: { position: 'absolute', width: 58, height: 32, borderRadius: 16 },
  label: { fontSize: 11, marginTop: 3 }
});
