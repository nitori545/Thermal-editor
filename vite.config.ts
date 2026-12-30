import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import {viteSingleFile} from 'vite-plugin-singlefile';

export default defineConfig(() => {
  const rootDir = import.meta.dirname;
  const isSingleFile = process.env.SINGLEFILE === 'true';

  if (isSingleFile) {
    return {
      publicDir: false as const,
      plugins: [
        react(),
        tailwindcss(),
        viteSingleFile(),
        {
          name: 'emit-standalone-html',
          apply: 'build',
          resolveId(id: string) {
            if (id === 'virtual:pwa-register') return '\0virtual:pwa-register';
            return null;
          },
          load(id: string) {
            if (id === '\0virtual:pwa-register') {
              return 'export function registerSW() { return () => Promise.resolve(); }';
            }
            return null;
          },
          closeBundle(error?: Error): void {
            if (error) return;
            const builtHtml = path.resolve(rootDir, 'dist-html/index.html');
            const outPublic = path.resolve(rootDir, 'public/Fluke_Thermal_Studio.html');
            const svgPath = path.resolve(rootDir, 'public/icon.svg');
            const appleIconPath = path.resolve(rootDir, 'public/apple-touch-icon.png');
            if (fs.existsSync(builtHtml)) {
              fs.mkdirSync(path.dirname(outPublic), {recursive: true});
              let html = fs.readFileSync(builtHtml, 'utf8');
              if (fs.existsSync(svgPath)) {
                const svgB64 = fs.readFileSync(svgPath).toString('base64');
                html = html.replace(
                  'href="/icon.svg"',
                  () => `href="data:image/svg+xml;base64,${svgB64}"`
                );
              }
              if (fs.existsSync(appleIconPath)) {
                const pngB64 = fs.readFileSync(appleIconPath).toString('base64');
                html = html.replace(
                  'href="/apple-touch-icon.png"',
                  () => `href="data:image/png;base64,${pngB64}"`
                );
              }
              if (!/<meta\b[^>]*name=["']fluke-standalone["']/i.test(html)) {
                const headCloseIdx = html.lastIndexOf('</head>');
                if (headCloseIdx !== -1) {
                  html =
                    html.slice(0, headCloseIdx) +
                    '    <meta name="fluke-standalone" content="1" />\n  ' +
                    html.slice(headCloseIdx);
                }
              }
              html = html.replace(
                '<script type="module" crossorigin>',
                () => '<script type="module">'
              );
              fs.writeFileSync(outPublic, html, 'utf8');
              fs.rmSync(path.resolve(rootDir, 'dist-html'), {recursive: true, force: true});
            }
          },
        },
      ],
      build: {
        outDir: 'dist-html',
        emptyOutDir: true,
        assetsInlineLimit: 100000000,
      },
      resolve: {
        dedupe: ['react', 'react-dom'],
        alias: {
          '@': path.resolve(rootDir, '.'),
        },
      },
    };
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(rootDir, 'dist');
          const srcAssets = path.resolve(rootDir, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'icon.svg', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'Fluke Thermal Studio',
          short_name: 'FlukeStudio',
          description: 'Precision radiometric thermal image editor and analysis workbench',
          theme_color: '#0B0E17',
          background_color: '#07090E',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any'},
            {src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any'},
            {src: 'pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable'},
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          globIgnores: ['**/Fluke_Thermal_Studio.html'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          navigateFallback: '/index.html',
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 16,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {statuses: [0, 200]},
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
        },
      }),
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(rootDir, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
