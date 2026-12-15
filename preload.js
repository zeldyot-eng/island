const { contextBridge, ipcRenderer, webUtils } = require('electron');

/*
 * Безопасный мост main ⇄ renderer.
 * Наружу не выставляем ipcRenderer целиком: только конкретные методы.
 */

/*
 * События видимости могут прийти раньше, чем React подпишется:
 * ready-to-show срабатывает почти сразу после загрузки. Буферизуем их.
 */
const visibilityListeners = new Set();
const earlyVisibility = [];

ipcRenderer.on('island:visibility', (_event, phase) => {
  if (typeof phase !== 'string') return;

  if (visibilityListeners.size === 0) {
    earlyVisibility.push(phase);
    return;
  }

  for (const listener of visibilityListeners) listener(phase);
});

/*
 * То же для нижней панели: show/hide может прийти до подписки React.
 */
const dockVisibilityListeners = new Set();
const earlyDockVisibility = [];

ipcRenderer.on('dock:visibility', (_event, phase) => {
  if (typeof phase !== 'string') return;

  if (dockVisibilityListeners.size === 0) {
    earlyDockVisibility.push(phase);
    return;
  }

  for (const listener of dockVisibilityListeners) listener(phase);
});

/*
 * Кнопка Пуск нижней панели просит раскрыть лаунчер острова. Событие
 * может прийти до подписки React (остров стартует вместе с панелью) —
 * буферуем, как и видимость.
 */
const openLauncherListeners = new Set();
let earlyOpenLauncher = false;

ipcRenderer.on('island:open-launcher', () => {
  if (openLauncherListeners.size === 0) {
    earlyOpenLauncher = true;
    return;
  }

  for (const listener of openLauncherListeners) listener();
});

contextBridge.exposeInMainWorld('islandAPI', {
  getData: () => ipcRenderer.invoke('data:get'),
  getUser: () => ipcRenderer.invoke('user:get'),
  launchApp: (id) => ipcRenderer.invoke('app:launch', id),
  openRecent: (file) => ipcRenderer.invoke('recent:open', file),
  runShortcut: (which) => ipcRenderer.invoke('shortcut:run', which),
  zapretStatus: () => ipcRenderer.invoke('zapret:status'),
  zapretToggle: () => ipcRenderer.invoke('zapret:toggle'),
  zapretPick: (mode) => ipcRenderer.invoke('zapret:pick', mode),
  zapretSet: (target) => ipcRenderer.invoke('zapret:set', target),
  zapretReset: () => ipcRenderer.invoke('zapret:reset'),
  zapretReveal: () => ipcRenderer.invoke('zapret:reveal'),

  /* Путь перетащенного файла: в Electron 32+ File.path убран,
   * используем webUtils.getPathForFile. */
  filePath: (file) => {
    try { return webUtils.getPathForFile(file); } catch { return ''; }
  },
  systemAction: (action) => ipcRenderer.send('system:action', action),
  quit: () => ipcRenderer.send('app:quit'),

  // Версия установленного приложения (для карточки обновлений).
  version: () => ipcRenderer.invoke('upd:version'),

  openLauncher: () => ipcRenderer.send('island:open-launcher'),

  setHitbox: (rect) => ipcRenderer.send('island:hitbox', rect),

  // hide / show: двухступенчатое закрытие и плавное открытие.
  onVisibility: (callback) => {
    visibilityListeners.add(callback);

    // Догоняем события, пришедшие до подписки.
    if (earlyVisibility.length) {
      const pending = earlyVisibility.splice(0);
      for (const phase of pending) callback(phase);
    }

    return () => visibilityListeners.delete(callback);
  },
  visibilityDone: () => ipcRenderer.send('island:visibility-done'),
  visibilityReady: () => ipcRenderer.send('island:visibility-ready'),

  // Не сворачивать остров указанное время: фокус уходит в запущенное
  // приложение или в поднятое чужое окно.
  suppressBlur: (ms) => ipcRenderer.send('island:blur-guard', ms),

  onBlur: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('island:blur', handler);
    return () => ipcRenderer.removeListener('island:blur', handler);
  },

  // Остров открыт как панель поверх игры: потеря фокуса не должна его
  // сворачивать/прятать. true/false.
  onPanelMode: (callback) => {
    const handler = (_event, on) => callback(on);
    ipcRenderer.on('island:panel-mode', handler);
    return () => ipcRenderer.removeListener('island:panel-mode', handler);
  },

  // Закрыть игровую панель по Esc (main спрячет остров и вернёт фокус игре).
  closePanel: () => ipcRenderer.send('island:panel-close'),

  // Режим «отошёл»: системный простой включился/выключился.
  onIdle: (callback) => {
    const handler = (_event, on) => callback(on);
    ipcRenderer.on('island:idle', handler);
    return () => ipcRenderer.removeListener('island:idle', handler);
  },

  // Кнопка Пуск нижней панели: раскрыть лаунчер острова.
  onOpenLauncher: (callback) => {
    openLauncherListeners.add(callback);

    if (earlyOpenLauncher) {
      earlyOpenLauncher = false;
      callback();
    }

    return () => openLauncherListeners.delete(callback);
  },

  // Панель поверх игры открыта хоткеем: main просит сразу раскрыть плеер
  // с кнопками управления музыкой.
  onPanelOpen: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('island:panel-open', handler);
    return () => ipcRenderer.removeListener('island:panel-open', handler);
  }
});

