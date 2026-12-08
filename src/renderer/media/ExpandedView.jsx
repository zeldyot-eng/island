import { AnimatePresence, motion } from 'framer-motion';
import { Artwork } from './Artwork';
import { MediaControls } from './MediaControls';
import { TrackProgress } from './TrackProgress';
import { useProgress } from './useProgress';
import { gradientFor, trackLines } from './utils';

const shell = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.045, delayChildren: 0.07 }
  },
  exit: {
    transition: { staggerChildren: 0.02, staggerDirection: -1 }
  }
};

const item = {
  hidden: { opacity: 0, y: 14, filter: 'blur(9px)' },
  show: {
    opacity: 1,
    y: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
  },
  exit: { opacity: 0, y: -8, filter: 'blur(6px)' }
};

function AppsIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4" y="4" width="6" height="6" rx="1.4" />
      <rect x="14" y="4" width="6" height="6" rx="1.4" />
      <rect x="4" y="14" width="6" height="6" rx="1.4" />
      <rect x="14" y="14" width="6" height="6" rx="1.4" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  );
}

function HeartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 20.4l-1.3-1.18C6.1 15.1 3 12.28 3 8.8 3 6.05 5.15 4 7.85 4c1.53 0 3.01.71 4.15 1.84C13.14 4.71 14.62 4 16.15 4 18.85 4 21 6.05 21 8.8c0 3.48-3.1 6.3-7.7 10.42L12 20.4z"
        fill="currentColor"
        stroke="none"
      />
    </svg>
  );
}

/* Развёрнутый музыкальный вид: крупная обложка на blur-фоне,
 * метаданные, draggable-прогресс и управление. */
export function ExpandedView({
  state,
  artwork,
  onClose,
  onOpenLauncher,
  onControl,
  onSeek,
  onOpenTrack
}) {
  const { position, duration } = useProgress(state);
  const { title, artist, album } = trackLines(state);

  const source = state?.sourceName || 'Система';
  const isPlaying = !!state?.isPlaying;
  const isAd = !!state?.isAd;

  return (
    <motion.div
      className="expanded media-view"
      variants={shell}
      initial="hidden"
      animate="show"
      exit="exit"
    >
      <AnimatePresence initial={false} mode="sync">
        <motion.div
          key={artwork || state?.trackKey || 'placeholder'}
          className="media-bg"
          style={artwork
            ? { backgroundImage: `url(${artwork})` }
            : { background: gradientFor(state?.title || state?.artist) }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.52 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
        />
      </AnimatePresence>

      <div className="media-scrim" />

      <motion.div className="media-head" variants={item}>
        <span className={`live-dot ${isPlaying ? 'playing' : ''} ${isAd ? 'ad' : ''}`} />
        <span className="eyebrow">Сейчас играет</span>
        <span className="source-chip">{source}</span>

        <div className="media-head-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label="Открыть приложения"
            title="Приложения"
            onClick={(event) => {
              event.stopPropagation();
              onOpenLauncher?.();
            }}
          >
            <AppsIcon />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Свернуть"
            title="Свернуть"
            onClick={(event) => {
              event.stopPropagation();
              onClose?.();
            }}
          >
            <CloseIcon />
          </button>
        </div>
      </motion.div>

      <motion.div className="art-wrap" variants={item}>
        <div className={`art-halo ${isPlaying ? 'playing' : ''}`} />
        <Artwork
          url={artwork}
          title={state?.title}
          artist={state?.artist}
          className="large-art"
          layoutId="media-artwork"
          rounded={18}
          placeholderSize={54}
        />
      </motion.div>

      <motion.div className="meta" variants={item}>
        <h1 className={isAd ? 'ad-title' : ''} title={title}>{title}</h1>
        <p title={artist}>{artist}</p>
        {album && !isAd && <span className="album" title={album}>{album}</span>}
      </motion.div>

      <motion.div className="progress-wrap" variants={item}>
        <TrackProgress
          position={position}
          duration={duration}
          disabled={!state?.canSeek || duration <= 0}
          onSeek={onSeek}
        />
      </motion.div>

      <motion.div className="controls-wrap" variants={item}>
        <MediaControls
          playing={isPlaying}
          canPlay={!!state?.canPlay}
          canPause={!!state?.canPause}
          canNext={!!state?.canNext}
          canPrev={!!state?.canPrev}
          onToggle={() => onControl?.('toggle')}
          onNext={() => onControl?.('next')}
          onPrev={() => onControl?.('prev')}
        />
        <button
          type="button"
          className="like-btn"
          aria-label="Открыть трек на площадке"
          title="Открыть на площадке"
          onClick={(event) => {
            event.stopPropagation();
            onOpenTrack?.();
          }}
        >
          <HeartIcon />
        </button>
      </motion.div>

      <motion.div className="media-foot" variants={item}>
        <span className={`foot-state ${isPlaying ? 'playing' : ''}`}>
          <i />
          {isAd ? 'Реклама' : isPlaying ? 'Воспроизведение' : 'Пауза'}
        </span>
        <span className="foot-source">{source}</span>
      </motion.div>
    </motion.div>
  );
}
