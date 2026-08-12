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
  },
});
