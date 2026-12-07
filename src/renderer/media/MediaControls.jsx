import { AnimatePresence, motion } from 'framer-motion';

const spring = { type: 'spring', stiffness: 420, damping: 26, mass: 0.6 };

function PlayIcon({ playing }) {
  return playing ? (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="6.2" y="5.2" width="4.2" height="13.6" rx="1.4" />
      <rect x="13.6" y="5.2" width="4.2" height="13.6" rx="1.4" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.4l11 6.6-11 6.6z" />
    </svg>
  );
}

function PrevIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="4.6" y="4.8" width="2.3" height="14.4" rx="1.1" />
      <path d="M19 5.4L8.6 12 19 18.6z" />
    </svg>
  );
}

function NextIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="17.1" y="4.8" width="2.3" height="14.4" rx="1.1" />
      <path d="M5 5.4L15.4 12 5 18.6z" />
    </svg>
  );
}

function ControlButton({ label, disabled, onClick, children }) {
  return (
    <motion.button
      type="button"
      className="ctl"
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick?.();
      }}
      whileHover={disabled ? undefined : { scale: 1.08 }}
      whileTap={disabled ? undefined : { scale: 0.94 }}
      transition={spring}
    >
      {children}
    </motion.button>
  );
}

/* Кнопки ⏮ ▶⏸ ⏭. Play/pause меняются с кроссфейдом. */
export function MediaControls({
  playing,
  canPlay,
  canPause,
  canNext,
  canPrev,
  onToggle,
  onNext,
  onPrev,
  compact = false
}) {
  const toggleDisabled = playing ? !canPause : !canPlay;

  return (
    <div className={`media-controls ${compact ? 'compact' : ''}`.trim()}>
      <ControlButton label="Предыдущий трек" disabled={!canPrev} onClick={onPrev}>
        <PrevIcon />
      </ControlButton>

      <motion.button
        type="button"
        className="play"
        aria-label={playing ? 'Пауза' : 'Воспроизвести'}
        disabled={toggleDisabled}
        onClick={(event) => {
          event.stopPropagation();
          onToggle?.();
        }}
        whileHover={toggleDisabled ? undefined : { scale: 1.06 }}
        whileTap={toggleDisabled ? undefined : { scale: 0.94 }}
        transition={spring}
      >
        <AnimatePresence initial={false} mode="wait">
          <motion.span
            key={playing ? 'pause' : 'play'}
            className="play-icon"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ duration: 0.16 }}
          >
            <PlayIcon playing={playing} />
          </motion.span>
        </AnimatePresence>
      </motion.button>

      <ControlButton label="Следующий трек" disabled={!canNext} onClick={onNext}>
        <NextIcon />
      </ControlButton>
    </div>
  );
}
