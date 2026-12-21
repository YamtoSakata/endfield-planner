import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  plugins: [react(), tailwind()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {name:'catalog',test:/catalog\.json$/},
            {name:'locales',test:/[\\/]locales[\\/]|[\\/]src[\\/](ru|en)\.json$/},
          ],
        },
      },
    },
  },
})
