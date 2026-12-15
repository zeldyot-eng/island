const {
  app, BrowserWindow, Menu, ipcMain, screen, globalShortcut, shell,
  desktopCapturer, session, powerMonitor, dialog
} = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { execFile, execFileSync, spawn } = require('child_process');

/* Установленная и dev-копия делят одну папку данных (%APPDATA%),
 * чтобы настройки, кэш обложек и состояние пережили установку. */
if (app.isPackaged) {
  try {
    app.setPath('userData', path.join(app.getPath('appData'), 'dynamic-island-app'));
  } catch {}
}

/* Аварийный лог: если приложение падает на чужом ПК, пользователь может
 * прислать %APPDATA%\dynamic-island-app\crash.log. */
function logCrash(tag, detail) {
  try {
    const file = path.join(app.getPath('userData'), 'crash.log');
    try { if (fs.statSync(file).size > 1024 * 1024) fs.truncateSync(file, 0); } catch {}
    const line = new Date().toISOString() + ' ' + tag + ': ' +
      (detail && detail.stack ? detail.stack : String(detail)) + '\r\n';
    fs.appendFileSync(file, line);
  } catch {}
}

process.on('uncaughtException', (err) => logCrash('uncaughtException', err));
process.on('unhandledRejection', (err) => logCrash('unhandledRejection', err));

const { MediaService, buildTrackUrl, isYandexSource, buildYandexDeepLink } = require('./src/main/mediaService');
const { YandexMusicService } = require('./src/main/yandexMusic');
const { DropletService, DEFAULT_SETTINGS } = require('./src/main/dropletService');
const { ActivityService } = require('./src/main/activityService');
const { UpdateService } = require('./src/main/updateService');

const ISLAND_DEMO = process.env.ISLAND_DEMO === '1';

const WIN_W = 720;
const WIN_H = 640;

/* Нижняя панель задач: окно шире самой полосы — запас под тени и
 * поповеры, которые раскрываются вверх. */
const DOCK_W = 720;
const DOCK_H = 620;
const DOCK_EDGE = 4;               // полоса у нижнего края экрана
const DOCK_HIDE_MS = 550;          // задержка автоскрытия
const DOCK_REVEAL_MS = 700;        // пауза после закрытия, чтобы не мигал

/* Если окно приложения на мгновение исчезло из перечисления (анимация
 * сворачивания, заморозка Electron-окна), кнопку на панели не убираем
 * сразу — держим последнее состояние ещё столько миллисекунд. */
const TASKBAR_GRACE_MS = 3500;

/* Курсор для обоих «сквозных» окон (остров и панель) опрашивает один
 * общий таймер. Два отдельных 100-мс цикла удваивали обращения к
 * getCursorScreenPoint/getPrimaryDisplay без всякой пользы. */
const CURSOR_POLL_MS = 100;

/* ------------------------------------------------------------------ */
/*  audiotool.exe — нативный помощник панели задач                    */
/*  Собирается из media/audiotool.cs при первом запуске, если готовый  */
/*  exe отсутствует или старше исходника.                             */
/* ------------------------------------------------------------------ */

const TOOL_SOURCE = path.join(__dirname, 'media', 'audiotool.cs');
const TOOL_BUNDLED = path.join(__dirname, 'media', 'audiotool.exe');
const TOOL_COMPILED = path.join(app.getPath('userData'), 'audiotool.exe');

const CSC_CANDIDATES = [
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'),
  path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe')
];

let toolPromise = null;

function execFileAsync(file, args, options) {
  return new Promise((resolve) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: stdout || '', stderr: stderr || '', error });
    });
  });
}

function isFresh(file, sourceTime) {
  try {
    return fs.existsSync(file) && fs.statSync(file).mtimeMs >= sourceTime;
  } catch {
    return false;
  }
}

function ensureTool() {
  if (toolPromise) return toolPromise;

  toolPromise = (async () => {
    let sourceTime = 0;
    try { sourceTime = fs.statSync(TOOL_SOURCE).mtimeMs; } catch {}

    if (isFresh(TOOL_BUNDLED, sourceTime)) return TOOL_BUNDLED;
    if (isFresh(TOOL_COMPILED, sourceTime)) return TOOL_COMPILED;

    for (const csc of CSC_CANDIDATES) {
      if (!fs.existsSync(csc)) continue;
      const result = await execFileAsync(
        csc,
        ['/nologo', '/out:' + TOOL_COMPILED, '/r:System.Management.dll', '/r:System.Drawing.dll', TOOL_SOURCE],
        { windowsHide: true, encoding: 'utf8', timeout: 90000 }
      );
      if (result.ok && fs.existsSync(TOOL_COMPILED)) return TOOL_COMPILED;
    }

    // Компиляция не удалась — используем хотя бы старый готовый exe.
    return fs.existsSync(TOOL_BUNDLED) ? TOOL_BUNDLED : null;
  })();

  return toolPromise;
}

async function runTool(args, timeout = 5000) {
  const tool = await ensureTool();
  if (!tool) return { ok: false, stdout: '', stderr: '' };

  return execFileAsync(tool, args, {
    windowsHide: true,
    encoding: 'utf8',
    timeout,
    maxBuffer: 2 * 1024 * 1024
  });
}

function parseToolStatus(stdout) {
  const map = {};

  for (const line of (stdout || '').split(/\r?\n/)) {
    const at = line.indexOf('=');
    if (at <= 0) continue;
    map[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }

  const number = (value) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : -1;
  };

  return {
    volume: number(map.volume),
    muted: map.muted === '1',
    brightness: number(map.brightness),
    battery: number(map.battery),
    charging: map.charging === '1',
    network: map.network || 'none',
    online: map.online === '1',
    foreground: number(map.foreground)
  };
}

/* ------------------------------------------------------------------ */
/*  Оболочка Windows: настоящая панель задач + значки рабочего стола   */
/*                                                                     */
/*  Своей панели у острова больше нет: используем штатную панель       */
/*  Windows. Мы показываем её, включаем нативное автоскрытие (Windows  */
/*  сама плавно убирает полосу и выезжает при наведении на нижний      */
/*  край), прячем лишние кнопки (поиск, Task View, новости) и          */
/*  центрируем значки запущенных программ через отдельный процесс      */
/*  centerloop (аналог TaskbarX). Значки рабочего стола по-прежнему    */
/*  можно скрыть тумблером — это делает команда shell (режим панели 2).*/
/* ------------------------------------------------------------------ */

let shellDesired = { autoHide: true, icons: false, align: 'center' };
let shellIconsOwned = false;        // значки скрыли мы — вернём при выходе
let shellAppliedOnce = false;       // первое применение — принудительно
let shellTimer = null;
let shellQueue = Promise.resolve();
let centerChild = null;             // процесс непрерывного центрирования
let centerMode = null;              // текущий режим цикла: center | left
let centerCleanupDone = false;      // осиротевшие centerloop уже убраны

function shellToolPath() {
  if (fs.existsSync(TOOL_BUNDLED)) return TOOL_BUNDLED;
  if (fs.existsSync(TOOL_COMPILED)) return TOOL_COMPILED;
  return null;
}

function taskbarStateFile() {
  return path.join(app.getPath('userData'), 'taskbar-state.txt');
}

/* Убираем «осиротевшие» процессы centerloop от прошлых запусков/обновлений.
 * Если их не убить, они дерутся с нашим циклом и значки начинают быстро
 * летать влево-вправо (остаётся и «left», и «center» одновременно). */
function killStrayCenterLoops() {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    try {
      const ps = spawn('powershell', [
        '-NoProfile', '-NonInteractive', '-Command',
        "Get-CimInstance Win32_Process -Filter \"Name='audiotool.exe'\" | " +
        "Where-Object { $_.CommandLine -match 'centerloop' } | " +
        "ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue } catch {} }"
      ], { windowsHide: true, stdio: 'ignore' });
      ps.on('exit', finish);
      ps.on('error', finish);
      setTimeout(finish, 4000);
    } catch {
      finish();
    }
  });
}

/* Непрерывное выравнивание значков: отдельный лёгкий процесс, который
 * каждые ~200 мс переставляет группу иконок по центру (или возвращает
 * к левому краю). Так значки остаются на месте, когда открываются и
 * закрываются окна. Режим задаётся настройкой taskbarAlign. */
function startCenterLoop(mode) {
  const target = mode === 'left' ? 'left' : 'center';

  // Уже крутим нужный режим — ничего не трогаем.
  if (centerChild && !centerChild.killed && centerMode === target) return;

  // Режим сменился — перезапускаем процесс с новым аргументом.
  stopCenterLoop();

  const tool = shellToolPath();
  if (!tool) return;

  try {
    // Передаём свой PID: если остров завершится/обновится, помощник сам
    // выйдет и не останется висеть в фоне.
    const child = spawn(tool, ['centerloop', target, String(process.pid)], {
      windowsHide: true,
      stdio: 'ignore'
    });
    centerChild = child;
    centerMode = target;
    // Важно: обработчики привязаны к конкретному child. Иначе «exit»
    // старого процесса обнулял бы ссылку на новый и приводил к запуску
    // второго цикла (и значки начинали летать).
    child.on('exit', () => {
      if (centerChild === child) { centerChild = null; centerMode = null; }
    });
    child.on('error', () => {
      if (centerChild === child) { centerChild = null; centerMode = null; }
    });
  } catch {
    centerChild = null;
    centerMode = null;
  }
}

function stopCenterLoop() {
  if (!centerChild) return;
  try { centerChild.kill(); } catch {}
  centerChild = null;
  centerMode = null;
}

/* Применяем настройки оболочки: панель задач всегда настоящая и видимая,
 * меняем только автоскрытие и видимость значков рабочего стола. */
async function applyShellState(settings) {
  const desired = {
    autoHide: !(settings && settings.autoHideTaskbar === false),
    icons: !!(settings && settings.hideDesktopIcons),
    align: settings && settings.taskbarAlign === 'left' ? 'left' : 'center'
  };

  const stateFile = taskbarStateFile();

  // Принудительный переподключатель нужен при первом применении и при
  // переходе «выкл → вкл»: одиночный SETSTATE иногда «включает» флаг без
  // реального скрытия. При повторных применениях (watchdog) не трогаем,
  // чтобы панель не мигала.
  const force = !shellAppliedOnce || (!shellDesired.autoHide && desired.autoHide);

  shellDesired = desired;

  // Панель могла остаться скрытой прошлой версией — показываем её.
  await runTool(['taskbar-show'], 7000);
  // Прячем поиск, Task View и «Новости и интересы».
  await runTool(['taskbar-config'], 7000);
  // Нативное автоскрытие (Windows хранит исходный режим в stateFile).
  await runTool(
    ['taskbar-autohide', desired.autoHide ? '1' : '0', stateFile,
      force ? 'force' : ''],
    7000
  );

  // Значки рабочего стола: 0 — показать, 1 — скрыть, 2 — не трогать.
  const iconsArg = desired.icons ? '1' : '0';
  await runTool(['shell', '2', iconsArg, stateFile], 7000);
  shellIconsOwned = desired.icons;

  shellAppliedOnce = true;

  // Один раз перед первым запуском цикла убираем осиротевшие процессы,
  // иначе старый «left» и новый «center» будут дёргать значки одновременно.
  if (!centerCleanupDone) {
    centerCleanupDone = true;
    await killStrayCenterLoops();
  }

  startCenterLoop(desired.align);
  startShellWatchdog();
}

/* Вызовы могут прийти подряд (два тумблера) — применяем по очереди. */
function queueShell(settings) {
  shellQueue = shellQueue
    .then(() => applyShellState(settings))
    .catch(() => {});
  return shellQueue;
}

function startShellWatchdog() {
  if (shellTimer) return;

  // Explorer иногда пересоздаёт панель после смены темы/масштаба — тогда
  // слетают автоскрытие и конфиг кнопок. Проверяем редко, чтобы не гонять
  // лишние процессы (центрирование и так держит отдельный centerloop).
  shellTimer = setInterval(() => {
    if (!shellDesired.autoHide && !shellDesired.icons && shellDesired.align === 'left') {
      stopShellWatchdog();
      return;
    }

    const stateFile = taskbarStateFile();
    runTool(['taskbar-config'], 7000).catch(() => {});
    runTool(['taskbar-autohide', shellDesired.autoHide ? '1' : '0', stateFile], 7000).catch(() => {});
    runTool(['shell', '2', shellDesired.icons ? '1' : '0', stateFile], 7000).catch(() => {});
    startCenterLoop(shellDesired.align);
  }, 30000);
}

function stopShellWatchdog() {
  if (!shellTimer) return;
  clearInterval(shellTimer);
  shellTimer = null;
}

/* Синхронно возвращаем панель и значки при выходе: приложение могло
 * упасть или закрыться, пока они изменены. */
