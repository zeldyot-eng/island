import { motion } from 'framer-motion';

/* ------------------------------------------------------------------ */
/*  UpdateView — автообновление прямо в свёрнутом острове.             */
/*                                                                    */
/*  Стадии:                                                           */
/*    available   — «Доступно обновление vX» + бегущий индикатор;      */
/*    downloading  — реальный прогресс загрузки;                       */
/*    downloaded   — «Готово», сразу переходит в автоустановку;        */
/*    installing   — «Перезапуск…», остров сам закрывается и           */
/*                   открывается уже новой версией.                    */
/*  Кнопок нет: после скачивания всё ставится и перезапускается само. */
/*  Анимации мягкие (fade/slide, плавный прогресс, спиннер).           */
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

function SpinnerIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="spin">
      <path d="M12 3a9 9 0 1 0 9 9" />
    </svg>
  );
}

export function UpdateView({ update }) {
  const status = update?.status || 'idle';
  const percent = Math.max(0, Math.min(100, Math.round(Number(update?.percent) || 0)));
  const downloading = status === 'downloading';
  const done = status === 'downloaded';
  const installing = status === 'installing';
  const version = update?.version ? String(update.version).replace(/^v/i, '') : '';

  const title = installing
    ? 'Перезапуск…'
    : done
      ? 'Обновление готово'
      : downloading
        ? `Загрузка обновления — ${percent}%`
        : version
          ? `Доступно обновление ${version}`
          : 'Доступно обновление';

  const barWidth = done || installing ? 100 : downloading ? percent : 16;

  return (
    <motion.div
      className={`upd ${done ? 'done' : ''} ${installing ? 'installing' : ''} ${downloading ? 'downloading' : ''}`}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <motion.div
        className="upd-badge"
        animate={
          installing
            ? { scale: 1 }
            : done
              ? { scale: [1, 1.16, 1] }
              : downloading
                ? { y: [0, 2.5, 0] }
                : { y: [0, 1.5, 0] }
        }
        transition={{
          duration: done || installing ? 1.4 : 1.6,
          repeat: done || installing ? 0 : Infinity,
          ease: 'easeInOut'
        }}
      >
        {installing ? <SpinnerIcon /> : done ? <CheckIcon /> : <ArrowDownIcon />}
      </motion.div>

      <div className="upd-body">
        <span className="upd-title">{title}</span>
        <div className="upd-bar">
          <motion.span
            className={downloading || done || installing ? 'fill' : 'fill pulse'}
            initial={false}
            animate={{ width: `${barWidth}%` }}
            transition={{ duration: downloading ? 0.4 : 0.6, ease: 'easeOut' }}
          />
        </div>
      </div>

      <span className="upd-pct">
        {installing ? '' : done ? '✓' : downloading ? `${percent}%` : '···'}
      </span>
    </motion.div>
  );
}
