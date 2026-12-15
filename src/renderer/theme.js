import { useEffect } from 'react';
import { dropletAPI } from './api';

/* ------------------------------------------------------------------ */
/*  Тема оформления                                                    */
/*                                                                     */
/*  Акцентные цвета живут в CSS-переменных (--accent*), а выбранная     */
/*  тема хранится в настройках капельки (droplet.json) и применяется     */
/*  ко всем окнам атрибутом data-theme на <html>.                      */
/* ------------------------------------------------------------------ */

export const THEMES = [
  { id: 'green', name: 'Зелёный', accent: '#4ade80' },
  { id: 'purple', name: 'Фиолетовый', accent: '#a78bfa' },
  { id: 'orange', name: 'Оранжевый', accent: '#fb923c' }
];

export const DEFAULT_THEME = 'green';
const STORAGE_KEY = 'island-theme';

const isValid = (id) => THEMES.some((theme) => theme.id === id);

/* Применяет тему к текущему окну. Зелёная — базовая, для неё атрибут
 * просто снимается. Кеш в localStorage нужен, чтобы при следующем
 * запуске окно не мигало зелёным до ответа main. */
export function applyTheme(theme) {
  const id = isValid(theme) ? theme : DEFAULT_THEME;
  const root = document.documentElement;
  if (id === DEFAULT_THEME) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', id);

  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {}
}

export function cachedTheme() {
  try {
    const id = localStorage.getItem(STORAGE_KEY);
    if (isValid(id)) return id;
  } catch {}
  return DEFAULT_THEME;
}

/* Первичное применение из кеша — ещё до первой отрисовки, чтобы окно
 * не мигало зелёным у тех, кто выбрал другую тему. */
applyTheme(cachedTheme());

/* Синхронизация темы во всех окнах: мгновенно из кеша, затем по
 * актуальным настройкам (getState + каждое обновление из main). */
export function useTheme() {
  useEffect(() => {
    let alive = true;
    applyTheme(cachedTheme());

    const unsubscribe = dropletAPI.onState((state) => {
      if (alive && state && state.settings) applyTheme(state.settings.theme);
    });

    dropletAPI
      .getState()
      .then((state) => {
        if (alive) applyTheme(state && state.settings && state.settings.theme);
      })
      .catch(() => {});

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);
}

/* ------------------------------------------------------------------ */
/*  Стиль источника: Яндекс Музыка, Spotify, SoundCloud               */
/*                                                                     */
/*  Когда музыка играет из одного из этих приложений, остров плавно    */
/*  перекрашивается в фирменные цвета площадки. CSS-переменные         */
/*  меняются не рывком, а интерполяцией в requestAnimationFrame —      */
/*  так переход выглядит одинаково во всех местах: кнопка play,        */
/*  полоса прогресса, эквалайзер, тени и подсветки.                    */
/* ------------------------------------------------------------------ */

const SOURCE_PALETTES = {
  yandex: {
    '--accent': '#ffcc00',
    '--accent-deep': '#f2b200',
    '--accent-soft': '#ffe066',
    '--accent-ink': '#1a1400',
    '--accent-pale': '#fff8d6'
  },
  spotify: {
    '--accent': '#1ed760',
    '--accent-deep': '#1db954',
    '--accent-soft': '#62f59b',
    '--accent-ink': '#04150a',
    '--accent-pale': '#e4fff0'
  },
  soundcloud: {
    '--accent': '#ff6a1a',
    '--accent-deep': '#f25c05',
    '--accent-soft': '#ffa25e',
    '--accent-ink': '#1a0a02',
    '--accent-pale': '#fff0e6'
  }
};

/* Цвета подложки, рамки и плашки источника. Акцентные цвета плавно
 * интерполируются, а эти переменные переключаются сразу — подложка
 * всё равно проявляется через общий --src-tint-opacity. */
const SOURCE_SKINS = {
  yandex: {
    '--src-rgb': '255, 204, 0',
    '--src-soft-rgb': '255, 224, 102',
    '--src-tint-1': '#161102',
    '--src-tint-2': '#0d0a04',
    '--src-tint-3': '#070604'
  },
  spotify: {
    '--src-rgb': '30, 215, 96',
    '--src-soft-rgb': '98, 245, 155',
    '--src-tint-1': '#04160b',
    '--src-tint-2': '#06120b',
    '--src-tint-3': '#040a06'
  },
  soundcloud: {
    '--src-rgb': '255, 106, 26',
    '--src-soft-rgb': '255, 162, 94',
    '--src-tint-1': '#1a0f06',
    '--src-tint-2': '#120b05',
    '--src-tint-3': '#0a0704'
  }
};

const ACCENT_VARS = [
  '--accent',
  '--accent-deep',
  '--accent-soft',
  '--accent-ink',
  '--accent-pale'
];

/* Не у всех переменных есть RGB-двойник. */
const RGB_VARS = {
  '--accent': '--accent-rgb',
  '--accent-deep': '--accent-deep-rgb',
  '--accent-soft': '--accent-soft-rgb'
};

const SOURCE_TRANSITION_MS = 680;

const hexToRgb = (hex) => {
  const value = String(hex || '').replace('#', '').trim();
  const full = value.length === 3
    ? value.split('').map((c) => c + c).join('')
    : value.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
};

const parseColor = (value) => {
  const text = String(value || '').trim();
  if (!text) return [255, 255, 255];

  if (text.startsWith('#')) return hexToRgb(text);

  const match = text.match(/rgba?\(([^)]+)\)/i);
  if (match) {
    const parts = match[1].split(/[\s,\/]+/).map(Number);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }

  return [255, 255, 255];
};

