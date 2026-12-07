import { AnimatePresence, motion } from 'framer-motion';
import { gradientFor } from './utils';

/* ------------------------------------------------------------------ */
/*  Artwork                                                            */
/*                                                                     */
/*  Один и тот же layoutId используется в свёрнутом и развёрнутом виде */
/*  — Framer Motion морфит обложку между состояниями.                  */
/*  Смена трека — кроссфейд картинки внутри контейнера.                */
/* ------------------------------------------------------------------ */

export function Artwork({
  url,
  title,
  artist,
  className = '',
  layoutId,
  rounded = 18,
  placeholderSize = 30
}) {
  const seed = title || artist || '?';
  const gradient = gradientFor(seed);

  return (
    <motion.div
      className={`artwork ${className}`}
      layoutId={layoutId}
      style={{ borderRadius: rounded }}
      transition={{ type: 'spring', stiffness: 190, damping: 24 }}
    >
      <AnimatePresence initial={false} mode="sync">
        {url ? (
          <motion.img
            key={url}
            src={url}
            alt=""
            draggable={false}
            initial={{ opacity: 0, scale: 1.06 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
          />
        ) : (
          <motion.div
            key="placeholder"
            className="artwork-ph"
            style={{ background: gradient }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
          >
            <svg
              className="ph-note"
              viewBox="0 0 24 24"
              style={{ width: placeholderSize, height: placeholderSize }}
              aria-hidden="true"
            >
              <path d="M9 17V5l10-2v12" />
              <circle cx="6.5" cy="17.5" r="3.4" />
              <circle cx="16.5" cy="15.5" r="3.4" />
            </svg>
          </motion.div>
        )}
      </AnimatePresence>
      <span className="artwork-sheen" />
    </motion.div>
  );
}
