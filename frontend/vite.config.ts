import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['react','react-dom','react-router','react-router-dom'] },
  optimizeDeps: {
    noDiscovery: true,
    include: ['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime',
      'react-router','react-router-dom','lucide-react','recharts','zod'],
  },
  server: { host: '0.0.0.0', port: 3000 },
});