function restoreShellSync() {
  stopCenterLoop();

  let stateFile = '';
  try { stateFile = taskbarStateFile(); } catch {}

  const tool = shellToolPath();
  if (tool) {
    // Автоскрытие выключаем (если файла состояния нет — команда ничего не
    // делает). Панель возвращается в исходный режим.
    try {
      execFileSync(tool, ['taskbar-autohide', '0', stateFile],
        { windowsHide: true, timeout: 4000 });
    } catch {
      // Панель всё равно вернётся при следующем запуске острова.
    }

    if (shellIconsOwned) {
      try {
        execFileSync(tool, ['shell', '2', '0', stateFile], {
          windowsHide: true, timeout: 4000
        });
      } catch {}
    }
  }

  shellIconsOwned = false;
  shellDesired = { autoHide: true, icons: false, align: 'center' };
  stopShellWatchdog();
}

// Последняя страховка на случай штатного выхода без will-quit.
process.on('exit', restoreShellSync);

const windowIconCache = new Map();

const EDGE_CANDIDATES = [
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe')
];

function edgeExecutable() {
  for (const candidate of EDGE_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/* Одна строка audiotool windows:
 * hwnd US pid US processName US exePath US title
 * Группируем окна по приложению, как это делает панель задач Windows. */
async function cachedWindowIcon(exe) {
  if (!exe) return null;
  const key = exe.toLowerCase();
  if (!windowIconCache.has(key)) {
    windowIconCache.set(key, iconFor(exe));
  }
  return windowIconCache.get(key);
}

async function buildTaskbar() {
  const [windowsResult, statusResult, trayResult] = await Promise.all([
    runTool(['windows', String(process.pid)]),
    runTool(['status', String(process.pid)]),
    runTool(['tray'])
  ]);

  // Клик по панели ненадолго делает foreground нашим окном, поэтому
  // запоминаем последнее чужое окно — оно и есть «активное приложение».
  const status = parseToolStatus(statusResult.stdout);
  if (status.foreground > 0) {
    lastAppForeground = status.foreground;
    lastAppForegroundAt = Date.now();
  }

  const groups = new Map();

  for (const line of (windowsResult.stdout || '').split(/\r?\n/)) {
    if (!line) continue;

    const parts = line.split('\u001f');
    if (parts.length < 5) continue;

    const [hwndRaw, pidRaw, name, exe, title] = parts;
    const hwnd = Number(hwndRaw);
    if (!Number.isFinite(hwnd) || hwnd <= 0) continue;

    const key = (exe || name).toLowerCase() || String(pidRaw);
    let group = groups.get(key);

    if (!group) {
      group = {
        id: key,
        hwnd,
        hwnds: [],
        pid: Number(pidRaw) || 0,
        name,
        exe,
        title,
        count: 0,
        icon: null,
        windows: []
      };
      groups.set(key, group);
    }

    group.count += 1;
    group.hwnds.push(hwnd);
    // Окна группы в z-порядке: первое — самое верхнее, его и активируем.
    group.windows.push({ hwnd, pid: Number(pidRaw) || 0, title });
    if (group.windows.length === 1) group.title = title;
  }

  // Панель задач показывает столько групп, сколько поместится; панель окон
  // получает их все, поэтому ни одно открытое окно не теряется.
  // Порядок кнопок фиксируем при первом появлении приложения: активация,
  // сворачивание и z-порядок окон больше не переставляют кнопки местами.
  // Закрытое приложение просто исчезает из выдачи, но его место в очереди
  // сохраняется, поэтому кнопки не «прыгают» даже при кратком пропадании окна.
  const now = Date.now();
  for (const [id, group] of groups) taskbarRecent.set(id, { group, at: now });
  for (const [id, entry] of taskbarRecent) {
    if (now - entry.at > TASKBAR_GRACE_MS) taskbarRecent.delete(id);
  }
  // Явно закрытые окна гасим сразу, без антимерцающего «хвоста».
  for (const [hwnd, at] of taskbarClosed) {
    if (now - at > 10000) taskbarClosed.delete(hwnd);
  }
  // Окно снова на экране — значит закрытие не состоялось, снимаем метку.
  for (const group of groups.values()) {
    for (const hwnd of (group.hwnds.length ? group.hwnds : [group.hwnd])) {
      taskbarClosed.delete(hwnd);
    }
  }
  const allClosed = (group) => {
    const list = (group.hwnds && group.hwnds.length) ? group.hwnds : [group.hwnd];
    return list.length > 0 && list.every((hwnd) => taskbarClosed.has(hwnd));
  };

  const known = new Set(taskbarOrder);
  for (const id of taskbarRecent.keys()) {
    if (!known.has(id)) {
      known.add(id);
      taskbarOrder.push(id);
    }
  }

  const windows = taskbarOrder
    .map((id) => groups.get(id) || (allClosed(taskbarRecent.get(id)?.group || {})
      ? null
      : taskbarRecent.get(id)?.group))
    .filter(Boolean)
    .slice(0, 40);

  await Promise.all(windows.map(async (item) => {
    item.icon = await cachedWindowIcon(item.exe);
  }));

  /* Скрытые значки системного трея: hwnd US pid US uid US callback US name US exe US title.
   * Это те же значки, что Windows показывает по кнопке ^, включая системные. */
  const background = [];
  const seenTray = new Set();

  for (const line of (trayResult.stdout || '').split(/\r?\n/)) {
    if (!line) continue;

    const parts = line.split('\u001f');
    if (parts.length < 7) continue;

    const [hwndRaw, pidRaw, uidRaw, callbackRaw, name, exe, title] = parts;
    const hwnd = Number(hwndRaw) || 0;
    const pid = Number(pidRaw) || 0;
    const uid = Number(uidRaw) || 0;
    const callback = Number(callbackRaw) || 0;

    if (!title && !exe) continue;

    const key = `${pid}:${uid}:${hwnd}:${callback}`;
    if (seenTray.has(key)) continue;
    seenTray.add(key);

    background.push({
      id: 'tray:' + key,
      hwnd,
      pid,
      uid,
      callback,
      name: name || 'Приложение',
      exe: exe || '',
      title: title || name || 'Скрытый значок',
      icon: null
    });
  }

  const trayItems = background.slice(0, 40);
  await Promise.all(trayItems.map(async (item) => {
    item.icon = await cachedWindowIcon(item.exe);
  }));

  return {
    windows,
    background: trayItems,
    status
  };
}

let win = null;
let dataPromise = null;
let lastIgnore = null;
let lastAppForeground = 0;          // foreground до клика по нашей панели
let lastAppForegroundAt = 0;        // когда это окно было активным
let gameForeground = 0;             // окно игры: к нему возвращаем фокус
let taskbarOrder = [];              // порядок кнопок: приложения не переезжают
let taskbarRecent = new Map();      // последнее состояние групп (антимерцание)
let taskbarClosed = new Map();      // hwnd, закрытые явно (не держим в grace)
let mediaService = null;
let yandexMusic = null;
let dropletService = null;
let activityService = null;
let updateService = null;
let islandHidden = false;
let gameMode = false;              // активно полноэкранное приложение (игра/видео)
let manualHidden = false;          // остров скрыт вручную (Ctrl+Alt+I)
let islandPanelMode = false;       // остров открыт вручную поверх игры как панель
let fullscreenTimer = null;

/* Режим «отошёл»: долгое отсутствие ввода (смотрит видео / отошёл) —
 * остров плавно сжимается в тонкую полоску у самого верха экрана. */
let idleTimer = null;
let idleState = false;
let lastIdleSent = null;
const IDLE_THRESHOLD_SEC = Number(process.env.ISLAND_IDLE_SEC) > 0
  ? Number(process.env.ISLAND_IDLE_SEC)
  : 60;                            // сколько секунд без ввода считаем «отошёл»
const IDLE_POLL_MS = 500;          // опрос простоя (быстрый возврат при вводе)

/* Нижняя панель задач — отдельное окно, всегда поверх остальных.
 * Полоса живёт в рендерере, а main только показывает/скрывает её по
 * положению курсора и переключает click-through по кликабельной зоне. */
let dock = null;
let dockHitbox = null;             // { left, top, width, height } в координатах окна
let dockShown = false;             // полоса видима/интерактивна
let dockHiding = false;            // проигрывается анимация закрытия
let dockSticky = false;            // раскрыта хоткеем — не скрывать сама
let dockPinned = false;            // открыт поповер — дольше держим
let dockLeaveAt = 0;
let dockAwaitHover = false;        // в игре ждём, пока курсор дойдёт до панели
let dockShownAt = 0;               // когда панель показалась (для blur-защиты)
let dockRevealAfter = 0;
let dockSuppressReveal = false;    // после ручного закрытия ждём уход курсора
let dockLastIgnore = null;
let dockHideTimer = null;          // страховка: окно гасим после анимации

/* Анимация закрытия: окно прячется только после ответа рендерера.
 * Таймер — страховка, если рендерер почему-то не ответил. */
let visibilityTimer = null;
let pendingQuit = false;

/* После запуска приложения или подъёма чужого окна фокус уходит из
 * острова, и он сворачивался бы раньше, чем пользователь увидит
 * результат. На это время blur игнорируется. */
let islandBlurGuardUntil = 0;

function guardIslandBlur(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value <= 0) return;
  islandBlurGuardUntil = Math.max(islandBlurGuardUntil, Date.now() + Math.min(value, 15000));
}

/*
 * Зона острова, в которой окно принимает клики.
 * Рендерер сообщает её при каждой смене состояния/вида, потому что
 * свёрнутый плеер, развёрнутый плеер и меню «Пуск» имеют разный размер.
 */
let islandHitbox = { width: 248, height: 44, top: 14 };

// WebAudio должен стартовать без клика: пульсация включается сразу.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

/* ------------------------------------------------------------------ */
/*  Сбор данных: ярлыки меню «Пуск», UWP-приложения, недавние файлы   */
/* ------------------------------------------------------------------ */

const START_DIRS = [
  path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
  path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs')
];

function collectShortcuts(dir) {
  const out = [];

  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.lnk$/i.test(entry.name)) {
        out.push({
          name: entry.name.replace(/\.lnk$/i, ''),
          file: full
        });
      }
    }
  };

  walk(dir);
  return out;
}

function getStartApps() {
  const script =
    '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; ' +
    'Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress';

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, encoding: 'utf8', timeout: 20000, maxBuffer: 8 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return resolve([]);
        try {
          const parsed = JSON.parse((stdout || '').trim() || '[]');
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          resolve([]);
        }
      }
    );
  });
}

const fileIconCache = new Map();

/* Иконки берём у Shell через audiotool: Electron getFileIcon для exe
 * нередко возвращает общую «иконку приложения», а SHGetFileInfo — настоящую. */
async function shellIcon(filePath) {
  if (!filePath) return null;
  const key = filePath.toLowerCase();
  if (fileIconCache.has(key)) return fileIconCache.get(key);

  const result = await runTool(['icon', filePath], 9000);
  const base64 = result.ok ? (result.stdout || '').trim() : '';
  const icon = base64 ? 'data:image/png;base64,' + base64 : null;
  fileIconCache.set(key, icon);
  return icon;
}

async function iconFor(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;

  const icon = await shellIcon(filePath);
  if (icon) return icon;

  // Запасной путь, если audiotool недоступен.
  try {
    const image = await app.getFileIcon(filePath, { size: 'normal' });
    if (!image || image.isEmpty()) return null;
    return image.toDataURL();
  } catch {
    return null;
  }
}

const appIconCache = new Map();

/* UWP и Win32 AppID из Get-StartApps не всегда указывают на файл.
 * audiotool.icon находит элемент через shell:AppsFolder и отдаёт PNG. */
async function appidIcon(appid) {
  if (!appid) return null;
  if (appIconCache.has(appid)) return appIconCache.get(appid);

  const result = await runTool(['icon', appid], 9000);
  const base64 = result.ok ? (result.stdout || '').trim() : '';
  const icon = base64 ? 'data:image/png;base64,' + base64 : null;
  appIconCache.set(appid, icon);
  return icon;
}

function shortcutInfo(file) {
  try {
    return shell.readShortcutLink(file);
  } catch {
    return null;
  }
}

const STEAM_CANDIDATES = [
  path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam', 'Steam.exe'),
  path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam', 'Steam.exe')
];

let steamIconPromise = null;

function steamIcon() {
  if (!steamIconPromise) {
    steamIconPromise = (async () => {
      for (const candidate of STEAM_CANDIDATES) {
        if (fs.existsSync(candidate)) return iconFor(candidate);
      }
      return null;
    })();
  }
  return steamIconPromise;
}

function expandEnv(value) {
  return String(value || '').replace(/%([^%]+)%/g, (match, name) => {
    return process.env[name] || process.env[name.toUpperCase()] || match;
  });
}

function ensureData() {
  if (!dataPromise) {
    dataPromise = buildData().catch(() => ({
      apps: [],
      recents: [],
      systemIcons: {},
      user: { name: os.userInfo().username }
    }));
  }
  return dataPromise;
}

/* ------------------------------------------------------------------ */
/*  Закреплённые приложения нижней панели задач                        */
/*                                                                     */
/*  Храним не иконки (base64 раздувает файл), а идентификаторы:        */
/*  appId из меню «Пуск», действие Windows либо путь к exe. Иконку     */
/*  подтягиваем при чтении из уже прогретых кэшей.                     */
/* ------------------------------------------------------------------ */

