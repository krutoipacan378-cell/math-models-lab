/** Единственный шрифт сайта; canvas не понимает CSS-переменные, поэтому имя нужно и здесь. */
export const FONT = '"STIX Two Text Variable", "STIX Two Text", "Times New Roman", Georgia, serif'
/** Догружает начертания, которые нужны canvas (сам canvas загрузку шрифта не запускает). */
export const fontsReady: Promise<unknown> = typeof document === 'undefined' || !document.fonts ? Promise.resolve()
  : Promise.all(['13px ', 'italic 13px '].map((f) => document.fonts.load(f + FONT, 'Аа0123'))).catch(() => undefined)
