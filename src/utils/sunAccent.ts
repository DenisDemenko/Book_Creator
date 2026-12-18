import type { CSSProperties } from 'react';
import { useSunLighting } from '../context/SunLightingContext';
import { darkenHex, sunAccentVars } from './sunAccentVars';

/**
 * Вдень змінні успадковуються від html, де dayControls.css застосовує
 * вибрану палітру. Локальний стиль перекрив би її навіть після перемикання.
 * Уночі панелі й портали використовують колір Сонечка.
 */
export function useSunAccentVars(): CSSProperties {
  const { selectedColor, theme } = useSunLighting();
  return theme === 'light' ? {} : sunAccentVars(selectedColor, 'dark') as CSSProperties;
}

export { darkenHex };

