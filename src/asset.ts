/** Resolve a file in public/ for the current deployment base: "/" on the
 * local server, or a sub-path such as "/kinetik/" on GitHub Pages. */
export const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`
