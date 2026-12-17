import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useState } from 'react';

/**
 * Прозорість БЛОКІВ студії над фото-фоном (StudioBackdrop).
 *
 * Навіщо окремий контекст, а не localStorage у самому повзунку
 * (як у решти налаштувань GlowIntensityControl).
 * Значення потрібне у ДВОХ місцях одночасно: повзунок у блоці «Сяйво та
 * аура» (SidebarNav) його ставить, а сам шар прозорості — це CSS-змінна на
 * `:root`, яку споживає index.css (правило `.app-shell-root > …`).
 * Два джерела істини для одного значення розійшлися б (це вже траплялося з
 * `sunStrength`, див. коментар у GlowIntensityControl.tsx), тож значення
 * живе тут, а в localStorage іде лише його знімок.
 *
 * Чому CSS-змінна, а не React-стан у дереві: прозорість має діяти на ВСІ
 * блоки студії (шапка, сайдбар, робоча область), тобто на прямі діти
 * `.app-shell-root` — а серед них є й ті, які React-стан не дістане без
 * обгортки на все дерево (а обгортка зламала б флекс-розкладку шкаралупи).
 */

/** Ключ у localStorage. Той самий префікс `nova_`, що й у решти налаштувань. */
const STORAGE_KEY = 'nova_blocks_opacity';

// Старе налаштування зберігаємо для нічної теми. Удень фото вимкнене
// до першого ручного зменшення непрозорості в цій темі.
const LIGHT_KEY = 'nova_blocks_opacity_light';
export const LIGHT_BLOCKS_OPACITY_DEFAULT = 1;
export const BLOCKS_OPACITY_DEFAULT = 0.75;

/** Zero hides the UI except for the reset control. */
export const BLOCKS_OPACITY_MIN = 0;

/**
 * Нижче цього порогу повертаємо «рятівну» пігулку (див. RescuePill у цьому ж
 * файлі). Причина: повзунок доходить до 0%, і на такому значенні не видно вже
 * ні самого блока «Сяйво та аура», у якому живе повзунок. Без видимої пігулки
 * людина лишилась би з порожнім екраном і без жодного способу повернути
 * значення назад, крім ручного чищення localStorage.
 */
export const BLOCKS_OPACITY_RESCUE_BELOW = 0.2;

interface BlocksOpacityValue {
  /** 0..1 — непрозорість блоків студії. */
  blocksOpacity: number;
  /** Приймає 0..1 (затискає в межі), пише в CSS-змінну й у localStorage. */
  setBlocksOpacity: (value: number) => void;
  /** Повертає типове значення поточної теми. */
  resetBlocksOpacity: () => void;
}

const BlocksOpacityContext = createContext<BlocksOpacityValue | null>(null);

function clampBlocks(value: number): number {
  if (!Number.isFinite(value)) return BLOCKS_OPACITY_DEFAULT;
  return Math.round(Math.min(1, Math.max(BLOCKS_OPACITY_MIN, value)) * 100) / 100;
}

function readInitial(key: string, fallback: number): number {
  try {
    const stored = localStorage.getItem(key);
    if (stored !== null) {
      const n = stored.trim() ? Number(stored) : NaN;
      if (Number.isFinite(n) && n >= 0 && n <= 1) return clampBlocks(n);
    }
  } catch {
    /* localStorage недоступний (приватний режим тощо) — типове значення */
  }
  return fallback;
}

/**
 * Рятівна пігулка. Показується лише коли прозорість нижча за
 * BLOCKS_OPACITY_RESCUE_BELOW, тобто коли інтерфейсу вже майже не видно.
 * Живе окремим прямим нащадком `.app-shell-root` із класом
 * `ui-opacity-exempt` — тому сама прозорість її не чіпає (див. index.css).
 */
const RescuePill: React.FC<{ value: number; percent: number; onReset: () => void }> = ({ value, percent, onReset }) => (
  <div className="ui-opacity-exempt fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] flex items-center gap-3 rounded-2xl border border-white/25 bg-slate-950/90 px-4 py-2.5 text-slate-100 shadow-2xl backdrop-blur-md">
    <span className="text-[11px] font-semibold">
      Непрозорість блоків студії {Math.round(value * 100)}% — поверніть видимість за потреби.
    </span>
    <button
      type="button"
      onClick={onReset}
      className="rounded-xl bg-cyan-500/90 px-3 py-1.5 text-[11px] font-bold text-slate-950 transition-colors hover:bg-cyan-400"
    >
      Повернути {percent}%
    </button>
  </div>
);

/**
 * Тримає прозорість блоків студії, переносить її в CSS-змінну
 * `--ui-blocks-opacity` на `:root` (її читає index.css) і зберігає між
 * сесіями. DOM не обгортає нічим: рендерить дітей і — за потреби — рятівну
 * пігулку, тож розкладка `.app-shell-root` лишається незмінною.
 */
export const BlocksOpacityProvider: React.FC<{
  children: React.ReactNode;
  theme?: 'dark' | 'light';
}> = ({ children, theme = 'dark' }) => {
  const [values, setValues] = useState(() => ({
    dark: readInitial(STORAGE_KEY, BLOCKS_OPACITY_DEFAULT),
    light: readInitial(LIGHT_KEY, LIGHT_BLOCKS_OPACITY_DEFAULT),
  }));
  const fallback = theme === 'light' ? LIGHT_BLOCKS_OPACITY_DEFAULT : BLOCKS_OPACITY_DEFAULT;
  const blocksOpacity = values[theme];
  const setBlocksOpacity = useCallback((value: number) => {
    const next = Number.isFinite(value) ? clampBlocks(value) : fallback;
    setValues(previous => ({ ...previous, [theme]: next }));
    try {
      localStorage.setItem(theme === 'light' ? LIGHT_KEY : STORAGE_KEY, String(next));
    } catch {
      /* Private mode can disable storage. */
    }
  }, [theme, fallback]);

  const resetBlocksOpacity = useCallback(() => setBlocksOpacity(fallback), [setBlocksOpacity, fallback]);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--ui-blocks-opacity', String(blocksOpacity));
    return () => { root.style.removeProperty('--ui-blocks-opacity'); };
  }, [blocksOpacity]);

  const api = useMemo<BlocksOpacityValue>(
    () => ({ blocksOpacity, setBlocksOpacity, resetBlocksOpacity }),
    [blocksOpacity, setBlocksOpacity, resetBlocksOpacity]
  );

  return (
    <BlocksOpacityContext.Provider value={api}>
      {children}
      {blocksOpacity < BLOCKS_OPACITY_RESCUE_BELOW && (
        <RescuePill value={blocksOpacity} percent={fallback * 100} onReset={resetBlocksOpacity} />
      )}
    </BlocksOpacityContext.Provider>
  );
};

/** Значення прозорості блоків. Поза провайдером — типовий стан, не помилка. */
export function useBlocksOpacity(): BlocksOpacityValue {
  const ctx = useContext(BlocksOpacityContext);
  return (
    ctx ?? {
      blocksOpacity: BLOCKS_OPACITY_DEFAULT,
      setBlocksOpacity: () => {},
      resetBlocksOpacity: () => {},
    }
  );
}
