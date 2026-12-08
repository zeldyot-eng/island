/* ------------------------------------------------------------------ */
/*  dropletService.js — жизненный цикл «капельки»                      */
/*                                                                     */
/*  Кто отрывает:                                                      */
/*    • auto  — играет дольше delayMs, остров свёрнут, нет рекламы/     */
/*              fullscreen (если это не отключено в настройках);       */
/*    • manual — жест из острова.                                      */
/*  Кто возвращает:                                                    */
/*    • пауза > 10 сек или пропажа сессии;                             */
/*    • разворот острова.                                              */
/*  Смена трека возврат НЕ инициирует.                                 */
/*                                                                     */
/*  Капелька не перетаскивается: она всегда прижата к правому краю    */
/*  острова и следует за ним, когда остров меняет ширину.              */
/* ------------------------------------------------------------------ */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { Menu, screen } = require('electron');

const {
  DropletWindow,
  DROPLET_SIZE,
  DROPLET_DIAMETER,
  DROPLET_MARGIN
} = require('./dropletWindow');

const DEFAULT_SETTINGS = {
  autoDetach: true,
  delayMs: 3000,
  ignoreFullscreen: false,
  ignoreAds: false,
  // Панель задач — настоящая, но по умолчанию автоскрывается.
  autoHideTaskbar: true,
  hideDesktopIcons: true,
  // Выравнивание значков запущенных программ: center | left.
  taskbarAlign: 'center',
  // Акцентная тема острова: green | purple | orange.
  theme: 'green'
};

const ACCENT_THEMES = new Set(['green', 'purple', 'orange']);
const TASKBAR_ALIGN = new Set(['center', 'left']);

const PAUSE_ATTACH_MS = 10000;
const ISLAND_GAP = 8;              // зазор между островом и кругом
const CIRCLE_RADIUS = DROPLET_DIAMETER / 2;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

class DropletService {
  constructor({
    preload,
    indexHtml,
    userDataDir,
    focusScript,
    getIslandContents,
    getIslandRect,
    controlMedia,
    onCreateWindow
  }) {
    this.getIslandContents = getIslandContents;
    this.getIslandRect = getIslandRect;
    this.controlMedia = controlMedia;
    this.onCreateWindow = onCreateWindow;
    this.focusScript = focusScript;

    this.file = path.join(userDataDir, 'droplet.json');
    this.settings = { ...DEFAULT_SETTINGS };

    this.active = false;
    this.islandOpen = false;
    this.suspended = false;
    this.idle = false;               // пользователь «отошёл» (простой системы)
    this.idleAttached = false;       // круг втянут именно из-за простоя
    this.idleInTimer = null;
    this.idleOutTimer = null;

    this.lastMedia = null;
    this.lastTrackKey = null;
    this.playSince = null;
    this.pausedSince = null;

    this.hitTimer = null;
    this.autoTimer = null;
    this.lastIgnore = null;
    this.animToken = 0;

    this.droplet = new DropletWindow({ preload, indexHtml });
    this.load();
  }

  /* ------------------------- настройки ------------------------------ */

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const settings = raw && raw.settings;

