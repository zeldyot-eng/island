import { useEffect, useState } from 'react';
import { clamp } from './utils';

/* Позиция трека «между» опросами SMTC.
 *
 * SMTC присылает position ~2 раза в секунду, а полоска должна двигаться
 * плавно. Поэтому добавляем прошедшее время к последней позиции. */
export function useProgress(state) {
  const [, forceTick] = useState(0);

  const playing = !!state?.isPlaying;
  const trackKey = state?.trackKey;

  useEffect(() => {
    if (!playing) return undefined;

    const timer = setInterval(() => forceTick((value) => value + 1), 250);
    return () => clearInterval(timer);
  }, [playing, trackKey]);

  const duration = Math.max(0, (state?.durationMs || 0) / 1000);
  const base = Math.max(0, (state?.positionMs || 0) / 1000);

  const drift = playing && state?.updatedAt
    ? Math.max(0, (Date.now() - state.updatedAt) / 1000)
    : 0;

  const raw = base + drift;
  const position = duration > 0 ? clamp(raw, 0, duration) : raw;
  const progress = duration > 0 ? clamp(position / duration, 0, 1) : 0;

  return { position, duration, progress };
}
