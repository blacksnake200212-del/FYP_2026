// SDAS screen-size helper (same file in both apps).
// Phones from 320 dp (small) to 430 dp (large) and tablets get sizes that fit.
import { useWindowDimensions } from 'react-native';

export const MAX_CONTENT_WIDTH = 640; // on tablets the app is a centred column this wide

export function useResponsive() {
  const { width: winW, height } = useWindowDimensions();
  const width = Math.min(winW, MAX_CONTENT_WIDTH);
  const scale = Math.max(0.82, Math.min(1.15, width / 390)); // 390 dp = design size
  return {
    width,
    height,
    isSmall: width < 360 || height < 680,
    isTablet: winW >= 600,
    scale,
    // scale a size from the 390 dp design
    s: (n) => Math.round(n * scale),
    // a size that is at most `max`, at most `frac` of the width, and at most `hFrac` of the height
    fit: (max, frac = 1, hFrac = 1) => Math.round(Math.min(max, width * frac, height * hFrac))
  };
}