const taskbarPinnedFile = () => path.join(app.getPath('userData'), 'taskbar.json');
let taskbarPinned = [];
let taskbarPinnedLoaded = false;

const DEFAULT_PINNED = [
  { id: 'action:explorer', name: 'Проводник', action: 'explorer' },
  { id: 'action:edge', name: 'Edge', action: 'edge' }
];

function loadTaskbarPinned() {
  if (taskbarPinnedLoaded) return;
  taskbarPinnedLoaded = true;
  try {
    const parsed = JSON.parse(fs.readFileSync(taskbarPinnedFile(), 'utf8'));
    if (parsed && Array.isArray(parsed.pinned) && parsed.pinned.length) {
      taskbarPinned = parsed.pinned.filter((entry) => entry && typeof entry === 'object' && entry.id);
      return;
    }
  } catch {}
  taskbarPinned = DEFAULT_PINNED.map((entry) => ({ ...entry }));
}

function saveTaskbarPinned() {
  try {
    fs.writeFileSync(taskbarPinnedFile(), JSON.stringify({ pinned: taskbarPinned }, null, 2));
  } catch {}
}

/* id группы окон на панели — это exe в нижнем регистре. Чтобы
 * закреплённое приложение паровалось со своим окном, вычисляем тот же
 * ключ из ярлыка/файла; для UWP он остаётся по имени. */
function matchKeyForApp(app) {
  if (!app) return '';
  let target = '';
  if (app.kind === 'file') target = app.value || '';
  else if (app.kind === 'lnk') {
    const info = shortcutInfo(app.value);
    target = info?.target ? expandEnv(info.target) : '';
  }
  if (target && /\.exe$/i.test(target)) return target.toLowerCase();
  return (app.name || '').toLowerCase();
}

async function resolvePinned() {
  loadTaskbarPinned();
  const data = await ensureData();
  const out = [];

  for (const entry of taskbarPinned) {
    if (entry.action === 'explorer') {
      out.push({
        id: entry.id, name: entry.name || 'Проводник', action: 'explorer',
        match: 'c:\\windows\\explorer.exe',
        icon: await shellIcon('C:\\Windows\\explorer.exe')
      });
      continue;
    }

    if (entry.action === 'edge') {
      const edge = edgeExecutable();
      out.push({
        id: entry.id, name: entry.name || 'Edge', action: 'edge',
        match: edge ? edge.toLowerCase() : 'msedge.exe',
        icon: edge ? await iconFor(edge) : null
      });
      continue;
    }

    if (entry.action) {
      out.push({ id: entry.id, name: entry.name || entry.action, action: entry.action, match: '', icon: null });
      continue;
    }

    if (entry.appId) {
      const app = data.apps.find((item) => item.id === entry.appId);
      if (!app) continue;
      out.push({
        id: app.id, name: app.name, appId: app.id,
        match: entry.match || matchKeyForApp(app), icon: app.icon
      });
      continue;
    }

    if (entry.exe) {
      out.push({
        id: entry.id, name: entry.name || entry.exe, exe: entry.exe,
        match: entry.match || entry.id, icon: await cachedWindowIcon(entry.exe)
      });
    }
  }

  return out;
}

/* ------------------------------------------------------------------ */
/*  Недавние файлы приложения (джамп-лист)                             */
/*                                                                     */
/*  Windows Recent хранит ярлыки на документы, а не на exe. Поэтому    */
/*  расширение файла переводим в программу-обработчик через реестр     */
/*  (UserChoice → ProgId → open command). Ответы кэшируем: реестр      */
/*  медленный, а опрашивается всё это только при правом клике.         */
/* ------------------------------------------------------------------ */

const extHandlerCache = new Map();

