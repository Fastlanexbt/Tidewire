import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeRef, shortRef } from '@/components/ui/route-error';

/** "No raw errors, ever": every route group has an error screen with a Ref, Try again and Go to home, built on one component. */

const app = path.resolve(import.meta.dirname, '..', 'app');
const GROUPS = [
  'error.tsx', // the root: marketing pages, docs, evidence, security, privacy, terms
  '(wallet)/error.tsx', // Individual /send /receive /swap
  'home/error.tsx', // Individual /home
  'app/(individual)/error.tsx', // Individual /app/history
  'app/(shell)/error.tsx', // Business /app/*
  'i/[publicId]/error.tsx', // public invoice page
  'p/[slug]/error.tsx', // public payment link
  'r/[paymentId]/error.tsx', // public receipt
  'login/error.tsx',
  'register/error.tsx',
  'start/error.tsx',
  'continue/error.tsx',
  'onboarding/error.tsx',
];

describe('error screens', () => {
  it('every route group has one, a client component built on the shared RouteError', () => {
    for (const file of GROUPS) {
      const full = path.join(app, file);
      expect(existsSync(full), file).toBe(true);
      const source = readFileSync(full, 'utf8');
      expect(source, file).toMatch(/^'use client';/);
      expect(source, file).toContain('RouteError');
      expect(source, file).toMatch(/homeHref="\//);
    }
  });

  it('the last resort (global-error) and the 404 have their own plain screens with a way home', () => {
    const globalError = readFileSync(path.join(app, 'global-error.tsx'), 'utf8');
    expect(globalError).toContain('Try again');
    expect(globalError).toContain('Go to home');
    expect(globalError).toMatch(/Ref:/);
    const notFound = readFileSync(path.join(app, 'not-found.tsx'), 'utf8');
    expect(notFound).toContain('Go to home');
  });

  it('the shared screen shows "Try again", "Go to home" and a Ref, and never the error message', () => {
    const source = readFileSync(
      path.resolve(import.meta.dirname, '..', 'components/ui/route-error.tsx'),
      'utf8',
    );
    expect(source).toContain('Try again');
    expect(source).toContain('homeLabel = ');
    expect(source).toMatch(/Go to home/);
    expect(source).not.toMatch(/\{error\.message\}|error\.stack/);
  });

  it('the Ref is the first six characters of the server digest, or a made-up six-character one', () => {
    expect(shortRef('1234567890', 'zzzzzz')).toBe('123456');
    expect(shortRef('AB12cd-99', 'zzzzzz')).toBe('ab12cd');
    expect(shortRef(undefined, 'abcdef')).toBe('abcdef');
    expect(shortRef('12', 'abcdef')).toBe('abcdef');
    for (let i = 0; i < 20; i++) expect(makeRef()).toMatch(/^[a-z0-9]{6}$/);
  });
});
