import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const reportedRecently = new Map<string, number>();

function reportUiError(title: string, message: string, detail?: string) {
  const clean = (message || '').trim();
  if (!clean) return;
  const now = Date.now();
  const last = reportedRecently.get(clean) || 0;
  if (now - last < 5000) return;
  reportedRecently.set(clean, now);
  try {
    void fetch('/api/error-logs/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'frontend',
        title,
        message: clean.slice(0, 400),
        detail: detail ? String(detail).slice(0, 1500) : undefined,
      }),
    }).catch(() => {});
  } catch {
    // ignore reporting failures
  }
}

window.addEventListener('error', (event) => {
  if (!event.message || event.message === 'Script error.') return;
  const loc = event.filename ? `${event.filename}:${event.lineno || 0}` : undefined;
  reportUiError(
    'Erro na interface',
    event.message,
    event.error?.stack || loc
  );
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const msg = reason instanceof Error ? reason.message : String(reason || '');
  // Ignore benign HMR websocket rejections
  if (/websocket|vite/i.test(msg)) return;
  reportUiError(
    'Promise rejeitada na interface',
    msg,
    reason instanceof Error ? reason.stack : undefined
  );
});

createRoot(document.getElementById('root')!).render(<App />);
