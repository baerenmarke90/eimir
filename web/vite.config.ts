import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  optimizeDeps: { include: ['maplibre-gl'] },
  resolve: {
    alias: [
      // PixiJS (the garden world) imports eventemitter3, whose package entry
      // wraps its CommonJS build. The package's own self-contained ES build
      // needs no CommonJS interop helpers, so the bundler keeps those helpers
      // in a shared app chunk instead of splitting them into an extra chunk
      // that every entry file would load.
      {
        find: /^eventemitter3$/,
        replacement: fileURLToPath(
          new URL(
            './node_modules/eventemitter3/dist/eventemitter3.esm.js',
            import.meta.url,
          ),
        ),
      },
    ],
  },
  build: {
    // The supported browser and WebView floor (#1613). It equals Vite 8's
    // `baseline-widely-available` default, pinned so that a toolchain upgrade
    // cannot move it silently. Keep it in step with `android.minWebViewVersion`
    // in capacitor.config.ts and docs/CAPACITOR-ANDROID-FOUNDATION.md.
    target: ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'],
    // The garden's painted art and recorded sounds stay files, never inline
    // data URLs: the sound list is imported early (for the first tap) and
    // inlined audio would weigh down the app entry.
    assetsInlineLimit: (file) =>
      file.replaceAll('\\', '/').includes('/src/garden-world/')
        ? false
        : undefined,
    rolldownOptions: {
      output: {
        // MapLibre ships its worker as `.mjs`. Serve it as `.js` so every
        // static host sends a JavaScript MIME type for the module worker.
        assetFileNames: (asset) =>
          asset.names.some((name) => name.endsWith('.mjs'))
            ? 'assets/[name]-[hash].js'
            : 'assets/[name]-[hash][extname]',
      },
    },
  },
  test: {
    environment: 'node',
    exclude: [...configDefaults.exclude, 'e2e/**'],
    globals: true,
    setupFiles: ['./src/testLocaleSetup.ts'],
  },
});
