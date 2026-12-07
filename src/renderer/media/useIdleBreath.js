import { useMotionValue } from 'framer-motion';
import { useEffect } from 'react';

/* Лёгкое «дыхание» на паузе: амплитуда ~0.6% размера, период ~5.6 с. */
export function useIdleBreath(active) {
  const value = useMotionValue(0);

  useEffect(() => {
    if (!active) {
      value.set(0);
      return undefined;
    }

    let raf = 0;
    let last = 0;
    const started = performance.now();
    const period = 5.6;
    // Медленной 5.6-секундной волне достаточно 30 fps: режим паузы не
    // должен грузить видеокарту и CPU полноценными 60 кадрами.
    const step = 1000 / 30;

    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (now - last < step) return;
      last = now;

      const seconds = (now - started) / 1000;
      const wave = (Math.sin((seconds / period) * Math.PI * 2 - Math.PI / 2) + 1) / 2;
      value.set(wave * 0.007);
    };

    tick(started);
    return () => cancelAnimationFrame(raf);
  }, [active, value]);

  return value;
}
