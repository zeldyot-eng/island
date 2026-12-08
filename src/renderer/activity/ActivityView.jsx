import { motion } from 'framer-motion';

/* ------------------------------------------------------------------ */
/*  ActivityView — карточки «живых активностей» острова.               */
/*  Один компонент: свёрнутый компактный вид и развёрнутый с действиями. */
/* ------------------------------------------------------------------ */

const ACCENTS = {
  call: 'var(--accent)',
  download: '#60a5fa',
  record: '#f87171',
  game: '#a78bfa',
  usb: '#38bdf8',
  battery: '#fbbf24',
  heat: '#fb7185',
  pomodoro: '#fb923c'
};

const fmtClock = (sec) => {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec2 = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec2).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
};

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
};

function Ico({ name }) {
  switch (name) {
    case 'phone':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M6.5 4.5h3l1.5 4-2 1.5a12 12 0 0 0 5 5l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 6.5a2 2 0 0 1 2-2z" /></svg>;
    case 'mic':
      return <svg viewBox="0 0 24 24" {...stroke}><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M6 11a6 6 0 0 0 12 0M12 17v4" /></svg>;
    case 'mic-off':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M9 9V6a3 3 0 0 1 6 0v3M6 11a6 6 0 0 0 9 5.2M12 17v4M4 4l16 16" /></svg>;
    case 'cam':
      return <svg viewBox="0 0 24 24" {...stroke}><rect x="3" y="7" width="13" height="10" rx="2" /><path d="M16 11l5-3v8l-5-3" /></svg>;
    case 'cam-off':
      return <svg viewBox="0 0 24 24" {...stroke}><rect x="3" y="7" width="13" height="10" rx="2" /><path d="M16 11l5-3v8l-5-3M4 4l16 16" /></svg>;
    case 'grid':
      return <svg viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1.4" /><rect x="14" y="4" width="6" height="6" rx="1.4" /><rect x="4" y="14" width="6" height="6" rx="1.4" /><rect x="14" y="14" width="6" height="6" rx="1.4" /></svg>;
    case 'close':
      return <svg viewBox="0 0 24 24"><path d="M7 7l10 10M17 7L7 17" /></svg>;
    case 'download':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M12 4v10M8 10l4 4 4-4M5 19h14" /></svg>;
    case 'pause':
      return <svg viewBox="0 0 24 24"><rect x="7" y="5" width="3.4" height="14" rx="1" /><rect x="13.6" y="5" width="3.4" height="14" rx="1" /></svg>;
    case 'play':
      return <svg viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z" /></svg>;
    case 'stop':
      return <svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
    case 'folder':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M3.5 7.5h6l2 2h9v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" /></svg>;
    case 'audio':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M4 9v6h4l5 4V5L8 9z" /><path d="M17 9a4 4 0 0 1 0 6" /></svg>;
    case 'gamepad':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M7 8h10a4 4 0 0 1 3.7 5.5l-1 2.6A2.2 2.2 0 0 1 15.6 17l-1.2-1.3a3.5 3.5 0 0 0-4.8 0L8.4 17a2.2 2.2 0 0 1-4.1-1l-1-2.6A4 4 0 0 1 7 8z" /><path d="M8 11v2M7 12h2M15.5 11.5h.01M17.5 13h.01" /></svg>;
    case 'usb':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M12 3v13M12 3l3 3M12 3L9 6M12 9l3.5-2M12 13l-3.5-2" /><circle cx="12" cy="18" r="2.2" /></svg>;
    case 'eject':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M12 5l6 9H6z" /><path d="M6 19h12" /></svg>;
    case 'battery':
      return <svg viewBox="0 0 24 24" {...stroke}><rect x="3" y="8" width="16" height="9" rx="2" /><path d="M21 11v3" /><rect x="5" y="10" width="4" height="5" rx=".6" fill="currentColor" stroke="none" /></svg>;
    case 'thermo':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M10 13V5a2 2 0 0 1 4 0v8a4 4 0 1 1-4 0z" /><path d="M12 9v6" /></svg>;
    case 'timer':
      return <svg viewBox="0 0 24 24" {...stroke}><circle cx="12" cy="13" r="7" /><path d="M12 13V9M9 3h6" /></svg>;
    case 'bolt':
      return <svg viewBox="0 0 24 24"><path d="M13 3L5 13h5l-1 8 8-11h-5z" /></svg>;
    case 'open':
      return <svg viewBox="0 0 24 24" {...stroke}><path d="M14 5h5v5M19 5l-8 8M12 5H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6" /></svg>;
    default:
      return null;
  }
}

