import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'framer-motion';
import { taskbarAPI } from '../api';
import { useClock } from '../useClock';
import { POP } from './pop';

/* ------------------------------------------------------------------ */
/*  Панель задач нижней полосы                                         */
/*  Слева — учётная запись, в центре — запущенные окна, справа — трей. */
/* ------------------------------------------------------------------ */

const TOGGLES = [
  { id: 'wifi', label: 'Wi-Fi', action: 'wifi', glyph: 'wifi' },
  { id: 'bluetooth', label: 'Bluetooth', action: 'bluetooth', glyph: 'bluetooth' },
  { id: 'night', label: 'Ночной свет', action: 'nightlight', glyph: 'moon' },
  { id: 'airplane', label: 'Авиарежим', action: 'airplane', glyph: 'plane' },
  { id: 'energy', label: 'Экономия', action: 'batterysaver', glyph: 'leaf' },
  { id: 'display', label: 'Проектор', action: 'display', glyph: 'cast' }
];

function strokeProps(width = 1.7) {
  return {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: width,
    strokeLinecap: 'round',
    strokeLinejoin: 'round'
  };
}

/* Аккуратные SVG для трея и быстрых настроек. */
export function TrayGlyph({ name, level }) {
  const stroke = strokeProps();

  switch (name) {
    case 'wifi':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M3.2 8.7a14 14 0 0 1 17.6 0" />
          <path d="M6.2 12.2a9.5 9.5 0 0 1 11.6 0" />
          <path d="M9 15.5a5 5 0 0 1 6 0" />
          <circle cx="12" cy="18.8" r="1.1" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'ethernet':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="4.2" y="5" width="15.6" height="10" rx="2" />
          <path d="M8.5 15v4M15.5 15v4" />
          <path d="M8.5 9.5h7M8.5 12h4.5" />
        </svg>
      );
    case 'none':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M4 9a12 12 0 0 1 15.6 0" opacity=".5" />
          <path d="M7 12.6a8 8 0 0 1 9.4 0" opacity=".5" />
          <path d="M9.7 16a4 4 0 0 1 4.6 0" opacity=".5" />
          <path d="M4.5 4.5l15 15" />
        </svg>
      );
    case 'volume':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M4 9.2h3.4L12 5.5v13l-4.6-3.7H4z" />
          <path d="M15.4 9.1a4.2 4.2 0 0 1 0 5.8" />
          <path d="M17.9 6.6a7.6 7.6 0 0 1 0 10.8" />
        </svg>
      );
    case 'muted':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M4 9.2h3.4L12 5.5v13l-4.6-3.7H4z" />
          <path d="M16 9.5l5 5M21 9.5l-5 5" />
        </svg>
      );
    case 'battery': {
      const percent = Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : 100;
      const width = Math.max(1.6, 11.4 * percent / 100);
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="2.8" y="8" width="16" height="8.6" rx="2.2" />
          <path d="M21 10.5v3.6" />
          <rect x="5" y="10.4" width={width} height="3.8" rx="1" fill="currentColor" stroke="none" />
        </svg>
      );
    }
    case 'charge':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="2.8" y="8" width="16" height="8.6" rx="2.2" />
          <path d="M21 10.5v3.6" />
          <path d="M10.6 9.2L8.2 13h3l-.8 3.2 2.6-4.2h-3z" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'chevron':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M7 14.5l5-5 5 5" />
        </svg>
      );
    case 'windows':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="3.5" y="6.5" width="11.5" height="9" rx="2" />
          <path d="M8.5 4.5h9a2 2 0 0 1 2 2v8.5" />
        </svg>
      );
    case 'start':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" stroke="none">
          <rect x="4" y="4" width="7" height="7" rx="1.4" />
          <rect x="13" y="4" width="7" height="7" rx="1.4" />
          <rect x="4" y="13" width="7" height="7" rx="1.4" />
          <rect x="13" y="13" width="7" height="7" rx="1.4" />
        </svg>
      );
    case 'tv':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="3.5" y="6" width="10.5" height="8" rx="1.8" />
          <path d="M10 16.5h10.5v-8" opacity=".55" />
          <path d="M7.5 18h6" />
        </svg>
      );
    case 'desktop':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="3.2" y="4.5" width="17.6" height="11.5" rx="2" />
          <path d="M9 19.5h6" />
          <path d="M12 16v3.5" />
        </svg>
      );
    case 'pin':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M9.5 3.5h5l-.8 6 2.8 2.2v1.8H7.5v-1.8L10.3 9.5z" />
          <path d="M12 13.7V20" />
        </svg>
      );
    case 'unpin':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M9.5 3.5h5l-.5 3.8" />
          <path d="M7.5 13.5v-1.8L10.3 9.5 9.8 6" />
          <path d="M7.5 13.5h9v-1.8l-2.8-2.2" />
          <path d="M12 13.7V20" />
          <path d="M4.5 4.5l15 15" />
        </svg>
      );
    case 'chevleft':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M14.5 7l-5 5 5 5" />
        </svg>
      );
    case 'chevright':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M9.5 7l5 5-5 5" />
        </svg>
      );
    case 'plus':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case 'close':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M7 7l10 10M17 7l-10 10" />
        </svg>
      );
    case 'sun':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <circle cx="12" cy="12" r="3.7" />
          <path d="M12 3.2v2M12 18.8v2M3.2 12h2M18.8 12h2M5.8 5.8l1.4 1.4M16.8 16.8l1.4 1.4M18.2 5.8l-1.4 1.4M7.2 16.8l-1.4 1.4" />
        </svg>
      );
    case 'bluetooth':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M8.2 7.2l9 5.2-9 5.2V6.4l9 5.2-9 5.2" />
        </svg>
      );
    case 'moon':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M20 14.4A8.4 8.4 0 0 1 9.6 4a7.2 7.2 0 1 0 10.4 10.4z" />
        </svg>
      );
    case 'plane':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M3.5 13.5l7.2 2.1 3.1-3.1-7.4-3.8 1.5-1.1 7.2 1.7 3.5-3.5a1.8 1.8 0 0 1 2.6 2.6l-3.5 3.5 1.7 7.2-1.1 1.5-3.8-7.4-3.1 3.1 2.1 7.2-1.4.8-3.7-6.3-5.9-2.3z" />
        </svg>
      );
    case 'leaf':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M19.5 4.5C12 4.2 6.4 7 5.5 12.4 4.9 16 7.4 18.5 11 18 16.4 17.1 19.2 11.5 19.5 4.5z" />
          <path d="M5.5 18.5c2.2-4 5.2-6.7 9.3-8.4" />
        </svg>
      );
    case 'cast':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="3.5" y="4.5" width="17" height="12" rx="2" />
          <path d="M8 20h8" />
          <path d="M10.5 16.5c-.2-1.2-1.1-2-2.3-2.2M10.5 16.5c-.3-2.4-2-4.1-4.4-4.4" opacity=".75" />
        </svg>
      );
    case 'gear':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M4 7h9M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="9" cy="17" r="2" />
        </svg>
      );
    case 'power':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M12 3v8" />
          <path d="M6.8 6.5a8 8 0 1 0 10.4 0" />
        </svg>
      );
    default:
      return null;
  }
}

