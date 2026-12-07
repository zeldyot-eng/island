/* ------------------------------------------------------------------ */
/*  activityService.js — «живые активности» острова (Dynamic Island)   */
/*                                                                     */
/*  Держит набор текущих активностей и рассылает их в рендерер по      */
/*  событию activity:state. Остров показывает самую приоритетную.      */
/*                                                                     */
/*  Реальные источники (лёгкие, локальные):                            */
/*    • Pomodoro — таймер полностью внутри сервиса (старт/пауза/…);    */
/*    • низкий заряд / зарядка — опрос audiotool status по таймеру;     */
/*    • полноэкранный режим / игра — событие из mediaService.           */
/*                                                                     */
/*  Заглушки-хуки (готовы, но без системной интеграции):               */
/*    call, download, record, usb, heat — достаточно вызвать set()      */
/*    из будущего интегратора (Discord/TG, загрузчик, OBS, USB, датчик).*/
/* ------------------------------------------------------------------ */

const BATTERY_POLL_MS = 30000;   // опрос питания/заряда
const LOW_BATTERY = 20;          // % — порог «низкого заряда»
const LOW_BATTERY_CLEAR = 25;    // % — гистерезис снятия карточки

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

class ActivityService {
  constructor({ webContents, getStatus } = {}) {
    this.webContents = webContents;
    this.getStatus = getStatus || (async () => null);

    this.map = new Map();          // id -> activity
    this.batteryTimer = null;
    this.pomoTimer = null;
    this.pomodoro = null;          // { remaining, total, running, phase }
    this.pomoSessions = 0;         // сессий завершено за запуск
    this.demoIndex = -1;
  }

  /* ------------------------------ базовое ------------------------- */

  getSnapshot() {
    return { activities: Array.from(this.map.values()) };
  }

  broadcast() {
    const contents = this.webContents && this.webContents();
    if (!contents || contents.isDestroyed()) return;
    try { contents.send('activity:state', this.getSnapshot()); } catch {}
  }

  set(activity) {
    if (!activity || !activity.id || !activity.type) return;
    this.map.set(activity.id, { ...activity, updatedAt: Date.now() });
    this.broadcast();
  }

  updateData(id, patch) {
    const a = this.map.get(id);
    if (!a) return;
    a.data = { ...(a.data || {}), ...patch };
    a.updatedAt = Date.now();
    this.broadcast();
  }

  clear(id) {
    if (this.map.delete(id)) this.broadcast();
  }

  /* --------------------------- источники -------------------------- */

  start() {
    if (this.batteryTimer) return;
    this.pollBattery().catch(() => {});
    this.batteryTimer = setInterval(() => this.pollBattery().catch(() => {}), BATTERY_POLL_MS);
  }

  async pollBattery() {
    let status = null;
    try { status = await this.getStatus(); } catch { return; }
    if (!status) return;

    const level = Number(status.battery);
    const charging = !!status.charging;

    // На десктопе батареи нет (-1) — карточку не показываем.
    if (!Number.isFinite(level) || level < 0) {
      if (this.map.has('battery')) this.clear('battery');
      return;
    }

    const existing = this.map.get('battery');

    if (charging) {
      // При зарядке показываем «идёт зарядка», если карточка уже была.
      if (existing) {
        this.updateData('battery', { level, charging: true });
      }
      return;
    }

    const low = level <= LOW_BATTERY || (existing && level <= LOW_BATTERY_CLEAR);

    if (low) {
      if (existing) {
        this.updateData('battery', { level, charging: false });
      } else {
        this.set({
          id: 'battery',
          type: 'battery',
          title: 'Низкий заряд',
          priority: 70,
          data: { level, charging: false }
        });
      }
    } else if (existing) {
      this.clear('battery');
    }
  }

  /* Полноэкранный режим / игра — приходит из mediaService. */
  setGame(on, title) {
    if (on) {
      this.set({
        id: 'game',
        type: 'game',
        title: 'Полный экран',
        priority: 10,
        data: { title: title || 'Полноэкранное приложение', autoHide: true, dnd: true }
      });
    } else {
      this.clear('game');
    }
  }

  /* ---------------------------- Pomodoro -------------------------- */

  startPomodoro(minutes = 25) {
    const total = Math.max(1, Math.round(minutes)) * 60;
    this.pomodoro = { remaining: total, total, running: true, phase: 'work' };
    this.set({
      id: 'pomodoro',
      type: 'pomodoro',
      title: 'Фокус',
      priority: 50,
      data: { ...this.pomodoro, sessionsToday: this.pomoSessions }
    });
    this.startPomoTimer();
  }

  startPomoTimer() {
    if (this.pomoTimer) return;
    this.pomoTimer = setInterval(() => this.pomoTick(), 1000);
  }

