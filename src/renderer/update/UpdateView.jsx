import { motion } from 'framer-motion';

/* ------------------------------------------------------------------ */
/*  UpdateView — автообновление прямо в свёрнутом острове.             */
/*                                                                     */
/*  Три стадии:                                                        */
/*    available   — «Доступно обновление vX» + бегущий индикатор;      */
/*    downloading  — реальный прогресс загрузки;                        */
/*    downloaded   — «Готово» с кнопкой «Установить».                  */
/*  Анимации мягкие (fade/slide, плавный прогресс), в духе остальных    */
/*  свёрнутых представлений.                                           */
/* ------------------------------------------------------------------ */

function ArrowDownIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 4v10" />
      <path d="M7.5 10.5L12 15l4.5-4.5" />
      <path d="M5 19h14" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 6.8" />
    </svg>
  );
}

export function UpdateView({ update, onInstall }) {
  const status = update?.status || 'idle';
  const percent = Math.max(0, Math.min(100, Math.round(Number(update?.percent) || 0)));
  const downloading = status === 'downloading';
  const done = status === 'downloaded';
  const version = update?.version ? String(update.version).replace(/^v/i, '') : '';

  const title = done
    ? 'Обновление готово'
    : downloading
      ? `Загрузка обновления — ${percent}%`
      : version
        ? `Доступно обновление ${version}`
        : 'Доступно обновление';

  const barWidth = done ? 100 : downloading ? percent : 16;

  return (
    <motion.div
      className={`upd ${done ? 'done' : ''} ${downloading ? 'downloading' : ''}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <motion.div
        className="upd-badge"
        animate={
          done
            ? { scale: [1, 1.16, 1] }
            : downloading
              ? { y: [0, 2.5, 0] }
              : { y: [0, 1.5, 0] }
        }
        transition={{
          duration: done ? 1.4 : 1.6,
          repeat: done ? 0 : Infinity,
          ease: 'easeInOut'
        }}
      >
        {done ? <CheckIcon /> : <ArrowDownIcon />}
      </motion.div>

      <div className="upd-body">
        <span className="upd-title">{title}</span>
        <div className="upd-bar">
          <motion.span
            className={downloading || done ? 'fill' : 'fill pulse'}
            initial={false}
            animate={{ width: `${barWidth}%` }}
            transition={{ duration: downloading ? 0.4 : 0.6, ease: 'easeOut' }}
          />
        </div>
      </div>

      {done ? (
        <button
          type="button"
          className="upd-cta"
          onClick={(event) => {
            event.stopPropagation();
            onInstall?.();
          }}
        >
          Установить
        </button>
      ) : (
        <span className="upd-pct">{downloading ? `${percent}%` : '···'}</span>
      )}
    </motion.div>
  );
}
