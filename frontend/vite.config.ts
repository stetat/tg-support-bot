import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    // The mini app is opened through an ngrok/localtunnel host that changes
    // on every restart, so the dev server must not pin a host allowlist.
    allowedHosts: true,
    // Bind mounts on Windows do not emit inotify events into the container.
    watch: { usePolling: true },
    // The mini app runs on the operator's phone, where an absolute
    // http://localhost:3000 would mean the phone itself. Proxying keeps every
    // request same-origin, so one tunnel to this port serves the app and the
    // API together — and CORS never enters the picture.
    proxy: {
      '/api': {
        target: 'http://api:3000',
        changeOrigin: true,
        // Without this the proxy never performs the protocol upgrade, and
        // socket.io either degrades to polling or drops — with no error that
        // points at the proxy.
        ws: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