function regQuery(key, value) {
  try {
    const args = value ? ['query', key, '/v', value] : ['query', key, '/ve'];
    const out = execFileSync('reg.exe', args, { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    const match = out.match(/REG_\w+\s+([^\r\n]+)/);
    return match ? match[1].trim() : '';
  } catch {
    return '';
  }
}

function exeFromCommand(command) {
  const text = String(command || '');
  const quoted = text.match(/"([^"]+\.exe)"/i);
  if (quoted) return quoted[1].toLowerCase();
  const bare = text.match(/([^\s"]+\.exe)/i);
  return bare ? bare[1].toLowerCase() : '';
}

function defaultHandlerForExt(ext) {
  const key = String(ext || '').toLowerCase();
  if (!key) return '';
  if (extHandlerCache.has(key)) return extHandlerCache.get(key);

  let exe = '';
  try {
    const progId = regQuery('HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\' + key + '\\UserChoice', 'ProgId');
    if (progId) {
      exe = exeFromCommand(regQuery('HKCU\\Software\\Classes\\' + progId + '\\shell\\open\\command', ''))
        || exeFromCommand(regQuery('HKCR\\' + progId + '\\shell\\open\\command', ''));
    }
    if (!exe) {
      exe = exeFromCommand(regQuery('HKCR\\' + key + '\\shell\\open\\command', ''));
    }
  } catch {}

  extHandlerCache.set(key, exe);
  return exe;
}

async function recentForApp(exe) {
  const want = String(exe || '').toLowerCase();
  if (!want) return [];

  const recentDir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Recent');
  let entries = [];
  try {
    entries = fs.readdirSync(recentDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const candidates = entries
    .filter((entry) => entry.isFile() && /\.lnk$/i.test(entry.name))
    .map((entry) => {
      const full = path.join(recentDir, entry.name);
      let time = 0;
      try { time = fs.statSync(full).mtimeMs; } catch {}
      return { full, name: entry.name.replace(/\.lnk$/i, ''), time };
    })
    .sort((a, b) => b.time - a.time);

  const out = [];
  for (const candidate of candidates.slice(0, 300)) {
    const info = shortcutInfo(candidate.full);
    const target = info?.target ? expandEnv(info.target) : '';
    if (!target) continue;

    const lower = target.toLowerCase();
    const extMatch = lower.match(/\.([^.\s\\/]+)$/);
    const ext = extMatch ? '.' + extMatch[1] : '';
    const matches = lower === want || (ext && defaultHandlerForExt(ext) === want);
    if (!matches) continue;

    out.push({ name: candidate.name, file: candidate.full, target, time: candidate.time });
    if (out.length >= 6) break;
  }

  return out;
}

/* Иконка из .lnk — это всегда одна и та же «страница», поэтому берём
 * иконку, заданную ярлыком, затем иконку целевого exe. Для ярлыков
 * на UWP — иконку из shell:AppsFolder. */
async function iconForRecord(record) {
  if (record.kind === 'appid') {
    if (/^steam:/i.test(record.value)) return steamIcon();
    if (/^(https?|ftp):/i.test(record.value)) return iconFor(edgeExecutable());
    return appidIcon(record.value);
  }

  let icon = null;

  if (record.kind === 'lnk') {
    const info = shortcutInfo(record.value);
    const fromArgs = info?.args?.match(/shell:AppsFolder\\([^\s"]+)/i);
    if (fromArgs) icon = await appidIcon(fromArgs[1]);

    // Для .msc/.bat/.ico-ярлыков цель даёт общую «страницу», а icon — нужную.
    const iconPath = info?.icon ? expandEnv(info.icon) : '';
    if (!icon && iconPath && fs.existsSync(iconPath)) icon = await iconFor(iconPath);
    if (!icon && info?.target) icon = await iconFor(expandEnv(info.target));
  }

  if (!icon && record.fallbackAppId) icon = await appidIcon(record.fallbackAppId);
  if (!icon) icon = await iconFor(record.value);

  return icon;
}

async function addIcons(records, concurrency = 8) {
  let cursor = 0;

  const worker = async () => {
    while (cursor < records.length) {
      const record = records[cursor++];
      record.icon = await iconForRecord(record);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, records.length) }, worker)
  );
}

async function getRecents() {
  const recentDir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Recent');
  let entries = [];

  try {
    entries = fs.readdirSync(recentDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const files = entries
    .filter((entry) => entry.isFile() && /\.lnk$/i.test(entry.name))
    .filter((entry) => !/^ms-/i.test(entry.name) && !/корзин/i.test(entry.name))
    .map((entry) => {
      const full = path.join(recentDir, entry.name);
      let time = 0;
      try {
        time = fs.statSync(full).mtimeMs;
      } catch {}
      return { full, name: entry.name.replace(/\.lnk$/i, ''), time };
    })
    .sort((a, b) => b.time - a.time)
    .slice(0, 4);

  return Promise.all(
    files.map(async (file) => {
      const info = shortcutInfo(file.full);
      const target = info?.target ? expandEnv(info.target) : '';
      return {
        id: 'recent:' + file.full,
        name: file.name,
        file: file.full,
        icon: await iconFor(target && fs.existsSync(target) ? target : file.full)
      };
    })
  );
}

async function buildData() {
  const records = [];
  const seen = new Set();

  const startApps = await getStartApps();
  const appidByKey = new Map();

  for (const item of startApps) {
    if (!item || !item.Name || !item.AppID) continue;
    appidByKey.set(item.Name.trim().toLowerCase(), item.AppID);
  }

  const add = (name, kind, value) => {
    const cleanName = (name || '').trim();
    const key = cleanName.toLowerCase();
    if (!cleanName || seen.has(key)) return;
    seen.add(key);
    records.push({
      id: kind + ':' + value,
      name: cleanName,
      kind,
      value,
      icon: null,
      // Если .lnk не даст иконку, выручит AppID с тем же именем.
      fallbackAppId: kind === 'lnk' ? (appidByKey.get(key) || null) : null
    });
  };

  for (const dir of START_DIRS) {
    for (const shortcut of collectShortcuts(dir)) {
      add(shortcut.name, 'lnk', shortcut.file);
    }
  }

  for (const item of startApps) {
    if (!item || !item.Name || !item.AppID) continue;
    const isFile = fs.existsSync(item.AppID);
    add(item.Name, isFile ? 'file' : 'appid', item.AppID);
  }

  await addIcons(records);
  records.sort((a, b) => a.name.localeCompare(b.name, 'ru'));

  const recents = await getRecents();

  // Настоящие иконки системных приложений для быстрого доступа.
  const systemIcons = {
    explorer: await iconFor(path.join(process.env.WINDIR || 'C:\\Windows', 'explorer.exe')),
    edge: await iconFor(edgeExecutable())
  };

  return {
    apps: records,
    recents,
    systemIcons,
    user: { name: os.userInfo().username }
  };
}

/* ------------------------------------------------------------------ */
/*  Окно                                                              */
/* ------------------------------------------------------------------ */

function centerOnScreen() {
  const area = screen.getPrimaryDisplay().workArea;
  return {
    x: Math.round(area.x + (area.width - WIN_W) / 2),
    y: area.y,
    width: WIN_W,
    height: WIN_H
  };
}

/*
 * Реальный прямоугольник острова на экране.
 * Нужен капельке: от него считаются позиция справа и точка втягивания.
 */
function islandRect() {
  if (!win || win.isDestroyed()) return null;

  const bounds = win.getBounds();
  return {
    x: bounds.x + (bounds.width - islandHitbox.width) / 2,
    y: bounds.y + islandHitbox.top,
    width: islandHitbox.width,
    height: islandHitbox.height
  };
}

/*
 * «Сквозные» окна: позицию курсора проверяет главный процесс. Над
 * островом и панелью окно принимает клики, вне их — клики идут на рабочий
 * стол. Оба окна обслуживает один общий таймер, чтобы не читать курсор
 * дважды подряд.
 */
let cursorTimer = null;

function startCursorLoop() {
  if (cursorTimer) return;

  cursorTimer = setInterval(() => {
    const point = screen.getCursorScreenPoint();
    pollIslandHitbox(point);
  }, CURSOR_POLL_MS);
}

/* Следим за системным простоем: если пользователь долго ничего не делает
 * (отошёл или засмотрелся видео), рендерер плавно сжимает остров в полоску
 * у верхнего края. Как только ввод вернулся — остров так же плавно растёт. */
function startIdleWatch() {
  if (idleTimer) return;

  idleTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;

    let seconds = 0;
    try {
      seconds = powerMonitor.getSystemIdleTime();
    } catch {
      return;
    }

    const next = seconds >= IDLE_THRESHOLD_SEC;
    if (next === lastIdleSent) return;
    lastIdleSent = next;
    idleState = next;
    try { win.webContents.send('island:idle', next); } catch {}
    if (dropletService) dropletService.setIdle(next);
  }, IDLE_POLL_MS);
}

function pollIslandHitbox(point) {
  if (!win || win.isDestroyed()) return;

  const bounds = win.getBounds();
  const relX = point.x - bounds.x;
  const relY = point.y - bounds.y;

  const width = islandHitbox.width;
  const height = islandHitbox.height;
  const top = islandHitbox.top;
  const left = (bounds.width - width) / 2;

  const inside =
    relX >= left && relX <= left + width &&
    relY >= top && relY <= top + height;

  const ignore = !inside;
  if (ignore !== lastIgnore) {
    lastIgnore = ignore;
    win.setIgnoreMouseEvents(ignore, { forward: true });
  }
}

/* ------------------------------------------------------------------ */
/*  Нижняя панель задач                                                */
/*                                                                     */
/*  Окно прижато к низу экрана и всегда поверх. Полоса скрыта, пока    */
/*  курсор не подойдёт к нижнему краю; тогда main шлёт renderer'у      */
/*  'show' и панель выезжает снизу. Уход курсора запускает 'hide'.    */
/*  Клики принимаются только внутри кликабельной зоны, которую       */
/*  рендерер присылает после каждого изменения поповеров.             */
/* ------------------------------------------------------------------ */

function dockBounds() {
  const area = screen.getPrimaryDisplay().bounds;
  const height = Math.min(DOCK_H, area.height);
  return {
    x: Math.round(area.x + (area.width - DOCK_W) / 2),
    y: Math.round(area.y + area.height - height),
    width: DOCK_W,
    height
  };
}

function createDockWindow() {
  if (dock && !dock.isDestroyed()) return dock;

  const bounds = dockBounds();

  dock = new BrowserWindow({
    ...bounds,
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
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  dock.setAlwaysOnTop(true, 'screen-saver');
  dock.setMenu(null);
  dock.setIgnoreMouseEvents(true, { forward: true });

  // index.html?dock=1 — тот же бандл, но рендерит только нижнюю панель.
  dock.loadFile(path.join(__dirname, 'index.html'), { query: { dock: '1' } });

  dock.once('ready-to-show', () => {
    if (!dock || dock.isDestroyed()) return;
    // Окно панели остаётся скрытым, пока курсор не подойдёт к нижнему
    // краю: прозрачный always-on-top слой не должен тратить композитинг.
    dock.setIgnoreMouseEvents(true, { forward: true });
  });

  dock.webContents.on('render-process-gone', () => {
    // Панель — часть оболочки; после падения просто перезагружаем её.
    setTimeout(() => {
      if (dock && !dock.isDestroyed()) dock.webContents.reloadIgnoringCache();
    }, 600);
  });

  dock.on('closed', () => {
    dock = null;
    dockHitbox = null;
    dockShown = false;
    dockHiding = false;
  });

  // В игре панель, открытая хоткеем, не должна оставаться поверх
  // приложения, если пользователь вернулся в игру (кликнул мимо неё).
  // Первые 800 мс после показа blur бывает от самой смены фокуса.
  dock.on('blur', () => {
    if (!dock || dock.isDestroyed()) return;
    if (!gameMode || !dockShown) return;
    if (Date.now() - dockShownAt < 800) return;
    hideDock(true);
  });

  startCursorLoop();
  return dock;
}

function pollDockHitbox(point) {
  if (!dock || dock.isDestroyed()) return;

  const area = screen.getPrimaryDisplay().bounds;
  const bottom = area.y + area.height;

  // Авто-показ по краю во время игры не нужен, но вручную открытую
  // панель (Ctrl+Alt+D) продолжаем обслуживать и даём ей прятаться.
  if (gameMode && !dockShown && !dockHiding) {
    if (dockLastIgnore !== true) {
      dockLastIgnore = true;
      dock.setIgnoreMouseEvents(true, { forward: true });
    }
    return;
  }

  if (!dockShown && !dockHiding) {
    const atEdge = point.x >= area.x && point.x <= area.x + area.width &&
      point.y >= bottom - DOCK_EDGE;

    if (!atEdge) dockSuppressReveal = false;

    if (atEdge && !gameMode && !dockSuppressReveal && Date.now() >= dockRevealAfter) {
      showDock();
    }
  }

  let ignore = true;

  if (dockShown && dockHitbox) {
    const bounds = dock.getBounds();
    const inside =
      point.x >= bounds.x + dockHitbox.left &&
      point.x <= bounds.x + dockHitbox.left + dockHitbox.width &&
      point.y >= bounds.y + dockHitbox.top &&
      point.y <= bounds.y + dockHitbox.top + dockHitbox.height;

    if (inside) {
      dockAwaitHover = false;
      dockLeaveAt = 0;
      ignore = false;
    } else if (!dockPinned && !dockAwaitHover) {
      // Поповер открыт (dockPinned) — панель сама не прячется: её
      // закрывает только крестик, Esc или клик мимо. Иначе открытый
      // правым кликом список окон «пропадал» через пару секунд.
      if (!dockLeaveAt) dockLeaveAt = Date.now();

      if (!dockSticky && Date.now() - dockLeaveAt > DOCK_HIDE_MS) hideDock();
    }
  }

  if (ignore !== dockLastIgnore) {
    dockLastIgnore = ignore;
    dock.setIgnoreMouseEvents(ignore, { forward: true });
  }
}

function showDock(manual = false) {
  if (!dock || dock.isDestroyed()) return;

  // В полноэкранной игре панель не выезжает сама, но по Ctrl+Alt+D
  // пользователь может открыть её вручную.
  if (gameMode && !manual) return;

  // В игре панель не закрепляем: она должна уйти, как только курсор
  // покинет её, иначе она навсегда останется поверх игры и не даст
  // приложению вернуть эксклюзивный fullscreen.
  if (manual && !gameMode) dockSticky = true;
  if (dockShown) return;

  if (dockHideTimer) {
    clearTimeout(dockHideTimer);
    dockHideTimer = null;
  }

  /* Панель всегда фокусируема (иначе Windows не доставляет ей клики —
   * NOACTIVATE-окно полностью пропускает мышь в игру под ним). Показываем
   * её через showInactive, поэтому появление не забирает фокус у игры. */
  dockShown = true;
  dockHiding = false;
  dockLeaveAt = 0;
  dockLastIgnore = null;
  dockShownAt = Date.now();
  // В игре панель открыта хоткеем: не прячем её, пока курсор не дойдёт
  // до неё (иначе она исчезнет раньше, чем пользователь успеет навести).
  dockAwaitHover = manual && gameMode;

  positionDock();
  dock.showInactive();

  try { dock.webContents.send('dock:visibility', 'show'); } catch {}
}

/* Если панель открывали поверх игры, при её скрытии возвращаем фокус
 * игре. Иначе игра остаётся за нашим окном, перестаёт получать ввод и
 * выглядит «висящей в фоне» — Steam тогда пишет «игра уже запущена». */
function restoreGameFocus() {
  if (!gameMode || !islandHidden) return;

  // Возвращаем фокус конкретному окну игры, а не «последнему чужому
  // окну» (им мог оказаться плеер или браузер с видео на фоне). Иначе
  // после закрытия панели фокус уходил не в игру, и она застревала в фоне.
  const target = gameForeground > 0 ? gameForeground : lastAppForeground;
  if (!(target > 0)) return;

  runTool(['status', String(process.pid)], 4000).then((result) => {
    // foreground === -1 значит «передний план занят нашим окном».
    const foreground = parseToolStatus(result.stdout).foreground;
    if (foreground !== -1) return;
    runTool(['focus', String(target)], 4000);
  }).catch(() => {});
}

function hideDock(manual = false) {
  if (!dock || dock.isDestroyed()) return;

  if (manual) {
    dockSticky = false;
    // Ручное закрытие (Esc/хоткей) не должно сразу «воскрешать» панель:
    // ждём, пока курсор уйдёт от нижнего края и вернётся.
    dockSuppressReveal = true;
  }

  if (!dockShown && !dockHiding) {
    if (dockLastIgnore !== true) {
      dockLastIgnore = true;
      dock.setIgnoreMouseEvents(true, { forward: true });
    }
    return;
  }

  dockShown = false;
  dockHiding = true;
  dockPinned = false;
  dockAwaitHover = false;
  dockLeaveAt = 0;

  dockRevealAfter = Date.now() + DOCK_REVEAL_MS;
  dockLastIgnore = true;
  dock.setIgnoreMouseEvents(true, { forward: true });

  // Панель на время игры забирала фокус — отдаём его обратно игре.
  restoreGameFocus();

  try { dock.webContents.send('dock:visibility', 'hide'); } catch {}

  // Полоса доиграла выезд вниз (рендерер сообщит dock:visibility-done) —
  // тогда окно можно полностью погасить. Таймер — страховка на случай,
  // если сообщение не придёт.
  if (dockHideTimer) clearTimeout(dockHideTimer);
  dockHideTimer = setTimeout(() => {
    dockHideTimer = null;
    if (!dockShown && dock && !dock.isDestroyed()) dock.hide();
  }, 600);
}

function toggleDock() {
  if (dockShown) hideDock(true);
  else showDock(true);
}

function positionDock() {
  if (!dock || dock.isDestroyed()) return;
  dock.setBounds(dockBounds());
}

/* ------------------------------------------------------------------ */
/*  Представление задач (Task View)                                    */
/*                                                                     */
/*  Отдельное полноэкранное прозрачное окно поверх всего: сетка окон   */
/*  с миниатюрами и кнопки виртуальных рабочих столов. Создаётся по    */
/*  требованию и уничтожается при закрытии — в фоне не висит.          */
/* ------------------------------------------------------------------ */

let taskView = null;

function openTaskView() {
  const area = screen.getPrimaryDisplay().bounds;

  if (taskView && !taskView.isDestroyed()) {
    taskView.setBounds(area);
    taskView.show();
    taskView.focus();
    try { taskView.webContents.send('taskview:open'); } catch {}
    return;
  }

  taskView = new BrowserWindow({
    ...area,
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
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });

  taskView.setAlwaysOnTop(true, 'screen-saver');
  taskView.loadURL('file://' + path.join(__dirname, 'index.html') + '?taskview=1');

  taskView.once('ready-to-show', () => {
    if (!taskView || taskView.isDestroyed()) return;
    taskView.setBounds(screen.getPrimaryDisplay().bounds);
    taskView.show();
    taskView.focus();
  });

  taskView.on('closed', () => { taskView = null; });
}

function closeTaskView() {
  if (taskView && !taskView.isDestroyed()) taskView.destroy();
  taskView = null;
}

/*
 * WASAPI loopback: Chromium в Electron умеет захватывать системный звук
 * через getDisplayMedia. В диалоге выбора источника не нуждаемся —
 * подсовываем первый экран и просим именно loopback-аудио.
 */
function setupLoopbackCapture() {
  try {
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({
          types: ['screen'],
          thumbnailSize: { width: 1, height: 1 }
        });
        const source = sources[0];
        if (!source) return callback({});
        callback({ video: source, audio: 'loopback' });
      } catch {
        callback({});
      }
    });

    session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
      const allowed = permission === 'media' ||
        permission === 'display-capture' ||
        permission === 'audioCapture' ||
        permission === 'videoCapture';
      callback(allowed);
    });

    session.defaultSession.setPermissionCheckHandler((webContents, permission) => {
      return permission === 'media' ||
        permission === 'display-capture' ||
        permission === 'audioCapture' ||
        permission === 'videoCapture';
    });
  } catch {
    // Без loopback музыкальный модуль продолжит работать без пульсации.
  }
}

/* ------------------------------------------------------------------ */
/*  Игровой режим: скрытие острова                                     */
/*                                                                     */
/*  • fullscreen-приложение (игра/видео) — остров и капля прячутся;   */
/*  • возврат на рабочий стол — остров сам появляется снова;          */
/*  • Ctrl+Alt+I — ручное скрытие/показ.                               */
/* ------------------------------------------------------------------ */

/* Окно прячется после того, как рендерер доиграл двухступенчатое
 * закрытие (круг → исчезновение) и сообщил island:visibility-done. */
function finishHide() {
  if (visibilityTimer) {
    clearTimeout(visibilityTimer);
    visibilityTimer = null;
  }

  if (win && !win.isDestroyed()) win.hide();

  if (pendingQuit) {
    pendingQuit = false;
    app.quit();
  }
}

function hideIsland(immediate = false) {
  if (!win || win.isDestroyed() || islandHidden) return;
  islandHidden = true;

  // В полноэкранном режиме полосу убираем с экрана (не мешаем игре),
  // но окно панели остаётся доступным через Ctrl+Alt+D.
  hideDock();
  if (dock && !dock.isDestroyed()) dock.hide();

  // Сворачиваем развёрнутый вид и прячем каплю, чтобы она не висела над игрой.
  try { win.webContents.send('island:blur'); } catch {}
  if (dropletService) dropletService.suspend();

  // При входе в игру прячем мгновенно: анимация держала бы остров поверх
  // полноэкранного приложения ещё ~0.7 с.
  if (immediate) {
    finishHide();
    return;
  }

  // Рендерер: сжать остров в круг, затем погасить его.
  if (visibilityTimer) clearTimeout(visibilityTimer);
  visibilityTimer = setTimeout(finishHide, 700);
  try { win.webContents.send('island:visibility', 'hide'); } catch {}
}

/* Выход через кнопку/хоткей тоже проходит через анимацию закрытия. */
function requestQuit() {
  if (pendingQuit) return;

  if (!win || win.isDestroyed() || (islandHidden && !visibilityTimer)) {
    app.quit();
    return;
  }

  pendingQuit = true;

  // Скрытие уже идёт — finishHide завершит выход сам.
  if (!islandHidden) hideIsland();
}

function showIsland() {
  if (!win || win.isDestroyed() || !islandHidden || pendingQuit) return;
  islandHidden = false;
  manualHidden = false;

  if (visibilityTimer) {
    clearTimeout(visibilityTimer);
    visibilityTimer = null;
  }

  if (dropletService) dropletService.resume();

  // Панель остаётся скрытой до наведения: её окно main показывает только
  // на время выезда полосы (showDock), иначе прозрачный слой висел бы
  // поверх рабочего стола постоянно.
  if (dock && !dock.isDestroyed()) {
    dockLastIgnore = true;
    dock.setIgnoreMouseEvents(true, { forward: true });
  }

  win.setAlwaysOnTop(true, 'screen-saver');
  win.showInactive();
  lastIgnore = null;
  startCursorLoop();

  // Рендерер раскрывает остров из круга плавной анимацией.
  try { win.webContents.send('island:visibility', 'show'); } catch {}
}

/* Курсор сейчас над видимой частью острова? Нужно, чтобы отличить
 * «игра перехватила фокус» от «пользователь кликнул мимо панели». */
function cursorOverIsland() {
  if (!win || win.isDestroyed()) return false;

  const point = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  const left = (bounds.width - islandHitbox.width) / 2;

  return point.x >= bounds.x + left &&
    point.x <= bounds.x + left + islandHitbox.width &&
    point.y >= bounds.y + islandHitbox.top &&
    point.y <= bounds.y + islandHitbox.top + islandHitbox.height;
}

/* Закрыть панель, открытую поверх игры: спрятать остров и вернуть
 * управление игре (иначе она остаётся в фоне и «зависает»). */
function closeGamePanel() {
  if (!islandPanelMode) return;
  islandPanelMode = false;
  notifyPanelMode(false);
  hideIsland();
  if (gameMode) setTimeout(restoreGameFocus, 760);
}

function toggleIsland() {
  if (islandHidden) {
    manualHidden = false;
    // Открытие острова поверх игры — это ручная панель (переключение
    // музыки и т.п.). Держим её открытой, пока пользователь не закроет:
    // игра постоянно перехватывает фокус и панель иначе исчезала бы сразу.
    islandPanelMode = gameMode;
    if (gameMode) {
      guardIslandBlur(1200);
      notifyPanelMode(true);
    }
    showIsland();
    // В игре сразу раскрываем плеер с кнопками «назад/плей/дальше»,
    // чтобы музыку можно было переключить в один хоткей без кликов по меню.
    if (gameMode) {
      try { win.webContents.send('island:panel-open'); } catch {}
    }
  } else {
    manualHidden = true;
    const wasPanel = islandPanelMode;
    if (wasPanel) closeGamePanel();
    else hideIsland();
  }
}

/* Сообщаем рендереру, что остров открыт как панель поверх игры: в этом
 * режиме потеря фокуса не должна сворачивать/прятать панель. */
function notifyPanelMode(on) {
  if (!win || win.isDestroyed()) return;
  try { win.webContents.send('island:panel-mode', !!on); } catch {}
}

/* Небольшой дебаунс: некоторые игры мигают границей монитора. */
function handleFullscreen(fullscreen) {
  if (fullscreenTimer) clearTimeout(fullscreenTimer);
  fullscreenTimer = setTimeout(() => {
    fullscreenTimer = null;

    if (fullscreen) {
      gameMode = true;
      if (islandPanelMode) {
        islandPanelMode = false;
        notifyPanelMode(false);
      }

      // Запоминаем окно самой игры: к нему будем возвращать фокус после
      // закрытия внутриигровой панели (см. restoreGameFocus).
      runTool(['status', String(process.pid)], 3000).then((result) => {
        const fg = parseToolStatus(result.stdout).foreground;
        if (fg > 0) gameForeground = fg;
      }).catch(() => {});

      if (activityService) activityService.setGame(true);
      hideDock();
      hideIsland(true);
      return;
    }

    gameMode = false;
    if (islandPanelMode) {
      islandPanelMode = false;
      notifyPanelMode(false);
    }
    gameForeground = 0;
    if (activityService) activityService.setGame(false);
    if (!manualHidden) showIsland();
  }, 250);
}

/* Автозапуск вместе с Windows. В упакованной сборке достаточно
 * executable; в dev-режиме запускаем electron.exe с путём к приложению. */
function applyAutostart() {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [] });
      // Убираем автозапуск старой dev-копии, иначе при входе стартуют две.
      execFileAsync('reg.exe', [
        'delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
        '/v', 'electron.app.Electron', '/f'
      ], { windowsHide: true, timeout: 4000 }).catch(() => {});
    } else {
      app.setLoginItemSettings({
        openAtLogin: true,
        path: process.execPath,
        args: [app.getAppPath()]
      });
    }
  } catch {
    // Автозапуск не критичен: остров работает и без него.
  }
}

function createWindow() {
  const bounds = centerOnScreen();

  win = new BrowserWindow({
    ...bounds,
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
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'index.html'));

  /* Если рендерер упал — поднимаем остров заново, не оставляя пустое окно.
   * Не больше трёх попыток подряд, чтобы не зациклиться на битом билде. */
  let rendererReloads = 0;

  win.webContents.on('render-process-gone', (_event, details) => {
    logCrash('render-process-gone', details.reason + ' exit=' + details.exitCode);
    if (details.reason === 'clean-exit' || rendererReloads >= 3) return;
    rendererReloads += 1;

    setTimeout(() => {
      if (win && !win.isDestroyed()) win.webContents.reloadIgnoringCache();
    }, 700);
  });

  win.webContents.on('did-finish-load', () => {
    setTimeout(() => { rendererReloads = 0; }, 30000);
  });

  win.once('ready-to-show', () => {
    win.setIgnoreMouseEvents(true, { forward: true });
    win.showInactive();
    // Просим рендерер раскрыться из круга (preload буферизует раннее событие).
    try { win.webContents.send('island:visibility', 'show'); } catch {}
  });

  win.on('blur', () => {
    if (!win || win.isDestroyed()) return;
    if (Date.now() < islandBlurGuardUntil) return;

    // Остров открыт вручную как панель поверх игры: игра постоянно
    // перехватывает foreground, поэтому blur здесь нормален и не должен
    // прятать панель (иначе переключить музыку нельзя).
    // Исключение — игрок кликнул мимо панели: тогда её закрываем.
    if (gameMode && islandPanelMode) {
      if (!cursorOverIsland()) closeGamePanel();
      return;
    }

    win.webContents.send('island:blur');

    // В игре остров не должен висеть над приложением после потери
    // фокуса (например, пользователь открыл «Пуск» и снова кликнул в игру).
    if (gameMode) hideIsland(true);
  });

  win.on('closed', () => {
    win = null;
    islandHidden = false;
    islandPanelMode = false;
    if (dock && !dock.isDestroyed()) dock.destroy();
    dock = null;
    if (dropletService) {
      dropletService.destroy();
      dropletService = null;
    }
    if (mediaService) {
      mediaService.stop();
      mediaService = null;
    }
    yandexMusic = null;
    if (activityService) {
      activityService.stop();
      activityService = null;
    }
    if (updateService) {
      updateService.destroy();
      updateService = null;
    }
  });

  startCursorLoop();

  // Капелька: отдельное окно, триггеры, позиция, меню и фокус источника.
  // Создаём сервис до mediaService, чтобы onState сразу мог его вызывать.
  dropletService = new DropletService({
    preload: path.join(__dirname, 'preload.js'),
    indexHtml: path.join(__dirname, 'index.html'),
    userDataDir: app.getPath('userData'),
    focusScript: path.join(__dirname, 'media', 'focus-source.ps1'),
    getIslandContents: () => (win && !win.isDestroyed() ? win.webContents : null),
    getIslandRect: islandRect,
    controlMedia: (action, value) => {
      if (mediaService) mediaService.control(action, value);
    },
    onCreateWindow: (contents) => {
      if (mediaService) mediaService.addTarget(contents);
    }
  });

  // Плеер живёт отдельным процессом PowerShell и обновляет состояние
  // примерно раз в 450 мс. При падении сам перезапускается.
  // Лайки Яндекс Музыки: сервис вытаскивает OAuth-токен из профиля
  // приложения и ходит в API напрямую, не открывая окно плеера.
  yandexMusic = new YandexMusicService({
    onInfo: (trackKey, info) => {
      if (mediaService) mediaService.setLikeInfo(trackKey, info);
    }
  });

  mediaService = new MediaService({
    webContents: () => (win && !win.isDestroyed() ? win.webContents : null),
    commandDir: app.getPath('userData'),
    onFullscreen: handleFullscreen,
    onState: (state) => {
      if (dropletService) dropletService.handleMedia(state);
    },
    // Новый трек — заранее выясняем, можно ли лайкнуть его из острова.
    onTrack: (state) => {
      if (yandexMusic) yandexMusic.prepare(state);
    }
  });
  mediaService.start();

  // Живые активности: батарея (опрос), полноэкранный режим (из mediaService),
  // Pomodoro (таймер внутри сервиса). Мягкие источники — заглушки.
  activityService = new ActivityService({
    webContents: () => (win && !win.isDestroyed() ? win.webContents : null),
    getStatus: async () => {
      const result = await runTool(['status', String(process.pid)], 4000);
      return parseToolStatus(result.stdout);
    }
  });
  activityService.start();

  // Автообновление: показываем прогресс прямо в свёрнутом острове.
  updateService = new UpdateService({
    app,
    webContents: () => (win && !win.isDestroyed() ? win.webContents : null)
  });
  updateService.init();

  /* Музыка могла играть на момент прошлого выхода: mediaService уже
   * восстановил последнее состояние из файла. Передаём его капельке,
   * иначе остров покажет трек, а круг будет ждать первого опроса SMTC. */
  const restored = mediaService.getSnapshot();
  if (restored && restored.state) {
    dropletService.handleMedia(restored.state);
    if (yandexMusic) yandexMusic.prepare(restored.state);
  }

  // Применяем сохранённые настройки оболочки: панель задач и значки.
  queueShell(dropletService.getState().settings);

  // Фоново прогреваем список приложений, чтобы панель открывалась сразу.
  dataPromise = buildData().catch(() => ({
    apps: [],
    recents: [],
    user: { name: os.userInfo().username }
  }));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (gameMode) return;
      if (islandHidden) showIsland();
      else {
        win.showInactive();
        win.setAlwaysOnTop(true, 'screen-saver');
      }
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupLoopbackCapture();
    applyAutostart();
    ensureZapretTask();
    createWindow();
    startIdleWatch();

    globalShortcut.register('CommandOrControl+Alt+Q', requestQuit);
    globalShortcut.register('CommandOrControl+Alt+I', toggleIsland);
    // Помодоро: старт новой сессии или пауза/продолжение текущей.
    globalShortcut.register('CommandOrControl+Alt+P', () => {
      if (activityService) activityService.togglePomodoro();
    });
    if (ISLAND_DEMO) {
      globalShortcut.register('CommandOrControl+Alt+L', () => {
        if (activityService) activityService.demoNext();
      });
    }

    const reposition = () => {
      if (win && !win.isDestroyed()) win.setBounds(centerOnScreen());
      runTool(['center', shellDesired.align || 'center'], 4000).catch(() => {});
    };
    screen.on('display-metrics-changed', reposition);
    screen.on('display-added', reposition);
    screen.on('display-removed', reposition);
  });

  app.on('child-process-gone', (_event, details) => {
    logCrash('child-process-gone', details.type + ' ' + details.reason + ' exit=' + details.exitCode);
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
    restoreShellSync();
    if (cursorTimer) {
      clearInterval(cursorTimer);
      cursorTimer = null;
    }
    if (idleTimer) {
      clearInterval(idleTimer);
      idleTimer = null;
    }
    if (dockHideTimer) {
      clearTimeout(dockHideTimer);
      dockHideTimer = null;
    }
    if (dock && !dock.isDestroyed()) dock.destroy();
    dock = null;
    if (taskView && !taskView.isDestroyed()) taskView.destroy();
    taskView = null;
    if (dropletService) {
      dropletService.destroy();
      dropletService = null;
    }
    if (mediaService) mediaService.stop();
    if (updateService) {
      updateService.destroy();
      updateService = null;
    }
  });
  app.on('window-all-closed', () => app.quit());
}

