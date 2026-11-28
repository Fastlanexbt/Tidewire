/** WCAG contrast computed from the token values in app/tokens.css (shared by the landing and app tests). */
export type Rgb = [number, number, number];

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export const luminance = ([r, g, b]: Rgb): number =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `top` laid over `bottom` at `alpha` (0 to 1). */
export const mix = (top: Rgb, bottom: Rgb, alpha: number): Rgb =>
  top.map((c, i) => c * alpha + (bottom[i] as number) * (1 - alpha)) as Rgb;

/** The colour of `--color-<name>` in the given tokens.css text. */
export function tokenColor(css: string, name: string): Rgb {
  const m = new RegExp(`--color-${name}:\\s*#([0-9a-fA-F]{6})`).exec(css);
  if (!m) throw new Error(`token ${name} not found`);
  const hex = m[1] as string;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
}
