import { useEffect, useMemo, useState } from 'react';

/* Часы свёрнутого острова. Обновляем раз в 30 секунд — этого достаточно,
 * потому что отображаются только часы и минуты. */
export function useClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);

  return useMemo(() => {
    const time = now.toLocaleTimeString('ru-RU', {
      hour: '2-digit',
      minute: '2-digit'
    });

    const date = now
      .toLocaleDateString('ru-RU', {
        weekday: 'short',
        day: 'numeric',
        month: 'short'
      })
      .replace(/\.$/, '');

    return { time, date };
  }, [now]);
}
