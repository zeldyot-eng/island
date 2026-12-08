import { useEffect, useState } from 'react';
import { DEFAULT_DROPLET_SETTINGS, islandAPI, updateAPI } from '../api';
import { THEMES, applyTheme } from '../theme';

/* Настройки «Запрета»: выбор файла/папки вручную, сброс и drag&drop.
 * Автообнаружение остаётся, но на чистом ПК пользователь может указать
 * general (ALT10).bat сам — путь переживает переустановку. */
function ZapretSettings() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const refresh = async () => {
    try {
      setState(await islandAPI.zapretStatus());
    } catch {}
  };

  useEffect(() => {
    refresh();
  }, []);

  const pick = async (mode) => {
    if (busy) return;
    setBusy(true);
    setNote('');

    /* Проводник забирает фокус — не даём острову свернуться, пока
     * пользователь выбирает файл. */
    islandAPI.suppressBlur?.(30000);

    try {
      const res = await islandAPI.zapretPick(mode);
      if (res?.canceled) return;
      if (res?.ok) {
        setState(res);
        setNote('Путь сохранён. Windows может один раз спросить права администратора.');
      } else {
        setState(res);
        setNote(
          mode === 'folder'
            ? 'В этой папке не нашёлся .bat-файл запуска. Выбери сам файл.'
            : 'Нужен .bat-файл запуска (например, general (ALT10).bat).'
        );
      }
    } catch {
      setNote('Не удалось открыть проводник.');
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      setState(await islandAPI.zapretReset());
      setNote('Путь сброшен — снова работает автообнаружение.');
    } catch {
      setNote('Не удалось сбросить путь.');
    } finally {
      setBusy(false);
    }
  };

  const drop = async (event) => {
    event.preventDefault();
    const file = event.dataTransfer?.files?.[0];
    if (!file || busy) return;
    const target = islandAPI.filePath ? islandAPI.filePath(file) : (file.path || '');
    if (!target) return;

    setBusy(true);
    setNote('');
    try {
      const res = await islandAPI.zapretSet(target);
      if (res) setState(res);
      if (res?.ok) {
        setNote('Путь сохранён. Windows может один раз спросить права администратора.');
      } else {
        setNote('Нужен .bat-файл запуска Запрета.');
      }
    } catch {
      setNote('Не удалось использовать этот файл.');
    } finally {
      setBusy(false);
    }
  };

  const path = state?.path || '';
  const fileName = path ? path.split(/[\\/]/).pop() : '';
  const folder = path ? path.replace(/[\\/][^\\/]+$/, '') : '';
  const found = !!state?.available;

  return (
    <div
      className={`zapret-card ${found ? 'found' : ''}`}
      onDragOver={(event) => event.preventDefault()}
      onDrop={drop}
    >
      <div className="zapret-head">
        <div className="lbl">
          <b>Файл Запрета</b>
          <span>
            {found
              ? 'Найден — кнопка «Запрет» доступна в меню «Пуск»'
              : 'Не найден. Выбери general (ALT10).bat или папку с ним'}
          </span>
        </div>
        <i className="zapret-state" aria-hidden="true" />
      </div>

      <div className={`zapret-path ${found ? '' : 'empty'}`} title={path || undefined}>
        {found ? (
          <>
            <b>{fileName}</b>
            <span>{folder}</span>
          </>
        ) : (
          <span>Файл не выбран</span>
        )}
      </div>

      {found && state?.winws === false && (
        <div className="zapret-warn">
          Рядом с файлом не нашёлся winws.exe — убедись, что выбрана папка сборки
          Запрета целиком.
        </div>
      )}

      <div className="zapret-btns">
        <button type="button" className="chip" disabled={busy} onClick={() => pick('file')}>
          Указать файл
        </button>
        <button type="button" className="chip" disabled={busy} onClick={() => pick('folder')}>
          Указать папку
        </button>
        {state?.custom && (
          <button type="button" className="chip" disabled={busy} onClick={reset}>
            Сбросить
          </button>
        )}
      </div>

      {note && <div className="zapret-note">{note}</div>}
    </div>
  );
}

