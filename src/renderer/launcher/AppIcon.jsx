import { useState } from 'react';

const letterOf = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

/* Иконка приложения: картинка из shell, либо аккуратная буква. */
export function AppIcon({ app, className = '' }) {
  const [broken, setBroken] = useState(false);
  const showImage = !!app?.icon && !broken;

  return (
    <div className={`${className} ${showImage ? '' : 'letter'}`.trim()}>
      {showImage ? (
        <img
          src={app.icon}
          alt=""
          draggable={false}
          onError={() => setBroken(true)}
        />
      ) : (
        <span>{letterOf(app?.name)}</span>
      )}
    </div>
  );
}