/* ------------------------------------------------------------------ */
/*  IPC                                                               */
/* ------------------------------------------------------------------ */

/* Рендерер сообщает актуальную кликабельную зону (ширина, высота, отступ сверху). */
ipcMain.on('island:hitbox', (event, rect) => {
  if (!rect || typeof rect !== 'object') return;

  const width = Number(rect.width);
  const height = Number(rect.height);
  const top = Number(rect.top);

  if (!Number.isFinite(width) || !Number.isFinite(height) || !Number.isFinite(top)) return;
  if (width < 40 || width > WIN_W || height < 20 || height > WIN_H || top < 0) return;

  islandHitbox = { width, height, top };

  // Капелька всегда справа от острова — подтягиваем её к новому краю.
  if (dropletService) dropletService.reposition();
});

/* ------------------------- видимость острова ---------------------- */

/* Рендерер доиграл двухступенчатое закрытие — можно прятать окно. */
ipcMain.on('island:visibility-done', () => {
  if (islandHidden) finishHide();
});

/* Рендерер смонтировался (в т.ч. после перезапуска) и спрашивает,
 * показывать остров или он сейчас скрыт. */
ipcMain.on('island:visibility-ready', () => {
  if (!win || win.isDestroyed() || pendingQuit) return;
  win.webContents.send('island:visibility', islandHidden ? 'hide' : 'show');
  // После перезагрузки рендерер не знает, что пользователь уже отошёл —
  // досылаем текущее состояние простоя, чтобы полоска появилась сразу.
  win.webContents.send('island:idle', !!idleState);
});

