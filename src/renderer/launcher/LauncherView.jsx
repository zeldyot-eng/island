import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { islandAPI } from '../api';
import { MusicWidget } from '../media/MusicWidget';
import { AppIcon } from './AppIcon';
import { DropletSettings } from '../droplet/DropletSettings';
import { Glyph } from '../Glyph';

const PIN_NAMES = [
  'проводник', 'file explorer', 'блокнот', 'notepad', 'параметры', 'settings',
  'калькулятор', 'calculator', 'терминал', 'terminal', 'word', 'excel',
  'powerpoint', 'edge', 'google chrome', 'chrome', 'discord', 'steam',
  '7-zip file manager', 'wps office', 'paint', 'snipping tool'
];

/* Быстрый доступ: системные разделы Windows, которые не всегда
 * попадают в список ярлыков. Все действия — из белого списка main. */
const QUICK_ACTIONS = [
  { id: 'action:explorer', name: 'Проводник', kind: 'action', action: 'explorer' },
  { id: 'action:edge', name: 'Браузер Edge', kind: 'action', action: 'edge' }
];

function letterOf(name) {
  return (String(name || '?').trim()[0] || '?').toUpperCase();
}

/* 12 ячеек «Закреплено»: одна занята кнопкой «Запрет», 11 — приложения. */
function pickPinned(apps) {
  const picked = [];
  const used = new Set();
  const lowered = apps.map((app) => app.name.toLowerCase());

  for (const name of PIN_NAMES) {
    const index = lowered.indexOf(name);
    if (index >= 0 && !used.has(index)) {
      used.add(index);
      picked.push(apps[index]);
    }
    if (picked.length >= 11) break;
  }

  for (let i = 0; i < apps.length && picked.length < 11; i += 1) {
    if (!used.has(i)) {
      used.add(i);
      picked.push(apps[i]);
    }
  }

  return picked;
}

function SkeletonTiles() {
  return (
    <div className="tiles">
      {Array.from({ length: 12 }, (_, index) => (
        <div className="tile" key={index}>
          <div className="ico sk" />
          <span className="nm"> </span>
        </div>
      ))}
    </div>
  );
}

