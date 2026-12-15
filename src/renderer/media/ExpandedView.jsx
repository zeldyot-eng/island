import { AnimatePresence, motion } from 'framer-motion';
import { Artwork } from './Artwork';
import { LikeButton } from './LikeButton';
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

/* Развёрнутый музыкальный вид: крупная обложка на blur-фоне,
 * метаданные, draggable-прогресс и управление. */
export function ExpandedView({
  state,
  artwork,
  onClose,
  onOpenLauncher,
  onControl,
  onSeek,
  onOpenTrack,
  onLike
}) {
  const { position, duration } = useProgress(state);
  const { title, artist, album } = trackLines(state);

  const source = state?.sourceName || 'Система';
  const isPlaying = !!state?.isPlaying;
  const isAd = !!state?.isAd;
  const isYandex = !!state?.isYandex;
  const kind = state?.sourceKind || (isYandex ? 'yandex' : null);
  const sourceClass = kind ? `source-${kind}` : '';

  return (
    <motion.div
      className={`expanded media-view ${sourceClass}`.trim()}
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
        <span className={`source-chip ${kind ? `source-${kind}` : ''}`.trim()}>
          {kind && <i className="src-mark" aria-hidden="true" />}
          {source}
        </span>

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
        <LikeButton
          like={state?.like}
          onToggle={onLike}
          onOpenTrack={onOpenTrack}
        />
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
