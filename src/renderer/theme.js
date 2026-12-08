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