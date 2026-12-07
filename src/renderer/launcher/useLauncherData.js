import { useEffect, useState } from 'react';
import { islandAPI } from '../api';

/* Список приложений грузим сразу при старте приложения, а не при
 * открытии меню: иначе первый разворот в «Пуск» заметно тормозит. */
export function useLauncherData() {
  const [data, setData] = useState({
    apps: [],
    recents: [],
    systemIcons: {},
    user: { name: '' },
    loaded: false
  });

  useEffect(() => {
    let alive = true;

    islandAPI
      .getData()
      .then((result) => {
        if (!alive) return;
        setData({
          apps: Array.isArray(result?.apps) ? result.apps : [],
          recents: Array.isArray(result?.recents) ? result.recents : [],
          systemIcons: result?.systemIcons || {},
          user: result?.user || { name: '' },
          loaded: true
        });
      })
      .catch(() => {
        if (alive) setData((previous) => ({ ...previous, loaded: true }));
      });

    return () => {
      alive = false;
    };
  }, []);

  return data;
}
