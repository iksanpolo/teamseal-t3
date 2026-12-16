import { defineConfig } from 'vite';

// The SDK's JCO-generated WASM wrapper uses quoted ESM export names.
export default defineConfig({
  build: { target: 'esnext' },
  optimizeDeps: { exclude: ['@terminal3/t3n-sdk'] },
});
