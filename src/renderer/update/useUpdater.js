import { useEffect, useState } from 'react';
import { updateAPI } from '../api';

/* ------------------------------------------------------------------ */
/*  useUpdater — состояние автообновления для UI острова.              */
/*                                                                     */
/*  Источник истины — главный процесс (electron-updater). Сюда он      */
/*  присылает update:state; мы дублируем снимок при монтировании.      */
/*  В предпросмотре (браузер) API — заглушки, статус остаётся idle.    */
/* ------------------------------------------------------------------ */

const EMPTY = {
  status: 'idle',
  version: '',
  currentVersion: '',
  percent: 0,
  transferred: 0,
  total: 0,
  error: '',
  checkedAt: 0
};

export function useUpdater() {
  const [update, setUpdate] = useState(EMPTY);

  useEffect(() => {
    let alive = true;

    // Начальный снимок (мог уже начаться фоновый download до подписки).
    updateAPI
      .getState?.()
      .then((state) => { if (alive && state) setUpdate({ ...EMPTY, ...state }); })
      .catch(() => {});

    const unsubscribe = updateAPI.onState((state) => {
      if (state) setUpdate({ ...EMPTY, ...state });
    });

    return () => {
      alive = false;
      unsubscribe && unsubscribe();
    };
  }, []);

  return {
    update,
    check: () => updateAPI.check?.(),
    install: () => updateAPI.install?.()
  };
}

/* Обновление стоит показывать в свёрнутом острове только на активных
 * стадиях — когда есть что сообщить пользователю. */
export function isUpdateVisible(status) {
  return (
    status === 'available' ||
    status === 'downloading' ||
    status === 'downloaded' ||
    status === 'installing'
  );
}