contextBridge.exposeInMainWorld('mediaAPI', {
  // Снимок текущего состояния + уже загруженная обложка.
  getState: () => ipcRenderer.invoke('media:get'),

  // play | pause | toggle | next | prev | seek (ms)
  control: (action, value) => ipcRenderer.send('media:control', action, value),

  // Открыть текущий трек на площадке-источнике (для ручного лайка).
  openTrack: () => ipcRenderer.invoke('media:open-track'),

  // Поставить/снять лайк в Яндекс Музыке, не открывая приложение.
  toggleLike: () => ipcRenderer.invoke('media:like'),

  onState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('media:state', handler);
    return () => ipcRenderer.removeListener('media:state', handler);
  },

  onArtwork: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('media:artwork', handler);
    return () => ipcRenderer.removeListener('media:artwork', handler);
  }
});

contextBridge.exposeInMainWorld('activityAPI', {
  // Снимок всех текущих активностей.
  getState: () => ipcRenderer.invoke('activity:get'),

  // Действие по карточке: control(id, action, value)
  control: (id, action, value) => ipcRenderer.send('activity:control', id, action, value),

  // Dev-демо: следующая карточка из набора.
  demo: () => ipcRenderer.send('activity:demo'),

  onState: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('activity:state', handler);
    return () => ipcRenderer.removeListener('activity:state', handler);
  }
});

contextBridge.exposeInMainWorld('updateAPI', {
  // Текущий статус обновления: idle/checking/available/downloading/downloaded/current/error.
  getState: () => ipcRenderer.invoke('update:get'),

  // Проверить вручную (true = показать ошибки пользователю).
  check: () => ipcRenderer.invoke('update:check'),

  // Установить уже скачанное обновление и перезапуститься.
  install: () => ipcRenderer.invoke('update:install'),

  onState: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('update:state', handler);
    return () => ipcRenderer.removeListener('update:state', handler);
  }
});

