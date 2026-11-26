/**
 * Email-safe copies of the Tidewire tokens (DESIGN_SYSTEM.md §2). Email clients ignore CSS variables, so the
 * values are repeated here as hex. They must match apps/web/app/tokens.css (arriving in M4); a reskin updates both.
 */
export const colors = {
  bg: '#FAF9F6',
  surface: '#FFFFFF',
  border: '#E6E2DA',
  text: '#1C1A17',
  textMuted: '#6B665E',
  textSubtle: '#8F897F',
  brand600: '#17664C',
  brand700: '#10523D',
  brand50: '#EEF6F2',
  accent400: '#E8A04A',
  warning50: '#FFF7E6',
  warning600: '#B45309',
} as const;

export const fonts = {
  sans: 'Geist, -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
  mono: '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
} as const;
