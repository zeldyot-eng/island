/* ------------------------------------------------------------------ */
/*  yandexMusic.js — лайки Яндекс Музыки без открытия приложения       */
/*                                                                     */
/*  Приложение Яндекс Музыки (Electron) хранит OAuth-токен в своём     */
/*  Local Storage. Токен даёт доступ к тем же ручкам, которыми         */
/*  пользуется само приложение:                                         */
/*    GET  /search?text=…                 — найти трек по метаданным   */
/*    GET  /users/{uid}/likes/tracks      — список лайкнутых треков    */
/*    POST /users/{uid}/likes/tracks/add  — поставить лайк             */
/*    POST /users/{uid}/likes/tracks/{id}/remove — снять лайк          */
/*                                                                     */
/*  SMTC отдаёт только название/исполнителя/альбом и длительность,     */
/*  поэтому трек ищется в каталоге и сверяется по названию, артисту,    */
/*  альбому и длительности. Если токена нет или трек не нашёлся,       */
/*  остров откатывается к старому поведению (открыть приложение).      */
/* ------------------------------------------------------------------ */

const fs = require('fs');
const os = require('os');
const path = require('path');

const API = 'https://api.music.yandex.net';

/* Токены Яндекс Музыки начинаются с «y0_». В Local Storage приложения
 * рядом лежат и другие служебные значения, поэтому берём только этот
 * префикс и проверяем каждый кандидат через /account/status. */
const TOKEN_RE = /y0_[A-Za-z0-9_-]{20,120}/g;

const TOKEN_TTL_MS = 5 * 60 * 1000;   // токен перечитываем нечасто
const LIKED_TTL_MS = 25 * 1000;       // «лайкнут ли» — обновляем периодически
const REQUEST_TIMEOUT_MS = 9000;

/* Папки, куда разные сборки приложения кладут профиль Chromium. */
function profileDirs() {
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');

  return [
    path.join(appData, 'YandexMusic'),
    path.join(appData, 'Яндекс Музыка'),
    path.join(appData, 'Yandex.Music'),
    path.join(local, 'YandexMusic'),
    path.join(local, 'Яндекс Музыка')
  ];
}

function collectTokens(text, out) {
  const matches = String(text || '').match(TOKEN_RE);
  if (matches) for (const token of matches) out.add(token);
}

/* Читаем LevelDB Local Storage как обычные файлы: база может быть занята
 * запущенным приложением, но на чтение это не мешает. */
function readTokens() {
  const tokens = new Set();

  for (const dir of profileDirs()) {
    const leveldb = path.join(dir, 'Local Storage', 'leveldb');
    let files;
    try {
      files = fs.readdirSync(leveldb);
    } catch {
      continue;
    }

    for (const name of files) {
      if (!/\.(ldb|log)$/i.test(name)) continue;

      try {
        const bytes = fs.readFileSync(path.join(leveldb, name));
        collectTokens(bytes.toString('latin1'), tokens);
        collectTokens(bytes.toString('utf16le'), tokens);
      } catch {
        // Файл переписывается приложением — просто пропускаем.
      }
    }
  }

  return [...tokens];
}

