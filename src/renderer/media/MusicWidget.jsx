import { motion } from 'framer-motion';
import { Artwork } from './Artwork';
import { LikeButton } from './LikeButton';
import { MediaControls } from './MediaControls';
import { useProgress } from './useProgress';
import { gradientFor, trackLines } from './utils';

/* Музыкальный виджет в духе iPhone: обложка, метаданные, тонкая
 * полоса прогресса и компактные кнопки в одной скруглённой карточке. */
export function MusicWidget({ state, artwork, onOpen, onControl, onOpenTrack, onLike }) {
  const { progress } = useProgress(state);
  const { title, artist } = trackLines(state);

  const isPlaying = !!state?.isPlaying;
  const isAd = !!state?.isAd;

  /* Площадка с фирменным оформлением: подпись в шапке виджета и
   * собственные цвета рамки/подложки. */
  const kind = state?.sourceKind || (state?.isYandex ? 'yandex' : null);
  const brandName = kind === 'yandex'
    ? 'Яндекс Музыка'
    : kind === 'spotify'
      ? 'Spotify'
      : kind === 'soundcloud'
        ? 'SoundCloud'
        : '';

  const kicker = isAd
    ? 'Реклама'
    : brandName || (isPlaying ? 'Сейчас играет' : 'Пауза');
  const seed = state?.trackKey || state?.title || state?.artist;

  return (
    <motion.div
      className={`music-widget ${isPlaying ? 'playing' : ''} ${isAd ? 'ad' : ''} ${kind ? `source-${kind}` : ''}`.trim()}
      role="button"
      tabIndex={0}
      aria-label="Открыть плеер"
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen?.();
        }
      }}
      whileHover={{ scale: 1.006 }}
      whileTap={{ scale: 0.992 }}
      transition={{ type: 'spring', stiffness: 380, damping: 26 }}
    >
      <div
        className="mw-bg"
        style={artwork
          ? { backgroundImage: `url(${artwork})` }
          : { background: gradientFor(seed) }}
      />
      <div className="mw-veil" />

      <div className="mw-content">
        <div className="mw-art-wrap">
          <Artwork
            url={artwork}
            title={state?.title}
            artist={state?.artist}
            className="mw-art"
            rounded={16}
            placeholderSize={22}
          />
          <i className={`mw-live ${isPlaying ? 'playing' : ''}`} />
        </div>

        <div className="mw-main">
          <span className="mw-kicker">
            <i className={isPlaying ? 'playing' : ''} />
            {kicker}
          </span>
          <b className="mw-title" title={title}>{title}</b>
          <span className="mw-artist" title={artist}>{artist}</span>

          <div className="mw-bar" aria-hidden="true">
            <span style={{ width: `${Math.max(0, progress * 100)}%` }} />
          </div>
        </div>

        <div className="mw-actions" onClick={(event) => event.stopPropagation()}>
          <LikeButton
            compact
            like={state?.like}
            onToggle={onLike}
            onOpenTrack={onOpenTrack}
          />
          <MediaControls
            compact
            playing={isPlaying}
            canPlay={!!state?.canPlay}
            canPause={!!state?.canPause}
            canNext={!!state?.canNext}
            canPrev={!!state?.canPrev}
            onToggle={() => onControl?.('toggle')}
            onNext={() => onControl?.('next')}
            onPrev={() => onControl?.('prev')}
          />
        </div>
      </div>
    </motion.div>
  );
}
