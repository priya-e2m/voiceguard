import { useEffect, useRef, useState } from 'react';
import { useLoadingBar } from '../lib/loadingBar';

export function TopProgressBar() {
  const { activeCount, hasError, cycle } = useLoadingBar();
  const active = activeCount > 0;
  const [visible, setVisible] = useState(false);
  const [fading, setFading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [slow, setSlow] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const shownAt = useRef(0);
  const handledCycle = useRef(0);
  const fadeTimer = useRef<number | null>(null);
  const hideTimer = useRef<number | null>(null);

  useEffect(() => {
    if (active) {
      if (handledCycle.current === cycle) return;
      handledCycle.current = cycle;
      if (fadeTimer.current !== null) window.clearTimeout(fadeTimer.current);
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
      setSlow(false);
      setTimedOut(false);
      setFading(false);
      const showTimer = window.setTimeout(() => {
        shownAt.current = Date.now();
        setVisible(true);
        setProgress(7);
        setAnnouncement('Loading');
      }, 150);
      const trickleTimer = window.setInterval(() => {
        setProgress((value) => Math.min(85, value + Math.max(1, (85 - value) * 0.12)));
      }, 250);
      const slowTimer = window.setTimeout(() => setSlow(true), 5000);
      const safetyTimer = window.setTimeout(() => {
        setVisible(true);
        setProgress(100);
        setSlow(true);
        setTimedOut(true);
        setAnnouncement('Loading is taking longer than expected');
        fadeTimer.current = window.setTimeout(() => {
          setFading(true);
          hideTimer.current = window.setTimeout(() => {
            setVisible(false);
            setFading(false);
          }, 150);
        }, 300);
      }, 30_000);
      return () => {
        window.clearTimeout(showTimer);
        window.clearInterval(trickleTimer);
        window.clearTimeout(slowTimer);
        window.clearTimeout(safetyTimer);
      };
    }

    if (!visible) {
      if (timedOut) setAnnouncement('Finished loading');
      return;
    }
    setProgress(100);
    setAnnouncement('Finished loading');
    const remaining = Math.max(0, 300 - (Date.now() - shownAt.current));
    const finishTimer = window.setTimeout(() => {
      setFading(true);
      hideTimer.current = window.setTimeout(() => {
        setVisible(false);
        setFading(false);
        setSlow(false);
        setTimedOut(false);
      }, 150);
    }, remaining);
    fadeTimer.current = finishTimer;
    return () => {
      window.clearTimeout(finishTimer);
      if (hideTimer.current !== null) window.clearTimeout(hideTimer.current);
    };
  }, [active, cycle]);

  return <>
    <div
      className={`vg-top-progress${visible ? ' is-visible' : ''}${fading ? ' is-fading' : ''}${hasError && !active ? ' is-error' : ''}`}
      role="progressbar"
      aria-label="Page loading progress"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      aria-busy={active && !timedOut}
      style={{ transform: `scaleX(${progress / 100})` }}
    />
    <span className="vg-sr-only" role="status" aria-live="polite">{announcement}</span>
    {visible && slow && <div className="vg-loading-toast" role={timedOut ? 'alert' : 'status'}>
      {timedOut ? 'This request is taking longer than expected. Please retry if it fails.' : 'The server is waking up; this can take up to a minute.'}
    </div>}
  </>;
}
