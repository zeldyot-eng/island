/* ------------------------------------------------------------------ */
/*  mediaService.js — мост между Electron и Windows SMTC              */
/*                                                                     */
/*  Схема:                                                             */
/*    main process ⇄ powershell (media/smtc.ps1) ⇄ Windows SMTC        */
/*                                                                     */
/*  PowerShell не умеет читать stdin в Windows PowerShell 5.1, поэтому */
/*  команды передаются через файл: main пишет строку, скрипт забирает  */
/*  её и удаляет. Состояние скрипт пишет JSON-строками в stdout.       */
/*                                                                     */
/*  Обложка: PowerShell забирает настоящую миниатюру SMTC и пишет её   */
/*  в файл (см. media/smtc.ps1). Если миниатюры нет, пробуем iTunes,    */
/*  затем Deezer. Всё кэшируется в памяти; без интернета UI покажет     */
/*  аккуратную заглушку с градиентом.                                  */
/* ------------------------------------------------------------------ */

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PS_SCRIPT = path.join(__dirname, '..', '..', 'media', 'smtc.ps1');

const POLL_RETRY_MS = 2500;
const MAX_ARTWORK_CACHE = 32;

/* SMTC иногда теряет сессию на несколько секунд, хотя музыка играет.
 * Держим последний трек чуть дольше, чтобы остров не мигал часами. */
const SESSION_GRACE_MS = 10000;

/* Запоминание последнего трека между запусками приложения. */
const PERSIST_THROTTLE_MS = 2000;
const PERSIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/* Приводим имя источника к человеческому виду. */
function sourceLabel(appId) {
  if (!appId) return 'Система';

  const id = appId.toLowerCase();

  if (id.includes('msedge')) return 'Edge';
  if (id.includes('chrome')) return 'Chrome';
  if (id.includes('firefox')) return 'Firefox';
  if (id.includes('spotify')) return 'Spotify';
  if (id.includes('zunemusic') || id.includes('music.ui')) return 'Media Player';
  if (id.includes('wmplayer')) return 'Media Player';
  if (id.includes('vlc')) return 'VLC';
  if (id.includes('foobar')) return 'foobar2000';
  if (id.includes('aimp')) return 'AIMP';
  if (id.includes('tidal')) return 'TIDAL';
  if (id.includes('soundcloud')) return 'SoundCloud';
  if (id.includes('yandex') || id.includes('яндекс')) return 'Яндекс Музыка';
  if (id.includes('apple') || id.includes('itunes')) return 'Apple Music';

  const base = appId.split('!')[0].replace(/\.exe$/i, '');
  return base || 'Система';
}

/* Ссылка «открыть трек на площадке»: собираем search-URL текущего
 * источника, чтобы пользователь мог лайкнуть трек вручную. Для плееров
 * без публичной ссылки (VLC, локальные файлы, браузеры) — YouTube. */
function buildTrackUrl(state) {
  if (!state) return null;

  const title = String(state.title || '').trim();
  const artist = String(state.artist || '').trim();
  if (!title && !artist) return null;

  const query = [artist, title].filter(Boolean).join(' ').trim();
  const q = encodeURIComponent(query);
  const id = String(state.appId || '').toLowerCase();

  if (id.includes('spotify')) return `https://open.spotify.com/search/${q}`;
  if (id.includes('yandex') || id.includes('яндекс')) return `https://music.yandex.ru/search?text=${q}`;
  if (id.includes('apple') || id.includes('itunes')) {
    return `https://music.apple.com/search?term=${q}`;
  }
  if (id.includes('tidal')) return `https://tidal.com/search?q=${q}`;
  if (id.includes('deezer')) return `https://www.deezer.com/search/${q}`;
  if (id.includes('soundcloud')) return `https://soundcloud.com/search?q=${q}`;

  // Браузеры, локальные плееры и всё остальное — ищем на YouTube.
  return `https://www.youtube.com/results?search_query=${q}`;
}

/* Источник — Яндекс Музыка? (десктоп-приложение отдаёт appId вида
 * «Яндекс Музыка.exe», веб — yandex в имени браузера сюда не попадает). */
