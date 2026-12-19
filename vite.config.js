import { defineConfig } from 'vite';

export default defineConfig({
  base: '/ACG-Project/',
  server: {
    watch: {
      usePolling: true,
      interval: 300,
    },
  },
});
