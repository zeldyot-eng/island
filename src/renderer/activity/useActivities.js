import { useEffect, useState } from 'react';
import { activityAPI } from '../api';

/* Подписка на «живые активности». Возвращает набор активностей и самую
 * приоритетную (её и показывает свёрнутый остров). */
export function useActivities() {
  const [activities, setActivities] = useState([]);

  useEffect(() => {
    let alive = true;

    activityAPI
      .getState()
      .then((snapshot) => {
        if (alive && snapshot && Array.isArray(snapshot.activities)) {
          setActivities(snapshot.activities);
        }
      })
      .catch(() => {});

    const unsubscribe = activityAPI.onState((snapshot) => {
      if (snapshot && Array.isArray(snapshot.activities)) {
        setActivities(snapshot.activities);
      }
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  // Самая приоритетная сверху; при равенстве — более свежая.
  const current = activities.length
    ? [...activities].sort(
        (a, b) => (b.priority || 0) - (a.priority || 0) || (b.updatedAt || 0) - (a.updatedAt || 0)
      )[0]
    : null;

  return { activities, current };
}