function networkLabel(status) {
  if (!status?.online) return 'Нет сети';
  if (status.network === 'wifi') return 'Wi-Fi';
  if (status.network === 'ethernet') return 'Ethernet';
  return 'Сеть';
}

function batteryLabel(status) {
  if (!status || status.battery < 0) {
    return status?.charging ? 'Питание от сети' : 'Батарея не найдена';
  }
  return `${status.battery}%${status.charging ? ' · заряжается' : ''}`;
}

const APP_SPRING = {
  type: 'spring',
  stiffness: 480,
  damping: 34,
  mass: 0.7
};

/* Ширины поповеров — нужны, чтобы прижать их к краям полосы. */
const JUMP_W = 300;
const PREVIEW_W = 288;
const CAL_W = 344;

function TaskButton({ entry, active, onOpen, onContext, onHover, onLeave }) {
  const { item, running, pinned } = entry;
  const label = item.title || item.name || '';

  return (
    <motion.button
      layout="position"
      initial={{ opacity: 0, scale: 0.55, y: 8 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.55, y: 8, transition: { duration: 0.16, ease: 'easeIn' } }}
      transition={APP_SPRING}
      whileTap={{ scale: 0.93 }}
      className={`tb-app ${active ? 'active' : ''} ${running ? 'running' : 'pinned-only'} ${pinned ? 'pinned' : ''}`}
      type="button"
      title={item.count > 1 ? `${label} (+${item.count - 1})` : label}
      onClick={(event) => onOpen(entry, event)}
      onContextMenu={(event) => {
        event.preventDefault();
        onContext(entry, event);
      }}
      onMouseEnter={(event) => onHover?.(entry, event)}
      onMouseLeave={(event) => onLeave?.(entry, event)}
    >
      {item.icon ? (
        <motion.img
          src={item.icon}
          alt=""
          draggable="false"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
        />
      ) : (
        <span className="tb-app-letter">{(item.name || '?')[0].toUpperCase()}</span>
      )}
      {item.count > 1 && (
        <motion.i
          key={item.count}
          className="tb-app-count"
          initial={{ scale: 0.5, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 600, damping: 24 }}
        >
          {item.count}
        </motion.i>
      )}
      {running && <i className="tb-app-dot" />}
      {active && (
        <motion.i
          layoutId="tb-active-dot"
          className="tb-app-dot tb-app-dot-active"
          transition={{ type: 'spring', stiffness: 560, damping: 38, mass: 0.6 }}
        />
      )}
    </motion.button>
  );
}