function Avatar({ name, accent }) {
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  return (
    <span className="act-avatar" style={{ '--a': accent }}>
      <span>{initial}</span>
    </span>
  );
}

function ActBtn({ icon, label, onClick, tone = '', title }) {
  return (
    <button
      type="button"
      className={`act-btn ${tone}`}
      title={title || label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}
    >
      <Ico name={icon} />
      <span>{label}</span>
    </button>
  );
}

function RoundBtn({ icon, label, onClick, tone = '' }) {
  return (
    <button
      type="button"
      className={`act-round ${tone}`}
      title={label}
      aria-label={label}
      onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}
    >
      <Ico name={icon} />
    </button>
  );
}

function Toggle({ label, value, onClick, hint }) {
  return (
    <button type="button" className="act-toggle" onClick={(e) => { e.stopPropagation(); onClick && onClick(); }}>
      <span className="act-toggle-text">
        <span>{label}</span>
        {hint && <em>{hint}</em>}
      </span>
      <span className={`act-switch ${value ? 'on' : ''}`}><i /></span>
    </button>
  );
}

/* ----------------------------- СВЁРНУТО ------------------------- */

function Collapsed({ a }) {
  const d = a.data || {};

  switch (a.type) {
    case 'call':
      return (
        <div className="act-compat">
          <Avatar name={d.name} accent={ACCENTS.call} />
          <div className="act-compat-text">
            <span className="act-compat-title">{d.name || 'Звонок'}</span>
            <span className="act-compat-sub">{d.kind || 'Входящий'} · {d.app || ''}</span>
          </div>
          <span className="act-pulse-ring"><span className="act-phone"><Ico name="phone" /></span></span>
        </div>
      );

    case 'download': {
      const pct = Math.round((Number(d.progress) || 0) * 100);
      return (
        <div className="act-compat act-has-bar">
          <span className="act-lead"><Ico name="download" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">{d.name || 'Загрузка'}</span>
            <span className="act-compat-sub">{pct}% · {d.speed || ''}</span>
          </div>
          <span className="act-metric">{pct}%</span>
          <span className="act-bar"><span style={{ width: `${pct}%` }} /></span>
        </div>
      );
    }

    case 'record':
      return (
        <div className="act-compat">
          <span className="act-rec-dot" />
          <div className="act-compat-text">
            <span className="act-compat-title">Запись экрана</span>
            <span className="act-compat-sub">{d.app || 'OBS Studio'}</span>
          </div>
          <span className="act-metric tone-rec">{fmtClock(d.seconds)}</span>
        </div>
      );

    case 'game':
      return (
        <div className="act-compat">
          <span className="act-lead"><Ico name="gamepad" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">Полный экран</span>
            <span className="act-compat-sub">{d.title || 'Игровой режим'}</span>
          </div>
          <span className="act-chip">Не мешать</span>
        </div>
      );

    case 'usb':
      return (
        <div className="act-compat">
          <span className="act-lead"><Ico name="usb" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">{d.label || 'Устройство'}</span>
            <span className="act-compat-sub">{d.charging ? `Зарядка · ${d.battery ?? ''}%` : 'Подключено'}</span>
          </div>
          <span className={`act-batt ${(d.battery ?? 100) <= 20 ? 'low' : ''}`}>
            <i style={{ width: `${clampPct(d.battery)}%` }} />
          </span>
        </div>
      );

    case 'battery':
      return (
        <div className="act-compat">
          <span className={`act-lead warn`}><Ico name="battery" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">{d.charging ? 'Зарядка' : 'Низкий заряд'}</span>
            <span className="act-compat-sub">{d.level ?? 0}% {d.charging ? '· подключено' : '· подключите зарядку'}</span>
          </div>
          <span className="act-batt low"><i style={{ width: `${clampPct(d.level)}%` }} /></span>
        </div>
      );

    case 'heat':
      return (
        <div className="act-compat">
          <span className="act-lead danger"><Ico name="thermo" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">Перегрев</span>
            <span className="act-compat-sub">высокая температура</span>
          </div>
          <span className="act-metric danger">{d.temp ?? '—'}°C</span>
        </div>
      );

    case 'pomodoro': {
      const pct = d.total ? Math.round((1 - d.remaining / d.total) * 100) : 0;
      return (
        <div className="act-compat act-has-bar">
          <span className={`act-lead pomo ${d.running ? 'run' : 'paused'}`}><Ico name="timer" /></span>
          <div className="act-compat-text">
            <span className="act-compat-title">{d.phase === 'break' ? 'Перерыв' : 'Фокус'}</span>
            <span className="act-compat-sub">{d.running ? 'идёт сессия' : 'пауза'}</span>
          </div>
          <span className="act-metric">{fmtClock(d.remaining)}</span>
          <span className="act-bar"><span style={{ width: `${pct}%` }} /></span>
        </div>
      );
    }

    default:
      return <div className="act-compat"><span className="act-compat-title">{a.title}</span></div>;
  }
}

