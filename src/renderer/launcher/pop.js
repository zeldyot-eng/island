/* Общая пружина входа/выхода поповеров нижней панели задач.
 * Одна конфигурация на все панели, меню и настройки — чтобы всё
 * появлялось и исчезало одинаково мягко. */
export const POP = {
  initial: { opacity: 0, y: 10, scale: 0.97 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 8, scale: 0.97, transition: { duration: 0.16, ease: 'easeIn' } },
  transition: { type: 'spring', stiffness: 360, damping: 30, mass: 0.8 }
};