  syncPomodoro() {
    if (!this.pomodoro) return;
    this.updateData('pomodoro', { ...this.pomodoro, sessionsToday: this.pomoSessions });
  }

  pomoTick() {
    const d = this.pomodoro;
    if (!d || !d.running) return;

    d.remaining = Math.max(0, d.remaining - 1);
    if (d.remaining > 0) {
      this.syncPomodoro();
      return;
    }

    // Сессия закончилась.
    if (d.phase === 'work') {
      this.pomoSessions += 1;
      d.phase = 'break';
      d.total = 5 * 60;
      d.remaining = d.total;
      d.running = true;
      this.syncPomodoro();
    } else {
      this.stopPomodoro();
    }
  }

  stopPomodoro() {
    if (this.pomoTimer) {
      clearInterval(this.pomoTimer);
      this.pomoTimer = null;
    }
    this.pomodoro = null;
    this.clear('pomodoro');
  }

  togglePomodoro() {
    if (!this.pomodoro) {
      this.startPomodoro(25);
      return;
    }
    this.pomodoro.running = !this.pomodoro.running;
    this.syncPomodoro();
  }

  /* --------------------------- управление ------------------------- */

  control(id, action, value) {
    if (id === 'pomodoro') {
      switch (action) {
        case 'start': this.startPomodoro(Number(value) || 25); return true;
        case 'toggle': this.togglePomodoro(); return true;
        case 'pause': if (this.pomodoro) { this.pomodoro.running = false; this.syncPomodoro(); } return true;
        case 'resume': if (this.pomodoro) { this.pomodoro.running = true; this.syncPomodoro(); } return true;
        case 'extend': if (this.pomodoro) {
          const add = Math.max(1, Math.round(Number(value) || 5)) * 60;
          this.pomodoro.remaining += add;
          this.pomodoro.total += add;
          this.syncPomodoro();
        } return true;
        case 'stop': this.stopPomodoro(); return true;
        default: return false;
      }
    }

    if (id === 'battery') {
      if (action === 'dismiss') { this.clear('battery'); return true; }
      return false;
    }

    // Заглушки: действие принимается, активность можно закрыть.
    if (action === 'dismiss' || action === 'close' || action === 'stop' || action === 'answer' || action === 'eject') {
      if (this.map.has(id)) this.clear(id);
      return true;
    }

    return false;
  }

  /* ------------------------- демо-показ (dev) --------------------- */
  /* Циклически показывает карточки всех типов — удобно для проверки
   * внешнего вида. Включается только при ISLAND_DEMO=1. */

  demoNext() {
    const demos = this.buildDemos();
    this.demoIndex = (this.demoIndex + 1) % demos.length;
    // Каждый показ — единственная активность.
    const only = demos[this.demoIndex];
    this.map.clear();
    this.map.set(only.id, { ...only, updatedAt: Date.now() });
    this.broadcast();
  }

  demoClear() {
    this.map.clear();
    this.broadcast();
  }

  buildDemos() {
    return [
      { id: 'call', type: 'call', title: 'Звонок', priority: 100, data: { name: 'Аня Соколова', app: 'Discord', kind: 'Входящий звонок', muted: false, camera: false } },
      { id: 'download', type: 'download', title: 'Загрузка', priority: 80, data: { name: 'ubuntu-24.04.iso', progress: 0.62, speed: '12.4 МБ/с', eta: '3 мин', paused: false } },
      { id: 'record', type: 'record', title: 'Запись', priority: 90, data: { app: 'OBS Studio', seconds: 754, paused: false, audio: true } },
      { id: 'game', type: 'game', title: 'Полный экран', priority: 10, data: { title: 'Dota 2', autoHide: true, dnd: true } },
      { id: 'usb', type: 'usb', title: 'Устройство', priority: 60, data: { label: 'Pixel 8', charging: true, battery: 76 } },
      { id: 'battery', type: 'battery', title: 'Низкий заряд', priority: 70, data: { level: 14, charging: false } },
      { id: 'heat', type: 'heat', title: 'Перегрев', priority: 85, data: { temp: 87, processes: [{ name: 'chrome.exe', cpu: 42 }, { name: 'Dota 2', cpu: 31 }, { name: 'OBS', cpu: 12 }] } },
      { id: 'pomodoro', type: 'pomodoro', title: 'Фокус', priority: 50, data: { remaining: 1120, total: 1500, running: true, phase: 'work', sessionsToday: 3 } }
    ];
  }

  stop() {
    if (this.batteryTimer) { clearInterval(this.batteryTimer); this.batteryTimer = null; }
    if (this.pomoTimer) { clearInterval(this.pomoTimer); this.pomoTimer = null; }
    this.pomodoro = null;
  }
}

module.exports = { ActivityService };