/* Рендерер просит не сворачивать остров, пока запускается приложение
 * или поднимается чужое окно. Длительность ограничена сверху. */
ipcMain.on('island:blur-guard', (event, ms) => {
  guardIslandBlur(ms);
});

/* Панель, открытая поверх игры, закрывается по Esc из рендерера:
 * прячем остров и возвращаем фокус игре. */
ipcMain.on('island:panel-close', () => {
  if (!islandPanelMode) return;
  closeGamePanel();
});

/* ------------------------- капелька ------------------------------- */

/* Остров сообщает, развёрнут ли он. Авто-отрыв работает только свёрнутым. */
ipcMain.on('island:state', (event, payload) => {
  if (!dropletService || !payload) return;
  if (typeof payload.open === 'boolean') dropletService.setIslandOpen(payload.open);
});

ipcMain.handle('droplet:get', () => {
  if (dropletService) return dropletService.getState();
  return { active: false, settings: { ...DEFAULT_SETTINGS } };
});

ipcMain.handle('droplet:detach', () => {
  return dropletService ? dropletService.detach('manual') : false;
});

ipcMain.handle('droplet:attach', () => {
  return dropletService ? dropletService.attach('manual') : false;
});

ipcMain.handle('droplet:settings', (event, patch) => {
  if (!dropletService) return null;
  const state = dropletService.updateSettings(patch);
  queueShell(state.settings);
  return state;
});

ipcMain.on('droplet:context', () => {
  if (dropletService) dropletService.openContextMenu();
});

ipcMain.on('droplet:focus', () => {
  if (dropletService) dropletService.focusSource();
});

ipcMain.on('droplet:level', (_event, value) => {
  if (dropletService) dropletService.setLevel(value);
});

/* ------------------------- музыка / SMTC ------------------------- */

ipcMain.handle('media:get', () => {
  return mediaService ? mediaService.getSnapshot() : { state: null, artwork: null };
});

ipcMain.on('media:control', (event, action, value) => {
  if (mediaService) mediaService.control(action, value);
});

/* Обнаружение установленного приложения Яндекс Музыки.
 *
 * Порядок: известные пути установки → реестр протокола yandexmusic
 * (HKCU, затем HKCR). Возвращает { exePath } (exePath может быть null,
 * если найден только протокол) или null, если приложения нет.
 * Положительный результат кэшируем — установка посреди сессии редка. */
let yandexAppCache;
function knownYandexExeCandidates() {
  const list = [];
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  list.push(path.join(local, 'Programs', 'YandexMusic', 'Яндекс Музыка.exe'));
  list.push(path.join(local, 'Programs', 'YandexMusic', 'Yandex Music.exe'));
  const pf = process.env.ProgramFiles;
  const pf86 = process.env['ProgramFiles(x86)'];
  if (pf) list.push(path.join(pf, 'YandexMusic', 'Яндекс Музыка.exe'));
  if (pf86) list.push(path.join(pf86, 'YandexMusic', 'Яндекс Музыка.exe'));
  return list;
}

function parseRegExePath(value) {
  const m = String(value || '').match(/"([^"]+\.exe)"/i);
  return m ? m[1] : null;
}

function detectYandexMusicApp() {
  if (yandexAppCache) return yandexAppCache;

  for (const p of knownYandexExeCandidates()) {
    try {
      if (p && fs.existsSync(p)) {
        yandexAppCache = { exePath: p };
        return yandexAppCache;
      }
    } catch {}
  }

  const commandKeys = [
    'HKCU\\Software\\Classes\\yandexmusic\\shell\\open\\command',
    'HKCR\\yandexmusic\\shell\\open\\command'
  ];
  for (const key of commandKeys) {
    try {
      const out = execFileSync('reg', ['query', key, '/ve'], {
        encoding: 'utf8', windowsHide: true, timeout: 4000
      });
      const exe = parseRegExePath(out);
      if (exe) {
        yandexAppCache = { exePath: fs.existsSync(exe) ? exe : null };
        return yandexAppCache;
      }
    } catch {}
  }

  /* Протокол зарегистрирован, но путь к exe не разобрали — приложение
   * всё равно можно поднять через shell.openExternal. */
  for (const key of ['HKCU\\Software\\Classes\\yandexmusic', 'HKCR\\yandexmusic']) {
    try {
      const out = execFileSync('reg', ['query', key], {
        encoding: 'utf8', windowsHide: true, timeout: 4000
      });
      if (/yandexmusic/i.test(out)) {
        yandexAppCache = { exePath: null };
        return yandexAppCache;
      }
    } catch {}
  }

  return null;
}

/* «Открыть трек на площадке»: если это Яндекс Музыка и на компьютере
 * установлено её приложение — открываем программу (с поиском текущего
 * трека), а не сайт. В остальных случаях — обычный search-URL в браузере.
 * Пользователь лайкает трек вручную. */
ipcMain.handle('media:open-track', async () => {
  if (!mediaService) return false;
  const { state } = mediaService.getSnapshot();
  if (!state) return false;

  if (isYandexSource(state.appId)) {
    const yandexApp = detectYandexMusicApp();
    if (yandexApp) {
      const deepLink = buildYandexDeepLink(state);
      // Прямой запуск exe с deeplink-аргументом надёжен и когда
      // приложение уже открыто (single-instance перехватит и перейдёт),
      // и когда оно ещё не запущено.
      if (yandexApp.exePath && fs.existsSync(yandexApp.exePath)) {
        try {
          spawnDetached(yandexApp.exePath, deepLink ? [deepLink] : []);
          return true;
        } catch {}
      }
      // Известен только протокол — открываем через него.
      try {
        await shell.openExternal(deepLink || 'yandexmusic://');
        return true;
      } catch {}
    }
  }

  const url = buildTrackUrl(state);
  if (!url) return false;
  try {
    await shell.openExternal(url);
    return true;
  } catch {
    return false;
  }
});

/* Лайк прямо из острова, без открытия Яндекс Музыки.
 * Работает, только когда источник — Яндекс Музыка и удалось прочитать
 * OAuth-токен её приложения. Иначе рендерер сам откроет площадку. */
ipcMain.handle('media:like', async () => {
  if (!mediaService || !yandexMusic) {
    return { ok: false, supported: false, liked: false };
  }

  const { state } = mediaService.getSnapshot();
  if (!state || !isYandexSource(state.appId)) {
    return { ok: false, supported: false, liked: false };
  }

  return yandexMusic.toggle(state);
});

/* --------------------------- обновления --------------------------- */

ipcMain.handle('upd:version', () => app.getVersion());

ipcMain.handle('update:get', () => {
  if (updateService) return updateService.snapshot();
  return { status: 'idle', version: '', currentVersion: app.getVersion(), percent: 0 };
});

ipcMain.handle('update:check', async () => {
  if (!updateService) return { ok: false };
  return updateService.check(true);
});

ipcMain.handle('update:install', () => {
  return updateService ? updateService.install() : false;
});

/* ----------------------- живые активности ------------------------ */

ipcMain.handle('activity:get', () => {
  return activityService ? activityService.getSnapshot() : { activities: [] };
});

ipcMain.on('activity:control', (event, id, action, value) => {
  if (activityService) activityService.control(id, action, value);
});

ipcMain.on('activity:demo', () => {
  if (activityService) activityService.demoNext();
});

/* ------------------------- нижняя панель -------------------------- */

/* Рендерер панели смонтировался и спрашивает, показывать её или нет. */
ipcMain.on('dock:visibility-ready', () => {
  if (!dock || dock.isDestroyed()) return;
  dock.webContents.send('dock:visibility', (dockShown || dockHiding) ? 'show' : 'hide');
});

/* Анимация закрытия доиграла — окно больше не интерактивно. Гасим и само
 * окно панели: показать его сможет только следующий выезд полосы. */
ipcMain.on('dock:visibility-done', () => {
  dockHiding = false;

  if (dockHideTimer) {
    clearTimeout(dockHideTimer);
    dockHideTimer = null;
  }

  if (!dockShown && dock && !dock.isDestroyed()) dock.hide();
});

/* Кликабельная зона в координатах окна панели. null — панель скрыта. */
ipcMain.on('dock:hitbox', (event, rect) => {
  if (!rect || typeof rect !== 'object') {
    dockHitbox = null;
    dockPinned = false;
    return;
  }

  const left = Number(rect.left);
  const top = Number(rect.top);
  const width = Number(rect.width);
  const height = Number(rect.height);

  if (![left, top, width, height].every(Number.isFinite)) return;
  if (width < 40 || width > DOCK_W + 40) return;
  if (height < 20 || height > DOCK_H + 40) return;
  if (left < -20 || top < 0) return;

  dockHitbox = { left, top, width, height };
  dockPinned = !!rect.pinned;
});

/* Esc или явное закрытие из рендерера. */
ipcMain.on('dock:hide', () => hideDock(true));

/* ------------------------- панель задач -------------------------- */

let taskbarSnapshot = null;
let taskbarSnapshotAt = 0;
let taskbarRefreshing = null;

ipcMain.handle('taskbar:get', async () => {
  // Два опроса подряд (окно только что открылось) не должны запускать
  // PowerShell/exe заново: 600 мс кэша достаточно для первого кадра.
  if (taskbarSnapshot && Date.now() - taskbarSnapshotAt < 600) return taskbarSnapshot;

  if (!taskbarRefreshing) {
    taskbarRefreshing = buildTaskbar()
      .then((snapshot) => {
        taskbarSnapshot = snapshot;
        taskbarSnapshotAt = Date.now();
        return snapshot;
      })
      .catch(() => ({ windows: [], background: [], status: parseToolStatus('') }))
      .finally(() => { taskbarRefreshing = null; });
  }

  return taskbarRefreshing;
});

ipcMain.handle('taskbar:trayclick', async (event, payload) => {
  const hwnd = Number(payload?.hwnd);
  const uid = Number(payload?.uid);
  const callback = Number(payload?.callback);

  if (!Number.isFinite(hwnd) || hwnd <= 0 || !Number.isFinite(callback) || callback <= 0) {
    return false;
  }

  const result = await runTool([
    'trayclick',
    String(Math.trunc(hwnd)),
    String(Math.max(0, Math.trunc(uid) || 0)),
    String(Math.trunc(callback))
  ]);

  return result.ok;
});

/* Правый клик по скрытому значку: приложение показывает своё меню
 * («Заглушить», «Настройки», «Выйти»…), ровно как в системном трее. */
ipcMain.handle('taskbar:trayright', async (event, payload) => {
  const hwnd = Number(payload?.hwnd);
  const uid = Number(payload?.uid);
  const callback = Number(payload?.callback);
  const version = Number(payload?.version);

  if (!Number.isFinite(hwnd) || hwnd <= 0 || !Number.isFinite(callback) || callback <= 0) {
    return false;
  }

  const result = await runTool([
    'trayright',
    String(Math.trunc(hwnd)),
    String(Math.max(0, Math.trunc(uid) || 0)),
    String(Math.trunc(callback)),
    String(Math.max(0, Math.trunc(version) || 0))
  ]);

  return result.ok;
});

ipcMain.handle('taskbar:focus', async (event, hwnd) => {
  const parsed = Number(hwnd);
  if (!Number.isFinite(parsed) || parsed <= 0) return false;
  const result = await runTool(['focus', String(Math.trunc(parsed))]);
  return result.ok;
});

/* Кнопка панели задач: активное приложение сворачивается, неактивное —
 * восстанавливается и поднимается поверх. Ничего не закрывается. */
