import { defineConfig } from 'vite';

// base './' makes asset paths relative, so the same build works on
// GitHub Pages (served from /<repo-name>/), S3 + CloudFront, or itch.io.
export default defineConfig({
  base: './',
  // GitHub Actions sets GITHUB_SHA; locally it shows "dev".
  define: {
    __BUILD_ID__: JSON.stringify((process.env.GITHUB_SHA ?? 'dev').slice(0, 7)),
  },
  build: {
    outDir: 'dist',
    // Phaser is large; keep it in its own file so the browser can cache it
    // separately from our game code, which changes on every deploy.
    rollupOptions: {
      output: {
        manualChunks: (id: string) => (id.includes('node_modules/phaser') ? 'phaser' : undefined),
      },
    },
    chunkSizeWarningLimit: 2000,
  },
});
