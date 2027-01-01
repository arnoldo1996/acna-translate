import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteStaticCopy } from 'vite-plugin-static-copy';

// piper-tts-web loads its wasm runtimes from /onnx/ and /piper/ at runtime.
export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        { src: 'node_modules/piper-tts-web/dist/onnx', dest: '.' },
        { src: 'node_modules/piper-tts-web/dist/piper', dest: '.' },
      ],
    }),
  ],
  optimizeDeps: {
    exclude: ['@xenova/transformers', 'piper-tts-web'],
  },
});