export function LauncherView({
  data,
  loaded,
  mediaState,
  artwork,
  onClose,
  onHold,
  onOpenMedia,
  onControl,
  onOpenTrack,
  onLike,
  droplet
}) {
  const [mode, setMode] = useState('home'); // home | all | search | settings
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);

  /* «Запрет» — фоновый winws. Держим состояние вкл/выкл и опрашиваем его,
   * пока лаунчер открыт, чтобы кнопка всегда отражала реальность.
   * На ПК без zapret (нет general (ALT10).bat) плитка не показывается. */
  const [zapret, setZapret] = useState({ running: false, available: null, busy: false });

  useEffect(() => {
    let alive = true;
    let timer = null;

    const refresh = async () => {
      try {
        const res = await islandAPI.zapretStatus();
        if (!alive) return;

        const available = res?.available !== false;
        setZapret((z) => (z.busy ? z : { ...z, running: !!res?.running, available }));
      } catch {}

      /* Опрос не останавливаем: путь к Запрету можно задать в настройках
       * прямо сейчас, и плитка должна появиться без перезапуска. */
      if (alive) timer = setTimeout(refresh, 3000);
    };

    refresh();

    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, []);

  const toggleZapret = async () => {
    if (zapret.busy || zapret.available === false) return;
    onHold?.(12000);
    setZapret((z) => ({ ...z, busy: true }));
    try {
      const res = await islandAPI.zapretToggle();
      setZapret((z) => ({
        ...z,
        running: !!res?.running,
        available: res?.available === false ? false : z.available,
        busy: false
      }));
    } catch {
      setZapret((z) => ({ ...z, busy: false }));
    }
  };

  const inputRef = useRef(null);
  const listRef = useRef(null);

  const apps = data.apps;
  const recents = data.recents;

  const pinned = useMemo(() => pickPinned(apps), [apps]);
  const searchable = useMemo(() => [...QUICK_ACTIONS, ...apps], [apps]);

  /* Быстрый доступ берёт настоящие иконки установленных Проводника и Edge,
   * а SVG-глиф остаётся запасным вариантом, пока список не загружен. */
  const quickIcons = useMemo(() => {
    const find = (pattern) => apps.find((app) => pattern.test(app.name))?.icon || null;
    return {
      explorer: data.systemIcons?.explorer || find(/проводник|file explorer/i),
      edge: data.systemIcons?.edge || find(/microsoft edge|^edge$/i)
    };
  }, [apps, data.systemIcons]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (mode === 'all') return apps;
    if (!q) return [];
    return searchable.filter((item) => item.name.toLowerCase().includes(q));
  }, [apps, mode, query, searchable]);

  /* Автофокус после разворота: ждём, пока контейнер доанимируется. */
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 160);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (mode === 'home') {
      const timer = setTimeout(() => inputRef.current?.focus(), 40);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [mode]);

  useEffect(() => {
    setSelected(0);
  }, [mode, query]);

  useEffect(() => {
    const row = listRef.current?.querySelector('.row.selected');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const showHome = () => {
    setMode('home');
    setQuery('');
  };

  const launch = async (item) => {
    if (!item) return;

    if (item.kind === 'action') {
      onHold?.(8000);
      islandAPI.systemAction(item.action);
      return;
    }

    onHold?.(8000);
    try { await islandAPI.launchApp(item.id); } catch {}
  };

  const openRecent = async (item) => {
    onHold?.(8000);
    try { await islandAPI.openRecent(item.file); } catch {}
  };

  const handleInput = (event) => {
    const value = event.target.value;
    setQuery(value);

    if (value.trim()) setMode('search');
    else if (mode !== 'home') setMode('home');
  };

  const handleSearchKey = (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (mode === 'home' || !filtered.length) return;
      event.preventDefault();
      setSelected((current) => {
        const next = current + (event.key === 'ArrowDown' ? 1 : -1);
        return Math.max(0, Math.min(filtered.length - 1, next));
      });
      return;
    }

    if (event.key === 'Enter') {
      if (mode !== 'home' && filtered[selected]) {
        event.preventDefault();
        launch(filtered[selected]);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();

      if (mode !== 'home') showHome();
      else onClose?.();
    }
  };

  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <motion.div
      className="expanded launcher-view"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      <div className="panel">
        <div className="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
            <circle cx="11" cy="11" r="6.5" />
            <path d="M15.8 15.8l4.2 4.2" />
          </svg>
          <input
            ref={inputRef}
            type="text"
            autoComplete="off"
            spellCheck="false"
            placeholder="Поиск приложений и разделов Windows"
            aria-label="Поиск приложений и разделов Windows"
            value={query}
            onChange={handleInput}
            onKeyDown={handleSearchKey}
          />
          <span className="key">Ctrl K</span>
          <button
            className={`search-gear ${mode === 'settings' ? 'on' : ''}`}
            type="button"
            title="Настройки острова"
            aria-label="Настройки острова"
            aria-pressed={mode === 'settings'}
            onClick={(event) => {
              event.stopPropagation();
              setQuery('');
              setSelected(0);
              setMode('settings');
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3.1" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          <button
            className="search-close"
            type="button"
            title="Свернуть остров"
            aria-label="Свернуть остров"
            onClick={(event) => {
              event.stopPropagation();
              onClose?.();
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 7l10 10M17 7L7 17" />
            </svg>
          </button>
        </div>

        <div className={`body ${mode !== 'home' ? 'hidden' : ''}`}>
          <div className="home-scroll">
            <div className="sect">
              <span>Закреплено</span>
              <button
                className="more"
                type="button"
                onClick={() => {
                  setQuery('');
                  setMode('all');
                }}
              >
                Все приложения
                <svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>

            {loaded ? (
              <div className="tiles">
                <button
                  className={`tile tile-zapret ${zapret.running ? 'on' : ''} ${zapret.busy ? 'busy' : ''} ${zapret.available === false ? 'missing' : ''}`}
                  type="button"
                  title={
                    zapret.available === false
                      ? 'Файл Запрета не найден — указать в настройках'
                      : zapret.running
                        ? 'Выключить «запрет»'
                        : 'Включить «запрет»'
                  }
                  aria-label={
                    zapret.available === false
                      ? 'Указать файл запрета в настройках'
                      : zapret.running
                        ? 'Выключить запрет'
                        : 'Включить запрет'
                  }
                  aria-pressed={zapret.available === false ? undefined : zapret.running}
                  onClick={() => {
                    if (zapret.available === false) setMode('settings');
                    else toggleZapret();
                  }}
                >
                  <span className="ico zapret-ico">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 3l7 3v5.2c0 4.6-3 7.6-7 9-4-1.4-7-4.4-7-9V6z" />
                      {zapret.available === false
                        ? <path d="M9 9l6 6M15 9l-6 6" />
                        : zapret.running
                          ? <path d="M9 12.2l2 2 4-4.2" />
                          : <path d="M12 8v4.6M12 15.8h.01" />}
                    </svg>
                    <i className="zapret-dot" aria-hidden="true" />
                  </span>
                  <span className="nm">Запрет</span>
                </button>
                {pinned.map((app) => (
                  <button
                    className="tile"
                    key={app.id}
                    type="button"
                    title={app.name}
                    onClick={() => launch(app)}
                  >
                    <AppIcon app={app} className="ico" />
                    <span className="nm">{app.name}</span>
                  </button>
                ))}
              </div>
            ) : (
              <SkeletonTiles />
            )}

            {mediaState && (
              <MusicWidget
                state={mediaState}
                artwork={artwork}
                onOpen={onOpenMedia}
                onControl={onControl}
                onOpenTrack={onOpenTrack}
                onLike={onLike}
              />
            )}

            <div className="sect"><span>Быстрый доступ</span></div>
            <div className="quick two">
              {QUICK_ACTIONS.map((action) => (
                <button
                  className="qbtn"
                  key={action.id}
                  type="button"
                  onClick={() => {
                    onHold?.(8000);
                    islandAPI.systemAction(action.action);
                  }}
                >
                  <span className="qglyph">
                    {quickIcons[action.action]
                      ? <img src={quickIcons[action.action]} alt="" draggable="false" />
                      : <Glyph name={action.action} />}
                  </span>
                  <span className="qlbl">{action.name}</span>
                </button>
              ))}
            </div>

            {recents.length > 0 && (
              <>
                <div className="sect"><span>Рекомендуем</span></div>
                <div className="recs">
                  {recents.map((item) => (
                    <button className="rec" key={item.id} type="button" onClick={() => openRecent(item)}>
                      <AppIcon app={item} className="ri" />
                      <span className="txt">
                        <b>{item.name}</b>
                        <span>Недавний файл</span>
                      </span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        <div className={`results ${mode !== 'home' ? 'show' : ''}`}>
          <div className="rhead">
            <button
              className={`back ${mode === 'all' || mode === 'settings' ? '' : 'hidden'}`}
              type="button"
              aria-label="Назад"
              onClick={showHome}
            >
              <svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" /></svg>
            </button>
            <span>
              {mode === 'all' ? 'Все приложения' : mode === 'settings' ? 'Настройки острова' : 'Результаты поиска'}
            </span>
            <span className="rcount">{mode === 'settings' ? '' : filtered.length || ''}</span>
          </div>

          {mode === 'settings' ? (
            <DropletSettings droplet={droplet} />
          ) : (
            <div className="rlist" ref={listRef}>
              {filtered.length === 0 ? (
                <div className="empty">Ничего не найдено</div>
              ) : (
                filtered.map((item, index) => {
                  const letter = letterOf(item.name);
                  const prevLetter = index > 0 ? letterOf(filtered[index - 1].name) : '';
                  const showHeader = mode === 'all' && letter !== prevLetter;

                  return (
                    <Fragment key={item.id}>
                      {showHeader && <div className="alpha">{letter}</div>}
                      <button
                        className={`row ${index === selected ? 'selected' : ''}`}
                        type="button"
                        onMouseEnter={() => setSelected(index)}
                        onClick={() => launch(item)}
                      >
                        {item.kind === 'action' ? (
                          <span className="ric glyph"><Glyph name={item.action} /></span>
                        ) : (
                          <AppIcon app={item} className="ric" />
                        )}
                        <span className="nm">{item.name}</span>
                        {item.kind === 'action' && <span className="tag">Система</span>}
                      </button>
                    </Fragment>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
