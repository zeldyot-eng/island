/* Небольшие утилиты музыкального модуля. */

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/* 0:07 / 1:05:32 */
export function formatTime(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* Детерминированный градиент для заглушки обложки. */
export function gradientFor(seed) {
  let hash = 0;
  for (const char of String(seed || '?')) {
    hash = (hash * 31 + char.charCodeAt(0)) % 360;
  }

  const h = hash;
  return `linear-gradient(145deg, hsl(${h} 48% 28%), hsl(${(h + 38) % 360} 42% 14%))`;
}

/* Дружелюбное имя источника, если main его не прислал. */
export function sourceLabel(appId) {
  if (!appId) return 'Система';

  const id = String(appId).toLowerCase();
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
  if (id.includes('deezer')) return 'Deezer';
  if (id.includes('yandex') || id.includes('яндекс')) return 'Яндекс Музыка';
  if (id.includes('apple') || id.includes('itunes')) return 'Apple Music';

  return String(appId).split('!')[0].replace(/\.exe$/i, '') || 'Система';
}

/* Текст для свёрнутого острова и заголовков. */
export function trackLines(state) {
  if (!state) {
    return { title: 'Ничего не играет', artist: '', album: '' };
  }

  if (state.isAd) {
    return {
      title: 'Реклама',
      artist: 'Метаданные недоступны',
      album: state.album || ''
    };
  }

  return {
    title: state.title || 'Неизвестный трек',
    artist: state.artist || 'Неизвестный исполнитель',
    album: state.album || ''
  };
}
