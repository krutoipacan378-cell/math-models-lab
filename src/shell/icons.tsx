/** Значки разделов: один штрих 1.6, сетка 20. */
const P = {
  lab: 'M3 16.5h14M4 13.5c2.5 0 3-8 6-8s3.5 8 6 8', forecast: 'M2.5 11.5 8 10l9.5-5.5M8 10l9.5 1M8 10l9.5 6.5', check: 'M3.5 10.5 8 15l8.5-10',
  analyze: 'M8.5 14a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM12.5 12.5 17 17', terminal: 'M3 4.5h14v11H3zM6 12l2.5-3L11 11l3-3.5', alt: 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM3 10h14M10 3c2.5 2 2.5 12 0 14M10 3c-2.5 2-2.5 12 0 14',
  ai: 'M4 4.5h12v8.500h-6.500L6 16v-3H4zM10 6.500v4M8 8.500h4',
  more: 'M3.5 5.5h13M3.5 10h13M3.5 14.5h13', close: 'M5 5l10 10M15 5 5 15', sun: 'M10 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM10 2v1.5M10 16.5V18M2 10h1.5M16.5 10H18M4.3 4.3l1.1 1.1M14.6 14.6l1.1 1.1M4.3 15.7l1.1-1.1M14.6 5.4l1.1-1.1',
  moon: 'M17 11.5A7 7 0 1 1 8.5 3a5.5 5.5 0 0 0 8.5 8.5Z', chevron: 'M5 7.5 10 12.5 15 7.5',
}
export type IconName = keyof typeof P
export const Icon = ({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={'flex-none ' + className}><path d={P[name]} /></svg>
)
/** Знак: одна линия приходит, веер уходит. */
export const Mark = ({ size = 30 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className="flex-none">
    <rect x="0.5" y="0.5" width="31" height="31" rx="9" fill="var(--surface-2)" stroke="var(--line)" />
    <path d="M13 17 28 7.5V26.5Z" fill="var(--accent)" opacity="0.22" />
    <g fill="none" strokeWidth="1.7" strokeLinecap="round"><path d="M13 17 27 8M13 17l14 9" stroke="var(--accent)" opacity="0.55" /><path d="M13 17h14.5" stroke="var(--accent)" /><path d="M4.5 21.5l3-3 2 1.2L13 17" stroke="var(--fg)" strokeWidth="2" strokeLinejoin="round" /></g>
  </svg>
)
