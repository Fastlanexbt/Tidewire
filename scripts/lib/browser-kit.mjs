/* global window, document */
// Shared pieces for the browser scripts (check-app, the demo journeys): launching Chrome, a TEST-ONLY wallet that
// announces itself like QIE Wallet and forwards to the Hardhat node, axe, overflow, console tracking and screenshots.
// Nothing here ever touches mainnet: the wallet forwards to http://127.0.0.1:8545 (the local node).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const rootRequire = createRequire(path.resolve('package.json'));
export const { chromium } = rootRequire('playwright-core');
const axeSource = readFileSync(rootRequire.resolve('axe-core/axe.min.js'), 'utf8');

export const BASE = process.env.BASE_URL ?? 'http://localhost:3000';
export const RPC = process.env.LOCAL_RPC ?? 'http://127.0.0.1:8545';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const launch = () =>
  chromium.launch({
    executablePath:
      process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: process.env.HEADED !== '1',
    slowMo: Number(process.env.SLOW_MO ?? 0),
  });

/**
 * A browser context, optionally with the test wallet for `account` (announced as QIE Wallet).
 * `wallet.startChain` (a hex chain id such as '0x1') makes the wallet start on ANOTHER network until it is asked to
 * `wallet_switchEthereumChain` (then it moves to the local chain and emits `chainChanged`); `wallet.rejectSwitch` makes it refuse
 * that request like a person pressing "Cancel" (error 4001). Every request the page makes is recorded in `window.__walletCalls`.
 */
export async function newContext(browser, { width, height, account, storageState, wallet = {} }) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport: { width, height },
    storageState,
    ...(mobile ? { deviceScaleFactor: 2, isMobile: true, hasTouch: true } : {}),
  });
  if (account) {
    await context.exposeBinding('__tidewireRpc', async (_source, method, params) => {
      const res = await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      const json = await res.json();
      if (json.error) throw Object.assign(new Error(json.error.message), { code: json.error.code });
      return json.result;
    });
    await context.addInitScript(
      ({ acct, opts }) => {
        // Authorization survives a reload of the page (like a real wallet), but not a new browser context.
        const AUTH = '__tidewireWalletAuthorized';
        let authorized = false;
        try {
          authorized = window.sessionStorage.getItem(AUTH) === '1';
        } catch {
          // storage blocked: the wallet simply asks again
        }
        // Like a real wallet, a network the person switched to stays after a reload.
        const SWITCHED = '__tidewireWalletSwitched';
        let switched = false;
        try {
          switched = window.sessionStorage.getItem(SWITCHED) === '1';
        } catch {
          // storage blocked
        }
        let wrongChain = switched ? null : (opts.startChain ?? null);
        const calls = (window.__walletCalls = []);
        const handlers = {};
        const emit = (name, arg) => (handlers[name] ?? []).forEach((h) => h(arg));
        const provider = {
          async request({ method, params = [] }) {
            calls.push(method);
            if (method === 'eth_requestAccounts') {
              authorized = true;
              try {
                window.sessionStorage.setItem(AUTH, '1');
              } catch {
                // storage blocked
              }
              return [acct];
            }
            if (method === 'eth_accounts') return authorized ? [acct] : [];
            if (method === 'eth_chainId' && wrongChain) return wrongChain;
            if (method === 'wallet_switchEthereumChain') {
              if (opts.rejectSwitch)
                throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
              if (wrongChain) {
                wrongChain = null;
                try {
                  window.sessionStorage.setItem(SWITCHED, '1');
                } catch {
                  // storage blocked
                }
                emit('chainChanged', await window.__tidewireRpc('eth_chainId', []));
              }
              return null;
            }
            if (method === 'wallet_requestPermissions') return null;
            if (method === 'wallet_getPermissions') return [{ parentCapability: 'eth_accounts' }];
            if (method === 'eth_sendTransaction') params = [{ ...params[0], from: acct }];
            return window.__tidewireRpc(method, params);
          },
          on(name, handler) {
            (handlers[name] ??= []).push(handler);
          },
          removeListener(name, handler) {
            handlers[name] = (handlers[name] ?? []).filter((h) => h !== handler);
          },
        };
        const detail = Object.freeze({
          info: {
            uuid: '00000000-0000-4000-8000-000000000001',
            name: 'QIE Wallet',
            icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E',
            rdns: 'me.qiewallet',
          },
          provider,
        });
        const announce = () =>
          window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail }));
        window.addEventListener('eip6963:requestProvider', announce);
        announce();
      },
      { acct: account, opts: wallet },
    );
  }
  return context;
}

/** Collects console errors and page errors; `errors` is the live list. */
export function trackErrors(page, label) {
  const errors = [];
  // ERR_FULL=1 keeps the whole message and the page it happened on (a hydration mismatch is unreadable at 200 characters).
  const keep = process.env.ERR_FULL === '1' ? 4000 : 200;
  page.on(
    'console',
    (m) =>
      m.type() === 'error' &&
      errors.push(
        `${label}: ${process.env.ERR_FULL === '1' ? `[${new URL(page.url()).pathname}] ` : ''}${m.text().slice(0, keep)}`,
      ),
  );
  page.on('pageerror', (e) => errors.push(`${label} pageerror: ${e.message.slice(0, 200)}`));
  return errors;
}

export async function axeViolations(page) {
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const r = await globalThis.axe.run(document, {
      runOnly: {
        type: 'tag',
        values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'],
      },
    });
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
    }));
  });
}

// Compared with the DEVICE width the context was created with: on a phone emulation Chrome widens the layout viewport
// to fit overflowing content, so window.innerWidth alone would hide the overflow.
export const hasHorizontalOverflow = (page) => {
  const device = page.viewportSize()?.width ?? 0;
  return page.evaluate(
    (w) => document.documentElement.scrollWidth > w + 1 || window.innerWidth > w + 1,
    device,
  );
};

// The seeded users have passwords, so the scripts sign in on the password page (/login is the email-code screen).
export async function signIn(page, email = 'owner@tidewire.test', password = 'Password123!') {
  await page.goto(`${BASE}/login/password`, { waitUntil: 'networkidle' });
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL(/\/app|\/home|\/onboarding/, { timeout: 120000 });
  await page.waitForLoadState('networkidle'); // the redirect chain (/continue -> /app) must settle before the page is used
}

export function reporter() {
  const state = { failed: false };
  return {
    state,
    step: (msg) => console.log(`\n== ${msg}`),
    check(cond, msg) {
      console.log(`   ${cond ? 'PASS' : 'FAIL'}  ${msg}`);
      if (!cond) {
        state.failed = true;
        process.exitCode = 1;
      }
    },
  };
}