/* Обновления: текущая версия, проверка и установка. */
function UpdateSettings() {
  const [version, setVersion] = useState('');
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;

    if (islandAPI.version) {
      islandAPI
        .version()
        .then((v) => { if (alive) setVersion(v || ''); })
        .catch(() => {});
    }

    updateAPI
      .getState?.()
      .then((s) => { if (alive && s) setState(s); })
      .catch(() => {});

    const unsubscribe = updateAPI.onState((s) => { if (s) setState(s); });

    return () => {
      alive = false;
      unsubscribe && unsubscribe();
    };
  }, []);

  const status = state?.status || 'idle';

  const label = {
    idle: 'Проверка ещё не запускалась',
    checking: 'Проверяем обновления…',
    available: 'Найдено обновление — начинаем загрузку…',
    downloading: `Загрузка… ${Math.round(Number(state?.percent) || 0)}%`,
    downloaded: 'Обновление готово к установке',
    current: 'У вас последняя версия',
    error: 'Не удалось проверить обновления'
  }[status] || 'Автообновление';

  const check = async () => {
    if (busy) return;
    setBusy(true);
    islandAPI.suppressBlur?.(15000);
    try {
      await updateAPI.check();
    } catch {}
    finally {
      setBusy(false);
    }
  };

  const install = () => updateAPI.install?.();

  const checking = busy || status === 'checking';
  const downloading = status === 'downloading';

  return (
    <div className={`update-card ${status}`}>
      <div className="update-head">
        <div className="lbl">
          <b>Обновления</b>
          <span>{version ? `Установлена версия ${version}` : 'Встроенное автообновление'}</span>
        </div>
        <i className="update-state" aria-hidden="true" />
      </div>

      <div className="update-status">{label}</div>

      {status === 'error' && state?.error && (
        <div className="update-error">{state.error}</div>
      )}

      <div className="update-btns">
        <button
          type="button"
          className="chip"
          disabled={busy || downloading}
          onClick={check}
        >
          {checking ? 'Проверяем…' : 'Проверить обновления'}
        </button>
        {status === 'downloaded' && (
          <button type="button" className="chip active" onClick={install}>
            Установить и перезапустить
          </button>
        )}
      </div>
    </div>
  );
}

/* Настройки капельки внутри меню «Пуск». */
function Switch({ checked, onChange, label }) {
  return (
    <button
      className={`switch ${checked ? 'on' : ''}`}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
    >
      <i />
    </button>
  );
}