contextBridge.exposeInMainWorld('taskbarAPI', {
  // Окна запущенных приложений + состояние системы (громкость, сеть, питание).
  get: () => ipcRenderer.invoke('taskbar:get'),

  // Поднять окно приложения на передний план.
  focus: (hwnd) => ipcRenderer.invoke('taskbar:focus', hwnd),

  // Кнопка панели задач: свернуть активное приложение или поднять его.
  activate: (payload) => ipcRenderer.invoke('taskbar:activate', payload),

  // Закрыть окно (или несколько) через WM_CLOSE.
  close: (hwnd) => ipcRenderer.invoke('taskbar:close', hwnd),

  // Открыть скрытый значок трея тем же кликом, что и системный трей.
  trayClick: (payload) => ipcRenderer.invoke('taskbar:trayclick', payload),

  // Правый клик по значку: приложение показывает собственное меню.
  trayRight: (payload) => ipcRenderer.invoke('taskbar:trayright', payload),

  setVolume: (value) => ipcRenderer.invoke('taskbar:volume', value),
  setMuted: (muted) => ipcRenderer.invoke('taskbar:mute', muted),
  setBrightness: (value) => ipcRenderer.invoke('taskbar:brightness', value),

  // Закреплённые приложения нижней панели (taskbar.json).
  pinned: () => ipcRenderer.invoke('taskbar:pinned'),
  pin: (target) => ipcRenderer.invoke('taskbar:pin', target),
  unpin: (id) => ipcRenderer.invoke('taskbar:unpin', id),

  // Миниатюры окон для превью при наведении.
  thumbs: (hwnds) => ipcRenderer.invoke('taskbar:thumbs', hwnds),

  // Системные шорткаты Windows (рабочие столы, «показать рабочий стол»).
  keys: (name) => ipcRenderer.invoke('taskbar:keys', name),

  // Недавние файлы приложения для джамп-листа.
  recent: (target) => ipcRenderer.invoke('taskbar:recent', target),

  // Запуск нового окна приложения / действия Windows.
  launch: (target) => ipcRenderer.invoke('taskbar:launch', target)
});

contextBridge.exposeInMainWorld('taskviewAPI', {
  // Представление задач — отдельное полноэкранное окно.
  open: () => ipcRenderer.send('taskview:open'),
  close: () => ipcRenderer.send('taskview:close'),

  // Повторное открытие уже существующего окна (перечитать список окон).
  onOpen: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('taskview:open', handler);
    return () => ipcRenderer.removeListener('taskview:open', handler);
  }
});

contextBridge.exposeInMainWorld('dockAPI', {
  // Видимость нижней панели (show/hide) с буфером ранних событий.
  onVisibility: (callback) => {
    dockVisibilityListeners.add(callback);

    if (earlyDockVisibility.length) {
      const pending = earlyDockVisibility.splice(0);
      for (const phase of pending) callback(phase);
    }

    return () => dockVisibilityListeners.delete(callback);
  },
  visibilityReady: () => ipcRenderer.send('dock:visibility-ready'),
  visibilityDone: () => ipcRenderer.send('dock:visibility-done'),

  // Кликабельная зона в координатах окна панели.
  setHitbox: (rect) => ipcRenderer.send('dock:hitbox', rect),

  // Прятать по Esc; main проигрывает анимацию закрытия.
  hide: () => ipcRenderer.send('dock:hide')
});

contextBridge.exposeInMainWorld('dropletAPI', {
  // Состояние: active + настройки + сохранённая позиция.
  getState: () => ipcRenderer.invoke('droplet:get'),

  detach: () => ipcRenderer.invoke('droplet:detach'),
  attach: () => ipcRenderer.invoke('droplet:attach'),
  updateSettings: (patch) => ipcRenderer.invoke('droplet:settings', patch),

  // Остров сообщает о своём состоянии; main решает, можно ли отрывать.
  setIslandOpen: (open) => ipcRenderer.send('island:state', { open: !!open }),

  // Капелька не перетаскивается — только клик и контекстное меню.
  contextMenu: () => ipcRenderer.send('droplet:context'),
  focusSource: () => ipcRenderer.send('droplet:focus'),

  // Уровень баса с острова (остров уже держит loopback-анализ).
  setLevel: (value) => ipcRenderer.send('droplet:level', value),

  onState: (callback) => {
    const handler = (_event, state) => callback(state);
    ipcRenderer.on('droplet:state', handler);
    return () => ipcRenderer.removeListener('droplet:state', handler);
  },

  onPhase: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('droplet:phase', handler);
    return () => ipcRenderer.removeListener('droplet:phase', handler);
  },

  onLevel: (callback) => {
    const handler = (_event, value) => callback(value);
    ipcRenderer.on('droplet:level', handler);
    return () => ipcRenderer.removeListener('droplet:level', handler);
  }
});