async function apiRequest(token, endpoint, { method = 'GET' } = {}) {
  const response = await fetch(API + endpoint, {
    method,
    headers: {
      Authorization: `OAuth ${token}`,
      Accept: 'application/json'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (!response.ok) {
    const error = new Error(`yandex-api ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return response.json();
}

/* Нормализация для сравнения названий: регистр, пунктуация, фиты. */
function normalize(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function trackArtists(track) {
  return (track.artists || []).map((item) => item.name).join(' ');
}

function trackAlbums(track) {
  return (track.albums || []).map((item) => item.title).join(' ');
}

/* Насколько кандидат из каталога похож на трек из SMTC.
 * Возвращает -1, если название вообще не совпало. */
function scoreCandidate(track, want) {
  const title = normalize(track.title);
  const artist = normalize(trackArtists(track));
  const album = normalize(trackAlbums(track));

  let score = 0;

  if (want.title && title === want.title) score += 10;
  else if (want.title && title.includes(want.title)) score += 6;
  else if (want.title && want.title.includes(title) && title.length > 3) score += 3;
  else return -1;

  if (want.artist && artist.includes(want.artist)) score += 5;
  else if (want.artist && want.artist.includes(artist) && artist.length > 2) score += 2;

  if (want.album && album.includes(want.album)) score += 1;

  if (want.durationMs > 0) {
    const delta = Math.abs((Number(track.durationMs) || 0) - want.durationMs);
    if (delta <= 2000) score += 4;
    else if (delta <= 6000) score += 2;
    else if (delta > 20000) score -= 3;
  }

  return score;
}

class YandexMusicService {
  constructor({ onInfo } = {}) {
    this.onInfo = onInfo;

    this.token = null;
    this.tokenAt = 0;
    this.uid = null;

    this.liked = null;       // Set<string> лайкнутых треков
    this.likedAt = 0;
    this.likedUid = null;

    this.resolved = null;    // { trackKey, trackId, liked, likedAt, supported }
    this.resolving = null;   // trackKey, который сейчас ищется
    this.busy = false;
  }

  /* --------------------------- токен ------------------------------- */

  async resolveToken(force = false) {
    if (!force && this.token && Date.now() - this.tokenAt < TOKEN_TTL_MS) {
      return this.token;
    }

    const candidates = readTokens();

    for (const token of candidates) {
      try {
        const data = await apiRequest(token, '/account/status');
        const uid = Number(data && data.result && data.result.account && data.result.account.uid);
        if (uid > 0) {
          this.token = token;
          this.uid = uid;
          this.tokenAt = Date.now();
          return token;
        }
      } catch {
        // Токен устарел или не подходит — пробуем следующий.
      }
    }

    this.token = null;
    this.tokenAt = Date.now();
    return null;
  }

  /* ------------------------- лайкнутые ---------------------------- */

  async likedSet(token, uid, force = false) {
    if (
      !force &&
      this.liked &&
      this.likedUid === uid &&
      Date.now() - this.likedAt < LIKED_TTL_MS
    ) {
      return this.liked;
    }

    const data = await apiRequest(token, `/users/${uid}/likes/tracks`);
    const list =
      (data && data.result && data.result.library && data.result.library.tracks) ||
      (data && data.result && data.result.tracks) ||
      [];

    /* Ручка отдаёт массив объектов { id, albumId, timestamp }, а не
     * массив id — раньше здесь получался Set из «[object Object]». */
    this.liked = new Set(
      (Array.isArray(list) ? list : [])
        .map((item) => (item && typeof item === 'object' ? item.id : item))
        .filter((id) => id !== null && id !== undefined && id !== '')
        .map(String)
    );
    this.likedAt = Date.now();
    this.likedUid = uid;
    return this.liked;
  }

  /* --------------------------- поиск ------------------------------ */

  async findTrack(token, state) {
    const want = {
      title: normalize(state.title),
      artist: normalize(state.artist),
      album: normalize(state.album),
      durationMs: Number(state.durationMs) || 0
    };

    if (!want.title) return null;

    const query = [state.artist, state.title].filter(Boolean).join(' ').trim();
    if (!query) return null;

    const data = await apiRequest(
      token,
      `/search?text=${encodeURIComponent(query)}&type=all&page=0`
    );

    const results =
      (data && data.result && data.result.tracks && data.result.tracks.results) || [];

    let best = null;
    let bestScore = 8; // нужен не только точный заголовок, но и второй признак

    for (const track of results) {
      if (!track || !track.id || track.available === false) continue;

      const score = scoreCandidate(track, want);
      if (score > bestScore) {
        bestScore = score;
        best = track;
      }
    }

    return best;
  }

  /* --------------------------- состояние --------------------------- */

  emit(state) {
    if (typeof this.onInfo !== 'function') return;

    const info = this.resolved && this.resolved.trackKey === state.trackKey
      ? this.resolved
      : null;

    this.onInfo(state.trackKey, {
      supported: !!(info && info.supported),
      liked: !!(info && info.liked),
      busy: this.busy,
      trackId: info ? info.trackId : null
    });
  }

  /* Вызывается mediaService при каждом обновлении трека. Внутри —
   * троттлинг: каталог ищем один раз на трек, список лайков обновляем
   * раз в LIKED_TTL_MS, чтобы лайк, поставленный в приложении, тоже
   * отражался в острове. */
  async prepare(state) {
    if (!state || !state.trackKey) return;

    if (!state.isYandex || state.isAd) {
      this.resolved = null;
      this.emit(state);
      return;
    }

    const key = state.trackKey;
    const current = this.resolved && this.resolved.trackKey === key ? this.resolved : null;

    if (current) {
      if (!current.supported || Date.now() - current.likedAt < LIKED_TTL_MS) return;

      // Трек тот же — обновляем только признак «лайкнут».
      try {
        const token = await this.resolveToken();
        if (!token) return;
        const liked = await this.likedSet(token, this.uid);
        current.liked = liked.has(String(current.trackId));
        current.likedAt = Date.now();
        this.emit(state);
      } catch {}
      return;
    }

    if (this.resolving === key) return;
    this.resolving = key;

    try {
      const token = await this.resolveToken();
      if (!token) {
        this.resolved = { trackKey: key, trackId: null, supported: false, liked: false, likedAt: Date.now() };
        return;
      }

      const track = await this.findTrack(token, state);
      if (!track) {
        this.resolved = { trackKey: key, trackId: null, supported: false, liked: false, likedAt: Date.now() };
        return;
      }

      let liked = false;
      try {
        liked = (await this.likedSet(token, this.uid)).has(String(track.id));
      } catch {}

      this.resolved = {
        trackKey: key,
        trackId: track.id,
        supported: true,
        liked,
        likedAt: Date.now()
      };
    } catch (error) {
      if (error && error.status === 401) this.token = null;
      this.resolved = { trackKey: key, trackId: null, supported: false, liked: false, likedAt: Date.now() };
    } finally {
      this.resolving = null;
      this.emit(state);
    }
  }

  /* Поставить/снять лайк. Возвращает { ok, supported, liked }. */
  async toggle(state) {
    if (!state || !state.trackKey || !state.isYandex) {
      return { ok: false, supported: false, liked: false };
    }

    const token = await this.resolveToken();
    if (!token) return { ok: false, supported: false, liked: false };

    let info = this.resolved && this.resolved.trackKey === state.trackKey ? this.resolved : null;

    if (!info || !info.trackId) {
      await this.prepare(state);
      info = this.resolved && this.resolved.trackKey === state.trackKey ? this.resolved : null;
    }

    if (!info || !info.trackId) {
      return { ok: false, supported: false, liked: false };
    }

    if (this.busy) {
      return { ok: false, supported: true, liked: info.liked, busy: true };
    }

    this.busy = true;
    this.emit(state);

    const id = String(info.trackId);
    const next = !info.liked;

    try {
      if (next) {
        await apiRequest(token, `/users/${this.uid}/likes/tracks/add?track-id=${encodeURIComponent(id)}`, {
          method: 'POST'
        });
      } else {
        await apiRequest(
          token,
          `/users/${this.uid}/likes/tracks/${encodeURIComponent(id)}/remove`,
          { method: 'POST' }
        );
      }

      info.liked = next;
      info.likedAt = Date.now();

      if (this.liked) {
        if (next) this.liked.add(id);
        else this.liked.delete(id);
      }

      return { ok: true, supported: true, liked: next };
    } catch (error) {
      if (error && error.status === 401) this.token = null;
      return { ok: false, supported: true, liked: info.liked };
    } finally {
      this.busy = false;
      this.emit(state);
    }
  }
}

module.exports = { YandexMusicService };
