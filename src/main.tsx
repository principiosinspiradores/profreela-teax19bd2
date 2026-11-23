/* Main entry point for the application - renders the root React component */
import './hooks/useInstallPrompt'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'

// Auto-recuperação de chunk obsoleto após redeploy (o index.html tem no-store,
// mas um SW em cache antigo pode servir um chunk que já não existe).
window.addEventListener('error', (event) => {
  const isChunkError =
    event.message &&
    (event.message.includes('dynamically imported module') ||
      event.message.includes('Loading chunk') ||
      event.message.includes('Failed to fetch') ||
      event.message.includes('Importing a module script failed'))
  if (isChunkError) {
    const key = 'profreela_pwa_chunk_reload'
    const last = sessionStorage.getItem(key)
    const now = Date.now()
    if (!last || now - parseInt(last, 10) > 10000) {
      sessionStorage.setItem(key, String(now))
      window.location.reload()
    }
  }
})

// Registra o service worker. O backend do PocketBase vive em outro host
// (VITE_POCKETBASE_URL), então a origem vai no ?b= para o fallback de
// notificação do service worker saber onde buscar a fila.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    const backend = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/+$/, '')
    const swUrl = '/sw.js' + (backend ? '?b=' + encodeURIComponent(backend) : '')
    navigator.serviceWorker
      .register(swUrl)
      .then((reg) => reg.update().catch(() => {}))
      .catch((err) => console.warn('[PWA] falha ao registrar o service worker:', err))
  })
}

// @skip-protected: Do not remove. Required for React rendering.
createRoot(document.getElementById('root')!).render(<App />)
