/* Безопасные обёртки над preload-мостом.
 * В обычном браузере (предпросмотр index.html) API отсутствует — заглушки
 * не дают приложению упасть. */

const island = window.islandAPI || {};
const media = window.mediaAPI || {};
const droplet = window.dropletAPI || {};
const taskbar = window.taskbarAPI || {};
const dock = window.dockAPI || {};
const taskview = window.taskviewAPI || {};
const activity = window.activityAPI || {};
const updater = window.updateAPI || {};

const EMPTY_TASKBAR_STATUS = {
  volume: -1,
  muted: false,
  brightness: -1,
  battery: -1,
  charging: false,
  network: 'none',
  online: false,
  foreground: -1
};

const noop = () => {};
const unsubscribe = () => noop;

export const DEFAULT_DROPLET_SETTINGS = {
  autoDetach: true,
  delayMs: 3000,
  ignoreFullscreen: false,
  ignoreAds: false,
  autoHideTaskbar: true,
  hideDesktopIcons: true,
  taskbarAlign: 'center',
  theme: 'green'
};

export const islandAPI = {
  getData: island.getData
    ? () => island.getData()
    : async () => ({ apps: [], recents: [], systemIcons: {}, user: {} }),
  getUser: island.getUser
    ? () => island.getUser()
    : async () => '',
  launchApp: island.launchApp || (async () => false),
  openRecent: island.openRecent || (async () => false),
  runShortcut: island.runShortcut || (async () => false),
  zapretStatus: island.zapretStatus || (async () => ({ running: false })),
  zapretToggle: island.zapretToggle || (async () => ({ ok: false, running: false })),
  zapretPick: island.zapretPick || (async () => ({ ok: false, canceled: true })),
  zapretSet: island.zapretSet || (async () => ({ ok: false })),
  zapretReset: island.zapretReset || (async () => ({ ok: false })),
  zapretReveal: island.zapretReveal || (async () => false),
  filePath: island.filePath || (() => ''),
  version: island.version ? () => island.version() : async () => '',
  systemAction: island.systemAction || noop,
  quit: island.quit || noop,
  setHitbox: island.setHitbox || noop,
  openLauncher: island.openLauncher || noop,
  onVisibility: island.onVisibility || unsubscribe,
  visibilityDone: island.visibilityDone || noop,
  visibilityReady: island.visibilityReady || noop,
  onBlur: island.onBlur || unsubscribe,
  onOpenLauncher: island.onOpenLauncher || unsubscribe,
  onPanelMode: island.onPanelMode || unsubscribe,
  onPanelOpen: island.onPanelOpen || unsubscribe,
  closePanel: island.closePanel || noop,
  onIdle: island.onIdle || unsubscribe,
  suppressBlur: island.suppressBlur || noop
};

export const mediaAPI = {
  getState: media.getState ? () => media.getState() : async () => ({ state: null, artwork: null }),
  control: media.control || noop,
  openTrack: media.openTrack || (async () => false),
  toggleLike: media.toggleLike || (async () => ({ ok: false, supported: false, liked: false })),
  onState: media.onState || unsubscribe,
  onArtwork: media.onArtwork || unsubscribe
};

export const taskbarAPI = {
  get: taskbar.get
    ? () => taskbar.get()
    : async () => ({ windows: [], background: [], status: { ...EMPTY_TASKBAR_STATUS } }),
  focus: taskbar.focus || (async () => false),
  activate: taskbar.activate || (async () => false),
  close: taskbar.close || (async () => 0),
  trayClick: taskbar.trayClick || (async () => false),
  trayRight: taskbar.trayRight || (async () => false),
  setVolume: taskbar.setVolume || (async () => false),
  setMuted: taskbar.setMuted || (async () => false),
  setBrightness: taskbar.setBrightness || (async () => false),
  pinned: taskbar.pinned || (async () => []),
  pin: taskbar.pin || (async () => []),
  unpin: taskbar.unpin || (async () => []),
  thumbs: taskbar.thumbs || (async () => ({})),
  keys: taskbar.keys || (async () => false),
  recent: taskbar.recent || (async () => []),
  launch: taskbar.launch || (async () => false)
};

export const dropletAPI = {
  getState: droplet.getState
    ? () => droplet.getState()
    : async () => ({ active: false, settings: { ...DEFAULT_DROPLET_SETTINGS } }),
  detach: droplet.detach || (async () => false),
  attach: droplet.attach || (async () => false),
  updateSettings: droplet.updateSettings || (async () => null),
  setIslandOpen: droplet.setIslandOpen || noop,
  contextMenu: droplet.contextMenu || noop,
  focusSource: droplet.focusSource || noop,
  setLevel: droplet.setLevel || noop,
  onState: droplet.onState || unsubscribe,
  onPhase: droplet.onPhase || unsubscribe,
  onLevel: droplet.onLevel || unsubscribe
};

export const dockAPI = {
  onVisibility: dock.onVisibility || unsubscribe,
  visibilityReady: dock.visibilityReady || noop,
  visibilityDone: dock.visibilityDone || noop,
  setHitbox: dock.setHitbox || noop,
  hide: dock.hide || noop
};

export const taskviewAPI = {
  open: taskview.open || noop,
  close: taskview.close || noop,
  onOpen: taskview.onOpen || unsubscribe
};

export const activityAPI = {
  getState: activity.getState ? () => activity.getState() : async () => ({ activities: [] }),
  control: activity.control || noop,
  demo: activity.demo || noop,
  onState: activity.onState || unsubscribe
};

/* Автообновление: статус, запуск проверки и установка. В предпросмотре
 * (обычный браузер) все методы — заглушки. */
export const updateAPI = {
  getState: updater.getState
    ? () => updater.getState()
    : async () => ({ status: 'idle', version: '' }),
  check: updater.check || (async () => ({ ok: false })),
  install: updater.install || noop,
  onState: updater.onState || unsubscribe
};
