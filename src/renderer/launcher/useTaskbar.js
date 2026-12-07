import { useCallback, useEffect, useState } from 'react';
import { taskbarAPI } from '../api';

const EMPTY_STATUS = {
  volume: -1,
  muted: false,
  brightness: -1,
  battery: -1,
  charging: false,
  network: 'none',
  online: false,
  foreground: -1
};

/* Панель задач обновляется только пока меню «Пуск» открыто:
 * опрос окон и системного состояния больше никому не нужен. */
export function useTaskbar(active) {
  const [windows, setWindows] = useState([]);
  const [background, setBackground] = useState([]);
  const [status, setStatus] = useState(EMPTY_STATUS);
  const [alive, setAlive] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const snapshot = await taskbarAPI.get();
      if (Array.isArray(snapshot?.windows)) setWindows(snapshot.windows);
      if (Array.isArray(snapshot?.background)) setBackground(snapshot.background);
      if (snapshot?.status) setStatus({ ...EMPTY_STATUS, ...snapshot.status });
      setAlive(true);
    } catch {
      setAlive(true);
    }
  }, []);

  useEffect(() => {
    if (!active) return undefined;

    let running = true;
    let timer = null;

    // Опрос окон/трея — это три процесса audiotool на каждый тик, поэтому
    // держим редкий ритм: список обновляется и так почти мгновенно по клику.
    const tick = async () => {
      await refresh();
      if (running) timer = setTimeout(tick, 2200);
    };

    tick();

    return () => {
      running = false;
      if (timer) clearTimeout(timer);
    };
  }, [active, refresh]);

  return { windows, background, status, alive, refresh };
}
