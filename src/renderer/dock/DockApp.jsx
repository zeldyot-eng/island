import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { dockAPI, islandAPI, taskbarAPI, taskviewAPI } from '../api';
import { Glyph } from '../Glyph';
import { DropletSettings } from '../droplet/DropletSettings';
import { Taskbar } from '../launcher/Taskbar';
import { POP } from '../launcher/pop';
import { useTaskbar } from '../launcher/useTaskbar';
import { useDroplet } from '../media/useDroplet';

const POWER_ITEMS = [
  { action: 'lock', label: 'Заблокировать', glyph: 'lock' },
  { action: 'sleep', label: 'Сон', glyph: 'sleep' },
  { action: 'restart', label: 'Перезагрузка', glyph: 'restart', confirm: 'restart' },
  { action: 'shutdown', label: 'Выключить', glyph: 'shutdown', confirm: 'shutdown' }
];

/* ------------------------------------------------------------------ */
/*  DockApp — нижняя панель задач Windows                              */
/*                                                                     */
/*  Окно всегда загружено, но полоса прячется вниз. Main показывает её */
/*  при подведении курсора к нижнему краю экрана и снова скрывает,     */
/*  когда курсор уходит. Внутри — панель задач, трей и часы.           */
/* ------------------------------------------------------------------ */

