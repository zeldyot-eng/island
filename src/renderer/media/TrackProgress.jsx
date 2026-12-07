import { useEffect, useRef, useState } from 'react';
import { clamp, formatTime } from './utils';

/* ------------------------------------------------------------------ */
/*  TrackProgress                                                      */
/*                                                                     */
/*  Draggable-полоса: во время перетаскивания показываем локальное     */
/*  значение, после отпускания — оптимистичное, пока SMTC не пришлёт  */
/*  настоящую позицию. Так UI не «прыгает» назад.                     */
/* ------------------------------------------------------------------ */

export function TrackProgress({ position, duration, onSeek, disabled }) {
  const trackRef = useRef(null);
  const [dragValue, setDragValue] = useState(null);
  const [optimistic, setOptimistic] = useState(null);

  const dragging = dragValue !== null;

  useEffect(() => {
    if (optimistic === null) return undefined;

    if (Math.abs(position - optimistic) < 1.5) {
      setOptimistic(null);
      return undefined;
    }

    const timer = setTimeout(() => setOptimistic(null), 1600);
    return () => clearTimeout(timer);
  }, [position, optimistic]);

  const valueAt = (clientX) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;

    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    return ratio * duration;
  };

  const commit = (seconds) => {
    const clamped = clamp(seconds, 0, duration);
    setOptimistic(clamped);
    onSeek?.(clamped);
  };

  const handleDown = (event) => {
    if (disabled || duration <= 0) return;
    event.preventDefault();
    event.stopPropagation();

    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    setDragValue(valueAt(event.clientX));
  };

  const handleMove = (event) => {
    if (!dragging) return;
    event.preventDefault();
    setDragValue(valueAt(event.clientX));
  };

  const handleUp = (event) => {
    if (!dragging) return;
    event.preventDefault();

    const value = valueAt(event.clientX);
    setDragValue(null);
    commit(value);
  };

  const handleCancel = () => setDragValue(null);

  const handleKey = (event) => {
    if (disabled || duration <= 0) return;

    const step = event.shiftKey ? 30 : 5;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      commit(Math.min(duration, (optimistic ?? position) + step));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      commit(Math.max(0, (optimistic ?? position) - step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      commit(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      commit(duration);
    }
  };

  const shown = dragging ? dragValue : optimistic ?? position;
  const ratio = duration > 0 ? clamp(shown / duration, 0, 1) : 0;

  return (
    <div className={`progress ${dragging ? 'dragging' : ''} ${disabled ? 'disabled' : ''}`}>
      <div
        className="progress-row"
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label="Позиция трека"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, Math.round(duration))}
        aria-valuenow={Math.round(shown)}
        aria-disabled={disabled}
        onPointerDown={handleDown}
        onPointerMove={handleMove}
        onPointerUp={handleUp}
        onPointerCancel={handleCancel}
        onKeyDown={handleKey}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${ratio * 100}%` }} />
          <div className="progress-knob" style={{ left: `${ratio * 100}%` }} />
        </div>
      </div>

      <div className="progress-times">
        <span>{formatTime(shown)}</span>
        <span>{duration > 0 ? formatTime(duration) : '—:—'}</span>
      </div>
    </div>
  );
}
