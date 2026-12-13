import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ToastProvider } from './hooks';
import { webApp } from './telegram';
import './styles.css';

if (webApp?.initData) {
  document.documentElement.dataset.tg = '';
  webApp.ready();
  webApp.expand();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ToastProvider>
      <App />
    </ToastProvider>
  </StrictMode>,
);
