import { useEffect, useState } from 'react';
import { dropletAPI } from '../api';
import { useMedia } from '../media/useMedia';

/* ------------------------------------------------------------------ */
/*  useDropletWindow — данные для отдельного окна капельки.            */
/*  Медиа и обложка приходят по тем же каналам, что и в остров.        */
/*  phase: detach — вход, inhale — втягивание.                          */
/* ------------------------------------------------------------------ */

export function useDropletWindow() {
  const { state, artwork } = useMedia();
  const [phase, setPhase] = useState('detach');

  useEffect(() => {
    let alive = true;

    const unsubscribePhase = dropletAPI.onPhase((payload) => {
      if (alive && payload?.phase) setPhase(payload.phase);
    });

    return () => {
      alive = false;
      unsubscribePhase();
    };
  }, []);

  return { state, artwork, phase };
}