function isYandexSource(appId) {
  const id = String(appId || '').toLowerCase();
  return id.includes('yandex') || id.includes('яндекс');
}

/* Площадки, у которых есть собственное оформление острова.
 * Возвращает 'yandex' | 'spotify' | 'soundcloud' | null. */
function sourceKind(appId) {
  const id = String(appId || '').toLowerCase();
  if (id.includes('yandex') || id.includes('яндекс')) return 'yandex';
  if (id.includes('spotify')) return 'spotify';
  if (id.includes('soundcloud')) return 'soundcloud';
  return null;
}

/* Depplink в установленное приложение Яндекс Музыки: протокол
 * yandexmusic://search?text=... приложение разворачивает во внутренний
 * маршрут /search?text=... и само ищет трек. Позволяет открыть трек
 * именно в программе, а не на сайте. */
function buildYandexDeepLink(state) {
  if (!state) return null;
  const title = String(state.title || '').trim();
  const artist = String(state.artist || '').trim();
  const query = [artist, title].filter(Boolean).join(' ').trim();
  if (!query) return null;
  return `yandexmusic://search?text=${encodeURIComponent(query)}`;
}

/* Нормализация строк для нечёткого сравнения результатов iTunes. */
function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/* Выбираем наиболее похожий результат, а не просто первый. */
function pickBestResult(results, title, artist, album) {
  const nTitle = normalize(title);
  const nArtist = normalize(artist);
  const nAlbum = normalize(album);

  let best = null;
  let bestScore = -1;

  for (const item of results) {
    if (!item || !item.artworkUrl100) continue;

    let score = 0;
    const track = normalize(item.trackName);
    const band = normalize(item.artistName);
    const record = normalize(item.collectionName);

    if (nTitle && track.includes(nTitle)) score += 6;
    else if (nTitle && nTitle.includes(track) && track.length > 3) score += 2;
    if (nArtist && band.includes(nArtist)) score += 4;
    else if (nArtist && nArtist.includes(band) && band.length > 2) score += 1;
    if (nAlbum && record.includes(nAlbum)) score += 1;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // Только совпадение исполнителя (4) — это обычно другой трек.
  // Принимаем результат, лишь если совпало название (6+).
  if (bestScore < 6) return null;

  return best;
}

class MediaService {
  constructor({ webContents, onState, onFullscreen, onTrack, commandDir }) {
    this.webContents = webContents;
    this.onState = onState;
    this.onFullscreen = onFullscreen;
    this.onTrack = onTrack;
    this.commandDir = commandDir;

    /* Лайк Яндекс Музыки: сервис лайков присылает сюда состояние
     * «поддерживается / уже лайкнут / идёт запрос». */
    this.likeInfo = null;

    this.fullscreen = false;

    this.child = null;
    this.stopped = false;
    this.restartTimer = null;
    this.failures = 0;

    this.commandFile = path.join(commandDir, 'smtc-command.txt');
    this.stdout = '';

    this.state = null;
    this.artworkCache = new Map();     // trackKey -> dataUrl | null
    this.artworkRequests = new Set();  // trackKey, которые уже запрошены

    /* Файлы «памяти»: состояние последнего трека и его обложка. */
    this.stateFile = path.join(commandDir, 'media-last.json');
    this.artFile = path.join(commandDir, 'media-last-art.json');
    this.persistTimer = null;

    this.loadPersisted();

    // Дополнительные окна (капелька). Остров идёт через webContents(),
    // а сюда попадают все, кому тоже нужны media:state / media:artwork.
    this.extraTargets = new Set();
  }

  addTarget(contents) {
    if (contents && !contents.isDestroyed()) this.extraTargets.add(contents);
  }

  removeTarget(contents) {
    this.extraTargets.delete(contents);
  }

  *targets() {
    const primary = this.webContents();
    if (primary && !primary.isDestroyed()) yield primary;

    for (const contents of this.extraTargets) {
      if (!contents || contents.isDestroyed()) {
        this.extraTargets.delete(contents);
        continue;
      }
      yield contents;
    }
  }

  /* ------------------------- жизненный цикл ------------------------- */

  start() {
    if (this.stopped || this.child) return;

    try {
      fs.rmSync(this.commandFile, { force: true });
    } catch {}

    this.stdout = '';

    this.child = spawn(
      'powershell.exe',
      [
        '-NoProfile', '-NonInteractive', '-Mta',
        '-ExecutionPolicy', 'Bypass', '-File', PS_SCRIPT, this.commandFile, String(process.pid)
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        cwd: path.dirname(PS_SCRIPT)
      }
    );

    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => this.handleStdout(chunk));

    // Диагностика не нужна в UI, но процесс не должен «вешать» приложение.
    this.child.stderr.on('data', () => {});

    this.child.on('error', () => this.scheduleRestart());

    this.child.on('exit', () => {
      this.child = null;
      if (!this.stopped) this.scheduleRestart();
    });
  }

  scheduleRestart() {
    if (this.stopped || this.restartTimer) return;

    this.failures += 1;
    const delay = Math.min(12000, POLL_RETRY_MS * this.failures);

    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.start();
    }, delay);
  }

  stop() {
    this.stopped = true;

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }

    // Перед закрытием запоминаем трек, чтобы после запуска не показывать
    // часы, пока музыка всё ещё играет.
    this.persistNow();

    if (this.child) {
      try { this.child.kill(); } catch {}
      this.child = null;
    }

    try { fs.rmSync(this.commandFile, { force: true }); } catch {}
  }

  /* --------------------------- входящие данные ---------------------- */

  handleStdout(chunk) {
    this.stdout += chunk;

    const lines = this.stdout.split(/\r?\n/);
    this.stdout = lines.pop(); // последняя строка может быть неполной

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      let raw;
      try {
        raw = JSON.parse(trimmed);
      } catch {
        continue;
      }

      this.failures = 0;
      this.applyState(raw);
    }
  }

  applyState(raw) {
    // Fullscreen приходит и без медиасессии — это сигнал для игрового режима.
    const fullscreen = !!(raw && raw.fullscreen);
    if (fullscreen !== this.fullscreen) {
      this.fullscreen = fullscreen;
      if (this.onFullscreen) this.onFullscreen(fullscreen);
    }

    if (!raw || !raw.hasSession) {
      // Сессия пропала, но трек мог играть ещё мгновение назад. Не
      // переключаемся на часы сразу — даём SMTC шанс вернуться.
      if (this.state && Date.now() - this.state.updatedAt < SESSION_GRACE_MS) {
        return;
      }

      if (this.state) {
        this.state = null;
        this.clearPersisted();
        this.emitState();
      }
      return;
    }

    const title = String(raw.title || '').trim();
    const artist = String(raw.artist || '').trim();
    const album = String(raw.album || '').trim();
    const status = String(raw.status || '');

    const duration = Math.max(0, Number(raw.duration) || 0);
    const position = clamp(Number(raw.position) || 0, 0, duration || Number(raw.position) || 0);

    // Реклама/пустые метаданные: не ломаем UI, показываем заглушку.
    const isAd =
      !title ||
      !artist ||
      /\b(advertisement|advert|ad|реклама|reklama)\b/i.test(title);

    const trackKey = crypto
      .createHash('sha1')
      .update([title, artist, album].join('\u0001'))
      .digest('hex')
      .slice(0, 16);

    const previousKey = this.state && this.state.trackKey;
    const isYandex = isYandexSource(raw.appId);
    const kind = sourceKind(raw.appId);

    this.state = {
      hasSession: true,
      trackKey,
      title,
      artist,
      album,
      status,
      isPlaying: status === 'Playing',
      isAd,
      fullscreen: !!raw.fullscreen,
      positionMs: position,
      durationMs: duration,
      appId: String(raw.appId || ''),
      sourceName: sourceLabel(raw.appId),
      sourceKind: kind,
      isYandex,
      like: this.likeSnapshot(trackKey, isYandex),
      artworkFile: String(raw.artworkFile || ''),
      canPlay: !!raw.canPlay,
      canPause: !!raw.canPause,
      canNext: !!raw.canNext,
      canPrev: !!raw.canPrev,
      canSeek: !!raw.canSeek && duration > 0,
      updatedAt: Date.now()
    };

    this.emitState();
    this.resolveArtwork(this.state);
    this.schedulePersist();

    /* Первый трек — сразу, дальше раз в 10 секунд обновляем признак
     * «лайкнут»: лайк могли поставить и в самом приложении. */
    if (
      previousKey !== trackKey ||
      (isYandex && Date.now() - (this.lastTrackNotifyAt || 0) > 10000)
    ) {
      this.lastTrackNotifyAt = Date.now();
      if (typeof this.onTrack === 'function') this.onTrack(this.state);
    }
  }

  /* ------------------------- лайк Яндекс Музыки -------------------- */

  likeSnapshot(trackKey, isYandex = false) {
    const info = this.likeInfo;

    /* Для Яндекс Музыки, пока трек ещё ищется в каталоге, кнопка
     * показывает «проверяем», а не открывает приложение: иначе первый
     * клик в первую секунду уводил бы в плеер вместо лайка. */
    if (!info || info.trackKey !== trackKey) {
      return {
        supported: false,
        liked: false,
        busy: false,
        pending: !!isYandex,
        trackId: null
      };
    }

    return {
      supported: !!info.supported,
      liked: !!info.liked,
      busy: !!info.busy,
      pending: false,
      trackId: info.trackId || null
    };
  }

  /* Обновление от YandexMusicService. Перерисовываем состояние, только
   * если речь о текущем треке. */
  setLikeInfo(trackKey, patch) {
    if (!trackKey) return;

    const base = this.likeInfo && this.likeInfo.trackKey === trackKey
      ? this.likeInfo
      : { trackKey };

    this.likeInfo = { ...base, ...patch, trackKey };

    if (this.state && this.state.trackKey === trackKey) {
      this.state = {
        ...this.state,
        like: this.likeSnapshot(trackKey, this.state.isYandex)
      };
      this.emitState();
    }
  }

  emitState() {
    for (const contents of this.targets()) {
      contents.send('media:state', this.state);
    }
    if (typeof this.onState === 'function') this.onState(this.state);
  }

  emitArtwork(trackKey, dataUrl) {
    for (const contents of this.targets()) {
      contents.send('media:artwork', { trackKey, dataUrl });
    }
  }

  /* ----------------------------- обложка ---------------------------- */

  async resolveArtwork(state) {
    if (!state || state.isAd) return;

    const key = state.trackKey;

    if (this.artworkCache.has(key)) {
      this.emitArtwork(key, this.artworkCache.get(key));
      return;
    }
    if (this.artworkRequests.has(key)) return;
    this.artworkRequests.add(key);

    let dataUrl = null;

    // 1) Настоящая обложка из SMTC — PowerShell сохранил её в файл.
    if (state.artworkFile) {
      try {
        dataUrl = await readArtworkFile(state.artworkFile, this.commandDir);
      } catch {
        dataUrl = null;
      }
    }

    // 2) Fallback для случаев, когда у сессии нет миниатюры.
    if (!dataUrl) {
      try {
        dataUrl = await fetchArtworkDataUrl(state.title, state.artist, state.album);
      } catch {
        dataUrl = null;
      }
    }

    // Кэш — Map: ключи в порядке вставки, вытесняем самые старые.
    this.artworkCache.set(key, dataUrl);
    while (this.artworkCache.size > MAX_ARTWORK_CACHE) {
      const oldest = this.artworkCache.keys().next().value;
      this.artworkCache.delete(oldest);
    }

    // Обложка всё ещё для текущего трека — сообщаем UI и запоминаем.
    if (this.state && this.state.trackKey === key) {
      this.emitArtwork(key, dataUrl);
      this.persistArtwork(key, dataUrl);
    }
  }

  /* ------------------------ память между запусками ------------------ */

  loadPersisted() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      const state = saved && saved.state;
      const savedAt = Number(saved && saved.savedAt);

      if (!state || !state.hasSession || !state.trackKey) return;
      if (!Number.isFinite(savedAt) || Date.now() - savedAt > PERSIST_MAX_AGE_MS) {
        this.clearPersisted();
        return;
      }

      // Обновляем время, иначе полоса прогресса улетела бы в конец.
      // Статус лайка из файла не доверяем — его перепроверит сервис.
      this.state = {
        ...state,
        like: {
          supported: false,
          liked: false,
          busy: false,
          pending: !!state.isYandex,
          trackId: null
        },
        updatedAt: Date.now()
      };

      try {
        const art = JSON.parse(fs.readFileSync(this.artFile, 'utf8'));
        const dataUrl = art && art.dataUrl;
        if (
          art && art.trackKey === state.trackKey &&
          typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')
        ) {
          this.artworkCache.set(state.trackKey, dataUrl);
        }
      } catch {}
    } catch {}
  }

  schedulePersist() {
    if (this.persistTimer || !this.state || !this.state.hasSession) return;

    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.persistNow();
    }, PERSIST_THROTTLE_MS);
  }

  persistNow() {
    if (!this.state || !this.state.hasSession) return;

    // Не запоминаем заведомо устаревшее состояние (сессия уже пропала).
    if (Date.now() - this.state.updatedAt > SESSION_GRACE_MS) return;

    try {
      fs.writeFileSync(
        this.stateFile,
        JSON.stringify({ state: this.state, savedAt: Date.now() }),
        'utf8'
      );
    } catch {}
  }

  persistArtwork(trackKey, dataUrl) {
    if (!trackKey || !dataUrl) return;

    try {
      fs.writeFileSync(
        this.artFile,
        JSON.stringify({ trackKey, dataUrl }),
        'utf8'
      );
    } catch {}
  }

  clearPersisted() {
    try { fs.rmSync(this.stateFile, { force: true }); } catch {}
  }

  /* ---------------------------- управление -------------------------- */

  control(action, value) {
    if (!this.child) return false;

    let command = '';
    switch (action) {
      case 'play':
      case 'pause':
      case 'toggle':
      case 'next':
      case 'prev':
        command = action;
        break;
      case 'seek': {
        const ms = Math.round(Number(value));
        if (!Number.isFinite(ms) || ms < 0) return false;
        command = `seek:${ms}`;
        break;
      }
      default:
        return false;
    }

    try {
      fs.writeFileSync(this.commandFile, command + '\n', 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  /* ------------------------- снимок для UI -------------------------- */

  getSnapshot() {
    const state = this.state;
    const artwork = state && state.trackKey
      ? this.artworkCache.get(state.trackKey) || null
      : null;

    return { state, artwork };
  }
}

/* Обложка, которую PowerShell вытащил из SMTC.
 * Проверяем, что путь лежит внутри userData, и определяем MIME по магии. */
async function readArtworkFile(file, commandDir) {
  if (!file || !commandDir) return null;

  const base = path.resolve(commandDir) + path.sep;
  const resolved = path.resolve(file);

  if (!resolved.startsWith(base)) return null;

  const bytes = await fs.promises.readFile(resolved);
  if (!bytes || bytes.length < 16 || bytes.length > 3 * 1024 * 1024) return null;

  let mime = 'image/jpeg';
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    mime = 'image/png';
  } else if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    mime = 'image/gif';
  } else if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45) {
    mime = 'image/webp';
  } else if (bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  return `data:${mime};base64,${bytes.toString('base64')}`;
}

