/* Аккуратные SVG-иконки системных действий.
 * Используются меню «Пуск» и нижней панелью задач. */
export function Glyph({ name }) {
  const stroke = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round'
  };

  switch (name) {
    case 'explorer':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M3.5 7.5h6l2 2h9v9.3a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M4 7h9M18 7h2M4 17h4M12 17h8" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="9" cy="17" r="2" />
        </svg>
      );
    case 'taskmgr':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M5 19v-7M12 19V5M19 19v-4" />
        </svg>
      );
    case 'store':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M6 8h12l-1 11.4a1.6 1.6 0 0 1-1.6 1.6H8.6A1.6 1.6 0 0 1 7 19.4z" />
          <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
        </svg>
      );
    case 'edge':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M19.8 14.7c-1.4 3.4-4.7 5.3-8.2 4.8-3.8-.5-6.5-3.2-6.3-6.7.2-3.7 3-6.5 6.7-6.5 4.3 0 7.6 3.8 7.6 7.7" />
          <path d="M5.7 14.2c1.1 2.1 3.4 3.5 6 3.4 3.1-.1 5.8-1.9 7.4-4.4" />
          <path d="M11.3 6.3C7.9 6.6 5.3 9.2 5.2 12.4" />
        </svg>
      );
    case 'lock':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <rect x="5.5" y="10.5" width="13" height="9" rx="2" />
          <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
        </svg>
      );
    case 'sleep':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 7 7 0 1 0 20 14.5z" />
        </svg>
      );
    case 'restart':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M20 12a8 8 0 1 1-2.3-5.6" />
          <path d="M20 4v5h-5" />
        </svg>
      );
    case 'shutdown':
      return (
        <svg viewBox="0 0 24 24" {...stroke}>
          <path d="M12 3v8" />
          <path d="M6.8 6.5a8 8 0 1 0 10.4 0" />
        </svg>
      );
    default:
      return null;
  }
}
