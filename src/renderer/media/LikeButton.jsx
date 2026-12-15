import { AnimatePresence, motion } from 'framer-motion';

function HeartIcon({ filled }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 20.4l-1.3-1.18C6.1 15.1 3 12.28 3 8.8 3 6.05 5.15 4 7.85 4c1.53 0 3.01.71 4.15 1.84C13.14 4.71 14.62 4 16.15 4 18.85 4 21 6.05 21 8.8c0 3.48-3.1 6.3-7.7 10.42L12 20.4z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth={filled ? 0 : 1.7}
        strokeLinejoin="round"
      />
    </svg>
  );
}

const spring = { type: 'spring', stiffness: 460, damping: 22 };

/* Кнопка «сердце».
 *
 * Если источник — Яндекс Музыка и остров смог подключиться к её API,
 * кнопка ставит/снимает настоящий лайк, не открывая приложение.
 * Пока трек ищется в каталоге, кнопка показывает «проверяем» и не
 * уводит в приложение. Во всех остальных случаях она, как раньше,
 * открывает трек на площадке.
 */
export function LikeButton({ like, onToggle, onOpenTrack, compact = false }) {
  const supported = !!like?.supported;
  const liked = !!like?.liked;
  const busy = !!like?.busy;
  const pending = !supported && !!like?.pending;
  const waiting = busy || pending;

  const label = pending
    ? 'Проверяем лайк…'
    : supported
      ? liked ? 'Убрать лайк' : 'Мне нравится'
      : 'Открыть на площадке';

  const classes = [
    'like-btn',
    compact ? 'compact' : '',
    supported ? 'native' : '',
    liked ? 'liked' : '',
    busy ? 'busy' : '',
    pending ? 'pending' : ''
  ].filter(Boolean).join(' ');

  return (
    <motion.button
      type="button"
      className={classes}
      aria-label={label}
      aria-pressed={supported ? liked : undefined}
      title={label}
      disabled={waiting}
      onClick={(event) => {
        event.stopPropagation();
        if (supported) onToggle?.();
        else onOpenTrack?.();
      }}
      whileHover={waiting ? undefined : { scale: 1.1 }}
      whileTap={waiting ? undefined : { scale: 0.9 }}
      transition={spring}
    >
      <motion.span
        className="like-heart"
        key={liked ? 'liked' : 'plain'}
        initial={{ scale: liked ? 0.55 : 1 }}
        animate={{ scale: 1 }}
        transition={{ type: 'spring', stiffness: 520, damping: 15 }}
      >
        <HeartIcon filled={liked} />
      </motion.span>

      {waiting && <span className="like-spin" aria-hidden="true" />}

      <AnimatePresence>
        {liked && (
          <motion.span
            key="glow"
            className="like-glow"
            aria-hidden="true"
            initial={{ opacity: 0.85, scale: 0.35 }}
            animate={{ opacity: 0, scale: 2.1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6, ease: 'easeOut' }}
          />
        )}
      </AnimatePresence>
    </motion.button>
  );
}