const clampPct = (v) => Math.min(100, Math.max(0, Number(v) || 0));

/* ---------------------------- РАЗВЁРНУТО ------------------------ */

function Head({ a, onClose, onOpenLauncher }) {
  const d = a.data || {};
  const eyebrow = {
    call: 'Входящий звонок', download: 'Загрузка', record: 'Запись экрана',
    game: 'Игровой режим', usb: 'Подключено устройство', battery: 'Питание',
    heat: 'Температура', pomodoro: d.phase === 'break' ? 'Перерыв' : 'Фокус-сессия'
  }[a.type];

  return (
    <div className="act-head">
      <span className={`act-head-ico ${a.type}`}><Ico name={iconFor(a.type)} /></span>
      <div className="act-head-text">
        <span className="act-eyebrow">{eyebrow}</span>
        <span className="act-head-title">{headTitle(a)}</span>
      </div>
      <div className="act-head-actions">
        <button type="button" className="icon-btn" title="Приложения" aria-label="Приложения"
          onClick={(e) => { e.stopPropagation(); onOpenLauncher && onOpenLauncher(); }}>
          <Ico name="grid" />
        </button>
        <button type="button" className="icon-btn" title="Свернуть" aria-label="Свернуть"
          onClick={(e) => { e.stopPropagation(); onClose && onClose(); }}>
          <Ico name="close" />
        </button>
      </div>
    </div>
  );
}

function iconFor(type) {
  return {
    call: 'phone', download: 'download', record: 'record', game: 'gamepad',
    usb: 'usb', battery: 'battery', heat: 'thermo', pomodoro: 'timer'
  }[type] || 'grid';
}

function headTitle(a) {
  const d = a.data || {};
  switch (a.type) {
    case 'call': return d.name || 'Звонок';
    case 'download': return d.name || 'Загрузка';
    case 'record': return d.app || 'Запись экрана';
    case 'game': return d.title || 'Полный экран';
    case 'usb': return d.label || 'Устройство';
    case 'battery': return d.charging ? 'Идёт зарядка' : 'Низкий заряд';
    case 'heat': return 'Перегрев';
    case 'pomodoro': return `${fmtClock(d.remaining)}`;
    default: return a.title || '';
  }
}

function BodyCall({ d, act }) {
  return (
    <>
      <div className="act-hero">
        <Avatar name={d.name} accent={ACCENTS.call} />
        <div className="act-hero-text">
          <span className="act-name">{d.name || 'Неизвестный'}</span>
          <span className="act-sub">{d.kind || 'Входящий звонок'} · {d.app || 'Discord'}</span>
        </div>
      </div>
      <div className="act-actions">
        <ActBtn icon="phone" label="Ответить" tone="primary" onClick={() => act('answer')} />
        <RoundBtn icon={d.muted ? 'mic-off' : 'mic'} label={d.muted ? 'Включить микрофон' : 'Заглушить'} tone={d.muted ? 'off' : 'active'} onClick={() => act('mute')} />
        <RoundBtn icon={d.camera ? 'cam' : 'cam-off'} label="Камера" tone={d.camera ? 'active' : ''} onClick={() => act('camera')} />
        <RoundBtn icon="open" label="Открыть" onClick={() => act('open')} />
      </div>
    </>
  );
}

