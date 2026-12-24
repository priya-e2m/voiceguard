import { useEffect, useState } from 'react';

export function OfflineBanner() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const onlineAgain = () => setOnline(true);
    const offlineNow = () => setOnline(false);
    window.addEventListener('online', onlineAgain);
    window.addEventListener('offline', offlineNow);
    return () => {
      window.removeEventListener('online', onlineAgain);
      window.removeEventListener('offline', offlineNow);
    };
  }, []);
  return online ? null : <div className="vg-offline-banner" role="status" aria-live="polite">Offline · showing available saved information</div>;
}
