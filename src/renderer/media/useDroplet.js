import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_DROPLET_SETTINGS, dropletAPI } from '../api';

/* ------------------------------------------------------------------ */
/*  useDroplet — состояние капельки для острова.                       */
/*  Настройки приходят из main и сразу применяются в UI.               */
/* ------------------------------------------------------------------ */

export function useDroplet() {
  const [state, setState] = useState({
    active: false,
    settings: { ...DEFAULT_DROPLET_SETTINGS }
  });

  useEffect(() => {
    let alive = true;

    const unsubscribe = dropletAPI.onState((next) => {
      if (alive && next) setState(next);
    });

    dropletAPI
      .getState()
      .then((next) => {
        if (alive && next) setState(next);
      })
      .catch(() => {});

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const updateSettings = useCallback((patch) => {
    // Оптимистично обновляем UI, затем main сохраняет файл.
    setState((previous) => ({
      ...previous,
      settings: { ...previous.settings, ...patch }
    }));

    dropletAPI.updateSettings(patch).catch(() => {});
  }, []);

  return {
    active: !!state.active,
    settings: state.settings || { ...DEFAULT_DROPLET_SETTINGS },
    detach: dropletAPI.detach,
    attach: dropletAPI.attach,
    updateSettings
  };
}

/* ------------------------------------------------------------------ */
/*  useDetachGesture — ручной отрыв свёрнутого мини-плеера.            */
/*                                                                     */
/*  Жест считается сработавшим, если:                                  */
/*    • палец/курсор ушёл вправо больше 45 px, или                     */
/*    • кнопка удерживается ~550 мс.                                   */
/*  После срабатывания клик по острову подавляется, чтобы он не       */
/*  развернулся следом.                                                */
/* ------------------------------------------------------------------ */

const LONG_PRESS_MS = 550;
const DRAG_TRIGGER_PX = 45;
const CLICK_BLOCK_MS = 450;

export function useDetachGesture({ enabled, onDetach }) {
  const state = useRef({ active: false, x: 0, y: 0, timer: null, fired: false });
  const blockUntil = useRef(0);

  useEffect(() => {
    return () => {
      if (state.current.timer) clearTimeout(state.current.timer);
    };
  }, []);

  const fire = () => {
    const current = state.current;
    if (current.fired) return;

    current.fired = true;
    blockUntil.current = Date.now() + CLICK_BLOCK_MS;
    onDetach?.();
  };

  const reset = () => {
    const current = state.current;
    if (current.timer) clearTimeout(current.timer);
    current.timer = null;
    current.active = false;
  };

  const onPointerDown = (event) => {
    if (!enabled) return;
    if (event.button !== undefined && event.button !== 0) return;

    state.current = {
      active: true,
      x: event.clientX,
      y: event.clientY,
      timer: null,
      fired: false
    };

    state.current.timer = setTimeout(() => {
      if (state.current.active) fire();
    }, LONG_PRESS_MS);

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
  };

  const onPointerMove = (event) => {
    const current = state.current;
    if (!enabled || !current.active || current.fired) return;

    const dx = event.clientX - current.x;
    const dy = event.clientY - current.y;

    if (dx > DRAG_TRIGGER_PX && Math.abs(dx) > Math.abs(dy)) fire();
  };

  const shouldSuppressClick = () => {
    const current = state.current;
    return current.fired || Date.now() < blockUntil.current;
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: reset,
    onPointerCancel: reset,
    shouldSuppressClick
  };
}