function BodyDownload({ d, act }) {
  const pct = clampPct(Math.round((Number(d.progress) || 0) * 100));
  return (
    <>
      <div className="act-line">
        <span className="act-big-pct">{pct}<i>%</i></span>
        <div className="act-line-info">
          <span>{d.paused ? 'Пауза' : d.speed || '—'}</span>
          <em>{d.eta ? `осталось ${d.eta}` : ''}</em>
        </div>
      </div>
      <div className="act-bar big"><span style={{ width: `${pct}%` }} /></div>
      <div className="act-actions">
        <ActBtn icon={d.paused ? 'play' : 'pause'} label={d.paused ? 'Продолжить' : 'Пауза'} tone="primary" onClick={() => act(d.paused ? 'resume' : 'pause')} />
        <ActBtn icon="folder" label="Папка" onClick={() => act('open')} />
        <RoundBtn icon="close" label="Отмена" tone="danger" onClick={() => act('stop')} />
      </div>
    </>
  );
}

function BodyRecord({ d, act }) {
  return (
    <>
      <div className="act-hero">
        <span className="act-rec-dot big" />
        <div className="act-hero-text">
          <span className="act-name">{fmtClock(d.seconds)}</span>
          <span className="act-sub">{d.paused ? 'Пауза' : 'Идёт запись'} · {d.audio ? 'со звуком' : 'без звука'}</span>
        </div>
      </div>
      <div className="act-actions">
        <ActBtn icon={d.paused ? 'play' : 'pause'} label={d.paused ? 'Продолжить' : 'Пауза'} tone="primary" onClick={() => act(d.paused ? 'resume' : 'pause')} />
        <ActBtn icon="stop" label="Стоп" tone="danger" onClick={() => act('stop')} />
        <ActBtn icon="audio" label={d.audio ? 'Звук вкл' : 'Звук выкл'} onClick={() => act('audio')} />
        <RoundBtn icon="open" label="Открыть OBS" onClick={() => act('open')} />
      </div>
    </>
  );
}

function BodyGame({ d, act }) {
  return (
    <>
      <div className="act-hero">
        <span className="act-head-ico game big-ico"><Ico name="gamepad" /></span>
        <div className="act-hero-text">
          <span className="act-name">{d.title || 'Полноэкранное приложение'}</span>
          <span className="act-sub">остров не мешает во время игры</span>
        </div>
      </div>
      <div className="act-list">
        <Toggle label="Авто-скрытие острова" value={d.autoHide} onClick={() => act('autohide')} />
        <Toggle label="Не беспокоить" value={d.dnd} onClick={() => act('dnd')} />
      </div>
    </>
  );
}

function BodyUsb({ d, act }) {
  return (
    <>
      <div className="act-hero">
        <span className="act-head-ico usb big-ico"><Ico name="usb" /></span>
        <div className="act-hero-text">
          <span className="act-name">{d.label || 'Устройство'}</span>
          <span className="act-sub">{d.charging ? `Зарядка · ${d.battery ?? ''}%` : 'Подключено'}</span>
        </div>
      </div>
      <div className="act-actions">
        <ActBtn icon="eject" label="Извлечь" tone="primary" onClick={() => act('eject')} />
        <ActBtn icon="open" label="Открыть" onClick={() => act('open')} />
      </div>
    </>
  );
}

function BodyBattery({ d, act }) {
  const pct = clampPct(d.level);
  return (
    <>
      <div className="act-hero">
        <span className="act-head-ico battery big-ico"><Ico name="battery" /></span>
        <div className="act-hero-text">
          <span className="act-name">{d.charging ? 'Идёт зарядка' : `${d.level ?? 0}%`}</span>
          <span className="act-sub">{d.charging ? 'устройство подключено к питанию' : 'заряд на исходе'}</span>
        </div>
      </div>
      <div className="act-bar big warn"><span style={{ width: `${pct}%` }} /></div>
      <div className="act-actions">
        <ActBtn icon="bolt" label="Энергосбережение" tone="primary" onClick={() => act('powersave')} />
        <ActBtn icon="close" label="Скрыть" onClick={() => act('dismiss')} />
      </div>
    </>
  );
}