/* ------------------- загрузка обложки: iTunes → Deezer -------------- */

const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;

/* Скачиваем картинку и превращаем в data URL.
 * IPC не умеет передавать бинарные данные напрямую, а base64 в img-src
 * разрешён политикой CSP. Ограничение размера защищает от гигантских
 * обложек в 4K из некоторых каталогов. */
async function fetchImageAsDataUrl(url) {
  if (!url) return null;

  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return null;

  const type = (response.headers.get('content-type') || 'image/jpeg').split(';')[0];
  if (!type.startsWith('image/')) return null;

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_IMAGE_BYTES) return null;

  return `data:${type};base64,${bytes.toString('base64')}`;
}

/* iTunes хорошо знает западную музыку, но часто пуст для русских
 * исполнителей и лейблов, которых нет в Apple Music. */
async function fetchItunesArtworkDataUrl(title, artist, album) {
  const term = [artist, title].filter(Boolean).join(' ').trim() || title;
  if (!term) return null;

  const searchUrl =
    'https://itunes.apple.com/search?entity=song&limit=6&term=' +
    encodeURIComponent(term);

  const searchRes = await fetch(searchUrl, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' }
  });

  if (!searchRes.ok) return null;

  const json = await searchRes.json();
  const results = Array.isArray(json.results) ? json.results : [];
  const best = pickBestResult(results, title, artist, album);
  if (!best) return null;

  const rawUrl = best.artworkUrl600 || best.artworkUrl100;
  if (!rawUrl) return null;

  // iTunes отдаёт 100x100bb.jpg — заменяем на 600x600, чтобы обложка
  // не мылилась в развёрнутом виде.
  const imageUrl = String(rawUrl)
    .replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/600x600bb.$1')
    .replace('/100x100bb.', '/600x600bb.');

  return fetchImageAsDataUrl(imageUrl);
}

