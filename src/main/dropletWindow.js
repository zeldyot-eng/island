/* ------------------------------------------------------------------ */
/*  DropletWindow — отдельное прозрачное окно капельки                 */
/*                                                                     */
/*  Круг диаметром как у свёрнутого острова (44 px). Окно чуть больше  */
/*  круга — запас под свечение. Клики принимаются только над кругом:   */
/*  главный процесс переключает setIgnoreMouseEvents по позиции курсора.*/
/* ------------------------------------------------------------------ */

const { BrowserWindow } = require('electron');

/* 44 px — высота свёрнутого острова (часы). Капля выглядит как его      */
/* круглая часть, а не как отдельная крупная кнопка.                     */
const DROPLET_DIAMETER = 44;
const DROPLET_MARGIN = 10;                 // прозрачный запас вокруг круга
const DROPLET_SIZE = DROPLET_DIAMETER + DROPLET_MARGIN * 2; // 64

class DropletWindow {
  constructor({ preload, indexHtml }) {
    this.preload = preload;
    this.indexHtml = indexHtml;
    this.win = null;
    this.motionTimer = null;
    this.motionTarget = null;
  }

  create() {
    if (this.win && !this.win.isDestroyed()) return this.win;

    this.win = new BrowserWindow({
      width: DROPLET_SIZE,
      height: DROPLET_SIZE,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      focusable: false,
      show: false,
      webPreferences: {
        preload: this.preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        backgroundThrottling: false
      }
    });

    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setMenu(null);
    this.win.setIgnoreMouseEvents(true, { forward: true });

    // index.html?droplet=1 — тот же React-бандл, но рендерит DropletApp.
    this.win.loadFile(this.indexHtml, { query: { droplet: '1' } });

    /* Мягкое восстановление после падения рендерера капли. */
    let reloads = 0;

    this.win.webContents.on('render-process-gone', (_event, details) => {
      if (details.reason === 'clean-exit' || reloads >= 2) return;
      reloads += 1;
      this.stopMotion();

      setTimeout(() => {
        if (this.isOpen()) this.win.webContents.reloadIgnoringCache();
      }, 500);
    });

    this.win.webContents.on('did-finish-load', () => {
      setTimeout(() => { reloads = 0; }, 30000);
    });

    this.win.on('closed', () => {
      this.win = null;
      this.stopMotion();
    });

    return this.win;
  }

  isOpen() {
    return !!this.win && !this.win.isDestroyed();
  }

  send(channel, payload) {
    if (!this.isOpen()) return;
    this.win.webContents.send(channel, payload);
  }

  getWindow() {
    return this.isOpen() ? this.win : null;
  }

  setIgnoreMouseEvents(ignore) {
    if (!this.isOpen()) return;
    this.win.setIgnoreMouseEvents(ignore, { forward: true });
  }

  showAt({ x, y }) {
    if (!this.isOpen()) return;
    this.win.setPosition(Math.round(x), Math.round(y), false);
    this.win.showInactive();
  }

  moveTo({ x, y }) {
    if (!this.isOpen()) return;
    this.win.setPosition(Math.round(x), Math.round(y), false);
  }

  getBounds() {
    return this.isOpen() ? this.win.getBounds() : null;
  }

  /* Окно следует за правым краем острова, когда тот меняет ширину.
   * 260 мс — тот же ритм, что и пружина острова. */
  slideTo({ x, y }, duration = 260) {
    if (!this.isOpen()) return;

    this.stopMotion();
    const start = this.win.getBounds();
    const startedAt = Date.now();

    this.motionTimer = setInterval(() => {
      if (!this.isOpen()) {
        this.stopMotion();
        return;
      }

      const t = Math.min(1, (Date.now() - startedAt) / duration);
      const ease = 1 - Math.pow(1 - t, 3);

      this.win.setPosition(
        Math.round(start.x + (x - start.x) * ease),
        Math.round(start.y + (y - start.y) * ease),
        false
      );

      if (t >= 1) this.stopMotion();
    }, 16);
  }

  /* Появление из правого края острова: окно стартует чуть левее якоря,
   * внутри острова, и быстро «вытягивается» наружу (~420 мс). */
  emergeTo({ x, y }, duration = 420) {
    if (!this.isOpen()) return;

    this.stopMotion();
    const start = this.win.getBounds();
    const startedAt = Date.now();
    this.motionTarget = { x, y };

    this.motionTimer = setInterval(() => {
      if (!this.isOpen()) {
        this.stopMotion();
        return;
      }

      const t = Math.min(1, (Date.now() - startedAt) / duration);
      const ease = 1 - Math.pow(1 - t, 4); // резкий старт, мягкое торможение

      this.win.setPosition(
        Math.round(start.x + (x - start.x) * ease),
        Math.round(start.y + (y - start.y) * ease),
        false
      );

      if (t >= 1) this.stopMotion();
    }, 16);
  }

  /* Всасывание в остров: прямая с ускорением к концу (~380 мс).
   * Именно поэтому капля «прилипает» к краю, а не летит по дуге. */
  glideTo({ x, y }, duration = 380, onDone) {
    if (!this.isOpen()) {
      onDone?.();
      return;
    }

    this.stopMotion();
    const start = this.win.getBounds();
    const startedAt = Date.now();
    this.motionTarget = { x, y };

    this.motionTimer = setInterval(() => {
      if (!this.isOpen()) {
        this.stopMotion();
        onDone?.();
        return;
      }

      const t = Math.min(1, (Date.now() - startedAt) / duration);
      const ease = t * t * t; // suction: медленно, затем всё быстрее

      this.win.setPosition(
        Math.round(start.x + (x - start.x) * ease),
        Math.round(start.y + (y - start.y) * ease),
        false
      );

      if (t >= 1) {
        this.stopMotion();
        onDone?.();
      }
    }, 16);
  }

  /* Уже едет ровно в эту точку — не перебиваем анимацию. */
  isAnimatingTo(target) {
    if (!this.motionTimer || !this.motionTarget) return false;
    return Math.abs(this.motionTarget.x - target.x) <= 1 &&
      Math.abs(this.motionTarget.y - target.y) <= 1;
  }

  stopMotion() {
    if (this.motionTimer) {
      clearInterval(this.motionTimer);
      this.motionTimer = null;
    }
    this.motionTarget = null;
  }

  hide() {
    if (!this.isOpen()) return;
    this.stopMotion();
    this.win.hide();
  }

  destroy() {
    if (!this.isOpen()) return;
    this.stopMotion();
    this.win.destroy();
    this.win = null;
  }
}

module.exports = { DropletWindow, DROPLET_SIZE, DROPLET_DIAMETER, DROPLET_MARGIN };
