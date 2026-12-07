import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { islandAPI, taskbarAPI, taskviewAPI } from '../api';
import { TrayGlyph } from '../launcher/Taskbar';

/* ------------------------------------------------------------------ */
/*  Представление задач (Task View)                                    */
/*                                                                     */
/*  Полноэкранный оверлей поверх всего рабочего стола: сетка миниатюр  */
/*  всех открытых окон и кнопки виртуальных рабочих столов. Working    */
/*  Set — скриншоты окон, их обновляем только при смене набора окон,   */
/*  чтобы PrintWindow не крутился вхолостую.                           */
/* ------------------------------------------------------------------ */

const DESKTOPS = [
  { key: 'desktopleft', glyph: 'chevleft', label: 'Рабочий стол слева' },
  { key: 'desktopright', glyph: 'chevright', label: 'Рабочий стол справа' },
  { key: 'desktopnew', glyph: 'plus', label: 'Новый рабочий стол' },
  { key: 'desktopclose', glyph: 'close', label: 'Закрыть рабочий стол' }
];

export function TaskViewApp() {
  const [cards, setCards] = useState([]);
  const [shots, setShots] = useState({});
  const [closing, setClosing] = useState(() => new Set());

  const signature = useRef('');
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const snapshot = await taskbarAPI.get();
      if (!alive.current) return;

      const list = [];
      for (const group of (snapshot.windows || [])) {
        const wins = group.windows && group.windows.length
          ? group.windows
          : [{ hwnd: group.hwnd, title: group.title }];

        for (const win of wins) {
          list.push({
            hwnd: win.hwnd,
            title: win.title || group.title || group.name,
            name: group.name,
            icon: group.icon
          });
        }
      }

      setCards(list);

      const sig = list.map((card) => card.hwnd).join(',');
      if (sig && sig !== signature.current) {
        signature.current = sig;
        const map = await taskbarAPI.thumbs(list.map((card) => card.hwnd)).catch(() => ({}));
        if (alive.current) setShots(map || {});
      }
    } catch {}
  }, []);

  useEffect(() => {
    alive.current = true;
    refresh();

    const timer = setInterval(refresh, 1600);
    const unsubscribe = taskviewAPI.onOpen(() => {
      signature.current = '';
      refresh();
    });

    return () => {
      alive.current = false;
      clearInterval(timer);
      unsubscribe();
    };
  }, [refresh]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      taskviewAPI.close();
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const focusWindow = (card) => {
    if (!Number.isFinite(card.hwnd)) return;
    taskbarAPI.focus(card.hwnd);
    taskviewAPI.close();
  };

  const closeWindow = async (card, event) => {
    event.stopPropagation();
    if (!Number.isFinite(card.hwnd)) return;
    setClosing((prev) => new Set(prev).add(card.hwnd));
    try { await taskbarAPI.close(card.hwnd); } catch {}
    setTimeout(() => {
      setClosing((prev) => {
        const next = new Set(prev);
        next.delete(card.hwnd);
        return next;
      });
    }, 1700);
    setTimeout(refresh, 360);
  };

  const sendKey = async (name) => {
    try { await taskbarAPI.keys(name); } catch {}
    setTimeout(refresh, 460);
  };

  const openLauncher = () => {
    islandAPI.openLauncher();
    taskviewAPI.close();
  };

  return (
    <motion.div
      className="taskview"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        if (event.target === event.currentTarget) taskviewAPI.close();
      }}
    >
      <div className="tv-head">
        <span className="tv-title">Представление задач</span>
        <span className="tv-count">{cards.length}</span>
        <button className="tv-close" type="button" title="Закрыть" onClick={() => taskviewAPI.close()}>
          <TrayGlyph name="close" />
        </button>
      </div>

      {cards.length === 0 ? (
        <div className="tv-empty">
          <TrayGlyph name="windows" />
          <span>Нет открытых окон</span>
        </div>
      ) : (
        <div className="tv-grid">
          <AnimatePresence initial={false} mode="popLayout">
            {cards.map((card) => (
              <motion.button
                key={card.hwnd}
                layout="position"
                type="button"
                className={`tv-card ${closing.has(card.hwnd) ? 'closing' : ''}`}
                title={card.title}
                initial={{ opacity: 0, scale: 0.93 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15, ease: 'easeIn' } }}
                transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.7 }}
                whileTap={{ scale: 0.96 }}
                onClick={() => focusWindow(card)}
              >
                <span className="tv-thumb">
                  {shots[card.hwnd] ? (
                    <img src={shots[card.hwnd]} alt="" draggable="false" />
                  ) : card.icon ? (
                    <span className="tv-thumb-fallback">
                      <img src={card.icon} alt="" draggable="false" />
                    </span>
                  ) : (
                    <span className="tv-thumb-fallback">
                      <b>{(card.name || '?')[0].toUpperCase()}</b>
                    </span>
                  )}
                </span>

                <span className="tv-caption">
                  <b>{card.title}</b>
                  <i>{card.name}</i>
                </span>

                <span
                  className="tv-card-x"
                  role="button"
                  title="Закрыть окно"
                  onClick={(event) => closeWindow(card, event)}
                >
                  <TrayGlyph name="close" />
                </span>
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
      )}

      <div className="tv-bar">
        <button className="tv-apps" type="button" title="Открыть меню Пуск" onClick={openLauncher}>
          <TrayGlyph name="start" />
          <span>Приложения</span>
        </button>

        <span className="tv-desktops">
          {DESKTOPS.map((desktop) => (
            <button
              key={desktop.key}
              className="tv-desk"
              type="button"
              title={desktop.label}
              aria-label={desktop.label}
              onClick={() => sendKey(desktop.key)}
            >
              <TrayGlyph name={desktop.glyph} />
            </button>
          ))}
        </span>
      </div>
    </motion.div>
  );
}
