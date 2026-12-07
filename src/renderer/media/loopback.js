/* ------------------------------------------------------------------ */
/*  loopback.js — системный звук для анализа бита                     */
/*                                                                     */
/*  В Electron системный звук захватывается через getDisplayMedia.    */
/*  Главный процесс подставляет первый экран и просит audio:'loopback'*/
/*  — это и есть WASAPI loopback. Видеодорожку сразу останавливаем:    */
/*  она нужна только как «пропуск» для аудиозахвата.                   */
/* ------------------------------------------------------------------ */

let analyserPromise = null;
let session = null;

async function startLoopback() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    throw new Error('getDisplayMedia недоступен');
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: true
  });

  const audioTracks = stream.getAudioTracks();
  if (!audioTracks.length) {
    stream.getTracks().forEach((track) => track.stop());
    throw new Error('Loopback-аудио не найдено');
  }

  // Видео не нужно. Останавливаем, чтобы не тратить ресурсы на кодирование.
  stream.getVideoTracks().forEach((track) => track.stop());

  const audioStream = new MediaStream(audioTracks);
  const audioContext = new AudioContext({ latencyHint: 'interactive' });

  try {
    await audioContext.resume();
  } catch {}

  const source = audioContext.createMediaStreamSource(audioStream);
  const analyser = audioContext.createAnalyser();

  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  analyser.minDecibels = -95;
  analyser.maxDecibels = -15;

  // К destination не подключаем: иначе получим эхо.
  source.connect(analyser);

  session = { stream, audioStream, audioContext, analyser };
  return session;
}

/* Один захват на всё приложение. */
export function getLoopbackAnalyser() {
  if (!analyserPromise) {
    analyserPromise = startLoopback().catch((error) => {
      analyserPromise = null;
      throw error;
    });
  }
  return analyserPromise;
}

export function isLoopbackReady() {
  return !!session;
}

export function stopLoopback() {
  if (!session) return;

  try { session.stream.getTracks().forEach((track) => track.stop()); } catch {}
  try { session.audioStream.getTracks().forEach((track) => track.stop()); } catch {}
  try { session.audioContext.close(); } catch {}

  session = null;
  analyserPromise = null;
}
