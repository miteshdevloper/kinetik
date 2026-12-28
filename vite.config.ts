import { defineConfig } from 'vite'

// KINETIK_BASE sets the public path for sub-directory hosting, such as
// "/kinetik/" on GitHub Pages. The local server keeps serving from the root.
export default defineConfig({
  base: process.env.KINETIK_BASE || '/',
})
