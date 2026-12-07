import { motion } from 'framer-motion';
import { useLayoutEffect, useRef, useState } from 'react';

const GAP = 28;

/* Бегущая строка «Артист — Трек».
 * Если текст помещается — остаётся статичным, анимация не запускается.
 * Если не помещается — бесшовно едет влево и возвращается. */
export function Marquee({ text, className = '' }) {
  const wrapRef = useRef(null);
  const textRef = useRef(null);
  const [distance, setDistance] = useState(0);

  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    const label = textRef.current;
    if (!wrap || !label) return;

    const measure = () => {
      const over = label.scrollWidth > wrap.clientWidth - 2;
      setDistance(over ? label.scrollWidth + GAP : 0);
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(wrap);
    observer.observe(label);

    return () => observer.disconnect();
  }, [text]);

  const scrolling = distance > 0;
  const duration = Math.max(7, distance / 26);

  return (
    <div className={`marquee ${className}`} ref={wrapRef}>
      <motion.div
        className="marquee-inner"
        key={text}
        animate={scrolling ? { x: [0, -distance] } : { x: 0 }}
        transition={scrolling
          ? { duration, repeat: Infinity, repeatType: 'loop', ease: 'linear', repeatDelay: 1.4 }
          : { duration: 0 }}
      >
        <span className="marquee-text" ref={textRef}>{text}</span>
        {scrolling && <span className="marquee-text" aria-hidden="true">{text}</span>}
      </motion.div>
    </div>
  );
}
