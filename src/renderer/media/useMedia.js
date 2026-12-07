import { useEffect, useState } from 'react';
import { mediaAPI } from '../api';

const MAX_ARTWORK_KEYS = 10;

/* Подписка на SMTC-состояние и обложки.
 *
 * Обложка ходит отдельным событием: state обновляется каждые ~450 мс,
 * и таскать в нём 100–200 КБ base64 было бы расточительно.
 */
export function useMedia() {
  const [state, setState] = useState(null);
  const [artworks, setArtworks] = useState({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;

    const unsubscribeState = mediaAPI.onState((next) => {
      if (!alive) return;
      setState(next && next.hasSession ? next : null);
    });

    const unsubscribeArtwork = mediaAPI.onArtwork(({ trackKey, dataUrl }) => {
      if (!alive || !trackKey) return;

      setArtworks((previous) => {
        const next = { ...previous, [trackKey]: dataUrl || null };
        const keys = Object.keys(next);
        if (keys.length > MAX_ARTWORK_KEYS) delete next[keys[0]];
        return next;
      });
    });

    mediaAPI
      .getState()
      .then((snapshot) => {
        if (!alive) return;

        const initial = snapshot && snapshot.state ? snapshot.state : null;
        setState(initial && initial.hasSession ? initial : null);

        if (initial && snapshot.artwork) {
          setArtworks((previous) => ({ ...previous, [initial.trackKey]: snapshot.artwork }));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setReady(true);
      });

    return () => {
      alive = false;
      unsubscribeState();
      unsubscribeArtwork();
    };
  }, []);

  const trackKey = state && state.trackKey;
  const artwork = trackKey ? artworks[trackKey] || null : null;

  return { state, artwork, ready };
}