ipcMain.handle('taskbar:activate', async (event, payload) => {
  const raw = Array.isArray(payload?.hwnds) ? payload.hwnds : [payload?.hwnd];
  const handles = raw
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0)
    .slice(0, 32)
    .map((value) => String(Math.trunc(value)));

  if (!handles.length) return false;

  // Клик по кнопке панели мог передать фокус нашему окну. В этом случае
  // активность приложения определяем по окну, которое было foreground
  // до клика; иначе — по текущему foreground внутри нативного помощника.
  const status = await runTool(['status', String(process.pid)]);
  const foreground = parseToolStatus(status.stdout).foreground;
  // «Было активно» доверяем только свежему снимку (панель опрашивает
  // окна раз в ~2 с). Иначе старый хэндл заставит свернуть приложение,
  // которое уже ушло в фон, вместо того чтобы поднять его.
  const fresh = lastAppForeground > 0 && Date.now() - lastAppForegroundAt < 2500;
  const previous = foreground > 0 ? 0 : (fresh ? Math.max(0, Math.trunc(lastAppForeground)) : 0);

  const result = await runTool(['activate', String(previous)].concat(handles));
  if (result.ok) {
    taskbarSnapshotAt = 0;
    if (foreground > 0) {
      lastAppForeground = foreground;
      lastAppForegroundAt = Date.now();
    }
  }
  return result.ok;
});

/* Закрытие окон через WM_CLOSE — вежливо, как кнопка × в заголовке.
 * Принимает один hwnd или массив; возвращает количество успешных. */
ipcMain.handle('taskbar:close', async (event, payload) => {
  const list = Array.isArray(payload) ? payload : [payload];
  let closed = 0;

  for (const raw of list.slice(0, 64)) {
    const hwnd = Number(raw);
    if (!Number.isFinite(hwnd) || hwnd <= 0) continue;
    const result = await runTool(['close', String(Math.trunc(hwnd))]);
    if (result.ok) {
      closed += 1;
      taskbarClosed.set(Math.trunc(hwnd), Date.now());
    }
  }

  // Список окон изменился — следующий опрос должен быть свежим.
  if (closed) taskbarSnapshotAt = 0;
  return closed;
});

ipcMain.handle('taskbar:volume', async (event, value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return false;
  const result = await runTool(['setvolume', String(Math.max(0, Math.min(100, Math.round(parsed))))]);
  if (result.ok) taskbarSnapshotAt = 0;
  return result.ok;
});

ipcMain.handle('taskbar:mute', async (event, muted) => {
  const result = await runTool(['setmute', muted ? '1' : '0']);
  if (result.ok) taskbarSnapshotAt = 0;
  return result.ok;
});

ipcMain.handle('taskbar:brightness', async (event, value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return false;
  const result = await runTool(['setbrightness', String(Math.max(0, Math.min(100, Math.round(parsed))))]);
  if (result.ok) taskbarSnapshotAt = 0;
  return result.ok;
});

ipcMain.handle('data:get', async () => ensureData());

ipcMain.handle('user:get', () => os.userInfo().username);

/* Запуск приложения из меню «Пуск» по его id. Используется и лаунчером,
 * и джамп-листом нижней панели («открыть новое окно»). */
async function launchAppById(id) {
  try {
    const data = await ensureData();
    const item = data.apps.find((entry) => entry.id === id);
    if (!item) return false;

    if (item.kind === 'appid') {
      spawn('explorer.exe', ['shell:AppsFolder\\' + item.value], {
        detached: true,
        stdio: 'ignore'
      }).unref();
      return true;
    }

    const error = await shell.openPath(item.value);
    return error === '';
  } catch {
    return false;
  }
}

ipcMain.handle('app:launch', (event, id) => launchAppById(id));

ipcMain.handle('recent:open', async (event, file) => {
  try {
    const error = await shell.openPath(file);
    return error === '';
  } catch {
    return false;
  }
});

/* Кнопка «Запрет» в острове: включает и выключает general (ALT10).bat.
 * winws.exe запускается с правами администратора, поэтому обычный процесс
 * не может его остановить (Access denied). Тумблер дёргает заранее
 * зарегистрированную задачу IslandZapretToggle, которая выполняет
 * zapret-toggle.ps1 с повышенными правами — без UAC и без окон. */
const ZAPRET_TASK = 'IslandZapretToggle';

/* Желаемое состояние («on»/«off») helper читает из этого файла. Так тумблер
 * идемпотентен: повторный запуск задачи не «перещёлкивает» winws обратно,
 * а доводит его до нужного состояния. */
const ZAPRET_TARGET = path.join(os.tmpdir(), 'island-zapret-target.txt');

/* Путь к выбранному пользователем bat-файлу. Elevated-хелпер не видит
 * настройки приложения, поэтому main кладёт путь сюда перед запуском. */
const ZAPRET_BAT_HINT = path.join(os.tmpdir(), 'island-zapret-bat.txt');

/* Пользовательский путь к «запрету»: файл .bat/.cmd или папка с ним.
 * Хранится в zapret.json рядом с droplet.json и переживает переустановку. */
const ZAPRET_CONFIG = path.join(app.getPath('userData'), 'zapret.json');
let zapretConfig = null;

function loadZapretConfig() {
  if (zapretConfig) return zapretConfig;
  zapretConfig = { path: '' };
  try {
    const raw = JSON.parse(fs.readFileSync(ZAPRET_CONFIG, 'utf8'));
    if (raw && typeof raw.path === 'string') {
      zapretConfig.path = raw.path.slice(0, 2048);
    }
  } catch {
    // Первый запуск — пользователь ещё не выбирал файл.
  }
  return zapretConfig;
}

function saveZapretConfig() {
  try {
    fs.writeFileSync(ZAPRET_CONFIG, JSON.stringify(zapretConfig, null, 2), 'utf8');
  } catch {
    // Не критично: при ошибке путь просто не сохранится.
  }
}

function isBatName(name) {
  return /\.(bat|cmd)$/i.test(name);
}

/* Поиск bat-файла в папке. exact — только «general (ALT10).bat»
 * (авто-обнаружение), иначе годится любой подходящий по имени.
 * Бюджет папок защищает от случайного выбора корня диска. */
function findBatInDir(dir, depth, exact, budget) {
  if (depth <= 0) return null;
  if (!budget || budget.left <= 0) return null;
  budget.left -= 1;

  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }

  const bats = entries.filter((entry) => entry.isFile() && isBatName(entry.name));

  if (exact) {
    const found = bats.find((entry) => entry.name.toLowerCase() === 'general (alt10).bat');
    if (found) return path.join(dir, found.name);
  } else {
    const likely = bats.find((entry) => /general|zapret|alt10/i.test(entry.name));
    if (likely) return path.join(dir, likely.name);
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findBatInDir(path.join(dir, entry.name), depth - 1, exact, budget);
    if (found) return found;
  }

  // Указанную вручную папку принимаем, даже если имя bat нестандартное.
  if (!exact && bats.length) return path.join(dir, bats[0].name);
  return null;
}

/* Разбираем то, что выбрал пользователь: файл .bat/.cmd или папку с ним. */
function resolveZapretTarget(target) {
  if (!target || typeof target !== 'string') return null;

  let stat;
  try { stat = fs.statSync(target); } catch { return null; }

  if (stat.isFile()) return isBatName(target) ? target : null;
  if (stat.isDirectory()) return findBatInDir(target, 4, false, { left: 3000 });
  return null;
}

/* Тумблер «Запрет» нужен только там, где лежит сам запрет. Сначала берём
 * путь, выбранный пользователем в настройках, затем ищем
 * general (ALT10).bat в OneDrive/Документах/Загрузках/Рабочем столе. */
let zapretBatCache;
let zapretScanAt = 0;
const ZAPRET_MISS_TTL = 5 * 60000;  // без файла пересканируем не чаще раза в 5 минут

function findZapretBat() {
  if (zapretBatCache !== undefined) {
    // Файл мог исчезнуть или переехать — не держим мёртвый путь.
    if (zapretBatCache) {
      try {
        if (fs.statSync(zapretBatCache).isFile()) return zapretBatCache;
      } catch {}
      zapretBatCache = undefined;
    } else if (Date.now() - zapretScanAt < ZAPRET_MISS_TTL) {
      return null;
    }
  }

  zapretBatCache = null;
  zapretScanAt = Date.now();

  const custom = loadZapretConfig().path;
  if (custom) {
    const resolved = resolveZapretTarget(custom);
    if (resolved) {
      zapretBatCache = resolved;
      return zapretBatCache;
    }
  }

  const roots = [
    path.join(os.homedir(), 'OneDrive'),
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Downloads'),
    path.join(os.homedir(), 'Desktop')
  ];

  for (const root of roots) {
    const found = findBatInDir(root, 5, true, { left: 4000 });
    if (found) { zapretBatCache = found; break; }
  }
  return zapretBatCache;
}

async function winwsRunning() {
  const result = await execFileAsync(
    'tasklist.exe',
    ['/FI', 'IMAGENAME eq winws.exe', '/NH'],
    { windowsHide: true, encoding: 'utf8', timeout: 5000 }
  );
  return /winws\.exe/i.test(result.stdout || '');
}

/* Для запуска нужен winws.exe рядом с bat (или в соседней папке).
 * Проверка не блокирует выбор, но предупреждает, если выбрана не та папка. */
function zapretHasWinws(bat) {
  if (!bat) return false;
  const dir = path.dirname(bat);
  const same = path.join(dir, 'winws.exe');
  try { if (fs.existsSync(same)) return true; } catch {}

  try {
    const up = path.join(path.dirname(dir), 'winws.exe');
    if (fs.existsSync(up)) return true;
  } catch {}

  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (fs.existsSync(path.join(dir, entry.name, 'winws.exe'))) return true;
    }
  } catch {}

  return false;
}

async function zapretState() {
  const bat = findZapretBat();
  const config = loadZapretConfig();
  return {
    running: await winwsRunning(),
    available: !!bat,
    path: bat || '',
    winws: zapretHasWinws(bat),
    custom: !!config.path,
    customPath: config.path || ''
  };
}

ipcMain.handle('zapret:status', () => zapretState());

/* Общий путь сохранения выбранного файла/папки: используется и проводником,
 * и drag&drop. Возвращает свежее состояние Запрета. */
async function applyZapretTarget(target, folder) {
  const resolved = resolveZapretTarget(target);
  if (!resolved) {
    return {
      ok: false,
      error: folder ? 'bat-not-found' : 'not-bat',
      ...(await zapretState())
    };
  }

  const config = loadZapretConfig();
  config.path = target;
  saveZapretConfig();
  zapretBatCache = undefined;

  // Тумблеру нужна повышенная задача — регистрируем под новый путь.
  ensureZapretTask();

  return { ok: true, ...(await zapretState()) };
}

/* Выбор файла или папки запрета через системный проводник. */
ipcMain.handle('zapret:pick', async (event, mode) => {
  const parent = BrowserWindow.fromWebContents(event.sender) || win;
  const folder = mode === 'folder';

  const options = folder
    ? {
        title: 'Папка с запретом',
        buttonLabel: 'Выбрать папку',
        properties: ['openDirectory']
      }
    : {
        title: 'Файл запуска запрета',
        buttonLabel: 'Выбрать',
        properties: ['openFile'],
        filters: [
          { name: 'Запуск запрета', extensions: ['bat', 'cmd'] },
          { name: 'Все файлы', extensions: ['*'] }
        ]
      };

  const result = parent
    ? await dialog.showOpenDialog(parent, options)
    : await dialog.showOpenDialog(options);

  if (result.canceled || !result.filePaths[0]) {
    return { ok: false, canceled: true, ...(await zapretState()) };
  }

  return applyZapretTarget(result.filePaths[0], folder);
});

/* Путь, перетащенный в настройки (файл или папка). */
ipcMain.handle('zapret:set', (event, target) => applyZapretTarget(target, false));

ipcMain.handle('zapret:reset', async () => {
  const config = loadZapretConfig();
  config.path = '';
  saveZapretConfig();
  zapretBatCache = undefined;
  return { ok: true, ...(await zapretState()) };
});

ipcMain.handle('zapret:reveal', () => {
  const bat = findZapretBat();
  if (!bat) return false;
  shell.showItemInFolder(bat);
  return true;
});

/* Клики сериализуем: пока предыдущий тумблер не завершился, следующий ждёт. */
let zapretQueue = Promise.resolve();

ipcMain.handle('zapret:toggle', () => {
  const task = zapretQueue.then(() => toggleZapret());
  zapretQueue = task.catch(() => {});
  return task;
});

