import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  resolve: { conditions: ['node', 'import'] },
  ssr: { noExternal: [/^@pi-meme\//], resolve: { conditions: ['node', 'import'] } },
  build: {
    ssr: fileURLToPath(new URL('./src/main.ts', import.meta.url)),
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'main.js' } },
  },
})
