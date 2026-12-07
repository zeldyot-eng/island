import { useMotionValue } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { getLoopbackAnalyser } from './loopback';

/* ------------------------------------------------------------------ */
/*  useBeatPulse                                                       */
/*                                                                     */
/*  Анализируем FFT-бины 60–180 Гц (бочка/бас), нормируем с адаптивной */
/*  базой и пиком, сглаживаем EMA в 0..1.                              */
/*                                                                     */
/*  Возвращаем MotionValue, а не state: значение меняется 60 раз в     */
/*  секунду, и перерисовывать React-дерево на каждый кадр нельзя.      */
/*                                                                     */
/*  Экономия ресурсов:                                                    */
/*    • системный звук (WASAPI-loopback) поднимаем лениво — только     */
/*      когда музыка реально играет, а не постоянно;                   */
/*    • цикл анализа крутится лишь на воспроизведении. На паузе пульс   */
/*      плавно гаснет и кадры останавливаются.                         */
/* ------------------------------------------------------------------ */

const clamp01 = (value) => Math.min(1, Math.max(0, value));

export function useBeatPulse(isPlaying) {
  const level = useMotionValue(0);
  const [available, setAvailable] = useState(false);
  const playingRef = useRef(isPlaying);
  playingRef.current = !!isPlaying;

  // Старт/подъём loopback по старту воспроизведения.
  const controlRef = useRef({ start: () => {}, connect: () => {} });

  useEffect(() => {
    let stopped = false;
    let raf = 0;
    let running = false;
    let connecting = false;
    let analyser = null;
    let frequency = null;
    let lowBin = 1;
    let highBin = 8;
    let baseline = 0.045;
    let peak = 0.16;
    let ema = 0;
    let retryTimer = null;

    const frame = () => {
      if (stopped || !running) {
        raf = 0;
        return;
      }

      if (!analyser || !frequency) {
        running = false;
        raf = 0;
        return;
      }

      // Пауза: без чтения FFT плавно гасим пульс и останавливаем цикл.
      if (!playingRef.current) {
        ema *= 0.9;
        if (ema <= 0.002) {
          ema = 0;
          level.set(0);
          running = false;
          raf = 0;
          return;
        }
        level.set(ema);
        raf = requestAnimationFrame(frame);
        return;
      }

      analyser.getByteFrequencyData(frequency);

      let sum = 0;
      for (let i = lowBin; i <= highBin; i += 1) sum += frequency[i];

      const energy = (sum / (highBin - lowBin + 1)) / 255;

      // Медленная база = «тишина/фон», быстрый пик = уровень бита.
      baseline = baseline * 0.996 + energy * 0.004;
      if (energy > peak) peak = energy;
      else peak = Math.max(baseline + 0.035, peak * 0.995);

      const span = Math.max(0.05, peak - baseline);
      const raw = clamp01((energy - baseline) / span);

      const target = playingRef.current ? raw : 0;
      const smoothing = target > ema ? 0.5 : 0.14;
      ema += (target - ema) * smoothing;

      level.set(ema);
      raf = requestAnimationFrame(frame);
    };

    const start = () => {
      if (stopped || running || !analyser) return;
      running = true;
      if (!raf) raf = requestAnimationFrame(frame);
    };

    /* Захват системного звука запускаем лениво: пока музыка не играет,
     * держать открытый WASAPI-loopback и AudioContext смысла нет. */
    const connect = () => {
      if (stopped || connecting || analyser) return;
      connecting = true;

      getLoopbackAnalyser()
        .then((session) => {
          connecting = false;
          if (stopped) return;

          analyser = session.analyser;

          const sampleRate = session.audioContext.sampleRate;
          const binHz = sampleRate / analyser.fftSize;

          lowBin = Math.max(1, Math.floor(60 / binHz));
          highBin = Math.min(analyser.frequencyBinCount - 2, Math.ceil(180 / binHz));
          frequency = new Uint8Array(analyser.frequencyBinCount);

          session.audioContext.resume().catch(() => {});
          setAvailable(true);

          if (playingRef.current) start();
        })
        .catch(() => {
          connecting = false;
          if (stopped) return;
          setAvailable(false);

          // Захват не удался (нет прав) — пока музыка играет, пробуем ещё раз.
          if (playingRef.current) retryTimer = setTimeout(connect, 12000);
        });
    };

    controlRef.current = { start, connect };

    return () => {
      stopped = true;
      running = false;
      cancelAnimationFrame(raf);
      raf = 0;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [level]);

  // Музыка заиграла: поднимаем loopback (если его ещё нет) и пускаем анализ.
  useEffect(() => {
    if (!isPlaying) return;
    controlRef.current.connect();
    controlRef.current.start();
  }, [isPlaying, available]);

  return { level, available };
}