function BodyHeat({ d, act }) {
  const procs = Array.isArray(d.processes) ? d.processes : [];
  return (
    <>
      <div className="act-hero">
        <span className="act-head-ico heat big-ico"><Ico name="thermo" /></span>
        <div className="act-hero-text">
          <span className="act-name big-temp">{d.temp ?? '—'}°C</span>
          <span className="act-sub">высокая температура</span>
        </div>
      </div>
      <div className="act-procs">
        {procs.slice(0, 3).map((p, i) => (
          <div className="act-proc" key={i}>
            <span className="act-proc-name">{p.name}</span>
            <span className="act-proc-bar"><i style={{ width: `${clampPct(p.cpu)}%` }} /></span>
            <span className="act-proc-cpu">{p.cpu}%</span>
          </div>
        ))}
      </div>
      <div className="act-actions">
        <ActBtn icon="thermo" label="Ограничить" tone="primary" onClick={() => act('limit')} />
        <ActBtn icon="close" label="Скрыть" onClick={() => act('dismiss')} />
      </div>
    </>
  );
}

function BodyPomodoro({ d, act }) {
  const pct = d.total ? Math.round((1 - d.remaining / d.total) * 100) : 0;
  return (
    <>
      <div className="act-hero center">
        <span className="act-name pomo-time">{fmtClock(d.remaining)}</span>
        <span className="act-sub">{d.phase === 'break' ? 'Перерыв · отдохните' : d.running ? 'Фокус · не отвлекайтесь' : 'Пауза'}</span>
      </div>
      <div className="act-bar big pomo"><span style={{ width: `${pct}%` }} /></div>
      <div className="act-actions">
        <ActBtn icon={d.running ? 'pause' : 'play'} label={d.running ? 'Пауза' : 'Продолжить'} tone="primary" onClick={() => act('toggle')} />
        <ActBtn icon="timer" label="+5 мин" onClick={() => act('extend', 5)} />
        <RoundBtn icon="stop" label="Стоп" tone="danger" onClick={() => act('stop')} />
      </div>
      <div className="act-foot">Сессий сегодня: <b>{d.sessionsToday ?? 0}</b></div>
    </>
  );
}

function Expanded({ a, onClose, onOpenLauncher, onAction }) {
  const d = a.data || {};
  const act = (action, value) => onAction && onAction(action, value);

  return (
    <>
      <Head a={a} onClose={onClose} onOpenLauncher={onOpenLauncher} />
      <div className="act-body">
        {a.type === 'call' && <BodyCall d={d} act={act} />}
        {a.type === 'download' && <BodyDownload d={d} act={act} />}
        {a.type === 'record' && <BodyRecord d={d} act={act} />}
        {a.type === 'game' && <BodyGame d={d} act={act} />}
        {a.type === 'usb' && <BodyUsb d={d} act={act} />}
        {a.type === 'battery' && <BodyBattery d={d} act={act} />}
        {a.type === 'heat' && <BodyHeat d={d} act={act} />}
        {a.type === 'pomodoro' && <BodyPomodoro d={d} act={act} />}
      </div>
    </>
  );
}

/* ------------------------------ экспорт ------------------------- */

export function ActivityView({ activity, expanded, onClose, onOpenLauncher, onAction }) {
  if (!activity) return null;

  const accent = ACCENTS[activity.type] || 'var(--accent)';

  return (
    <motion.div
      className={`act ${expanded ? 'act-open' : 'act-closed'} type-${activity.type}`}
      style={{ '--a': accent }}
      initial={{ opacity: 0, y: expanded ? 10 : 6, filter: 'blur(6px)' }}
      animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, y: expanded ? -8 : -4, filter: 'blur(5px)' }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
    >
      {expanded ? (
        <Expanded a={activity} onClose={onClose} onOpenLauncher={onOpenLauncher} onAction={onAction} />
      ) : (
        <Collapsed a={activity} />
      )}
    </motion.div>
  );
}
