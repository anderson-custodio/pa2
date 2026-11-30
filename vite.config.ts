import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// The Android app (mode "capacitor") ships its files inside the APK, so it skips the service worker.
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    mode !== 'capacitor' &&
      VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'PA2 · Patrimônio a Dois',
        short_name: 'PA2',
        description: 'Controle financeiro mensal, investimentos e balanço patrimonial',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        orientation: 'portrait',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
        ]
      }
    })
  ]
}));
