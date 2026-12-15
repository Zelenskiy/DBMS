import { useEffect, useState } from 'react';
import { AccessLogo } from './icons';

/** Повноекранний режим: браузери дозволяють його лише після дії користувача (клік, дотик, клавіша). */
export const fullscreenSupported = () => typeof document !== 'undefined' && !!document.documentElement.requestFullscreen;

export function enterFullscreen() {
  if (!fullscreenSupported() || document.fullscreenElement) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
    /* користувач або браузер відмовили — працюємо у вікні */
  });
}

export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else enterFullscreen();
}

export function useIsFullscreen() {
  const [fs, setFs] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  return fs;
}

const isStandalone = () =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

/**
 * Заставка під час запуску. Перший клік, дотик чи клавіша вмикає повноекранний режим,
 * щоб застосунок виглядав як окрема програма.
 */
export function Splash({ onDone }: { onDone: () => void }) {
  const [ready, setReady] = useState(false);
  const supported = fullscreenSupported();

  useEffect(() => {
    const t = setTimeout(() => setReady(true), 900);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!ready) return;
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.key === 'Escape' || e.key === 'Tab')) {
        onDone();
        return;
      }
      enterFullscreen();
      onDone();
    };
    window.addEventListener('pointerup', go, { once: true });
    window.addEventListener('keydown', go, { once: true });
    return () => {
      window.removeEventListener('pointerup', go);
      window.removeEventListener('keydown', go);
    };
  }, [ready, onDone]);

  return (
    <div className="splash" role="dialog" aria-label="Запуск WebAccess">
      <div className="splash-card">
        <div className="splash-logo">
          <AccessLogo size={72} />
        </div>
        <div className="splash-name">WebAccess</div>
        <div className="splash-sub">Система керування базами даних</div>
        {!ready ? (
          <div className="splash-progress">
            <span />
          </div>
        ) : (
          <div className="splash-hint">
            {supported ? 'Натисніть будь-де, щоб почати роботу в повноекранному режимі' : 'Натисніть будь-де, щоб почати роботу'}
            {!supported && !isStandalone() && (
              <small>Щоб відкривати на весь екран на iPhone, додайте сторінку на початковий екран: «Поділитися» → «На початковий екран».</small>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
