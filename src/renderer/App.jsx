import { AnimatePresence, motion, useTransform } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import { dropletAPI, islandAPI, mediaAPI, activityAPI } from './api';
import { ACTIVITY_EXPANDED, IDLE, SIZES, SPRING, TOP } from './config';
import { ActivityView } from './activity/ActivityView';
import { useActivities } from './activity/useActivities';
import { useLauncherData } from './launcher/useLauncherData';
import { LauncherView } from './launcher/LauncherView';
import { CollapsedView } from './media/CollapsedView';
import { ExpandedView } from './media/ExpandedView';
import { useBeatPulse } from './media/useBeatPulse';
import { useDetachGesture, useDroplet } from './media/useDroplet';
import { useIdleBreath } from './media/useIdleBreath';
import { useMedia } from './media/useMedia';
import { applySourceStyle } from './theme';
import { useClock } from './useClock';
import { UpdateView } from './update/UpdateView';
import { isUpdateVisible, useUpdater } from './update/useUpdater';

function ClockCollapsed({ clock }) {
  return (
    <motion.div
      className="clock"
      initial={{ opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.2 }}
    >
      <span className="dot" />
      <span className="time">{clock.time}</span>
      <span className="date">{clock.date}</span>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  App — оболочка острова                                              */
/*                                                                     */
/*  Свёрнуто: либо часы, либо компактный плеер.                         */
/*  Развёрнуто: либо полноценный плеер, либо меню «Пуск».               */
/*  Из плеера в «Пуск» можно перейти кнопкой-сеткой, обратно —         */
/*  плашкой «Сейчас играет» в меню.                                    */
/* ------------------------------------------------------------------ */

export function App() {
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState('launcher'); // launcher | media
  // shown | circle | gone | hidden — этапы открытия и закрытия окна.
  const [visibility, setVisibility] = useState('hidden');
  // Режим «отошёл»: долгий простой системы → тонкая полоска у верха экрана.
  const [idleMode, setIdleMode] = useState(false);

  const clock = useClock();
  const launcher = useLauncherData();
  const { state: mediaState, artwork } = useMedia();
  const droplet = useDroplet();
  const { current: activity } = useActivities();
  const { update, install: installUpdate } = useUpdater();

  const hasMedia = !!mediaState;
  const isPlaying = !!mediaState?.isPlaying;
  const isYandex = !!mediaState?.isYandex;
  /* Площадка с собственным оформлением (Яндекс Музыка, Spotify,
   * SoundCloud). Если main ещё не прислал sourceKind — выводим сами. */
  const sourceKind = mediaState?.sourceKind || (isYandex ? 'yandex' : null);
  const dropletActive = droplet.active;
  const isMediaView = expanded && view === 'media' && hasMedia;
  const isActivityView = expanded && view === 'activity' && !!activity;
  /* Обновление показываем только в свёрнутом острове и только пока есть
   * что сообщить (доступно / качается / готово). Приоритет — над часами
   * и мини-плеером, но не над живой активностью. */
  const showUpdate = !expanded && isUpdateVisible(update.status);

  /* Волна «всасывания»: когда капелька вернулась, остров мягко
   * отзывается рябью у правого края — с той же стороны. */
  const prevDroplet = useRef(dropletActive);
  const [gulpKey, setGulpKey] = useState(0);

  /* Стиль источника: пока играет Яндекс Музыка / Spotify / SoundCloud,
   * остров плавно перекрашивается в палитру площадки. В момент
   * переключения по острову пробегает световой «взмах». */
  const prevSource = useRef(sourceKind);
  const [sourceSweep, setSourceSweep] = useState(0);

  useEffect(() => {
    applySourceStyle(sourceKind);

    if (sourceKind && sourceKind !== prevSource.current) {
      setSourceSweep((value) => value + 1);
    }
    prevSource.current = sourceKind;
  }, [sourceKind]);

  /* Пока запускается приложение или поднимается чужое окно, остров
   * теряет фокус. На это время blur игнорируем — и в main, и здесь,
   * иначе остров схлопнется прямо в момент открытия. */
  const blurGuardUntil = useRef(0);
  /* Остров открыт как панель поверх игры: blur не должен его сворачивать. */
  const panelModeRef = useRef(false);

  const holdOpen = (ms = 2000) => {
    blurGuardUntil.current = Date.now() + ms;
    islandAPI.suppressBlur(ms);
  };

  /* Кнопка Пуск нижней панели: main показывает остров и просит раскрыть
   * лаунчер. Ждём фазу 'shown', иначе разворот не сработает. */
  const [launcherRequest, setLauncherRequest] = useState(false);

  useEffect(() => {
    const unsubscribe = islandAPI.onOpenLauncher(() => setLauncherRequest(true));
    return unsubscribe;
  }, []);

  /* Хоткей в игре: main просит сразу раскрыть плеер для переключения музыки. */
  const [panelRequest, setPanelRequest] = useState(false);

  useEffect(() => {
    const unsubscribe = islandAPI.onPanelOpen(() => setPanelRequest(true));
    return unsubscribe;
  }, []);

  /* Панель поверх игры: пока она открыта, blur её не сворачивает. */
  useEffect(() => {
    const unsubscribe = islandAPI.onPanelMode((on) => {
      panelModeRef.current = !!on;
    });
    return unsubscribe;
  }, []);

  /* Система «отошла»: остров сжимается в полоску и уходит к верху экрана. */
  useEffect(() => {
    const unsubscribe = islandAPI.onIdle((on) => setIdleMode(!!on));
    return unsubscribe;
  }, []);

  // Пока пользователь отошёл, развёрнутый вид схлопываем один раз при
  // переходе в простой. Если он сам раскрыл остров позже — не мешаем.
  useEffect(() => {
    if (idleMode) setExpanded(false);
  }, [idleMode]);

  useEffect(() => {
    if (!launcherRequest || visibility !== 'shown') return;
    setLauncherRequest(false);
    if (dropletActive) droplet.attach();
    setView('launcher');
    setExpanded(true);
  }, [launcherRequest, visibility, dropletActive, droplet]);

  /* Панель поверх игры: сразу плеер (если есть трек) — переключение музыки.
   * Ждём 'shown', иначе размеры/анимация разворота ещё не готовы. */
  useEffect(() => {
    if (!panelRequest || visibility !== 'shown') return;
    if (dropletActive) droplet.attach();
    if (hasMedia) setView('media');
    else setView('launcher');
    setExpanded(true);
    setPanelRequest(false);
  }, [panelRequest, visibility, dropletActive, droplet, hasMedia]);

  useEffect(() => {
    if (prevDroplet.current && !dropletActive) {
      // Рябь — к моменту, когда капля уже дошла до края (~380 мс).
      const timer = setTimeout(() => setGulpKey((key) => key + 1), 240);
      prevDroplet.current = dropletActive;
      return () => clearTimeout(timer);
    }
    prevDroplet.current = dropletActive;
  }, [dropletActive]);

  // Ручной отрыв: только у свёрнутого мини-плеера и пока капельки нет.
  const detachGesture = useDetachGesture({
    enabled: !expanded && hasMedia && !dropletActive,
    onDetach: droplet.detach
  });

  // Пульс бита живёт и при оторванной капельке: уровень уходит в её окно.
  const { level } = useBeatPulse(isPlaying);
  const idle = useIdleBreath(hasMedia && !isPlaying && !expanded && !dropletActive);

  // Пульс бита + дыхание паузы в одной величине масштаба.
  const rootScale = useTransform([level, idle], (values) => {
    const [beat, breath] = values;
    return 1 + beat * 0.036 + breath;
  });

  /* Пока капля оторвана, пересылаем уровень баса в её окно (~25 fps). */
  useEffect(() => {
    if (!dropletActive) return undefined;

    let lastSent = 0;
    const forward = (value) => {
      const now = Date.now();
      if (now - lastSent < 40) return;
      lastSent = now;
      dropletAPI.setLevel(value);
    };

    const unsubscribe = level.on('change', forward);
    return unsubscribe;
  }, [dropletActive, level]);

  const activityExpandedSize =
    ACTIVITY_EXPANDED[activity?.type] || ACTIVITY_EXPANDED.pomodoro;

  const size = expanded
    ? isActivityView
      ? activityExpandedSize
      : isMediaView
        ? SIZES.mediaExpanded
        : SIZES.launcher
    : activity
      ? SIZES.activityCollapsed
      : showUpdate
        ? SIZES.updateCollapsed
        : dropletActive
          ? SIZES.clock
          : hasMedia
            ? SIZES.mediaCollapsed
            : SIZES.clock;

  /* Режим «отошёл»: сжимаемся в тонкую полоску у самого верха экрана.
   * Не трогаем активную карточку активности и развёрнутый вид. */
  const idleStrip = idleMode && !expanded && !activity && visibility === 'shown';
  const renderSize = idleStrip
    ? { width: IDLE.width, height: IDLE.height, radius: IDLE.radius }
    : size;
  const renderTop = idleStrip ? IDLE.top : TOP;

  /* Видимость окна: main сообщает, когда закрываться/открываться.
   * Закрытие двухступенчатое: сжатие в круг (circle), затем
   * исчезновение (gone) — только после него окно можно скрыть. */
  useEffect(() => {
    const unsubscribe = islandAPI.onVisibility((phase) => {
      if (phase === 'hide') {
        setExpanded(false);
        setVisibility('circle');
      } else if (phase === 'show') {
        setVisibility('shown');
      }
    });

    // Сообщаем main, что рендерер готов: он пришлёт show/hide по факту.
    islandAPI.visibilityReady();

    return unsubscribe;
  }, []);

  /* Тайминги этапов: круг держим, пока форма сжимается, затем гасим. */
  useEffect(() => {
    if (visibility === 'circle') {
      const timer = setTimeout(() => setVisibility('gone'), 300);
      return () => clearTimeout(timer);
    }

    if (visibility === 'gone') {
      const timer = setTimeout(() => {
        islandAPI.visibilityDone();
        setVisibility('hidden');
      }, 220);
      return () => clearTimeout(timer);
    }

    return undefined;
  }, [visibility]);

  /* Кликабельная зона всегда соответствует текущей цели. */
  useEffect(() => {
    if (visibility === 'shown') {
      // У полоски «отошёл» высота меньше допустимого минимума hitbox —
      // даём чуть более высокую зону, чтобы по полоске было легко попасть.
      islandAPI.setHitbox({
        width: renderSize.width,
        height: Math.max(renderSize.height, 20),
        top: renderTop
      });
    } else {
      // При закрытии остров уже сжат в круг.
      islandAPI.setHitbox({ width: 44, height: 44, top: TOP });
    }
  }, [renderSize.width, renderSize.height, renderTop, visibility]);

  /* Main должен знать, свёрнут ли остров: авто-отрыв запрещён в развороте. */
  useEffect(() => {
    dropletAPI.setIslandOpen(expanded);
  }, [expanded]);

  // Пока активность не закончилась — держимся вида активности.
  useEffect(() => {
    if (expanded && view === 'activity' && !activity) setExpanded(false);
  }, [expanded, view, activity]);

  /* Если трек закончился и сессия пропала — уходим из плеера в «Пуск». */
  useEffect(() => {
    if (expanded && view === 'media' && !hasMedia) setView('launcher');
  }, [expanded, view, hasMedia]);

  /* Клик вне острова или потеря фокуса — сворачиваем.
   * Blur приходит из main по событию окна; дублирующее window.blur
   * нужно на случай, если окно теряет фокус без события Electron. */
  useEffect(() => {
    const unsubscribe = islandAPI.onBlur(() => {
      if (panelModeRef.current) return;
      if (Date.now() < blurGuardUntil.current) return;
      setExpanded(false);
    });

    const onBlur = () => {
      if (panelModeRef.current) return;
      if (Date.now() < blurGuardUntil.current) return;
      setExpanded(false);
    };
    window.addEventListener('blur', onBlur);

    return () => {
      unsubscribe();
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        // Панель поверх игры закрываем полностью и возвращаем фокус игре.
        if (panelModeRef.current) {
          islandAPI.closePanel();
          return;
        }
        setExpanded(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const expand = (target = 'launcher') => {
    if (visibility !== 'shown') return;

    // Уже развёрнут: переключаем вид, не схлопывая.
    if (expanded) {
      if (target === 'media' && hasMedia) setView('media');
      if (target === 'activity' && activity) setView('activity');
      return;
    }

    // Разворот острова втягивает капельку в expanded-вид.
    if (dropletActive) droplet.attach();

    if (target === 'activity' && activity) setView('activity');
    else if (target === 'media' && hasMedia) setView('media');
    else setView('launcher');
    setExpanded(true);
  };

  const openLauncher = () => setView('launcher');

  const openMedia = () => {
    if (hasMedia) setView('media');
  };

  const control = (action, value) => mediaAPI.control(action, value);
  const seek = (seconds) => mediaAPI.control('seek', Math.round(seconds * 1000));
  const openTrack = () => mediaAPI.openTrack();
  const likeTrack = () => mediaAPI.toggleLike();

  const activityAction = (action, value) => {
    if (activity) activityAPI.control(activity.id, action, value);
  };

  const closeActivity = () => setExpanded(false);

  return (
    <>
      <motion.div
        className={`island ${expanded ? 'open' : ''} ${hasMedia ? 'has-media' : ''} ${activity ? 'has-activity' : ''} ${idleStrip ? 'idle' : ''} ${sourceKind ? `source-${sourceKind}` : ''}`}
        style={{ left: '50%', x: '-50%', scale: expanded || dropletActive || idleStrip ? 1 : rootScale }}
        initial={false}
        animate={
          visibility === 'shown'
            ? { width: renderSize.width, height: renderSize.height, borderRadius: renderSize.radius, top: renderTop, opacity: 1 }
            : {
                width: 44,
                height: 44,
                borderRadius: 999,
                top: TOP,
                opacity: visibility === 'circle' ? 1 : 0
              }
        }
        transition={
          visibility === 'shown'
            ? {
                width: SPRING,
                height: SPRING,
                borderRadius: SPRING,
                top: SPRING,
                opacity: { duration: 0.24, ease: 'easeOut' }
              }
            : { duration: visibility === 'circle' ? 0.3 : 0.22, ease: [0.4, 0, 0.2, 1] }
        }
        role="button"
        tabIndex={expanded ? -1 : 0}
        aria-expanded={expanded}
        aria-label={activity ? 'Открыть активность' : 'Открыть меню Пуск'}
        onClick={() => {
          if (detachGesture.shouldSuppressClick()) return;
          if (expanded) return;
          if (showUpdate) {
            // Свёрнутый остров занят обновлением: скачивание не трогаем,
            // а готовое обновление ставится автоматически (см. updateService).
            if (update.status === 'downloaded') installUpdate();
            return;
          }
          if (activity) expand('activity');
          else expand('launcher');
        }}
        onContextMenu={(event) => {
          // Правый клик по свёрнутому острову — сразу плеер.
          event.preventDefault();
          if (!expanded) expand('media');
        }}
        onPointerDown={detachGesture.onPointerDown}
        onPointerMove={detachGesture.onPointerMove}
        onPointerUp={detachGesture.onPointerUp}
        onPointerCancel={detachGesture.onPointerCancel}
        onKeyDown={(event) => {
          if (!expanded && (event.key === 'Enter' || event.key === ' ')) {
            event.preventDefault();
            if (activity) expand('activity');
            else expand();
          }
        }}
      >
        <span className="src-tint" aria-hidden="true" />

        {sourceSweep > 0 && (
          <motion.span
            key={sourceSweep}
            className="src-sweep"
            aria-hidden="true"
            initial={{ x: '-80%', opacity: 0 }}
            animate={{ x: '180%', opacity: [0, 0.95, 0.85, 0] }}
            transition={{ duration: 1.15, ease: [0.3, 0.6, 0.3, 1] }}
          />
        )}

        <motion.div
          className="island-content"
          initial={false}
          animate={{ opacity: visibility === 'shown' && !idleStrip ? 1 : 0 }}
          transition={{
            duration: visibility === 'shown' && !idleStrip ? 0.24 : 0.16,
            ease: 'easeOut'
          }}
        >
          <AnimatePresence initial={false}>
            {expanded ? (
              isActivityView ? (
                <ActivityView
                  key={`activity-${activity.id}`}
                  activity={activity}
                  expanded
                  onClose={closeActivity}
                  onOpenLauncher={openLauncher}
                  onAction={activityAction}
                />
              ) : isMediaView ? (
                <ExpandedView
                  key="media-expanded"
                  state={mediaState}
                  artwork={artwork}
                  onClose={() => setExpanded(false)}
                  onOpenLauncher={openLauncher}
                  onControl={control}
                  onSeek={seek}
                  onOpenTrack={openTrack}
                  onLike={likeTrack}
                />
              ) : (
                <LauncherView
                  key="launcher"
                  data={launcher}
                  loaded={launcher.loaded}
                  mediaState={mediaState}
                  artwork={artwork}
                  onClose={() => setExpanded(false)}
                  onHold={holdOpen}
                  onOpenMedia={openMedia}
                  onControl={control}
                  onOpenTrack={openTrack}
                  onLike={likeTrack}
                  droplet={droplet}
                />
              )
            ) : activity ? (
              <ActivityView
                key={`activity-collapsed-${activity.id}`}
                activity={activity}
                expanded={false}
                onAction={activityAction}
              />
            ) : showUpdate ? (
              <UpdateView
                key="update"
                update={update}
                onInstall={installUpdate}
              />
            ) : dropletActive ? (
              <ClockCollapsed key="clock" clock={clock} />
            ) : hasMedia ? (
              <CollapsedView
                key="media-collapsed"
                state={mediaState}
                artwork={artwork}
              />
            ) : (
              <ClockCollapsed key="clock" clock={clock} />
            )}
          </AnimatePresence>
        </motion.div>

        {gulpKey > 0 && (
          <span key={gulpKey} className="island-gulp" aria-hidden="true" />
        )}
      </motion.div>
    </>
  );
}
