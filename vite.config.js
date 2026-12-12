import { defineConfig, loadEnv } from 'vite'
import { KEYWORDS } from './src/utils/categorySuggest.js'
import react from '@vitejs/plugin-react'
import { visualizer } from 'rollup-plugin-visualizer'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const { ANALYZE, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY } = loadEnv(mode, '', '')
  const desktop = mode === 'desktop'
  const mobile = mode === 'mobile'
  let supabaseOrigin = null
  if (VITE_SUPABASE_URL) {
    try {
      const parsed = new URL(VITE_SUPABASE_URL)
      if (parsed.protocol === 'https:') supabaseOrigin = parsed.origin
    } catch {
      supabaseOrigin = null
    }
  }

  return {
  plugins: [
    react(),
    supabaseOrigin && {
      name: 'supabase-preconnect',
      transformIndexHtml() {
        return [
          { tag: 'link', attrs: { rel: 'preconnect', href: supabaseOrigin, crossorigin: '' }, injectTo: 'head' },
          { tag: 'link', attrs: { rel: 'dns-prefetch', href: supabaseOrigin }, injectTo: 'head' },
        ]
      },
    },
    desktop && {
      name: 'desktop-content-security-policy',
      transformIndexHtml(html) {
        return html.replace("connect-src 'self'", "connect-src 'self' ipc: http://ipc.localhost")
          .replace('; upgrade-insecure-requests', '')
      },
    },
    mobile && {
      name: 'mobile-content-security-policy',
      generateBundle() {
        this.emitFile({
          type: 'asset', fileName: 'wallet-config.json',
          source: JSON.stringify({ origin: supabaseOrigin, apiKey: VITE_SUPABASE_PUBLISHABLE_KEY, keywords: KEYWORDS.expense }),
        })
      },
      transformIndexHtml(html) {
        return html.replace(' https://api.github.com', '')
          .replace('; upgrade-insecure-requests', '')
      },
    },
    {
      // Lists the versioned files for the service worker (public/sw.js), so it
      // can cache the chunks of pages the user has not opened yet.
      name: 'service-worker-asset-list',
      apply: 'build',
      generateBundle(_, bundle) {
        const files = Object.keys(bundle)
          .filter((file) => (
            file.startsWith('assets/')
            && /\.(js|css|woff2)$/.test(file)
            && !/(html2canvas|purify\.es|index\.es-|vietnamese)/.test(file)
          ))
          .sort()
        this.emitFile({ type: 'asset', fileName: 'sw-assets.json', source: JSON.stringify(files) })
      },
    },
    ANALYZE === 'true' && visualizer({
      filename: 'dist/bundle-report.html',
      template: 'treemap',
      gzipSize: true,
      brotliSize: true,
      open: false,
    }),
  ].filter(Boolean),
  base: '/',
  build: {
    manifest: true,
    rollupOptions: {
      output: {
        // Only split stable, framework-level vendors. A catch-all "vendor"
        // group would merge lazy libraries (jspdf, html2canvas) into
        // one chunk and defeat route-level code splitting.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'react'
          if (/node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/.test(id)) return 'motion'
          return undefined
        },
      },
    },
  },
  }
})
