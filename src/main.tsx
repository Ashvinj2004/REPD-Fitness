import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { Capacitor } from '@capacitor/core'
import './index.css'
import App from './App'
import { initCloud } from './lib/cloud'

initCloud()
// In the store app the files ship inside the app, so the offline service worker is only for the web/PWA version.
if (!Capacitor.isNativePlatform()) registerSW({ immediate: true })

// Ask the browser not to evict our IndexedDB under storage pressure.
navigator.storage?.persist?.().catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
