declare module '*.png' {
  const source: string;
  export default source;
}

/** Vite's build-time glob import (only the eager, default-import form is used). */
interface ImportMeta {
  glob<T = unknown>(pattern: string | readonly string[], options: { readonly eager: true; readonly import: 'default' }): Record<string, T>;
}