const rgbString = (rgb) =>
  `rgb(${Math.round(rgb[0])} ${Math.round(rgb[1])} ${Math.round(rgb[2])})`;

const rgbTriplet = (rgb) =>
  `${Math.round(rgb[0])}, ${Math.round(rgb[1])}, ${Math.round(rgb[2])}`;

const easeInOut = (t) =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

let accentFrame = 0;
let accentFallback = 0;
let accentSource = null;

/* Текущие значения переменных с учётом уже наложенной анимации. */
function readComputedPalette() {
  const style = getComputedStyle(document.documentElement);
  const palette = {};
  for (const name of ACCENT_VARS) {
    palette[name] = parseColor(style.getPropertyValue(name));
  }
  return palette;
}

/* Палитра, заданная темой (data-theme), без наших inline-значений. */
function readBasePalette() {
  const inline = document.documentElement.style;
  const saved = ACCENT_VARS.map((name) => [name, inline.getPropertyValue(name)]);

  for (const name of ACCENT_VARS) inline.removeProperty(name);
  const palette = readComputedPalette();

  for (const [name, value] of saved) {
    if (value) inline.setProperty(name, value);
  }

  return palette;
}

function writePalette(palette) {
  const inline = document.documentElement.style;

  for (const name of ACCENT_VARS) {
    const rgb = palette[name];
    if (!rgb) continue;

    inline.setProperty(name, rgbString(rgb));

    const rgbName = RGB_VARS[name];
    if (rgbName) inline.setProperty(rgbName, rgbTriplet(rgb));
  }
}

function stopAccentAnimation() {
  if (accentFrame) {
    cancelAnimationFrame(accentFrame);
    accentFrame = 0;
  }

  if (accentFallback) {
    clearTimeout(accentFallback);
    accentFallback = 0;
  }
}

/* Плавно перевести акцентные цвета в стиль источника.
 * source: 'yandex' | 'spotify' | 'soundcloud' | null (вернуть тему). */
export function applySourceStyle(source) {
  if (typeof document === 'undefined') return;

  const next = SOURCE_PALETTES[source] ? source : null;
  if (next === accentSource) return;
  accentSource = next;

  stopAccentAnimation();

  const root = document.documentElement;
  const from = readComputedPalette();

  /* Подложка площадки проявляется в том же такте, что и цвет:
   * так она гарантированно доходит до цели даже в «уснувшем» окне. */
  const tintFrom = Number.parseFloat(
    getComputedStyle(root).getPropertyValue('--src-tint-opacity')
  ) || 0;
  const tintTo = next ? 1 : 0;

  const target = next
    ? Object.fromEntries(
        ACCENT_VARS.map((name) => [name, hexToRgb(SOURCE_PALETTES[next][name])])
      )
    : readBasePalette();

  /* Подложка и рамка берут цвета площадки сразу. */
  if (next) {
    for (const [name, value] of Object.entries(SOURCE_SKINS[next])) {
      root.style.setProperty(name, value);
    }
  }

  const started = performance.now();

  const finish = () => {
    accentFrame = 0;
    accentFallback = 0;

    // Вернулись к теме — снимаем inline-переменные, чтобы снова работал
    // data-theme и переключение тем.
    if (!next) {
      for (const name of ACCENT_VARS) root.style.removeProperty(name);
      for (const name of Object.values(RGB_VARS)) root.style.removeProperty(name);
      root.style.removeProperty('--src-tint-opacity');
      for (const name of Object.keys(SOURCE_SKINS.yandex)) root.style.removeProperty(name);
    }
  };

  /* Пользователь просил меньше анимаций — меняем цвета сразу. */
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    writePalette(target);
    root.style.setProperty('--src-tint-opacity', String(tintTo));
    finish();
    return;
  }

  const tick = () => {
    const progress = Math.min(1, (performance.now() - started) / SOURCE_TRANSITION_MS);
    const eased = easeInOut(progress);

    const frame = {};
    for (const name of ACCENT_VARS) {
      const a = from[name] || target[name];
      const b = target[name];
      frame[name] = [
        a[0] + (b[0] - a[0]) * eased,
        a[1] + (b[1] - a[1]) * eased,
        a[2] + (b[2] - a[2]) * eased
      ];
    }

    writePalette(frame);
    root.style.setProperty(
      '--src-tint-opacity',
      String(tintFrom + (tintTo - tintFrom) * eased)
    );

    if (progress < 1) {
      accentFrame = requestAnimationFrame(tick);
      return;
    }

    finish();
  };

  accentFrame = requestAnimationFrame(tick);

  /* Страховка: если окно скрыто или перекрыто, браузер может «усыпить»
   * requestAnimationFrame — цвета всё равно должны дойти до цели. */
  accentFallback = setTimeout(() => {
    if (!accentFrame) return;
    cancelAnimationFrame(accentFrame);
    accentFrame = 0;
    tick();
  }, SOURCE_TRANSITION_MS + 420);
}
