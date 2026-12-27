import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const isDevServe =
    command === 'serve' &&
    mode !== 'production' &&
    env.NODE_ENV !== 'production';
  const demoEnabled =
    isDevServe &&
    ['true', '1', 'yes', 'on'].includes(
      String(env.DEMO_ADMIN_ENABLED ?? 'true').trim().toLowerCase()
    );

  const frontendPort =
    Number.parseInt(env.FRONTEND_PORT || env.VITE_PORT || '5173', 10) || 5173;
  const apiHost = env.HOST?.trim() || '127.0.0.1';
  const apiPort = env.PORT?.trim() || '3001';
  const apiTarget = env.VITE_API_TARGET?.trim() || `http://${apiHost}:${apiPort}`;

  return {
    plugins: [react()],
    define: {
      __ORBIT_DEMO_CONFIG__: JSON.stringify(
        demoEnabled
          ? {
              enabled: true,
              email: env.DEMO_ADMIN_EMAIL?.trim() || 'admin@gmail.com',
              password: env.DEMO_ADMIN_PASSWORD || '',
            }
          : { enabled: false, email: '', password: '' }
      ),
    },
    resolve: {
      preserveSymlinks: true,
    },
    server: {
      port: frontendPort,
      strictPort: true,
      proxy: {
        '/api': {
          target: apiTarget,
          changeOrigin: false,
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      rollupOptions: {
        output: {
          manualChunks: {
            vendor: ['react', 'react-dom', 'react-router-dom'],
            pdf: ['jspdf'],
            ui: ['lucide-react', 'react-toastify'],
          },
        },
      },
    },
  };
});
