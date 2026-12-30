import React from 'react';
import ReactDOM from 'react-dom/client';
import { init } from '@telegram-apps/sdk';
import App from './App';
import './styles.css';

if (window.Telegram?.WebApp) {
  init();
  window.Telegram.WebApp.ready();
  window.Telegram.WebApp.expand();
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
