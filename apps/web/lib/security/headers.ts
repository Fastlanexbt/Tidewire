/**
 * Security headers (SECURITY_AND_COMPLIANCE.md §6): a strict, nonce-based CSP plus HSTS, nosniff, a referrer
 * policy, a permissions policy and frame denial. Pure functions, so they are unit-tested; middleware applies them.
 */

export interface HeaderOptions {
  /** A fresh random value per request, echoed in the CSP so only our own inline scripts run. */
  nonce: string;
  /** `next dev` needs eval for React refresh; production never gets it. */
  isDev: boolean;
  isProd: boolean;
  chainId: number;
}

/** QIE's public RPC and explorer hosts (QIE_ECOSYSTEM.md §1). */
const QIE_HOSTS = 'https://*.qie.digital';
const LOCAL_RPC = 'http://127.0.0.1:8545 http://localhost:8545';

export function buildCsp({ nonce, isDev, chainId }: HeaderOptions): string {
  const connect = ["'self'", QIE_HOSTS];
  if (chainId === 31337 || isDev) connect.push(LOCAL_RPC, 'ws://127.0.0.1:8545');
  const script = ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'"];
  if (isDev) script.push("'unsafe-eval'");
  return [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    // Tailwind and Next emit inline style attributes; scripts, the dangerous part, stay locked down.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDev ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

export function securityHeaders(options: HeaderOptions): Record<string, string> {
  return {
    'Content-Security-Policy': buildCsp(options),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // The camera arrives with QR scanning in M5b and will be allowed for this origin only then.
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    ...(options.isProd
      ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }
      : {}),
  };
}

/** 16 random bytes as base64, from the Web Crypto API (works on the Edge runtime). */
export function newNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}