export function Taskbar({
  user,
  windows,
  background,
  status,
  pinned,
  quick,
  menu,
  windowsOpen,
  windowsFilter,
  backgroundOpen,
  jump,
  jumpRecents,
  preview,
  previewShots,
  calendar,
  onQuickToggle,
  onQuickClose,
  onMenuToggle,
  onWindowsToggle,
  onWindowsClose,
  onBackgroundToggle,
  onBackgroundClose,
  onFocusWindow,
  onActivateApp,
  onLaunchApp,
  onOpenRecent,
  onPin,
  onUnpin,
  onStart,
  onOpenTaskView,
  onShowDesktop,
  onJump,
  onPreview,
  onCalendarToggle,
  onCalendarClose,
  onSettings,
  onRunAction,
  onRefresh
}) {
  const clock = useClock();
  const taskbarRef = useRef(null);

  /* Якоря поповеров: координаты кнопки относительно полосы. Джамп-лист,
   * превью и календарь растут из своего значка, как в панели Windows. */
  const jumpAnchor = useRef(null);
  const previewAnchor = useRef(null);
  const calendarAnchor = useRef(null);
  const previewCloseTimer = useRef(null);

  const anchorOf = (element) => {
    const bar = taskbarRef.current?.getBoundingClientRect();
    const rect = element?.getBoundingClientRect();
    if (!bar || !rect) return { left: 0, width: 0 };
    return { left: rect.left - bar.left, width: rect.width };
  };

  /* Центр поповера прижимаем к краям полосы, чтобы он не вылезал за окно. */
  const clampCenter = (anchor, width) => {
    const total = taskbarRef.current?.clientWidth || 640;
    const center = (anchor?.left || 0) + (anchor?.width || 0) / 2;
    const half = width / 2;
    const min = half + 8;
    const max = total - half - 8;
    if (max < min) return total / 2;
    return Math.max(min, Math.min(max, center));
  };

  /* Превью закрывается не мгновенно: даём курсору доехать до самой
   * карточки миниатюры, как это делает Windows (Aero peek). */
  const cancelClosePreview = () => {
    if (!previewCloseTimer.current) return;
    clearTimeout(previewCloseTimer.current);
    previewCloseTimer.current = null;
  };

  const scheduleClosePreview = () => {
    cancelClosePreview();
    previewCloseTimer.current = setTimeout(() => {
      previewCloseTimer.current = null;
      onPreview?.(null);
    }, 260);
  };

  const [volume, setVolume] = useState(status.volume >= 0 ? status.volume : 50);
  const [muted, setMuted] = useState(!!status.muted);
  const [brightness, setBrightness] = useState(status.brightness >= 0 ? status.brightness : 50);
  const [closing, setClosing] = useState(() => new Set());
  const [confirmAll, setConfirmAll] = useState(false);

  const volumeHold = useRef(false);
  const brightnessHold = useRef(false);
  const volumeTimer = useRef(null);
  const brightnessTimer = useRef(null);

  /* Пока пользователь тянет ползунок, внешние опросы его не перебивают. */
  useEffect(() => {
    if (!volumeHold.current && status.volume >= 0) setVolume(status.volume);
  }, [status.volume]);

  useEffect(() => {
    if (!brightnessHold.current && status.brightness >= 0) setBrightness(status.brightness);
  }, [status.brightness]);

  useEffect(() => {
    setMuted(!!status.muted);
  }, [status.muted]);

  // Массовое закрытие требует второго подтверждения.
  useEffect(() => {
    setConfirmAll(false);
  }, [windowsOpen, windowsFilter]);

  useEffect(() => {
    if (!quick && !windowsOpen && !backgroundOpen && !jump && !preview && !calendar) return undefined;

    // Escape закрывает поповер раньше, чем остров.
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (quick) onQuickClose();
      else if (windowsOpen) onWindowsClose();
      else if (calendar) onCalendarClose?.();
      else if (jump) onJump?.(null);
      else if (preview) onPreview?.(null);
      else onBackgroundClose();
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [quick, windowsOpen, backgroundOpen, jump, preview, calendar, onQuickClose, onWindowsClose, onBackgroundClose, onCalendarClose, onJump, onPreview]);

  useEffect(() => () => {
    if (volumeTimer.current) clearTimeout(volumeTimer.current);
    if (brightnessTimer.current) clearTimeout(brightnessTimer.current);
    if (previewCloseTimer.current) clearTimeout(previewCloseTimer.current);
  }, []);

  const changeVolume = (value) => {
    setVolume(value);
    if (volumeTimer.current) clearTimeout(volumeTimer.current);
    volumeTimer.current = setTimeout(() => taskbarAPI.setVolume(value), 90);
  };

  const changeBrightness = (value) => {
    setBrightness(value);
    if (brightnessTimer.current) clearTimeout(brightnessTimer.current);
    brightnessTimer.current = setTimeout(() => taskbarAPI.setBrightness(value), 90);
  };

  const commitVolume = () => {
    volumeHold.current = false;
    if (volumeTimer.current) clearTimeout(volumeTimer.current);
    taskbarAPI.setVolume(volume);
    setTimeout(onRefresh, 450);
  };

  const commitBrightness = () => {
    brightnessHold.current = false;
    if (brightnessTimer.current) clearTimeout(brightnessTimer.current);
    taskbarAPI.setBrightness(brightness);
    setTimeout(onRefresh, 450);
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    taskbarAPI.setMuted(next);
    setTimeout(onRefresh, 450);
  };

  const networkGlyph = status.online
    ? (status.network === 'wifi' ? 'wifi' : status.network === 'ethernet' ? 'ethernet' : 'none')
    : 'none';

  const openWindow = (item) => {
    onQuickClose();
    onWindowsClose();
    onFocusWindow(item);
  };

  const activateBackground = async (item) => {
    onBackgroundClose();
    if (!item) return;

    /* Если у приложения уже есть окно, показываем его. Повторный клик по
     * значку трея у некоторых программ (Discord) сворачивает окно — из-за
     * этого могло казаться, что приложение закрылось. */
    const exe = String(item.exe || '').toLowerCase();
    const name = String(item.name || '').toLowerCase();
    const match = windows.find((group) => {
      if (exe && String(group.exe || '').toLowerCase() === exe) return true;
      return name && String(group.name || '').toLowerCase() === name;
    });

    if (match) {
      onFocusWindow(match);
      return;
    }

    const ok = await taskbarAPI.trayClick({
      hwnd: item.hwnd,
      uid: item.uid,
      callback: item.callback
    }).catch(() => false);

    if (ok) return;
  };

  /* Правый клик по скрытому значку — собственное меню приложения,
   * как в системном трее Windows: «Заглушить», «Настройки», «Выйти». */
  const showBackgroundMenu = async (item) => {
    onBackgroundClose();
    if (!item) return;

    await taskbarAPI.trayRight({
      hwnd: item.hwnd,
      uid: item.uid,
      callback: item.callback
    }).catch(() => false);
  };

  const battery = status.battery;
  const activeHwnd = status.foreground;

  /* ------------------- кнопки: закреплённые + окна ------------------- */

  const pinnedList = Array.isArray(pinned) ? pinned : [];
  const runningById = new Map(windows.map((item) => [item.id, item]));
  const pinnedMatches = new Set(pinnedList.map((item) => item.match));

  const entries = [
    ...pinnedList.map((pin) => {
      const group = runningById.get(pin.match) || null;
      return {
        key: 'pin:' + pin.id,
        pinned: pin,
        group,
        running: !!group,
        item: group
          ? { ...group, name: group.title || pin.name }
          : { name: pin.name, icon: pin.icon, count: 0, title: pin.name }
      };
    }),
    ...windows
      .filter((item) => !pinnedMatches.has(item.id))
      .map((group) => ({ key: 'run:' + group.id, pinned: null, group, running: true, item: group }))
  ];

  const openEntry = (entry) => {
    cancelClosePreview();
    onQuickClose();
    onWindowsClose();
    onJump?.(null);
    onPreview?.(null);
    if (entry.group) onActivateApp(entry.group);
    else if (entry.pinned) onLaunchApp({ ...entry.pinned, reuse: true });
  };

  /* Правый клик — джамп-лист: закрепить/открыть/закрыть и недавние файлы. */
  const contextEntry = (entry, event) => {
    cancelClosePreview();
    onPreview?.(null);
    const group = entry.group;
    const list = group
      ? (group.windows && group.windows.length
          ? group.windows
          : [{ hwnd: group.hwnd, pid: group.pid, title: group.title }])
      : [];
    jumpAnchor.current = anchorOf(event.currentTarget);
    onJump?.({
      key: entry.key,
      pinned: entry.pinned,
      group,
      name: group ? (group.title || group.name) : entry.pinned?.name,
      exe: (group?.exe || entry.pinned?.exe || ''),
      windows: list
    });
  };

  /* Наведение — превью окон приложения (Aero peek). */
  const hoverEntry = (entry, event) => {
    cancelClosePreview();
    if (!entry.group) {
      onPreview?.(null);
      return;
    }
    const list = entry.group.windows && entry.group.windows.length
      ? entry.group.windows
      : [{ hwnd: entry.group.hwnd, pid: entry.group.pid, title: entry.group.title }];
    previewAnchor.current = anchorOf(event.currentTarget);
    onPreview?.({
      key: entry.key,
      name: entry.group.name,
      count: entry.group.count,
      icon: entry.group.icon,
      exe: entry.group.exe,
      hwnds: list.map((w) => w.hwnd),
      windows: list
    });
  };

  /* --------------------------- окно-панель --------------------------- */

  /* --------------------------- окно-панель --------------------------- */

  const panelGroups = windowsOpen
    ? (windowsFilter ? windows.filter((item) => item.id === windowsFilter) : windows)
    : [];

  const panelEntries = panelGroups.flatMap((group) => {
    const list = group.windows && group.windows.length
      ? group.windows
      : [{ hwnd: group.hwnd, pid: group.pid, title: group.title }];
    return list
      .filter((entry) => !closing.has(entry.hwnd))
      .map((entry) => ({ ...entry, group }));
  });

  const totalWindows = windows.reduce(
    (sum, item) => sum + (item.count || (item.windows ? item.windows.length : 1)),
    0
  );

  const panelTitle = windowsFilter
    ? (() => {
        const name = windows.find((item) => item.id === windowsFilter)?.name || 'Окна приложения';
        return name.charAt(0).toUpperCase() + name.slice(1);
      })()
    : 'Открытые окна';

  const markClosing = (hwnds, on) => {
    setClosing((prev) => {
      const next = new Set(prev);
      for (const hwnd of hwnds) {
        if (on) next.add(hwnd);
        else next.delete(hwnd);
      }
      return next;
    });
  };

  const closeWindows = async (hwnds) => {
    if (!hwnds.length) return;
    markClosing(hwnds, true);

    try {
      await taskbarAPI.close(hwnds.length === 1 ? hwnds[0] : hwnds);
    } catch {}

    // WM_CLOSE асинхронный: приложению нужно время, чтобы закрыть окно.
    setTimeout(onRefresh, 380);
    setTimeout(() => markClosing(hwnds, false), 1700);
  };

  const closeOne = (entry) => closeWindows([entry.hwnd]);
  const closeAll = () => closeWindows(panelEntries.map((entry) => entry.hwnd));

  const requestCloseAll = () => {
    if (!confirmAll) {
      setConfirmAll(true);
      return;
    }
    setConfirmAll(false);
    closeAll();
  };

  /* --------------------------- джамп-лист ---------------------------- */

  const jumpWindows = jump?.windows || [];

  const jumpTogglePin = (event) => {
    event?.stopPropagation?.();
    if (jump?.pinned?.id) {
      onUnpin?.(jump.pinned.id);
      return;
    }
    if (jump?.group) {
      onPin?.({
        id: jump.group.id,
        match: jump.group.id,
        name: jump.name || jump.group.name,
        exe: jump.group.exe || ''
      });
    }
  };

  const jumpLaunchNew = (event) => {
    event?.stopPropagation?.();
    if (jump?.pinned) onLaunchApp?.(jump.pinned);
    else if (jump?.group) onLaunchApp?.({ id: jump.group.id, exe: jump.group.exe, name: jump.name || jump.group.name });
    onJump?.(null);
  };

  const jumpCloseAll = (event) => {
    event?.stopPropagation?.();
    const hwnds = jumpWindows.map((win) => win.hwnd).filter((hwnd) => Number.isFinite(hwnd));
    if (hwnds.length) closeWindows(hwnds);
    onJump?.(null);
  };

  const jumpOpenWindow = (win) => {
    onJump?.(null);
    openWindow(win);
  };

  const jumpCloseWindow = (win, event) => {
    event?.stopPropagation?.();
    onJump?.(null);
    closeWindows([win.hwnd]);
  };

  const jumpOpenRecent = (file) => {
    onJump?.(null);
    onOpenRecent?.(file);
  };

  return (
    <div className="taskbar" ref={taskbarRef}>
      <div className="tb-left">
        <button className="tb-start" type="button" title="Пуск" aria-label="Пуск" onClick={onStart}>
          <TrayGlyph name="start" />
        </button>
        <button
          className="tb-account"
          type="button"
          title="Учётная запись"
          onClick={() => onMenuToggle(menu === 'account' ? null : 'account')}
        >
          <span className="ava">{(String(user?.name || '?').trim()[0] || '?').toUpperCase()}</span>
        </button>
      </div>

      <LayoutGroup id="tb-apps">
        <div className="tb-apps" aria-label="Панель задач">
          <AnimatePresence initial={false} mode="popLayout">
            {entries.length === 0 ? (
              <motion.span
                key="tb-empty"
                className="tb-empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, transition: { duration: 0.15 } }}
              >
                Закрепите приложения правым кликом
              </motion.span>
            ) : (
              entries.map((entry) => (
                <TaskButton
                  key={entry.key}
                  entry={entry}
                  active={entry.group
                    ? (entry.group.hwnds ? entry.group.hwnds.includes(activeHwnd) : entry.group.hwnd === activeHwnd)
                    : false}
                  onOpen={openEntry}
                  onContext={contextEntry}
                  onHover={hoverEntry}
                  onLeave={scheduleClosePreview}
                />
              ))
            )}
          </AnimatePresence>
        </div>
      </LayoutGroup>

      <div className="tb-tray">
        <button
          className="tb-tray-btn"
          type="button"
          title="Представление задач"
          onClick={onOpenTaskView}
        >
          <TrayGlyph name="tv" />
        </button>

        <button
          className={`tb-tray-btn tb-windows-btn ${windowsOpen ? 'on' : ''}`}
          type="button"
          title={totalWindows ? `Открытые окна: ${totalWindows}` : 'Открытые окна'}
          onClick={() => onWindowsToggle(null)}
        >
          <TrayGlyph name="windows" />
          {totalWindows > 0 && <i className="tb-tray-badge">{totalWindows > 99 ? '99+' : totalWindows}</i>}
        </button>

        <button
          className={`tb-tray-btn ${backgroundOpen ? 'on' : ''}`}
          type="button"
          title={background.length ? `Скрытые значки: ${background.length}` : 'Скрытые значки'}
          onClick={onBackgroundToggle}
        >
          <TrayGlyph name="chevron" />
          {background.length > 0 && <i className="tb-tray-badge">{background.length > 99 ? '99+' : background.length}</i>}
        </button>

        <button
          className={`tb-tray-btn ${quick ? 'on' : ''}`}
          type="button"
          title={networkLabel(status)}
          onClick={onQuickToggle}
        >
          <TrayGlyph name={networkGlyph} />
        </button>

        <button
          className={`tb-tray-btn ${quick ? 'on' : ''}`}
          type="button"
          title={muted ? 'Звук выключен' : `Громкость ${volume}%`}
          onClick={onQuickToggle}
        >
          <TrayGlyph name={muted ? 'muted' : 'volume'} />
        </button>

        {battery >= 0 && (
          <button
            className={`tb-tray-btn ${quick ? 'on' : ''}`}
            type="button"
            title={batteryLabel(status)}
            onClick={onQuickToggle}
          >
            <TrayGlyph name={status.charging ? 'charge' : 'battery'} level={battery} />
          </button>
        )}

        <button
          className={`tb-clock ${calendar ? 'on' : ''}`}
          type="button"
          title="Дата и время"
          onClick={(event) => {
            calendarAnchor.current = anchorOf(event.currentTarget);
            onCalendarToggle();
          }}
        >
          <b>{clock.time}</b>
          <span>{clock.date}</span>
        </button>

        <button
          className="tb-showdesktop"
          type="button"
          title="Свернуть все окна"
          aria-label="Показать рабочий стол"
          onClick={onShowDesktop}
        />
      </div>

      <AnimatePresence>
      {quick && (
        <motion.div
          key="tb-quick"
          className="tb-quick"
          role="dialog"
          aria-label="Быстрые настройки"
          {...POP}
        >
          <div className="tb-quick-head">
            <span>Быстрые настройки</span>
            <span className={`tb-net ${status.online ? 'online' : ''}`}>
              <TrayGlyph name={networkGlyph} />
              {networkLabel(status)}
            </span>
          </div>

          <div className="tb-toggles">
            {TOGGLES.map((toggle) => {
              const active = toggle.id === 'wifi' && status.network === 'wifi' && status.online;
              return (
                <button
                  className={`tb-toggle ${active ? 'on' : ''}`}
                  key={toggle.id}
                  type="button"
                  onClick={() => onRunAction(toggle.action)}
                >
                  <span className="tb-toggle-ico">
                    <TrayGlyph name={toggle.glyph} />
                  </span>
                  <span>{toggle.label}</span>
                </button>
              );
            })}
          </div>

          <div className="tb-sliders">
            <div className="tb-slider">
              <div className="tb-slider-head">
                <button type="button" className="tb-slider-icon" title={muted ? 'Включить звук' : 'Выключить звук'} onClick={toggleMute}>
                  <TrayGlyph name={muted ? 'muted' : 'volume'} />
                </button>
                <span>Громкость</span>
                <b>{muted ? 'Выкл.' : `${volume}%`}</b>
              </div>
              <input
                className="tb-range"
                type="range"
                min="0"
                max="100"
                value={volume}
                aria-label="Громкость"
                style={{ '--tb-fill': `${volume}%` }}
                onPointerDown={() => { volumeHold.current = true; }}
                onPointerUp={commitVolume}
                onPointerCancel={commitVolume}
                onChange={(event) => changeVolume(Number(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key.startsWith('Arrow')) volumeHold.current = true;
                }}
                onKeyUp={commitVolume}
              />
            </div>

            {status.brightness >= 0 && (
              <div className="tb-slider">
                <div className="tb-slider-head">
                  <span className="tb-slider-icon"><TrayGlyph name="sun" /></span>
                  <span>Яркость</span>
                  <b>{brightness}%</b>
                </div>
                <input
                  className="tb-range"
                  type="range"
                  min="0"
                  max="100"
                  value={brightness}
                  aria-label="Яркость"
                  style={{ '--tb-fill': `${brightness}%` }}
                  onPointerDown={() => { brightnessHold.current = true; }}
                  onPointerUp={commitBrightness}
                  onPointerCancel={commitBrightness}
                  onChange={(event) => changeBrightness(Number(event.target.value))}
                  onKeyDown={(event) => {
                    if (event.key.startsWith('Arrow')) brightnessHold.current = true;
                  }}
                  onKeyUp={commitBrightness}
                />
              </div>
            )}
          </div>

          <div className="tb-quick-foot">
            <span className="tb-quick-status">
              <TrayGlyph name={battery >= 0 ? (status.charging ? 'charge' : 'battery') : 'power'} level={battery} />
              {batteryLabel(status)}
            </span>
            <button className="tb-foot-btn" type="button" title="Настройки капельки" onClick={onSettings}>
              <TrayGlyph name="gear" />
            </button>
            <button
              className="tb-foot-btn"
              type="button"
              title="Питание"
              onClick={() => onMenuToggle(menu === 'power' ? null : 'power')}
            >
              <TrayGlyph name="power" />
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
      {backgroundOpen && (
        <motion.div
          key="tb-background"
          className="tb-bg-panel"
          role="dialog"
          aria-label="Фоновые задачи"
          {...POP}
        >
          <div className="tb-wpanel-head">
            <span className="tb-wpanel-title">Фоновые задачи</span>
            <span className="tb-wpanel-count">{background.length}</span>
            <button className="tb-wpanel-x" type="button" title="Закрыть" onClick={onBackgroundClose}>
              <TrayGlyph name="close" />
            </button>
          </div>

          {background.length === 0 ? (
            <div className="tb-wempty">
              <TrayGlyph name="chevron" />
              <span>Нет скрытых значков</span>
            </div>
          ) : (
            <div className="tb-bg-grid">
              <AnimatePresence mode="popLayout">
              {background.map((item, index) => (
                <motion.button
                  layout="position"
                  key={item.id}
                  className="tb-bg-app"
                  type="button"
                  title={item.exe ? `${item.title}\n${item.exe}` : item.title}
                  initial={{ opacity: 0, scale: 0.82 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.82, transition: { duration: 0.14, ease: 'easeIn' } }}
                  transition={{
                    type: 'spring',
                    stiffness: 480,
                    damping: 32,
                    mass: 0.7,
                    delay: Math.min(index * 0.012, 0.1)
                  }}
                  onClick={() => activateBackground(item)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    showBackgroundMenu(item);
                  }}
                >
                  <span className="tb-bg-ico">
                    {item.icon ? (
                      <img src={item.icon} alt="" draggable="false" />
                    ) : (
                      <span className="tb-wrow-letter">{(item.name || '?')[0].toUpperCase()}</span>
                    )}
                  </span>
                  <span className="tb-bg-name">{item.title}</span>
                </motion.button>
              ))}
              </AnimatePresence>
            </div>
          )}

          <div className="tb-bg-foot">
            <span>Скрытые значки трея</span>
            <span>ЛКМ — открыть · ПКМ — меню</span>
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      <AnimatePresence>
      {windowsOpen && (
        <motion.div
          key="tb-windows"
          className="tb-wpanel"
          role="dialog"
          aria-label={panelTitle}
          {...POP}
        >
          <div className="tb-wpanel-head">
            <span className="tb-wpanel-title">{panelTitle}</span>
            <span className="tb-wpanel-count">{panelEntries.length}</span>
            <button className="tb-wpanel-x" type="button" title="Закрыть панель" onClick={onWindowsClose}>
              <TrayGlyph name="close" />
            </button>
          </div>

          {panelEntries.length === 0 ? (
            <div className="tb-wempty">
              <TrayGlyph name="windows" />
              <span>{windowsFilter ? 'У приложения нет открытых окон' : 'Нет открытых окон'}</span>
            </div>
          ) : (
            <>
              <LayoutGroup id="tb-wlist">
                <div className="tb-wlist">
                  <AnimatePresence initial={false} mode="popLayout">
                    {panelEntries.map((entry) => (
                      <motion.div
                        layout="position"
                        key={entry.hwnd}
                        className="tb-wrow"
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15, ease: 'easeIn' } }}
                        transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                      >
                        <button
                          className="tb-wrow-main"
                          type="button"
                          title={entry.title || entry.group.name}
                          onClick={() => openWindow(entry)}
                        >
                          <span className="tb-wrow-ico">
                            {entry.group.icon ? (
                              <img src={entry.group.icon} alt="" draggable="false" />
                            ) : (
                              <span className="tb-wrow-letter">{(entry.group.name || '?')[0].toUpperCase()}</span>
                            )}
                          </span>
                          <span className="tb-wrow-txt">
                            <b>{entry.title || entry.group.name}</b>
                            <i>{entry.group.name}</i>
                          </span>
                        </button>
                        <button
                          className="tb-wrow-x"
                          type="button"
                          title="Закрыть окно"
                          onClick={() => closeOne(entry)}
                        >
                          <TrayGlyph name="close" />
                        </button>
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </div>
              </LayoutGroup>

              <div className="tb-wpanel-foot">
                <span>Всего окон: {panelEntries.length}</span>
                <button className={`tb-close-all ${confirmAll ? 'confirm' : ''}`} type="button" onClick={requestCloseAll}>
                  <TrayGlyph name="close" />
                  {confirmAll
                    ? 'Точно закрыть все?'
                    : windowsFilter ? 'Закрыть все окна приложения' : 'Закрыть все окна'}
                </button>
              </div>
            </>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      {/* Джамп-лист: правый клик по значку приложения. */}
      <AnimatePresence>
      {jump && (
        <motion.div
          key="tb-jump"
          className="tb-jump"
          role="menu"
          aria-label={`Меню ${jump.name || 'приложения'}`}
          style={{ left: clampCenter(jumpAnchor.current, JUMP_W) }}
          {...POP}
        >
          <div className="tb-jump-head">
            <span className="tb-jump-ico">
              {(jump.group?.icon || jump.pinned?.icon)
                ? <img src={jump.group?.icon || jump.pinned?.icon} alt="" draggable="false" />
                : <span className="tb-wrow-letter">{(jump.name || '?')[0].toUpperCase()}</span>}
            </span>
            <b>{jump.name}</b>
          </div>

          <div className="tb-jump-actions">
            <button className="tb-jump-item" type="button" onClick={jumpTogglePin}>
              <TrayGlyph name={jump.pinned ? 'unpin' : 'pin'} />
              <span>{jump.pinned ? 'Открепить от панели задач' : 'Закрепить на панели задач'}</span>
            </button>

            {(jump.pinned || jump.group) && (
              <button className="tb-jump-item" type="button" onClick={jumpLaunchNew}>
                <TrayGlyph name="plus" />
                <span>Открыть новое окно</span>
              </button>
            )}
          </div>

          {jumpWindows.length > 0 && (
            <div className="tb-jump-section">
              <div className="tb-jump-sub">Окна</div>
              <div className="tb-jump-list">
                <AnimatePresence initial={false} mode="popLayout">
                  {jumpWindows.map((win) => (
                    <motion.div
                      layout="position"
                      key={win.hwnd}
                      className="tb-jump-row"
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.13 } }}
                      transition={{ type: 'spring', stiffness: 520, damping: 38, mass: 0.7 }}
                    >
                      <button className="tb-jump-row-main" type="button" title={win.title} onClick={() => jumpOpenWindow(win)}>
                        <TrayGlyph name="windows" />
                        <span>{win.title}</span>
                      </button>
                      <button className="tb-jump-row-x" type="button" title="Закрыть окно" onClick={(event) => jumpCloseWindow(win, event)}>
                        <TrayGlyph name="close" />
                      </button>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>

              <button className="tb-jump-item danger" type="button" onClick={jumpCloseAll}>
                <TrayGlyph name="close" />
                <span>Закрыть все окна</span>
              </button>
            </div>
          )}

          {jumpRecents.length > 0 && (
            <div className="tb-jump-section">
              <div className="tb-jump-sub">Недавние файлы</div>
              <div className="tb-jump-list">
                {jumpRecents.map((file) => (
                  <button
                    key={file.file}
                    className="tb-jump-row-main rec"
                    type="button"
                    title={file.target || file.file}
                    onClick={() => jumpOpenRecent(file.file)}
                  >
                    <span className="tb-jump-file">{(file.name || '?')[0].toUpperCase()}</span>
                    <span>{file.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      )}
      </AnimatePresence>

      {/* Превью окон при наведении (Aero peek). */}
      <AnimatePresence>
      {preview && (
        <motion.div
          key="tb-preview"
          className="tb-preview"
          role="dialog"
          aria-label={`Окна ${preview.name || ''}`}
          style={{ left: clampCenter(previewAnchor.current, PREVIEW_W) }}
          onMouseEnter={cancelClosePreview}
          onMouseLeave={scheduleClosePreview}
          {...POP}
        >
          <div className="tb-preview-head">
            <span className="tb-preview-ico">
              {preview.icon
                ? <img src={preview.icon} alt="" draggable="false" />
                : <span className="tb-wrow-letter">{(preview.name || '?')[0].toUpperCase()}</span>}
            </span>
            <b>{preview.name}</b>
            {preview.count > 1 && <span className="tb-preview-count">{preview.count}</span>}
          </div>

          <div className="tb-preview-list">
            {(preview.windows || []).map((win) => (
              <button
                key={win.hwnd}
                className="tb-preview-win"
                type="button"
                title={win.title || preview.name}
                onClick={() => {
                  cancelClosePreview();
                  onPreview?.(null);
                  openWindow(win);
                }}
              >
                <span className="tb-preview-shot">
                  {previewShots?.[win.hwnd]
                    ? <img src={previewShots[win.hwnd]} alt="" draggable="false" />
                    : <span className="tb-preview-shot-empty"><TrayGlyph name="windows" /></span>}
                </span>
                <span className="tb-preview-cap">
                  <b>{win.title || preview.name}</b>
                  <i>{preview.name}</i>
                </span>
                <span
                  className="tb-preview-x"
                  role="button"
                  title="Закрыть окно"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeWindows([win.hwnd]);
                  }}
                >
                  <TrayGlyph name="close" />
                </span>
              </button>
            ))}
          </div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* Календарь и уведомления по клику на часы. */}
      <AnimatePresence>
      {calendar && (
        <CalendarPopover
          key="tb-calendar"
          clock={clock}
          left={clampCenter(calendarAnchor.current, CAL_W)}
        />
      )}
      </AnimatePresence>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Календарь и уведомления                                            */
/* ------------------------------------------------------------------ */

const MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function CalendarPopover({ clock, left }) {
  const today = new Date();
  const [offset, setOffset] = useState(0);

  const base = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const year = base.getFullYear();
  const month = base.getMonth();

  const leading = (base.getDay() + 6) % 7;          // Пн — первый день недели
  const days = new Date(year, month + 1, 0).getDate();

  const cells = [];
  for (let i = 0; i < leading; i += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) cells.push(day);

  return (
    <motion.div
      className="tb-calendar"
      role="dialog"
      aria-label="Календарь и уведомления"
      style={{ left }}
      {...POP}
    >
      <div className="tb-cal-head">
        <span className="tb-cal-now">
          <b>{clock.time}</b>
          <i>{clock.date}</i>
        </span>
        <div className="tb-cal-nav">
          <button type="button" title="Предыдущий месяц" onClick={() => setOffset((value) => value - 1)}>
            <TrayGlyph name="chevleft" />
          </button>
          <button type="button" title="Следующий месяц" onClick={() => setOffset((value) => value + 1)}>
            <TrayGlyph name="chevright" />
          </button>
        </div>
      </div>

      <div className="tb-cal-month">{MONTHS[month]} {year}</div>

      <div className="tb-cal-grid">
        {WEEKDAYS.map((day) => (
          <span key={day} className="tb-cal-wd">{day}</span>
        ))}
        {cells.map((day, index) => {
          const isToday = offset === 0 && day === today.getDate();
          return (
            <span
              key={index}
              className={`tb-cal-day${day === null ? ' empty' : ''}${isToday ? ' today' : ''}`}
            >
              {day || ''}
            </span>
          );
        })}
      </div>

      <div className="tb-cal-foot">
        <span>Нет новых уведомлений</span>
        <button type="button" onClick={() => setOffset(0)}>Сегодня</button>
      </div>
    </motion.div>
  );
}