async function toggleZapret() {
  const bat = findZapretBat();
  const before = await winwsRunning();

  /* Elevated-хелпер не знает про настройки приложения: передаём ему путь
   * к bat через временный файл (пустая строка = искать самому). */
  try { fs.writeFileSync(ZAPRET_BAT_HINT, bat || '', 'utf8'); } catch {}

  // На чужих ПК запрета нет — тумблеру нечего включать.
  if (!bat && !before) return { ok: false, running: false, available: false };

  const target = before ? 'off' : 'on';

  try {
    fs.writeFileSync(ZAPRET_TARGET, target, 'utf8');
  } catch {
    return { ok: false, running: before };
  }

  const helper = path.join(__dirname, 'zapret-toggle.ps1');
  const register = path.join(__dirname, 'zapret-task-register.ps1');

  const trigger = () => execFileAsync(
    'schtasks.exe',
    ['/run', '/tn', ZAPRET_TASK],
    { windowsHide: true, encoding: 'utf8', timeout: 10000 }
  );

  // Задача — обычный путь: без UAC на каждый клик, когда она указывает
  // на helper текущей установки. Устаревшую (удалённый dev/старый) чиним.
  let taskValid = await zapretTaskIsCurrent(helper);

  // Перерегистрация могла стартовать только что (на запуске) — даём ей шанс.
  if (!taskValid && Date.now() - zapretRepairAt < 20000) {
    for (let i = 0; i < 10 && !taskValid; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      taskValid = await zapretTaskIsCurrent(helper);
    }
  }

  let triggered;
  if (taskValid) {
    triggered = await trigger();
  } else if (!app.isPackaged) {
    // Dev-копия: задача не регистрируется, запускаем/гасим напрямую.
    triggered = await toggleZapretDirect(bat, before);
  } else {
    // Один раз поднимаем права: перерегистрируем задачу и сразу выполняем
    // helper (UAC) — клик срабатывает уже сейчас, а дальше идёт без UAC.
    triggered = { ok: repairZapretTask(register, helper, true) };
  }

  if (!triggered.ok) return { ok: false, running: before };

  // Ждём, пока состояние реально станет нужным (старт winws занимает пару секунд).
  const want = target === 'on';
  let running = before;
  let again = false;
  for (let i = 0; i < 50; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    running = await winwsRunning();
    if (running === want) return { ok: true, running };

    // Задачу мог отбросить планировщик (IgnoreNew) — один раз повторяем.
    if (!again && i === 24) {
      again = true;
      taskValid = await zapretTaskIsCurrent(helper);
      if (taskValid) await trigger();
      else triggered = { ok: repairZapretTask(register, helper, true) };
    }
  }

  return { ok: true, running };
}

/* Dev-копия: не регистрируем задачу, просто запускаем/гасим winws напрямую. */
async function toggleZapretDirect(bat, before) {
  try {
    if (before) {
      return await execFileAsync('taskkill.exe', ['/IM', 'winws.exe', '/F'], {
        windowsHide: true, encoding: 'utf8', timeout: 6000
      });
    }
    if (bat && fs.existsSync(bat)) {
      const child = spawn('cmd.exe', ['/c', `"${bat}"`], {
        cwd: path.dirname(bat),
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true
      });
      child.unref();
      return { ok: true };
    }
  } catch {
    return { ok: false };
  }
  return { ok: false };
}
 /* Задача могла остаться от dev-копии или прошлой установки и указывать на
 * уже удалённый helper — тогда `/run` молча ничего не делает. Достаём
 * реальный путь действия из XML задачи (schtasks отдаёт UTF-16) и сверяем
 * с helper текущей установки. */
function normalizedPath(value) {
  return String(value || '').replace(/\//g, '\\').trim().toLowerCase();
}

async function zapretTaskActionPath() {
  const query = await execFileAsync(
    'schtasks.exe',
    ['/query', '/tn', ZAPRET_TASK, '/xml'],
    { windowsHide: true, encoding: 'buffer', timeout: 8000 }
  );
  if (!query.ok || !query.stdout) return null;

  let raw = query.stdout;
  if (!Buffer.isBuffer(raw)) raw = Buffer.from(String(raw), 'binary');

  /* schtasks отдаёт XML в UTF-16LE с BOM (в заголовке указано UTF-16), но
   * на части сборок приходит обычный UTF-8. Определяем по BOM/байтам. */
  let xml;
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    xml = raw.slice(2).toString('utf16le');
  } else if (raw.length >= 2 && raw[0] === 0x3c && raw[1] === 0x00) {
    xml = raw.toString('utf16le');
  } else {
    xml = raw.toString('utf8');
  }
  xml = xml.replace(/\u0000/g, '');

  const args = /<Arguments>([\s\S]*?)<\/Arguments>/i.exec(xml);
  const file = args ? /-File\s+"?([^"]+?)"?\s*$/i.exec(args[1].trim()) : null;
  return file ? file[1].trim() : null;
}

/* Задача актуальна, только если действие указывает на helper этой
 * установки и файл по этому пути существует. */
async function zapretTaskIsCurrent(helper) {
  if (!app.isPackaged) return false;
  const action = await zapretTaskActionPath();
  if (!action) return false;
  if (normalizedPath(action) !== normalizedPath(helper)) return false;
  try { return fs.existsSync(action); } catch { return false; }
}

/* Перерегистрация требует прав администратора: поднимаем один UAC и в том
 * же повышенном процессе регистрируем задачу (и при необходимости сразу
 * выполняем helper, чтобы клик сработал уже сейчас). */
let zapretRepairAt = 0;

function repairZapretTask(register, helper, runNow) {
  zapretRepairAt = Date.now();
  if (!app.isPackaged) return false;
  if (!fs.existsSync(register) || !fs.existsSync(helper)) return false;

  // Bootstrap-скрипт пишем в UTF-8: в аргументах командной строки
  // кириллица/кавычки ломаются, а файл читается как есть.
  const boot = path.join(os.tmpdir(), 'island-zapret-repair.ps1');
  const quote = (value) => "'" + String(value).replace(/'/g, "''") + "'";
  const lines = [
    "$ErrorActionPreference = 'Continue'",
    '& ' + quote(register),
    runNow ? ('& ' + quote(helper)) : '',
    ''
  ];
  try { fs.writeFileSync(boot, lines.join('\r\n'), 'utf8'); } catch { return false; }

  const args = `-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${boot}"`;
  try {
    /* Detach ломает `Start-Process -Verb RunAs`: elevated-процесс не стартует.
     * Держим родителя живым (attached) — он сам выйдет через мгновение. */
    spawn('powershell.exe', [
      '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command',
      `Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -ArgumentList '${args.replace(/'/g, "''")}'`
    ], { windowsHide: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

/* На старте (и после выбора bat) чиним устаревшую задачу. Здесь пытаемся
 * сделать это без UAC — молча, если приложение уже повышено (установщик
 * обычно регистрирует задачу сам). Если прав нет, тихо пропускаем: при
 * первом клике тумблер поднимет UAC один раз и починит задачу. */
async function ensureZapretTask() {
  if (!app.isPackaged) return;
  if (!findZapretBat()) return;
  const helper = path.join(__dirname, 'zapret-toggle.ps1');
  const register = path.join(__dirname, 'zapret-task-register.ps1');
  if (!fs.existsSync(helper) || !fs.existsSync(register)) return;

  if (await zapretTaskIsCurrent(helper)) return;
  if (Date.now() - zapretRepairAt < 60000) return;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', register],
      { windowsHide: true, encoding: 'utf8', timeout: 15000 }
    );
  } catch {
    // Нет прав — не страшно: задача починится при первом клике.
  }
}

/* ------------------------------------------------------------------ */
/*  Закреплённые приложения и механики джамп-листа                     */
/* ------------------------------------------------------------------ */

ipcMain.handle('taskbar:pinned', () => resolvePinned());

ipcMain.handle('taskbar:pin', async (event, target) => {
  if (!target || typeof target !== 'object' || !target.id) return resolvePinned();

  loadTaskbarPinned();

  const clip = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
  const id = String(target.id).slice(0, 1024);

  if (!taskbarPinned.some((entry) => entry.id === id)) {
    taskbarPinned.push({
      id,
      name: clip(target.name, 120),
      match: clip(target.match, 1024),
      exe: clip(target.exe, 1024),
      appId: clip(target.appId, 512),
      action: clip(target.action, 64)
    });
    saveTaskbarPinned();
  }

  return resolvePinned();
});

ipcMain.handle('taskbar:unpin', async (event, id) => {
  loadTaskbarPinned();
  taskbarPinned = taskbarPinned.filter((entry) => entry.id !== id);
  saveTaskbarPinned();
  return resolvePinned();
});

/* Миниатюры окон для превью при наведении (Aero peek). */
ipcMain.handle('taskbar:thumbs', async (event, hwnds) => {
  const list = Array.isArray(hwnds)
    ? hwnds.map(Number).filter((hwnd) => Number.isFinite(hwnd) && hwnd > 0).slice(0, 12)
    : [];
  if (!list.length) return {};

  const result = await runTool(['thumbs', '320', ...list.map(String)], 9000);
  const out = {};

  for (const line of (result.stdout || '').split(/\r?\n/)) {
    if (!line) continue;
    const [hwndRaw, data] = line.split('\u001f');
    const hwnd = Number(hwndRaw);
    if (!Number.isFinite(hwnd) || !data) continue;
    out[hwnd] = 'data:image/png;base64,' + data;
  }

  return out;
});

/* Системные шорткаты Windows (рабочие столы, «показать рабочий стол»).
 * Белый список: рендерер не может синтезировать произвольное сочетание. */
const TASKBAR_KEYS = new Set([
  'showdesktop', 'taskview', 'desktopleft', 'desktopright', 'desktopnew', 'desktopclose'
]);

ipcMain.handle('taskbar:keys', async (event, name) => {
  if (!TASKBAR_KEYS.has(name)) return false;
  const result = await runTool(['keys', name], 6000);
  return result.ok;
});

ipcMain.handle('taskbar:recent', async (event, target) => {
  const exe = target && typeof target.exe === 'string' ? target.exe.toLowerCase() : '';
  if (!exe) return [];
  return recentForApp(exe);
});

/* Джамп-лист: запустить новое окно приложения. Действие Windows идёт
 * из белого списка SYSTEM_ACTIONS, приложение — по id или пути exe. */
ipcMain.handle('taskbar:launch', async (event, target) => {
  if (!target || typeof target !== 'object') return false;

  if (typeof target.action === 'string' && SYSTEM_ACTIONS[target.action]) {
    SYSTEM_ACTIONS[target.action]();
    return true;
  }

  /* Клик по закреплённой кнопке: если программа уже работает (например,
   * игра свернулась в фон), поднимаем её окно вместо второго запуска. */
  if (target.reuse === true && typeof target.exe === 'string' && target.exe) {
    const found = await runTool(['find', target.exe], 6000);
    let running = false;
    let hwnd = 0;

    for (const line of (found.stdout || '').split(/\r?\n/)) {
      const parts = line.split('\u001f');
      if (parts.length < 3) continue;
      running = true;
      const handle = Number(parts[2]);
      if (Number.isFinite(handle) && handle > 0) { hwnd = Math.trunc(handle); break; }
    }

    if (hwnd > 0) {
      await runTool(['focus', String(hwnd)], 6000);
      taskbarSnapshotAt = 0;
      return true;
    }
    if (running) return true;
  }

  if (typeof target.appId === 'string' && target.appId) return launchAppById(target.appId);
  if (typeof target.id === 'string' && target.id && !target.exe) return launchAppById(target.id);

  if (typeof target.exe === 'string' && target.exe) {
    spawnDetached(target.exe);
    return true;
  }

  return false;
});

ipcMain.on('app:quit', requestQuit);

/* ------------------------------------------------------------------ */
/*  Системные действия меню «Пуск»                                     */
/*                                                                     */
/*  Только белый список: рендерер не может запустить произвольную      */
/*  команду, он присылает лишь id действия.                            */
/* ------------------------------------------------------------------ */

const spawnDetached = (file, args = []) => {
  const child = spawn(file, args, { detached: true, stdio: 'ignore' });
  child.unref();
};

const openSettings = (uri) => {
  shell.openExternal(uri).catch(() => {});
};

const SYSTEM_ACTIONS = {
  lock: () => spawnDetached('rundll32.exe', ['user32.dll,LockWorkStation']),
  sleep: () => spawnDetached('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']),
  shutdown: () => spawnDetached('shutdown.exe', ['/s', '/t', '0']),
  restart: () => spawnDetached('shutdown.exe', ['/r', '/t', '0']),
  explorer: () => spawnDetached('explorer.exe'),
  edge: () => {
    shell.openExternal('microsoft-edge:').catch(() => spawnDetached('msedge.exe'));
  },
  taskmgr: () => spawnDetached('taskmgr.exe'),
  control: () => spawnDetached('control.exe'),
  settings: () => openSettings('ms-settings:'),
  store: () => openSettings('ms-windows-store:'),
  wifi: () => openSettings('ms-settings:network-wifi'),
  bluetooth: () => openSettings('ms-settings:bluetooth'),
  nightlight: () => openSettings('ms-settings:nightlight'),
  airplane: () => openSettings('ms-settings:network-airplanemode'),
  batterysaver: () => openSettings('ms-settings:batterysaver'),
  display: () => openSettings('ms-settings:display'),
  sound: () => openSettings('ms-settings:sound'),
  network: () => openSettings('ms-settings:network')
};

ipcMain.on('system:action', (event, action) => {
  const handler = SYSTEM_ACTIONS[action];
  if (handler) handler();
});

/* ------------------------------------------------------------------ */
/*  Представление задач и запуск меню «Пуск» из нижней панели           */
/* ------------------------------------------------------------------ */

ipcMain.on('taskview:open', () => openTaskView());
ipcMain.on('taskview:close', () => closeTaskView());

/* Кнопка Пуск в панели: показываем остров и просим его раскрыть лаунчер. */
ipcMain.on('island:open-launcher', () => {
  showIsland();
  if (win && !win.isDestroyed()) {
    try { win.webContents.send('island:open-launcher'); } catch {}
  }
});
