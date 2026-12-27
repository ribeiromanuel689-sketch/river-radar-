import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { applyThemePreference, getSavedTheme } from './lib/theme.ts';

applyThemePreference(getSavedTheme());

createRoot(document.getElementById('root')!).render(<App />);

if (typeof window !== 'undefined') {
  const loadFontsAsync = () => {
    if (document.getElementById('rr-google-fonts')) return;
    const link = document.createElement('link');
    link.id = 'rr-google-fonts';
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400..700;1,9..40,400..700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap';
    document.head.appendChild(link);
  };

  const ensureManifestLink = () => {
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/manifest.webmanifest';
      document.head.appendChild(link);
    }
  };

  const registerServiceWorker = () => {
    ensureManifestLink();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          void reg.update().catch(() => undefined);
        })
        .catch(() => undefined);
    }
  };

  registerServiceWorker();

  if (document.readyState === 'complete') {
    setTimeout(loadFontsAsync, 120);
  } else {
    window.addEventListener('load', () => setTimeout(loadFontsAsync, 120), { once: true });
  }
}
