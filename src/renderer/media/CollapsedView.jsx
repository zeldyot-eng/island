import { motion } from 'framer-motion';
import { Artwork } from './Artwork';
import { Marquee } from './Marquee';
import { useProgress } from './useProgress';
import { trackLines } from './utils';

/* Свёрнутый музыкальный остров:
 *   [обложка] [Артист — Трек .....] [эквалайзер]
 *   [———————— тонкий прогресс ————————]
 */
export function CollapsedView({ state, artwork }) {
  const { progress } = useProgress(state);
  const { title, artist } = trackLines(state);

  const label = state?.isAd
    ? `${title} — ${artist}`
    : [state?.artist, state?.title].filter(Boolean).join(' — ') || title;

  return (
    <motion.div
      className="collapsed"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
    >
      <Artwork
        url={artwork}
        title={state?.title}
        artist={state?.artist}
        className="mini-art"
        layoutId="media-artwork"
        rounded={10}
        placeholderSize={17}
      />

      <div className="mini-text">
        <Marquee text={label} className="mini-marquee" />
      </div>

      <div className={`mini-eq ${state?.isPlaying ? 'playing' : ''}`} aria-hidden="true">
        <i /><i /><i /><i />
      </div>

      <div className="mini-progress" aria-hidden="true">
        <span style={{ width: `${Math.max(progress * 100, 0)}%` }} />
      </div>
    </motion.div>
  );
}