/* Выбираем наиболее похожий результат Deezer. */
function pickBestDeezerResult(results, title, artist, album) {
  const nTitle = normalize(title);
  const nArtist = normalize(artist);
  const nAlbum = normalize(album);

  let best = null;
  let bestScore = -1;

  for (const item of results) {
    if (!item || !item.album) continue;

    let score = 0;
    const track = normalize(item.title);
    const band = normalize(item.artist?.name);
    const record = normalize(item.album?.title);

    if (nTitle && track.includes(nTitle)) score += 6;
    else if (nTitle && nTitle.includes(track) && track.length > 3) score += 2;
    if (nArtist && band.includes(nArtist)) score += 4;
    else if (nArtist && nArtist.includes(band) && band.length > 2) score += 1;
    if (nAlbum && record.includes(nAlbum)) score += 1;

    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  // Только совпадение исполнителя (4) — это обычно другой трек.
  // Принимаем результат, лишь если совпало название (6+).
  if (bestScore < 6) return null;

  return best;
}

/* Deezer — вторая попытка: у него шире каталог русскоязычной музыки. */
async function fetchDeezerArtworkDataUrl(title, artist, album) {
  const term = [artist, title].filter(Boolean).join(' ').trim() || title;
  if (!term) return null;

  const searchUrl =
    'https://api.deezer.com/search?limit=6&q=' +
    encodeURIComponent(term);

  const searchRes = await fetch(searchUrl, {
    signal: AbortSignal.timeout(8000),
    headers: { Accept: 'application/json' }
  });

  if (!searchRes.ok) return null;

  const json = await searchRes.json();
  if (!json || json.error) return null;

  const results = Array.isArray(json.data) ? json.data : [];
  const best = pickBestDeezerResult(results, title, artist, album);
  if (!best) return null;

  // cover_big — 500×500: достаточно для обложки 232 px и не слишком
  // тяжёлая для IPC.
  const imageUrl =
    best.album.cover_big ||
    best.album.cover_xl ||
    best.album.cover_medium;

  return fetchImageAsDataUrl(imageUrl);
}

async function fetchArtworkDataUrl(title, artist, album) {
  try {
    const fromItunes = await fetchItunesArtworkDataUrl(title, artist, album);
    if (fromItunes) return fromItunes;
  } catch {
    // Сеть недоступна или Apple вернул мусор — пробуем Deezer.
  }

  try {
    return await fetchDeezerArtworkDataUrl(title, artist, album);
  } catch {
    return null;
  }
}

module.exports = {
  MediaService,
  sourceLabel,
  sourceKind,
  buildTrackUrl,
  isYandexSource,
  buildYandexDeepLink
};
