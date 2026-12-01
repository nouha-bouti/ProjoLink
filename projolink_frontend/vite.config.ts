import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {createLogger, defineConfig} from 'vite';

// When a WebSocket closes (sign-out, page change, backend restart) while a message is in flight,
// the dev proxy prints a harmless "ws proxy error: write EPIPE / ECONNRESET". Hide only that noise.
const logger = createLogger();
const logError = logger.error.bind(logger);
logger.error = (msg, options) => {
  if (msg.includes('ws proxy') && /EPIPE|ECONNRESET/.test(msg)) return;
  logError(msg, options);
};

export default defineConfig(() => {
  return {
    customLogger: logger,
    plugins: [
      react(),
      tailwindcss(),
       {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    // Send /api (REST + WebSocket) to the FastAPI backend, so the session cookie
    // stays on http://localhost:3000 and no CORS setup is needed.
    server: {
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          ws: true,
        },
      },
    },
  };
});