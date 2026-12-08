/* Размеры острова для каждого состояния.
 * width/height/radius анимируются Framer Motion, а hitbox сообщается
 * главному процессу, чтобы клики проходили именно по видимой области. */

export const TOP = 14;

/* Полоска «отошёл»: тонкая линия у самого верха экрана. */
export const IDLE = { width: 116, height: 7, radius: 999, top: 0 };

export const SIZES = {
  clock: { width: 248, height: 44, radius: 999 },
  mediaCollapsed: { width: 344, height: 50, radius: 999 },
  mediaExpanded: { width: 424, height: 600, radius: 24 },
  launcher: { width: 640, height: 504, radius: 18 },
  activityCollapsed: { width: 330, height: 50, radius: 999 },
  updateCollapsed: { width: 320, height: 50, radius: 999 }
};

/* Развёрнутая карточка активности: высота зависит от типа. */
export const ACTIVITY_EXPANDED = {
  call: { width: 384, height: 180, radius: 26 },
  download: { width: 384, height: 214, radius: 26 },
  record: { width: 384, height: 180, radius: 26 },
  game: { width: 384, height: 238, radius: 26 },
  usb: { width: 384, height: 180, radius: 26 },
  battery: { width: 384, height: 200, radius: 26 },
  heat: { width: 384, height: 264, radius: 26 },
  pomodoro: { width: 384, height: 252, radius: 26 }
};

/* Пружина ~450 мс: достаточно упругая, но без «резины». */
export const SPRING = {
  type: 'spring',
  stiffness: 205,
  damping: 25,
  mass: 0.9
};

export const SOFT_SPRING = {
  type: 'spring',
  stiffness: 160,
  damping: 22,
  mass: 0.9
};
