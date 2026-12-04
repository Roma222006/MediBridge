import React from 'react';
import ReactDOM from 'react-dom/client';
import i18n, { preloadNamespacesForRoute } from './i18n/config';
import App from './App';
import './styles/main.css';

function readCachedUser() {
  try {
    const raw = window.localStorage.getItem('medibridge_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function bootstrap() {
  if (typeof window !== 'undefined') {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    await preloadNamespacesForRoute(
      window.location.pathname,
      readCachedUser(),
      i18n.resolvedLanguage || i18n.language
    );
  }

  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

bootstrap();
