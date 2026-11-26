import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { qieId } from '@tidewire/core/identity';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CheckoutFrame } from '@/components/checkout/checkout-frame';
import { QiePassBadge } from '@/components/checkout/qie-pass-badge';

/** QIE ID / QIE Pass: no real resolver exists, so no badge may appear anywhere (QIE_ECOSYSTEM.md §5). */

describe('the QIE Pass badge is hidden unless the adapter really says "verified"', () => {
  it('unknown and unverified render nothing at all', () => {
    expect(renderToStaticMarkup(<QiePassBadge status="unknown" />)).toBe('');
    expect(renderToStaticMarkup(<QiePassBadge status="unverified" />)).toBe('');
    expect(renderToStaticMarkup(<QiePassBadge />)).toBe('');
  });

  it('only a real "verified" shows the badge (for the day the adapter has real data)', () => {
    expect(renderToStaticMarkup(<QiePassBadge status="verified" />)).toContain(
      'Verified with QIE Pass',
    );
  });

  it('the adapter the app uses answers "unknown" for everyone, so the checkout shows no badge', async () => {
    const status = await qieId().getPassStatus('0x70997970C51812dc3A010C7d01b50e0d17dc79C8');
    expect(status).toBe('unknown');
    expect(await qieId().resolveName('john.qie')).toBeNull();
    expect(await qieId().reverseLookup('0x70997970C51812dc3A010C7d01b50e0d17dc79C8')).toBeNull();
    const html = renderToStaticMarkup(
      <CheckoutFrame organizationName="Acme Studio" passStatus={status}>
        <p>content</p>
      </CheckoutFrame>,
    );
    expect(html).toContain('Acme Studio');
    expect(html).not.toMatch(/QIE Pass|Verified with/);
  });

  it('the badge text lives in ONE file: no screen hard-codes it', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (name === 'node_modules' || name === '.next' || name === 'test') continue;
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) walk(full);
        else if (
          /\.(tsx?|mdx?)$/.test(name) &&
          readFileSync(full, 'utf8').includes('Verified with QIE Pass')
        ) {
          offenders.push(path.relative(root, full).split(path.sep).join('/'));
        }
      }
    };
    walk(path.join(root, 'app'));
    walk(path.join(root, 'components'));
    expect(offenders).toEqual(['components/checkout/qie-pass-badge.tsx']);
  });
});
