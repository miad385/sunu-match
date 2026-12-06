import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

function buildRevision(): string {
  const netlifyRevision = process.env.COMMIT_REF
  if (netlifyRevision && /^[a-f0-9]{12,40}$/i.test(netlifyRevision)) return netlifyRevision.slice(0, 12)
  try {
    const revision = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()
    const changes = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], { encoding: 'utf8' })
    return changes ? `${revision}+local` : revision
  } catch {
    return 'indisponible'
  }
}

export default defineConfig({
  define: { 'import.meta.env.VITE_SUNU_BUILD': JSON.stringify(buildRevision()) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'SUNU MATCH',
        short_name: 'SUNU MATCH',
        description: "Filme ton match, l'IA fait le reste.",
        lang: 'fr',
        theme_color: '#0b7a3b',
        background_color: '#0a0f0d',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        // Les médias ne sont JAMAIS mis en cache : ils sont trop lourds et
        // rempliraient le stockage du téléphone pendant un match.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // hls.js n'est utile que sur une page de match avec vidéo : on le laisse
        // hors du pré-cache pour ne pas imposer 400 Ko au premier chargement.
        globIgnores: ['**/hls*.js'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api/, /\.(mp4|webm|m3u8|ts)$/],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'CacheFirst',
            options: { cacheName: 'fonts', expiration: { maxEntries: 10 } },
          },
        ],
      },
    }),
  ],
  build: { target: 'es2020', sourcemap: false },
})