export function DropletSettings({ droplet }) {
  const settings = droplet?.settings || { ...DEFAULT_DROPLET_SETTINGS };
  const update = droplet?.updateSettings || (() => {});
  const circleMode = settings.autoDetach !== false;
  const theme = settings.theme || 'green';

  /* Тему применяем сразу, не дожидаясь ответа main: перекраска должна
   * быть мгновенной. Сохранение в droplet.json всё равно придёт следом. */
  const chooseTheme = (id) => {
    if (id === theme) return;
    applyTheme(id);
    update({ theme: id });
  };

  /* Режим — это и есть autoDetach: «большой остров» его выключает,
   * «остров + круг» включает. Main при выключении сразу втягивает
   * активный круг обратно в остров. */
  const chooseMode = (circle) => {
    if (circle === circleMode) return;
    update({ autoDetach: circle });
  };

  return (
    <div className="settings-panel">
      <div className="settings-title">Внешний вид</div>

      <div className="theme-row">
        <div className="lbl">
          <b>Цвет интерфейса</b>
          <span>Акцент острова, плеера и меню</span>
        </div>
        <div className="theme-opts" role="group" aria-label="Цвет интерфейса">
          {THEMES.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`theme-opt ${theme === option.id ? 'active' : ''}`}
              style={{ '--swatch': option.accent }}
              aria-label={option.name}
              aria-pressed={theme === option.id}
              title={option.name}
              onClick={() => chooseTheme(option.id)}
            />
          ))}
        </div>
      </div>

      <div className="settings-title">Запрет</div>

      <ZapretSettings />

      <div className="settings-title">Оболочка Windows</div>

      <div className="drop-row">
        <div className="lbl">
          <b>Автоскрытие панели задач</b>
          <span>Панель Windows прячется и выезжает при наведении на нижний край</span>
        </div>
        <Switch
          label="Автоскрытие панели задач"
          checked={settings.autoHideTaskbar !== false}
          onChange={(value) => update({ autoHideTaskbar: value })}
        />
      </div>

      <div className="drop-row">
        <div className="lbl">
          <b>Скрыть иконки рабочего стола</b>
          <span>Оставить рабочий стол чистым</span>
        </div>
        <Switch
          label="Скрыть иконки рабочего стола"
          checked={settings.hideDesktopIcons}
          onChange={(value) => update({ hideDesktopIcons: value })}
        />
      </div>

      <div className="drop-row">
        <div className="lbl">
          <b>Значки панели задач</b>
          <span>Где расположить кнопки запущенных программ</span>
        </div>
        <div className="drop-chips">
          <button
            type="button"
            className={`chip ${settings.taskbarAlign !== 'left' ? 'active' : ''}`}
            onClick={() => update({ taskbarAlign: 'center' })}
          >
            По центру
          </button>
          <button
            type="button"
            className={`chip ${settings.taskbarAlign === 'left' ? 'active' : ''}`}
            onClick={() => update({ taskbarAlign: 'left' })}
          >
            Слева
          </button>
        </div>
      </div>

      <div className="mode-card">
        <div className="lbl">
          <b>Музыка</b>
          <span>Выбери, где показывать играющий трек</span>
        </div>
        <div className="mode-select" role="group" aria-label="Отображение музыки">
          <button
            type="button"
            className={`mode-opt ${!circleMode ? 'active' : ''}`}
            aria-pressed={!circleMode}
            onClick={() => chooseMode(false)}
          >
            <b>Большой остров</b>
            <span>Трек внутри острова</span>
          </button>
          <button
            type="button"
            className={`mode-opt ${circleMode ? 'active' : ''}`}
            aria-pressed={circleMode}
            onClick={() => chooseMode(true)}
          >
            <b>Остров + круг</b>
            <span>Трек в кружке справа</span>
          </button>
        </div>
      </div>

      {circleMode && (
        <div className="drop-row">
          <div className="lbl">
            <b>Задержка кружка</b>
            <span>Сколько слушать до появления</span>
          </div>
          <div className="drop-chips">
            {[2000, 3000, 5000].map((delayMs) => (
              <button
                key={delayMs}
                type="button"
                className={`chip ${settings.delayMs === delayMs ? 'active' : ''}`}
                onClick={() => update({ delayMs })}
              >
                {delayMs / 1000} с
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="settings-title">Капелька</div>

      <div className="drop-row">
        <div className="lbl">
          <b>Игнорировать fullscreen</b>
          <span>Отрывать даже поверх полноэкранных приложений</span>
        </div>
        <Switch
          label="Игнорировать fullscreen"
          checked={settings.ignoreFullscreen}
          onChange={(value) => update({ ignoreFullscreen: value })}
        />
      </div>

      <div className="drop-row">
        <div className="lbl">
          <b>Игнорировать рекламу</b>
          <span>Не блокировать отрыв во время рекламы</span>
        </div>
        <Switch
          label="Игнорировать рекламу"
          checked={settings.ignoreAds}
          onChange={(value) => update({ ignoreAds: value })}
        />
      </div>

      <div className="drop-note">
        Режим меняет только автоматическое поведение. Вручную круг можно оторвать
        или вернуть в любом режиме: потяни мини-плеер вправо или удерживай ~0.5 с.
      </div>

      {droplet?.active && (
        <div className="drop-active">
          <span>Капелька сейчас активна</span>
          <button type="button" onClick={() => droplet.attach?.()}>
            Прикрепить
          </button>
        </div>
      )}

      <div className="settings-title">Обновление</div>

      <UpdateSettings />
    </div>
  );
}
