import type { DbClient } from '@tidewire/db';

/**
 * @handles (ACCOUNT_TYPES.md §2): 3 to 20 characters of a-z, 0-9 and _, case-insensitive, stored lowercase,
 * with reserved words blocked. A handle is unique across people AND organizations (one namespace).
 */

export const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

/** Words nobody may take: product names, QIE brands and routes. (admin, support, tidewire and qie are mandated.) */
export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'administrator',
  'support',
  'tidewire',
  'qie',
  'qiewallet',
  'qiedex',
  'qusdc',
  'usdc',
  'wusdc',
  'root',
  'system',
  'staff',
  'team',
  'official',
  'security',
  'billing',
  'help',
  'status',
  'api',
  'app',
  'www',
  'mail',
  'email',
  'home',
  'login',
  'logout',
  'signin',
  'signup',
  'register',
  'wallet',
  'wallets',
  'pay',
  'payment',
  'payments',
  'invoice',
  'invoices',
  'settings',
  'about',
  'legal',
  'terms',
  'privacy',
  'contact',
  'docs',
  'blog',
  'null',
  'undefined',
  'me',
  'you',
  'everyone',
  'anonymous',
]);

export type HandleCheck =
  { ok: true; handle: string } | { ok: false; reason: 'format' | 'reserved'; message: string };

/** Trims, drops one leading "@" and lowercases. Does not validate. */
export function normalizeHandle(raw: string): string {
  const trimmed = raw.trim();
  return (trimmed.startsWith('@') ? trimmed.slice(1) : trimmed).toLowerCase();
}

export function validateHandle(raw: string): HandleCheck {
  const handle = normalizeHandle(raw);
  if (!HANDLE_PATTERN.test(handle)) {
    return {
      ok: false,
      reason: 'format',
      message: 'Use 3 to 20 characters: letters, numbers and underscores',
    };
  }
  if (RESERVED_HANDLES.has(handle)) {
    return { ok: false, reason: 'reserved', message: 'That handle is reserved' };
  }
  return { ok: true, handle };
}

/**
 * A starting @handle for the setup step, made from the part of the email before the "@": lowercase, anything outside a to z, 0 to 9
 * and "_" becomes "_", runs of them collapse, 3 to 20 characters, never reserved. The person can change it; `salt` (digits)
 * is appended when the plain suggestion is taken or too short. Pure, so it is unit-tested.
 */
export function suggestHandle(email: string, salt = ''): string {
  const local = email.split('@')[0] ?? '';
  let base = local
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '') // the accent of "é" goes, the "e" stays
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (base.length < 3) base = `${base}user`.slice(0, 8);
  const cleanSalt = salt.replace(/[^0-9]/g, '');
  const room = 20 - cleanSalt.length;
  let handle = `${base.slice(0, room)}${cleanSalt}`;
  if (RESERVED_HANDLES.has(handle) || !HANDLE_PATTERN.test(handle)) {
    handle = `${base.slice(0, Math.max(3, room - 4))}${cleanSalt || '2026'}`.slice(0, 20);
  }
  return handle;
}

/** True when no user and no organization has taken `handle` (already normalized). */
export async function isHandleAvailable(db: DbClient, handle: string): Promise<boolean> {
  const [user, org] = await Promise.all([
    db.user.findUnique({ where: { handle }, select: { id: true } }),
    db.organization.findUnique({ where: { handle }, select: { id: true } }),
  ]);
  return user === null && org === null;
}
