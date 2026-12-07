import { motion, useMotionValue, useTransform } from 'framer-motion';
import { useEffect } from 'react';
import { dropletAPI } from '../api';
import { Artwork } from '../media/Artwork';
import { useDropletWindow } from './useDropletWindow';

/* ------------------------------------------------------------------ */
/*  DropletApp — содержимое отдельного окна капельки.                 */
/*                                                                     */
/*  Круг 44 px — высота свёрнутого острова. Внутри тёмный корпус      */
/*  острова, круглая обложка и индикатор play/pause.                   */
/*  Отрыв: капля вытягивается из правого края острова. Возврат:       */
/*  тот же край всасывает её обратно. Клик открывает источник.        */
/* ------------------------------------------------------------------ */

export function DropletApp() {
  const { state, artwork, phase } = useDropletWindow();

  /* Пульс баса приходит из окна острова — тот же уровень, что у острова. */
  const level = useMotionValue(0);
  useEffect(() => {
    return dropletAPI.onLevel((value) => {
      level.set(typeof value === 'number' && Number.isFinite(value) ? value : 0);
    });
  }, [level]);
  const pulse = useTransform(level, (value) => 1 + value * 0.07);

  const isPlaying = !!state?.isPlaying;
  const isAd = !!state?.isAd;
  const hidden = phase === 'inhale';

  const label =
    state?.artist || state?.title
      ? [state.artist, state.title].filter(Boolean).join(' — ')
      : 'Капелька музыки';

  return (
    <div className="droplet-root">
      <motion.div className="droplet-pulse" style={{ scale: pulse }}>
        <motion.div
          className={`droplet ${hidden ? 'inhale' : ''}`}
        initial={{ scale: 0.18, scaleX: 0.42, opacity: 0, x: -14 }}
        animate={hidden
          // Всасывание: чуть растягивается, затем схлопывается в точку у края.
          ? { scale: [1, 1.02, 0.08], scaleY: [1, 0.9, 0.06], scaleX: [1, 1.16, 1.3], opacity: [1, 1, 0] }
          // Отрыв: вытянутая капля вылезает и упруго округляется.
          : { scale: [0.18, 1.05, 0.98, 1], scaleY: [0.6, 0.97, 1.01, 1], scaleX: [0.42, 1.04, 0.99, 1], opacity: [0, 1, 1, 1], x: [-14, 2, -0.5, 0] }}
        transition={hidden
          ? { duration: 0.42, times: [0, 0.25, 1], ease: [0.55, 0, 0.9, 0.25] }
          : { duration: 0.5, times: [0, 0.5, 0.76, 1], ease: [0.16, 1, 0.3, 1] }}
        style={{
          transformOrigin: hidden ? 'center center' : 'left center'
        }}
        onClick={() => dropletAPI.focusSource()}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          dropletAPI.contextMenu();
        }}
        role="button"
        tabIndex={-1}
        aria-label={label}
        title={label}
      >
        <Artwork
          url={artwork}
          title={state?.title}
          artist={state?.artist}
          className="droplet-art"
          rounded={17}
          placeholderSize={14}
        />

        <span className={`droplet-state ${isPlaying ? 'playing' : ''} ${isAd ? 'ad' : ''}`} aria-hidden="true" />
        <span className="droplet-gloss" aria-hidden="true" />
        </motion.div>
      </motion.div>
    </div>
  );
}
