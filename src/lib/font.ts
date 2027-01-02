/** Единственный шрифт сайта; canvas не понимает CSS-переменные, поэтому имя нужно и здесь. */
export const FONT = '"Onest Variable", "Onest", "Segoe UI", system-ui, sans-serif'
/** Догружает начертания, которые нужны canvas (сам canvas загрузку шрифта не запускает). */
export const fontsReady: Promise<unknown> = typeof document === 'undefined' || !document.fonts ? Promise.resolve()
  : Promise.all(['13px ', '600 13px '].map((f) => document.fonts.load(f + FONT, 'Аа0123'))).catch(() => undefined)
