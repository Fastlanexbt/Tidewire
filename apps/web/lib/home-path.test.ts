import { describe, expect, it } from 'vitest';
import {
  BUSINESS_HOME,
  canLandOn,
  continueUrl,
  getHomePath,
  INDIVIDUAL_HOME,
  postAuthPath,
} from './home-path';

describe('getHomePath', () => {
  it('Individual → the Individual home; Business and Global → the Business overview', () => {
    expect(getHomePath({ accountType: 'INDIVIDUAL' })).toBe('/home');
    expect(getHomePath({ accountType: 'BUSINESS' })).toBe('/app');
    expect(getHomePath({ accountType: 'GLOBAL' })).toBe('/app');
    expect([INDIVIDUAL_HOME, BUSINESS_HOME]).toEqual(['/home', '/app']);
  });
});

describe('canLandOn', () => {
  it('an Individual may use /home and /app/history, never the Business pages', () => {
    for (const ok of [
      '/home',
      '/home/swap',
      '/app/history',
      '/app/history?filter=sent',
      '/docs',
      '/r/abc',
    ])
      expect(canLandOn('INDIVIDUAL', ok), ok).toBe(true);
    for (const no of ['/app', '/app/payments', '/app/invoices/new', '/app?x=1'])
      expect(canLandOn('INDIVIDUAL', no), no).toBe(false);
  });

  it('a Business or Global account may not land on the Individual home', () => {
    for (const type of ['BUSINESS', 'GLOBAL'] as const) {
      expect(canLandOn(type, '/app/payments')).toBe(true);
      expect(canLandOn(type, '/home')).toBe(false);
      expect(canLandOn(type, '/home/swap')).toBe(false);
    }
  });

  it('the Individual wallet pages (send, receive, swap, history) are theirs alone', () => {
    for (const path of ['/send', '/receive', '/swap', '/swap?x=1', '/app/history'])
      expect(canLandOn('INDIVIDUAL', path), `Individual ${path}`).toBe(true);
    for (const type of ['BUSINESS', 'GLOBAL'] as const) {
      for (const path of ['/send', '/receive', '/swap', '/swap?x=1', '/app/history'])
        expect(canLandOn(type, path), `${type} ${path}`).toBe(false);
    }
    // After a sign-in, the wrong account type's ?next= is dropped for its own home.
    expect(postAuthPath({ accountType: 'BUSINESS', onboarded: true, next: '/send' })).toBe('/app');
    expect(postAuthPath({ accountType: 'INDIVIDUAL', onboarded: true, next: '/send' })).toBe(
      '/send',
    );
  });

  it('look-alike paths are not mistaken for the real ones', () => {
    expect(canLandOn('INDIVIDUAL', '/sender')).toBe(true);
    expect(canLandOn('BUSINESS', '/sender')).toBe(true);
    expect(canLandOn('BUSINESS', '/swapfile')).toBe(true);
    expect(canLandOn('INDIVIDUAL', '/application')).toBe(true);
    expect(canLandOn('BUSINESS', '/homepage')).toBe(true);
    expect(canLandOn('INDIVIDUAL', '/app/history-fake')).toBe(false);
  });

  it('never lands on a sign-in page (it would bounce straight back)', () => {
    for (const path of ['/login', '/register', '/continue', '/verify-email', '/forgot-password'])
      expect(canLandOn('BUSINESS', path), path).toBe(false);
  });
});

describe('postAuthPath', () => {
  it('a person who has not finished the wallet step goes there, whatever ?next= says', () => {
    for (const accountType of ['INDIVIDUAL', 'BUSINESS'] as const)
      expect(postAuthPath({ accountType, onboarded: false, next: '/app/payments' })).toBe(
        '/onboarding',
      );
  });

  it('everyone else lands on their home', () => {
    expect(postAuthPath({ accountType: 'INDIVIDUAL', onboarded: true })).toBe('/home');
    expect(postAuthPath({ accountType: 'BUSINESS', onboarded: true })).toBe('/app');
    expect(postAuthPath({ accountType: 'GLOBAL', onboarded: true, next: null })).toBe('/app');
  });

  it('honours a safe internal ?next= that the account type may see', () => {
    expect(
      postAuthPath({ accountType: 'BUSINESS', onboarded: true, next: '/app/invoices?x=1' }),
    ).toBe('/app/invoices?x=1');
    expect(postAuthPath({ accountType: 'INDIVIDUAL', onboarded: true, next: '/app/history' })).toBe(
      '/app/history',
    );
  });

  it('ignores an unsafe or foreign ?next= and uses the home route', () => {
    for (const next of [
      'https://evil.test',
      '//evil.test',
      '/\\evil.test',
      '/\t/evil.test',
      'javascript:alert(1)',
      '',
    ]) {
      expect(postAuthPath({ accountType: 'BUSINESS', onboarded: true, next }), next).toBe('/app');
      expect(postAuthPath({ accountType: 'INDIVIDUAL', onboarded: true, next }), next).toBe(
        '/home',
      );
    }
  });

  it('ignores a ?next= that belongs to the other account type', () => {
    expect(
      postAuthPath({ accountType: 'INDIVIDUAL', onboarded: true, next: '/app/payments' }),
    ).toBe('/home');
    expect(postAuthPath({ accountType: 'BUSINESS', onboarded: true, next: '/home' })).toBe('/app');
  });
});

describe('continueUrl', () => {
  it('carries only a safe ?next=', () => {
    expect(continueUrl()).toBe('/continue');
    expect(continueUrl('//evil.test')).toBe('/continue');
    expect(continueUrl('/app/payments?a=1&b=2')).toBe(
      '/continue?next=%2Fapp%2Fpayments%3Fa%3D1%26b%3D2',
    );
  });
});