export function DockApp() {
  const [visible, setVisible] = useState(false);
  const [quick, setQuick] = useState(false);
  const [menu, setMenu] = useState(null); // null | power | account
  const [powerConfirm, setPowerConfirm] = useState(null);
  const [windowPanel, setWindowPanel] = useState(false);
  const [windowsFilter, setWindowsFilter] = useState(null);
  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [pinned, setPinned] = useState([]);
  const [jump, setJump] = useState(null);
  const [jumpRecents, setJumpRecents] = useState([]);
  const [preview, setPreview] = useState(null);
  const [previewShots, setPreviewShots] = useState({});
  const [calendar, setCalendar] = useState(false);

  const barRef = useRef(null);
  const rootRef = useRef(null);
  const firstVisibility = useRef(true);

  const droplet = useDroplet();
  const taskbar = useTaskbar(visible);

  /* Название учётной записи для кружка слева. */
  useEffect(() => {
    let alive = true;
    islandAPI
      .getUser()
      .then((name) => { if (alive) setUser({ name }); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const closeAll = useCallback(() => {
    setQuick(false);
    setMenu(null);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(false);
    setJump(null);
    setPreview(null);
    setCalendar(false);
  }, []);

  /* Джамп-лист, превью и календарь — отдельная группа поповеров:
   * открытие любого из них гасит остальные и наоборот. */
  const clearTransient = () => {
    setJump(null);
    setPreview(null);
    setCalendar(false);
  };

  /* Видимость полосы: main присылает show/hide (preload буферизует
   * событие, если оно пришло до монтирования React). */
  useEffect(() => {
    const unsubscribe = dockAPI.onVisibility((phase) => {
      if (phase === 'show') setVisible(true);
      else if (phase === 'hide') setVisible(false);
    });

    dockAPI.visibilityReady();
    return unsubscribe;
  }, []);

  /* После анимации скрытия сообщаем main, что окно больше не интерактивно. */
  useEffect(() => {
    if (firstVisibility.current) {
      firstVisibility.current = false;
      return undefined;
    }
    if (visible) return undefined;

    const timer = setTimeout(() => dockAPI.visibilityDone(), 360);
    return () => clearTimeout(timer);
  }, [visible]);

  /* Скрытие панели закрывает все поповеры. */
  useEffect(() => {
    if (!visible) closeAll();
  }, [visible, closeAll]);

  const toggleQuick = () => {
    clearTransient();
    setMenu(null);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(false);
    setQuick((open) => !open);
  };

  const closeQuick = () => setQuick(false);

  const toggleMenu = (next) => {
    clearTransient();
    setQuick(false);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(false);
    setMenu(next);
  };

  /* null — все окна, id — только окна приложения.
   * Правый клик по кнопке приложения (filter != null) всегда открывает
   * список его окон и повторным правым кликом не закрывается: скрыть
   * панель можно только крестиком (ЛКМ), Esc или кликом мимо неё. */
  const toggleWindows = (filter) => {
    clearTransient();
    setMenu(null);
    setPowerConfirm(null);
    setQuick(false);
    setBackgroundOpen(false);
    setSettingsOpen(false);

    if (filter) {
      setWindowPanel(true);
      setWindowsFilter(filter);
      return;
    }

    setWindowPanel((open) => !(open && windowsFilter === null));
    setWindowsFilter(null);
  };

  const closeWindows = () => setWindowPanel(false);

  /* Кнопка ^ в трее — скрытые значки, как в системном трее Windows. */
  const toggleBackground = () => {
    clearTransient();
    setMenu(null);
    setPowerConfirm(null);
    setQuick(false);
    setWindowPanel(false);
    setWindowsFilter(null);
    setSettingsOpen(false);
    setBackgroundOpen((open) => !open);
  };

  const closeBackground = () => setBackgroundOpen(false);

  const openSettings = () => {
    clearTransient();
    setQuick(false);
    setMenu(null);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(true);
  };

  const runAction = (action) => {
    closeAll();
    islandAPI.systemAction(action);
  };

  const focusWindow = (item) => {
    closeAll();
    const hwnd = item?.hwnd;
    if (!Number.isFinite(hwnd)) return;
    taskbarAPI.focus(hwnd);
  };

  /* Кнопка панели задач Windows: активное приложение сворачивается,
   * остальные — восстанавливаются и поднимаются поверх. */
  const activateApp = (item) => {
    closeAll();
    const hwnds = Array.isArray(item?.hwnds) && item.hwnds.length
      ? item.hwnds
      : [item?.hwnd];
    const clean = hwnds.filter((hwnd) => Number.isFinite(hwnd) && hwnd > 0);
    if (!clean.length) return;
    taskbarAPI.activate({ hwnd: clean[0], hwnds: clean });
  };

  /* ---------------- закреплённые, джамп-лист, превью --------------- */

  const reloadPinned = useCallback(() => {
    taskbarAPI.pinned()
      .then((list) => setPinned(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, []);

  useEffect(() => { reloadPinned(); }, [reloadPinned]);

  const launchApp = async (target) => {
    if (!target) return;
    try { await taskbarAPI.launch(target); } catch {}
  };

  const pinApp = async (target) => {
    try {
      const list = await taskbarAPI.pin(target);
      setPinned(Array.isArray(list) ? list : []);
    } catch {}
    setJump(null);
  };

  const unpinApp = async (id) => {
    try {
      const list = await taskbarAPI.unpin(id);
      setPinned(Array.isArray(list) ? list : []);
    } catch {}
    setJump(null);
  };

  /* Правый клик по кнопке: открываем джамп-лист и подгружаем недавние. */
  const openJump = (payload) => {
    if (!payload) { setJump(null); return; }
    setQuick(false);
    setMenu(null);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(false);
    setCalendar(false);
    setJump(payload);
  };

  /* Наведение — превью окон. Джамп-лист уступает место превью. */
  const openPreview = (payload) => {
    if (!payload) { setPreview(null); return; }
    setJump(null);
    setPreview(payload);
  };

  const toggleCalendar = () => {
    setQuick(false);
    setMenu(null);
    setPowerConfirm(null);
    setWindowPanel(false);
    setWindowsFilter(null);
    setBackgroundOpen(false);
    setSettingsOpen(false);
    setJump(null);
    setPreview(null);
    setCalendar((open) => !open);
  };

  const closeCalendar = () => setCalendar(false);

  const openIslandLauncher = () => islandAPI.openLauncher();
  const openTaskView = () => taskviewAPI.open();
  const showDesktop = () => { taskbarAPI.keys('showdesktop'); };
  const openRecent = (file) => { islandAPI.openRecent(file); };

  useEffect(() => {
    if (!jump) { setJumpRecents([]); return undefined; }
    let active = true;
    taskbarAPI.recent({ exe: jump.exe || '', name: jump.name || '' })
      .then((list) => { if (active) setJumpRecents(Array.isArray(list) ? list : []); })
      .catch(() => { if (active) setJumpRecents([]); });
    return () => { active = false; };
  }, [jump]);

  /* Миниатюры тянем только пока превью открыто, с редким обновлением. */
  useEffect(() => {
    const hwnds = preview?.hwnds || [];
    if (!hwnds.length) { setPreviewShots({}); return undefined; }
    let active = true;
    const grab = () => {
      taskbarAPI.thumbs(hwnds)
        .then((map) => { if (active && map) setPreviewShots(map); })
        .catch(() => {});
    };
    grab();
    const timer = setInterval(grab, 1500);
    return () => { active = false; clearInterval(timer); };
  }, [preview]);

  /* Escape: сначала закрывает поповер, затем прячет панель. */
  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();

      if (quick || menu || windowPanel || backgroundOpen || settingsOpen || jump || preview || calendar) closeAll();
      else dockAPI.hide();
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [quick, menu, windowPanel, backgroundOpen, settingsOpen, jump, preview, calendar, closeAll]);

  /* Кликабельная зона: полоса целиком + открытые поповеры. По высоте
   * она тянется до низа экрана, чтобы подведённый к краю курсор не
   * запускал автоскрытие раньше времени. */
  const reportHitbox = useCallback(() => {
    if (!visible) {
      dockAPI.setHitbox(null);
      return;
    }

    const bar = barRef.current?.getBoundingClientRect();
    if (!bar) return;

    let top = bar.top;
    rootRef.current
      ?.querySelectorAll('.tb-quick, .tb-wpanel, .tb-bg-panel, .tb-jump, .tb-preview, .tb-calendar, .dock-settings, .power-menu')
      .forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < top) top = rect.top;
      });

    const left = Math.max(0, bar.left - 8);
    const right = Math.min(window.innerWidth, bar.right + 8);
    const safeTop = Math.max(0, top - 8);

    dockAPI.setHitbox({
      left,
      top: safeTop,
      width: right - left,
      height: window.innerHeight - safeTop,
      pinned: !!(quick || menu || windowPanel || backgroundOpen || settingsOpen || jump || preview || calendar)
    });
  }, [visible, quick, menu, windowPanel, backgroundOpen, settingsOpen, jump, preview, calendar]);

  useLayoutEffect(() => {
    reportHitbox();
    const raf = requestAnimationFrame(reportHitbox);
    const timer = setTimeout(reportHitbox, 300);

    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [reportHitbox, taskbar.windows.length, taskbar.background.length, powerConfirm]);

  useEffect(() => {
    const onResize = () => reportHitbox();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [reportHitbox]);

  /* Клик по пустому месту поповера закрывает меню. Правая кнопка панели
   * ничего не закрывает — иначе правым кликом «пропадала» открытая панель. */
  const onRootPointerDown = (event) => {
    if (event.button !== 0) return;
    if (!barRef.current) return;
    if (barRef.current.contains(event.target)) return;
    closeAll();
  };

  return (
    <motion.div
      ref={rootRef}
      className="dock-root"
      initial={false}
      animate={visible ? 'shown' : 'hidden'}
      variants={{
        shown: {
          opacity: 1,
          y: 0,
          scale: 1,
          transition: {
            type: 'spring',
            stiffness: 300,
            damping: 30,
            mass: 0.85,
            opacity: { duration: 0.18, ease: 'easeOut' }
          }
        },
        hidden: {
          opacity: 0,
          y: 64,
          scale: 0.94,
          transition: { duration: 0.26, ease: [0.4, 0, 0.7, 0] }
        }
      }}
      onPointerDown={onRootPointerDown}
    >
      <div className="dock-bar" ref={barRef}>
        <Taskbar
          user={user}
          windows={taskbar.windows}
          background={taskbar.background}
          status={taskbar.status}
          pinned={pinned}
          quick={quick}
          menu={menu}
          windowsOpen={windowPanel}
          windowsFilter={windowsFilter}
          backgroundOpen={backgroundOpen}
          jump={jump}
          jumpRecents={jumpRecents}
          preview={preview}
          previewShots={previewShots}
          calendar={calendar}
          onQuickToggle={toggleQuick}
          onQuickClose={closeQuick}
          onMenuToggle={toggleMenu}
          onWindowsToggle={toggleWindows}
          onWindowsClose={closeWindows}
          onBackgroundToggle={toggleBackground}
          onBackgroundClose={closeBackground}
          onFocusWindow={focusWindow}
          onActivateApp={activateApp}
          onLaunchApp={launchApp}
          onOpenRecent={openRecent}
          onPin={pinApp}
          onUnpin={unpinApp}
          onStart={openIslandLauncher}
          onOpenTaskView={openTaskView}
          onShowDesktop={showDesktop}
          onJump={openJump}
          onPreview={openPreview}
          onCalendarToggle={toggleCalendar}
          onCalendarClose={closeCalendar}
          onSettings={openSettings}
          onRunAction={runAction}
          onRefresh={taskbar.refresh}
        />

        <AnimatePresence>
        {menu === 'account' && (
          <motion.div
            key="account-menu"
            className="power-menu account-menu"
            role="menu"
            {...POP}
          >
            <button className="pm-item" type="button" onClick={() => runAction('settings')}>
              <Glyph name="settings" /><span>Параметры Windows</span>
            </button>
            <button className="pm-item" type="button" onClick={() => runAction('lock')}>
              <Glyph name="lock" /><span>Заблокировать</span>
            </button>
            <button className="pm-item" type="button" onClick={() => runAction('taskmgr')}>
              <Glyph name="taskmgr" /><span>Диспетчер задач</span>
            </button>
            <div className="pm-sep" />
            <button className="pm-item" type="button" onClick={() => islandAPI.quit()}>
              <Glyph name="shutdown" /><span>Выйти из приложения</span>
            </button>
          </motion.div>
        )}
        </AnimatePresence>

        <AnimatePresence>
        {menu === 'power' && (
          <motion.div
            key="power-menu"
            className="power-menu"
            role="menu"
            {...POP}
          >
            {powerConfirm ? (
              <div className="pm-confirm">
                <p>{powerConfirm === 'shutdown' ? 'Выключить компьютер?' : 'Перезагрузить компьютер?'}</p>
                <div className="pm-actions">
                  <button type="button" onClick={() => setPowerConfirm(null)}>Отмена</button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => runAction(powerConfirm)}
                  >
                    {powerConfirm === 'shutdown' ? 'Выключить' : 'Перезагрузить'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {POWER_ITEMS.map((item) => (
                  <button
                    className="pm-item"
                    key={item.action}
                    type="button"
                    onClick={() => {
                      if (item.confirm) setPowerConfirm(item.confirm);
                      else runAction(item.action);
                    }}
                  >
                    <Glyph name={item.glyph} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </>
            )}
          </motion.div>
        )}
        </AnimatePresence>

        <AnimatePresence>
        {settingsOpen && (
          <motion.div
            key="dock-settings"
            className="dock-settings"
            role="dialog"
            aria-label="Настройки острова"
            {...POP}
          >
            <div className="dock-settings-head">
              <span>Настройки острова</span>
              <button
                className="tb-wpanel-x"
                type="button"
                title="Закрыть настройки"
                onClick={() => setSettingsOpen(false)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <path d="M7 7l10 10M17 7l-10 10" />
                </svg>
              </button>
            </div>
            <div className="dock-settings-body">
              <DropletSettings droplet={droplet} />
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