      if (settings && typeof settings === 'object') {
        if (typeof settings.autoDetach === 'boolean') {
          this.settings.autoDetach = settings.autoDetach;
        }
        if (finite(settings.delayMs)) {
          this.settings.delayMs = clamp(settings.delayMs, 500, 15000);
        }
        if (typeof settings.ignoreFullscreen === 'boolean') {
          this.settings.ignoreFullscreen = settings.ignoreFullscreen;
        }
        if (typeof settings.ignoreAds === 'boolean') {
          this.settings.ignoreAds = settings.ignoreAds;
        }
        if (typeof settings.autoHideTaskbar === 'boolean') {
          this.settings.autoHideTaskbar = settings.autoHideTaskbar;
        }
        if (typeof settings.hideDesktopIcons === 'boolean') {
          this.settings.hideDesktopIcons = settings.hideDesktopIcons;
        }
        if (typeof settings.taskbarAlign === 'string' && TASKBAR_ALIGN.has(settings.taskbarAlign)) {
          this.settings.taskbarAlign = settings.taskbarAlign;
        }
        if (typeof settings.theme === 'string' && ACCENT_THEMES.has(settings.theme)) {
          this.settings.theme = settings.theme;
        }
      }
    } catch {
      // Первый запуск или повреждённый файл — работаем на значениях по умолчанию.
    }
  }

  save() {
    try {
      // Позиции больше нет: капелька всегда у острова.
      fs.writeFileSync(
        this.file,
        JSON.stringify({ settings: this.settings }, null, 2),
        'utf8'
      );
    } catch {
      // Настройки не критичны для работы: при ошибке просто не сохранятся.
    }
  }

  getState() {
    return {
      active: this.active,
      settings: { ...this.settings }
    };
  }

  /* Уровень баса приходит из окна острова: у капельки свой рендерер,
   * поэтому просто пересылаем значение, без второго loopback-захвата. */
  setLevel(value) {
    if (!this.active || !this.droplet.isOpen()) return;
    const level = typeof value === 'number' && Number.isFinite(value)
      ? Math.min(1, Math.max(0, value))
      : 0;
    this.droplet.send('droplet:level', level);
  }

  broadcast() {
    const state = this.getState();

    const island = this.getIslandContents && this.getIslandContents();
    if (island && !island.isDestroyed()) {
      island.send('droplet:state', state);
    }

    if (this.droplet.isOpen()) {
      this.droplet.send('droplet:state', state);
    }
  }

  /* Пауза на время fullscreen/игры: прячем каплю и не отрываем заново,
   * пока остров снова не появится на рабочем столе. */
  suspend() {
    this.suspended = true;
    this.active = false;
    this.animToken += 1;
    this.clearAutoTimer();
    this.stopHitTest();
    this.droplet.hide();
    this.playSince = null;
    this.pausedSince = null;
  }

  resume() {
    this.suspended = false;
  }

  /* Режим «отошёл»: круг плавно втягивается в остров (та же анимация,
   * что при возврате к мини-плееру) и не отрывается, пока пользователь
   * не вернётся. После возврата — так же плавно выпускаем обратно. */
  setIdle(on) {
    const idle = !!on;
    if (idle === this.idle) return;
    this.idle = idle;

    if (idle) {
      this.clearAutoTimer();
      if (this.idleOutTimer) {
        clearTimeout(this.idleOutTimer);
        this.idleOutTimer = null;
      }

      // Даём острову начать сжатие в полоску, затем всасываем круг.
      if (this.idleInTimer) clearTimeout(this.idleInTimer);
      this.idleInTimer = setTimeout(() => {
        this.idleInTimer = null;
        if (!this.idle || !this.active) return;
        this.idleAttached = this.attach('idle');
      }, 90);
      return;
    }

    if (this.idleInTimer) {
      clearTimeout(this.idleInTimer);
      this.idleInTimer = null;
    }

    // Вернулись: остров сначала вырастает, затем круг вытекает обратно.
    if (!this.idleAttached) return;
    this.idleAttached = false;
    if (this.idleOutTimer) clearTimeout(this.idleOutTimer);
    this.idleOutTimer = setTimeout(() => {
      this.idleOutTimer = null;
      if (this.idle || this.active || this.suspended) return;
      this.evaluate(this.lastMedia);
    }, 460);
  }

  updateSettings(patch) {
    if (!patch || typeof patch !== 'object') return this.getState();

    if (typeof patch.autoDetach === 'boolean') {
      this.settings.autoDetach = patch.autoDetach;
    }
    if (finite(patch.delayMs)) {
      this.settings.delayMs = clamp(patch.delayMs, 500, 15000);
    }
    if (typeof patch.ignoreFullscreen === 'boolean') {
      this.settings.ignoreFullscreen = patch.ignoreFullscreen;
    }
    if (typeof patch.ignoreAds === 'boolean') {
      this.settings.ignoreAds = patch.ignoreAds;
    }
    if (typeof patch.autoHideTaskbar === 'boolean') {
      this.settings.autoHideTaskbar = patch.autoHideTaskbar;
    }
    if (typeof patch.hideDesktopIcons === 'boolean') {
      this.settings.hideDesktopIcons = patch.hideDesktopIcons;
    }
    if (typeof patch.taskbarAlign === 'string' && TASKBAR_ALIGN.has(patch.taskbarAlign)) {
      this.settings.taskbarAlign = patch.taskbarAlign;
    }
    if (typeof patch.theme === 'string' && ACCENT_THEMES.has(patch.theme)) {
      this.settings.theme = patch.theme;
    }

    this.save();
    this.broadcast();

    // Режим «большой остров»: активный кружок сразу втягиваем в остров.
    if (!this.settings.autoDetach && this.active) {
      this.attach('settings');
    } else {
      this.evaluate(this.lastMedia);
    }

    return this.getState();
  }

  setIslandOpen(open) {
    this.islandOpen = !!open;
    this.evaluate(this.lastMedia);
  }

  /* ------------------------- триггеры ------------------------------- */

  clearAutoTimer() {
    if (this.autoTimer) {
      clearTimeout(this.autoTimer);
      this.autoTimer = null;
    }
  }

  handleMedia(media) {
    this.lastMedia = media;

    const now = Date.now();

    // Сессия исчезла / трек остановлен — возвращаем капельку сразу.
    if (!media || !media.hasSession) {
      this.clearAutoTimer();
      this.playSince = null;
      this.pausedSince = null;
      if (this.active) this.attach('stop');
      return;
    }

    // Смена трека не возвращает капельку. Сбрасываем только счётчик
    // «играет достаточно долго», чтобы новый трек успел поиграть.
    if (media.trackKey !== this.lastTrackKey) {
      this.clearAutoTimer();
      this.lastTrackKey = media.trackKey;
      this.playSince = media.isPlaying ? now : null;
      if (media.isPlaying) this.pausedSince = null;
    }

    if (media.isPlaying) {
      this.pausedSince = null;
      if (this.playSince == null) this.playSince = now;
    } else {
      this.clearAutoTimer();
      this.playSince = null;
      if (this.pausedSince == null) this.pausedSince = now;

      // Пауза дольше 10 секунд — втягиваем.
      if (this.active && now - this.pausedSince >= PAUSE_ATTACH_MS) {
        this.attach('pause');
        return;
      }
    }

    this.evaluate(media);
  }

  evaluate(media) {
    this.clearAutoTimer();

    if (this.suspended) return;
    if (this.idle) return;
    if (!media || !media.hasSession || !media.isPlaying) return;
    if (this.active || this.islandOpen || !this.settings.autoDetach) return;

    // Реклама/fullscreen блокируют авто-отрыв, если пользователь не снял
    // соответствующий игнор в настройках.
    if (!this.settings.ignoreAds && media.isAd) return;
    if (!this.settings.ignoreFullscreen && media.fullscreen) return;
    if (this.playSince == null) return;

    const wait = this.settings.delayMs - (Date.now() - this.playSince);

    if (wait <= 0) {
      this.detach('auto');
      return;
    }

    // Отрыв не должен зависеть от того, придёт ли следующее состояние
    // SMTC: при запуске приложения или сбое PowerShell его можно и не
    // дождаться. Поэтому таймер дублирует проверку.
    this.autoTimer = setTimeout(() => {
      this.autoTimer = null;
      this.evaluate(this.lastMedia);
    }, wait + 20);
  }

  /* ------------------------- отрыв / возврат ------------------------ */

  detach(reason) {
    this.clearAutoTimer();
    if (this.idle) return false;
    if (this.active || this.suspended) return false;

    const media = this.lastMedia;
    if (!media || !media.hasSession) return false;

    this.active = true;
    this.animToken += 1;

    const win = this.droplet.create();
    if (this.onCreateWindow) this.onCreateWindow(win.webContents);

    const show = () => {
      if (!this.active || !this.droplet.isOpen()) return;

      // Позицию считаем в момент показа: к этому времени остров уже мог
      // свернуться в часы, и капелька должна стоять у его нового края.
      const anchor = this.anchor();
      if (anchor) {
        // Стартуем левее якоря — из тела острова, чтобы капля «вытекла».
        this.droplet.showAt({ x: anchor.x - 26, y: anchor.y });
        this.droplet.emergeTo(anchor, 420);
      }
      this.droplet.setIgnoreMouseEvents(true);
      this.lastIgnore = null;

      // Рендерер сам решает, как масштабировать круг при «отрыве».
      this.droplet.send('droplet:phase', { phase: 'detach', reason });
      this.broadcast();
      this.startHitTest();
    };

    // Первый показ: ждём загрузку страницы, иначе событие фазы потеряется.
    if (win.webContents.isLoading()) {
      win.webContents.once('did-finish-load', show);
    } else {
      show();
    }

    this.broadcast(); // остров сразу прячет мини-плеер
    return true;
  }

  attach(reason) {
    this.clearAutoTimer();
    if (!this.active) return false;

    this.active = false;
    this.animToken += 1;

    this.stopHitTest();

    // Остров должен вернуть мини-плеер, если музыка всё ещё есть.
    this.broadcast();
    this.save();

    const target = this.islandTarget();
    this.droplet.setIgnoreMouseEvents(true);

    if (this.droplet.isOpen()) {
      this.droplet.send('droplet:phase', { phase: 'inhale', reason });
    }

    if (this.droplet.isOpen() && target) {
      const token = this.animToken;
      // Прямое всасывание в правый край острова + сжатие круга.
      this.droplet.glideTo(target, 380, () => {
        if (token === this.animToken && !this.active) {
          this.droplet.hide();
          this.lastIgnore = null;
        }
      });
    } else {
      setTimeout(() => {
        if (!this.active) this.droplet.hide();
      }, 350);
    }

    this.playSince = null;
    this.pausedSince = null;
    return true;
  }

  /* --------------------------- позиция ------------------------------ */

  /* Окно капельки: круг вплотную к правому краю острова, по центру.    */
  anchor() {
    const island = this.getIslandRect && this.getIslandRect();

    if (island) {
      const display = screen.getDisplayNearestPoint({
        x: Math.round(island.x + island.width),
        y: Math.round(island.y + island.height / 2)
      }) || screen.getPrimaryDisplay();
      const area = display.workArea;

      const x = clamp(
        island.x + island.width + ISLAND_GAP - DROPLET_MARGIN,
        area.x + 2,
        area.x + area.width - DROPLET_SIZE - 2
      );
      const y = clamp(
        island.y + (island.height - DROPLET_DIAMETER) / 2 - DROPLET_MARGIN,
        area.y + 2,
        area.y + area.height - DROPLET_SIZE - 2
      );

      return { x: Math.round(x), y: Math.round(y) };
    }

    const area = screen.getPrimaryDisplay().workArea;
    return {
      x: Math.round(area.x + area.width / 2 + 140 - DROPLET_MARGIN),
      y: area.y + 14 + (44 - DROPLET_DIAMETER) / 2 - DROPLET_MARGIN
    };
  }

  /* Куда втягивается капля: центр круга сходится к правому краю острова,
   * то есть с той же стороны, откуда вылезла. */
  islandTarget() {
    const island = this.getIslandRect && this.getIslandRect();
    if (!island) return null;

    return {
      x: Math.round(island.x + island.width - 6 - DROPLET_MARGIN - CIRCLE_RADIUS),
      y: Math.round(island.y + (island.height - DROPLET_DIAMETER) / 2 - DROPLET_MARGIN)
    };
  }

  /* Вызывается, когда остров сообщил новый hitbox (свернулся/развернулся).
   * Капелька при этом «прилипает» к новому правому краю. */
  reposition() {
    if (this.idle || !this.active || !this.droplet.isOpen()) return;

    const anchor = this.anchor();
    if (!anchor) return;
    // Не перебиваем текущий отрыв/всасывание, если цель та же.
    if (this.droplet.isAnimatingTo(anchor)) return;
    this.droplet.slideTo(anchor);
  }

  /* -------------------------- click-through ------------------------- */

  startHitTest() {
    if (this.hitTimer) return;

    this.hitTimer = setInterval(() => {
      if (!this.active || !this.droplet.isOpen()) return;

      const bounds = this.droplet.getBounds();
      if (!bounds) return;

      const point = screen.getCursorScreenPoint();
      const dx = point.x - (bounds.x + DROPLET_SIZE / 2);
      const dy = point.y - (bounds.y + DROPLET_SIZE / 2);
      const ignore = Math.hypot(dx, dy) > CIRCLE_RADIUS;

      if (ignore !== this.lastIgnore) {
        this.lastIgnore = ignore;
        this.droplet.setIgnoreMouseEvents(ignore);
      }
    }, 50);
  }

  stopHitTest() {
    if (this.hitTimer) {
      clearInterval(this.hitTimer);
      this.hitTimer = null;
    }
    this.lastIgnore = null;
  }

  /* ------------------------- контекст / фокус ----------------------- */

  openContextMenu() {
    if (!this.active || !this.droplet.isOpen()) return;

    const win = this.droplet.getWindow();
    const media = this.lastMedia;
    const playing = !!media?.isPlaying;

    const template = [
      {
        label: playing ? 'Пауза' : 'Играть',
        enabled: !!media && (playing ? !!media.canPause : !!media.canPlay),
        click: () => this.controlMedia && this.controlMedia('toggle')
      },
      {
        label: 'Следующий трек',
        enabled: !!media?.canNext,
        click: () => this.controlMedia && this.controlMedia('next')
      },
      {
        label: 'Предыдущий трек',
        enabled: !!media?.canPrev,
        click: () => this.controlMedia && this.controlMedia('prev')
      },
      { type: 'separator' },
      {
        label: 'Прикрепить обратно',
        click: () => this.attach('menu')
      }
    ];

    Menu.buildFromTemplate(template).popup({ window: win });
  }

  focusSource() {
    const media = this.lastMedia;
    if (!media?.appId) return;

    try {
      const child = spawn(
        'powershell.exe',
        [
          '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-File', this.focusScript,
          '-AppId', media.appId,
          '-Name', media.sourceName || ''
        ],
        { windowsHide: true, detached: true, stdio: 'ignore' }
      );
      child.unref();
    } catch {
      // Если PowerShell недоступен, клик просто не переключит окно.
    }
  }

  destroy() {
    this.active = false;
    this.clearAutoTimer();
    this.stopHitTest();
    if (this.idleInTimer) {
      clearTimeout(this.idleInTimer);
      this.idleInTimer = null;
    }
    if (this.idleOutTimer) {
      clearTimeout(this.idleOutTimer);
      this.idleOutTimer = null;
    }
    this.droplet.destroy();
  }
}

module.exports = { DropletService, DEFAULT_SETTINGS };
