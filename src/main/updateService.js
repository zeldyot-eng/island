/* ------------------------------------------------------------------ */
/*  updateService.js — автообновление «прямо в острове»                */
/*                                                                     */
/*  Используем electron-updater (провайдер GitHub). Логика:            */
/*    • проверка при старте (через небольшую задержку) и раз в 6 часов;*/
/*    • загрузка обновления автоматически (autoDownload), тихо;        */
/*    • установка — по кнопке из острова или при выходе (авто).        */
/*                                                                     */
/*  Сервис держит одно поле статуса и рассылает его в окно острова    */
/*  через update:state. В dev-режиме (не упаковано) отключён, чтобы    */
/*  electron-updater не искал latest.yml рядом с исходниками.          */
/* ------------------------------------------------------------------ */

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // раз в 6 часов
const FIRST_CHECK_DELAY_MS = 12 * 1000;       // не мешаем старту приложения
const AUTO_INSTALL_DELAY_MS = 2500;           // «Готово» → автоустановка (без кнопки)
const RESTART_ANIMATION_MS = 1500;            // анимация «Перезапуск…» перед выходом

class UpdateService {
  constructor({ webContents, app }) {
    this.app = app;
    this.getContents = webContents;
    this.updater = null;

    this.status = 'idle';       // idle | checking | available | downloading | downloaded | current | error
    this.version = '';          // версия найденного обновления
    this.percent = 0;
    this.transferred = 0;
    this.total = 0;
    this.error = '';
    this.checkedAt = 0;
    this.manual = false;        // последняя проверка была ручной

    this.timer = null;
    this.firstTimer = null;
    this.installTimer = null;   // таймер автоустановки после загрузки
    this.quitTimer = null;      // таймер выхода после анимации перезапуска
    this.installing = false;
    this.started = false;
  }

  /* Отдаём снимок в рендерер. Формат стабилен для UI. */
  snapshot() {
    return {
      status: this.status,
      version: this.version,
      currentVersion: this.app.getVersion(),
      percent: this.percent,
      transferred: this.transferred,
      total: this.total,
      error: this.error,
      checkedAt: this.checkedAt
    };
  }

  broadcast() {
    const contents = this.getContents && this.getContents();
    if (contents && !contents.isDestroyed()) {
      try { contents.send('update:state', this.snapshot()); } catch {}
    }
  }

  setStatus(status, extra) {
    this.status = status;
    if (extra) Object.assign(this, extra);
    this.broadcast();
  }

  init() {
    // Автообновление имеет смысл только в собранном приложении с
    // настоящим релизом на GitHub.
    if (!this.app.isPackaged || this.started) return;
    this.started = true;

    let autoUpdater;
    try {
      ({ autoUpdater } = require('electron-updater'));
    } catch (err) {
      this.setStatus('error', { error: 'electron-updater недоступен' });
      return;
    }

    this.updater = autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.allowPrerelease = false;

    // Тихо: свои диалоги не нужны, всё показываем в острове.
    try { autoUpdater.logger = null; } catch {}

    autoUpdater.on('checking-for-update', () => {
      this.setStatus('checking', { error: '', checkedAt: Date.now() });
    });

    autoUpdater.on('update-available', (info) => {
      this.setStatus('available', {
        version: info?.version || '',
        error: '',
        percent: 0,
        transferred: 0,
        total: 0,
        checkedAt: Date.now()
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.setStatus('current', {
        version: '',
        error: '',
        percent: 0,
        checkedAt: Date.now()
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.setStatus('downloading', {
        percent: Number(progress?.percent) || 0,
        transferred: Number(progress?.transferred) || 0,
        total: Number(progress?.total) || 0
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.setStatus('downloaded', {
        version: info?.version || this.version,
        percent: 100,
        error: ''
      });
      // Обновление скачано — ставим автоматически, без участия пользователя.
      this.scheduleAutoInstall();
    });

    autoUpdater.on('error', (err) => {
      // Ручную проверку ошибку показываем, фоновую — только в лог.
      this.setStatus('error', { error: String(err?.message || err || 'Ошибка обновления') });
    });

    // Первая проверка — чуть позже, чтобы не тормозить запуск.
    this.firstTimer = setTimeout(() => {
      this.check(false);
    }, FIRST_CHECK_DELAY_MS);

    this.timer = setInterval(() => this.check(false), CHECK_INTERVAL_MS);
  }

  async check(manual) {
    if (!this.updater) {
      if (manual) this.setStatus('error', { error: 'Обновления доступны только в установленной версии' });
      return { ok: false, reason: 'unavailable' };
    }

    this.manual = !!manual;

    // Не запускаем повторную проверку поверх идущей загрузки/установки.
    if (this.status === 'downloading' || this.status === 'installing') {
      return { ok: true, status: this.status };
    }

    try {
      await this.updater.checkForUpdates();
      return { ok: true, status: this.status };
    } catch (err) {
      if (this.status !== 'error') {
        this.setStatus('error', { error: String(err?.message || err || 'Ошибка проверки') });
      }
      return { ok: false, reason: 'error' };
    }
  }

  /* Планируем автоустановку после завершения загрузки: показываем пару
   * секунд «Готово», затем сами ставим и перезапускаемся. */
  scheduleAutoInstall() {
    if (this.installTimer || this.installing) return;
    this.installTimer = setTimeout(() => { this.install(); }, AUTO_INSTALL_DELAY_MS);
  }

  /* Тихая установка без окна установщика + автоматический перезапуск.
   * isSilent=true — мастер установки не открывается; isForceRunAfter=true —
   * после обновления остров запускается сам. Перед выходом даём UI
   * проиграть плавную анимацию «Перезапуск…». */
  install() {
    if (!this.updater) return false;
    if (this.status !== 'downloaded' && this.status !== 'installing') return false;
    if (this.installing) return true;

    this.installing = true;
    if (this.installTimer) { clearTimeout(this.installTimer); this.installTimer = null; }

    this.setStatus('installing', { percent: 100, error: '' });

    this.quitTimer = setTimeout(() => {
      try {
        this.updater.quitAndInstall(true, true);
      } catch (err) {
        this.installing = false;
        this.setStatus('error', {
          error: String(err?.message || err || 'Не удалось установить обновление')
        });
      }
    }, RESTART_ANIMATION_MS);

    return true;
  }

  destroy() {
    if (this.firstTimer) {
      clearTimeout(this.firstTimer);
      this.firstTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.installTimer) {
      clearTimeout(this.installTimer);
      this.installTimer = null;
    }
    if (this.quitTimer) {
      clearTimeout(this.quitTimer);
      this.quitTimer = null;
    }
    this.started = false;
    this.installing = false;
  }
}

module.exports = { UpdateService };
