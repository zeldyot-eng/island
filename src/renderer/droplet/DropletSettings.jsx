import { DEFAULT_DROPLET_SETTINGS } from '../api';
import { THEMES, applyTheme } from '../theme';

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
    </div>
  );
}
