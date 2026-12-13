// SDAS light / dark theme for the public app.
// Every screen keeps its normal (light) StyleSheet. In dark mode the same styles are converted
// once with the colour tables below, so all screens change together and stay readable.
// Colours that are not in the tables (brand blue, alert red/orange/yellow/green) are kept.
import { createContext, useContext } from 'react';

// light colour -> dark colour, by what the colour is used for
const BG = {
  '#FFFFFF': '#0F172A', '#F8FAFC': '#020617', '#F1F5F9': '#1E293B', '#F0F9FF': '#0B2236',
  '#E0F2FE': '#0C2A3F', '#EFF6FF': '#172554', '#DBEAFE': '#1E3A8A', '#E2E8F0': '#1E293B',
  '#CBD5E1': '#334155', '#DCFCE7': '#052E16', '#F0FDF4': '#052E16', '#ECFDF5': '#052E16',
  '#D1FAE5': '#064E3B', '#FEE2E2': '#450A0A', '#FEF2F2': '#450A0A', '#FEF3C7': '#422006',
  '#FFFBEB': '#422006', '#FEF9C3': '#422006', '#FFEDD5': '#431407', '#FFF7ED': '#431407',
  '#F5F3FF': '#2E1065', '#EDE9FE': '#2E1065', '#FAFAFA': '#0F172A', '#F9FAFB': '#0F172A',
  '#F3F4F6': '#1E293B', '#E5E7EB': '#1E293B'
};
const TEXT = {
  '#0F172A': '#F1F5F9', '#111827': '#F1F5F9', '#1E293B': '#E2E8F0', '#1F2937': '#E2E8F0',
  '#334155': '#CBD5E1', '#374151': '#CBD5E1', '#475569': '#A5B4C8', '#4B5563': '#A5B4C8',
  '#64748B': '#94A3B8', '#6B7280': '#94A3B8',
  '#15803D': '#4ADE80', '#166534': '#86EFAC', '#047857': '#34D399', '#065F46': '#6EE7B7',
  '#DC2626': '#F87171', '#B91C1C': '#FCA5A5', '#991B1B': '#FCA5A5',
  '#D97706': '#FBBF24', '#B45309': '#FCD34D', '#92400E': '#FCD34D', '#A16207': '#FDE047',
  '#C2410C': '#FB923C', '#9A3412': '#FDBA74', '#EA580C': '#FB923C',
  '#1D4ED8': '#93C5FD', '#1E40AF': '#93C5FD', '#2563EB': '#60A5FA', '#0369A1': '#7DD3FC',
  '#075985': '#7DD3FC', '#0C4A6E': '#BAE6FD', '#6D28D9': '#C4B5FD', '#5B21B6': '#C4B5FD'
};
const BORDER = {
  '#E2E8F0': '#1E293B', '#F1F5F9': '#1E293B', '#CBD5E1': '#334155', '#E5E7EB': '#1E293B',
  '#E0F2FE': '#0C4A6E', '#BAE6FD': '#075985', '#BFDBFE': '#1E3A8A', '#DBEAFE': '#1E3A8A',
  '#BBF7D0': '#14532D', '#DCFCE7': '#14532D', '#A7F3D0': '#065F46', '#FECACA': '#7F1D1D',
  '#FEE2E2': '#7F1D1D', '#FDE68A': '#713F12', '#FEF3C7': '#713F12', '#FED7AA': '#7C2D12',
  '#FFEDD5': '#7C2D12', '#DDD6FE': '#4C1D95', '#FFFFFF': '#1E293B'
};
const TABLES = { bg: BG, text: TEXT, border: BORDER };

export function darkColor(value, type = 'text') {
  if (typeof value !== 'string' || value[0] !== '#') return value;
  return TABLES[type][value.toUpperCase()] || value;
}

function typeForKey(key) {
  if (key === 'backgroundColor') return 'bg';
  if (/^border\w*Color$/.test(key)) return 'border';
  if (key === 'color' || key === 'tintColor' || key === 'textDecorationColor' || key === 'placeholderTextColor') return 'text';
  return null;
}

function darkifyStyle(style) {
  if (Array.isArray(style)) return style.map(darkifyStyle);
  if (!style || typeof style !== 'object') return style;
  const out = {};
  Object.keys(style).forEach((k) => {
    const v = style[k];
    const type = typeForKey(k);
    out[k] = type ? darkColor(v, type) : (v && typeof v === 'object' && !Array.isArray(v) && k !== 'shadowOffset' ? darkifyStyle(v) : v);
  });
  return out;
}

const cache = new WeakMap();
export function darkStyles(lightStyles) {
  let d = cache.get(lightStyles);
  if (!d) {
    d = {};
    Object.keys(lightStyles).forEach((name) => { d[name] = darkifyStyle(lightStyles[name]); });
    cache.set(lightStyles, d);
  }
  return d;
}

export const ThemeContext = createContext({ dark: false, mode: 'light', setMode: () => {} });

// In a screen: const { styles, c, dark } = useThemed(lightStyles);
// styles: the right StyleSheet; c('#0F172A') / c('#FFFFFF', 'bg') / c('#E2E8F0', 'border'): an inline colour.
export function useThemed(lightStyles) {
  const { dark, mode, setMode } = useContext(ThemeContext);
  return themed(lightStyles, dark, mode, setMode);
}

export function themed(lightStyles, dark, mode, setMode) {
  return {
    styles: dark ? darkStyles(lightStyles) : lightStyles,
    c: (hex, type = 'text') => (dark ? darkColor(hex, type) : hex),
    dark,
    mode,
    setMode
  };
}
