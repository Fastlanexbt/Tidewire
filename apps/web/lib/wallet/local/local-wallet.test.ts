import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chains } from '@tidewire/chain';
import {
  hexToBigInt,
  parseTransaction,
  recoverMessageAddress,
  recoverTransactionAddress,
} from 'viem';
import type { Hex } from 'viem';
import { mnemonicToAccount, privateKeyToAccount } from 'viem/accounts';
import { describe, expect, it } from 'vitest';
import {
  decryptPhrase,
  encryptPhrase,
  isEncryptedBlob,
  WeakPasscodeError,
  WrongPasscodeError,
} from './crypto';
import {
  addressOfPhrase,
  confirmationMatches,
  generateRecoveryPhrase,
  isValidPhrase,
  normalizePhrase,
  pickConfirmationPositions,
} from './phrase';
import { createLocalProvider, USER_REJECTED } from './provider';
import type { ProviderDeps } from './provider';
import { clearStoredWallet, readStoredWallet, saveStoredWallet, STORAGE_KEY } from './store';
import type { KeyValueStore } from './store';

/**
 * The wallet created in the browser: generation, encryption, storage, signing, and above all that no key material can leave the
 * device. The tests run the real code (Web Crypto, viem) with a fake RPC and a fake storage.
 */

const HARDHAT_PHRASE = 'test test test test test test test test test test test junk';
const HARDHAT_ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const FAST = 1000; // PBKDF2 rounds for tests only; the app uses 600,000

describe('the recovery phrase', () => {
  it('generates 12 valid words, different every time', async () => {
    const a = generateRecoveryPhrase();
    const b = generateRecoveryPhrase();
    expect(a.split(' ')).toHaveLength(12);
    expect(a).not.toBe(b);
    expect(await isValidPhrase(a)).toBe(true);
  });

  it('derives the standard first account (the same address every wallet shows for the same phrase)', () => {
    expect(addressOfPhrase(HARDHAT_PHRASE)).toBe(HARDHAT_ADDRESS);
    expect(addressOfPhrase(`  ${HARDHAT_PHRASE.toUpperCase()}  \n`)).toBe(HARDHAT_ADDRESS);
  });

  it('checks the BIP-39 checksum: a typo or swapped word is refused instead of opening another, empty wallet', async () => {
    expect(await isValidPhrase(HARDHAT_PHRASE)).toBe(true);
    expect(
      await isValidPhrase(
        'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      ),
    ).toBe(true);
    expect(await isValidPhrase('abandon '.repeat(12).trim())).toBe(false); // right words, wrong checksum
    expect(await isValidPhrase(HARDHAT_PHRASE.replace('junk', 'jungle'))).toBe(false);
    expect(await isValidPhrase(HARDHAT_PHRASE.replace('junk', 'notaword'))).toBe(false);
    expect(await isValidPhrase('test test test')).toBe(false);
    expect(await isValidPhrase('')).toBe(false);
  });

  it('picks three different word positions to confirm, in order, and compares them case-insensitively', () => {
    for (let i = 0; i < 50; i++) {
      const positions = pickConfirmationPositions();
      expect(new Set(positions).size).toBe(3);
      expect([...positions].sort((x, y) => x - y)).toEqual(positions);
      expect(positions.every((n) => n >= 0 && n < 12)).toBe(true);
    }
    const phrase = generateRecoveryPhrase();
    const words = phrase.split(' ');
    const positions = [1, 5, 10];
    const right = positions.map((n) => words[n] as string);
    expect(confirmationMatches(phrase, positions, right)).toBe(true);
    expect(
      confirmationMatches(
        phrase,
        positions,
        right.map((w) => ` ${w.toUpperCase()} `),
      ),
    ).toBe(true);
    expect(
      confirmationMatches(phrase, positions, [right[0] as string, right[1] as string, 'wrong']),
    ).toBe(false);
    expect(confirmationMatches(phrase, positions, right.slice(0, 2))).toBe(false);
  });

  it('normalizes pasted text to single spaces and lowercase', () => {
    expect(normalizePhrase('  Test   TEST\ttest\n')).toBe('test test test');
  });
});

describe('encrypting the phrase with the passcode', () => {
  it('decrypts with the right passcode', async () => {
    const blob = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    expect(await decryptPhrase(blob, 'correct horse')).toBe(HARDHAT_PHRASE);
  });

  it('a wrong passcode fails with one plain error and returns nothing', async () => {
    const blob = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    await expect(decryptPhrase(blob, 'wrong horse!')).rejects.toBeInstanceOf(WrongPasscodeError);
    await expect(decryptPhrase(blob, '')).rejects.toBeInstanceOf(WrongPasscodeError);
    await expect(decryptPhrase(blob, 'Correct horse')).rejects.toBeInstanceOf(WrongPasscodeError);
  });

  it('a tampered blob is refused (the authentication tag fails)', async () => {
    const blob = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    const flipped = { ...blob, ct: (blob.ct[0] === 'A' ? 'B' : 'A') + blob.ct.slice(1) };
    await expect(decryptPhrase(flipped, 'correct horse')).rejects.toBeInstanceOf(
      WrongPasscodeError,
    );
  });

  it('the blob holds no plain phrase, no word of it, and differs every time (random salt and IV)', async () => {
    const a = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    const b = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    expect(a.salt).not.toBe(b.salt);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
    const text = JSON.stringify(a);
    expect(text).not.toContain('test test');
    expect(text).not.toContain(Buffer.from(HARDHAT_PHRASE).toString('base64').slice(0, 16));
    expect(text).not.toContain('correct horse');
    expect(isEncryptedBlob(a)).toBe(true);
    expect(isEncryptedBlob({ ...a, v: 2 })).toBe(false);
    expect(isEncryptedBlob(null)).toBe(false);
  });

  it('refuses a passcode shorter than 8 characters, and uses 600,000 rounds by default', async () => {
    await expect(encryptPhrase(HARDHAT_PHRASE, '1234567', FAST)).rejects.toBeInstanceOf(
      WeakPasscodeError,
    );
    const blob = await encryptPhrase(HARDHAT_PHRASE, '12345678');
    expect(blob.rounds).toBe(600_000);
    expect(await decryptPhrase(blob, '12345678')).toBe(HARDHAT_PHRASE);
  }, 30_000);
});

function fakeStorage(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

describe('what the browser keeps', () => {
  it('stores only the encrypted blob and the public address; reads them back; clears them', async () => {
    const storage = fakeStorage();
    const blob = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    expect(saveStoredWallet({ address: HARDHAT_ADDRESS, blob, createdAt: 'now' }, storage)).toBe(
      true,
    );
    const raw = storage.data.get(STORAGE_KEY) as string;
    expect(raw).not.toContain('test test');
    expect(raw).not.toContain('correct horse');
    expect(raw).not.toMatch(/0x[0-9a-f]{64}/i); // no private key
    expect(readStoredWallet(storage)).toMatchObject({ address: HARDHAT_ADDRESS });
    clearStoredWallet(storage);
    expect(readStoredWallet(storage)).toBeNull();
  });

  it('ignores damaged or foreign data, and says so when the browser will not store anything', async () => {
    const storage = fakeStorage();
    for (const bad of ['not json', '{}', '{"address":"0x12","blob":{}}', 'null']) {
      storage.data.set(STORAGE_KEY, bad);
      expect(readStoredWallet(storage), bad).toBeNull();
    }
    const blocked: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    const blob = await encryptPhrase(HARDHAT_PHRASE, 'correct horse', FAST);
    expect(saveStoredWallet({ address: HARDHAT_ADDRESS, blob, createdAt: '' }, blocked)).toBe(
      false,
    );
    expect(saveStoredWallet({ address: HARDHAT_ADDRESS, blob, createdAt: '' }, null)).toBe(false);
  });
});

// ── the provider ─────────────────────────────────────────────────────────────────────────────────

const chain = chains[31337];

/** A fake RPC that answers what viem asks while preparing a transaction, and records every request body it is sent. */
function fakeRpc() {
  const sent: { method: string; params: unknown[] }[] = [];
  const rpc = async (method: string, params: unknown[]): Promise<unknown> => {
    sent.push({ method, params });
    switch (method) {
      case 'eth_chainId':
        return '0x7a69';
      case 'eth_getTransactionCount':
        return '0x5';
      case 'eth_estimateGas':
        return '0x5208';
      case 'eth_gasPrice':
        return '0x3b9aca00';
      case 'eth_maxPriorityFeePerGas':
        return '0x3b9aca00';
      case 'eth_getBlockByNumber':
        return {
          number: '0x10',
          hash: `0x${'11'.repeat(32)}`,
          parentHash: `0x${'22'.repeat(32)}`,
          baseFeePerGas: '0x3b9aca00',
          gasLimit: '0x1c9c380',
          gasUsed: '0x0',
          timestamp: '0x1',
          transactions: [],
          miner: `0x${'00'.repeat(20)}`,
          difficulty: '0x0',
          totalDifficulty: '0x0',
          extraData: '0x',
          logsBloom: `0x${'00'.repeat(256)}`,
          nonce: '0x0000000000000000',
          sha3Uncles: `0x${'00'.repeat(32)}`,
          size: '0x1',
          stateRoot: `0x${'00'.repeat(32)}`,
          receiptsRoot: `0x${'00'.repeat(32)}`,
          transactionsRoot: `0x${'00'.repeat(32)}`,
          uncles: [],
        };
      case 'eth_sendRawTransaction':
        return `0x${'ab'.repeat(32)}`;
      case 'eth_getBalance':
        return '0xde0b6b3a7640000';
      default:
        return null;
    }
  };
  return { sent, rpc };
}

function makeProvider(over: Partial<ProviderDeps> = {}) {
  const account = mnemonicToAccount(HARDHAT_PHRASE);
  let unlocked: typeof account | null = null;
  const { sent, rpc } = fakeRpc();
  const confirms: unknown[] = [];
  const provider = createLocalProvider({
    chain,
    rpc,
    getAccount: () => unlocked,
    ensureUnlocked: async () => {
      unlocked = account;
      return account;
    },
    confirm: async (details) => {
      confirms.push(details);
      return true;
    },
    ...over,
  });
  return { provider, account, sent, confirms, unlock: () => (unlocked = account) };
}

describe('the wallet provider (EIP-1193)', () => {
  it('reports the chain, and no account while locked; asking for accounts opens the unlock step', async () => {
    const { provider, account } = makeProvider();
    expect(await provider.request({ method: 'eth_chainId' })).toBe('0x7a69');
    expect(await provider.request({ method: 'net_version' })).toBe('31337');
    expect(await provider.request({ method: 'eth_accounts' })).toEqual([]);
    expect(await provider.request({ method: 'eth_requestAccounts' })).toEqual([account.address]);
    expect(await provider.request({ method: 'eth_accounts' })).toEqual([account.address]);
  });

  it('personal_sign signs locally: the signature recovers to the wallet address', async () => {
    const { provider, account } = makeProvider();
    const message = 'Link this wallet to Tidewire';
    const hex = `0x${Buffer.from(message).toString('hex')}`;
    const signature = (await provider.request({
      method: 'personal_sign',
      params: [hex, account.address],
    })) as Hex;
    expect(await recoverMessageAddress({ message, signature })).toBe(account.address);
  });

  it('refuses to sign for another address, or a message that is not hex', async () => {
    const { provider } = makeProvider();
    const other = privateKeyToAccount(`0x${'01'.repeat(32)}`).address;
    await expect(
      provider.request({ method: 'personal_sign', params: ['0x00', other] }),
    ).rejects.toMatchObject({ code: 4200 });
    await expect(
      provider.request({ method: 'personal_sign', params: ['hello', HARDHAT_ADDRESS] }),
    ).rejects.toMatchObject({ code: 4200 });
  });

  it('eth_sendTransaction asks the person first, signs LOCALLY and broadcasts only the signed transaction', async () => {
    const { provider, account, sent, confirms } = makeProvider();
    await provider.request({ method: 'eth_requestAccounts' });
    const to = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
    const hash = await provider.request({
      method: 'eth_sendTransaction',
      params: [{ from: account.address, to, value: '0xde0b6b3a7640000' }],
    });
    expect(hash).toBe(`0x${'ab'.repeat(32)}`);
    expect(confirms).toEqual([{ to, valueWei: 10n ** 18n, chainName: chain.name, hasData: false }]);
    const broadcast = sent.filter((s) => s.method === 'eth_sendRawTransaction');
    expect(broadcast).toHaveLength(1);
    const raw = broadcast[0]?.params[0] as Hex;
    expect(await recoverTransactionAddress({ serializedTransaction: raw as `0x02${string}` })).toBe(
      account.address,
    );
    const parsed = parseTransaction(raw);
    expect(parsed.to?.toLowerCase()).toBe(to.toLowerCase());
    expect(parsed.value).toBe(10n ** 18n);
    expect(parsed.chainId).toBe(31337);
  });

  it('a rejected transaction is error 4001 and nothing is signed or sent', async () => {
    const { provider, account, sent } = makeProvider({ confirm: async () => false });
    await provider.request({ method: 'eth_requestAccounts' });
    await expect(
      provider.request({
        method: 'eth_sendTransaction',
        params: [{ from: account.address, to: HARDHAT_ADDRESS, value: '0x1' }],
      }),
    ).rejects.toMatchObject({ code: USER_REJECTED });
    expect(sent.some((s) => s.method === 'eth_sendRawTransaction')).toBe(false);
  });

  it('a locked wallet cannot sign until it is unlocked (the unlock step runs first)', async () => {
    let unlockCalls = 0;
    const { provider, account } = makeProvider();
    const locked = createLocalProvider({
      chain,
      rpc: async () => null,
      getAccount: () => null,
      ensureUnlocked: async () => {
        unlockCalls += 1;
        throw Object.assign(new Error('cancelled'), { code: 4001 });
      },
      confirm: async () => true,
    });
    await expect(
      locked.request({ method: 'personal_sign', params: ['0x00', account.address] }),
    ).rejects.toMatchObject({ code: 4001 });
    expect(unlockCalls).toBe(1);
    expect(provider).toBeDefined();
  });

  it('reads go to the RPC; signing methods are never forwarded; another network is refused', async () => {
    const { provider, sent } = makeProvider();
    expect(
      await provider.request({ method: 'eth_getBalance', params: [HARDHAT_ADDRESS, 'latest'] }),
    ).toBe('0xde0b6b3a7640000');
    expect(sent.at(-1)?.method).toBe('eth_getBalance');
    for (const method of [
      'eth_sign',
      'eth_signTransaction',
      'personal_unlockAccount',
      'wallet_watchAsset',
      'debug_traceCall',
    ]) {
      await expect(provider.request({ method, params: [] }), method).rejects.toMatchObject({
        code: 4200,
      });
    }
    expect(sent.map((s) => s.method)).toEqual(['eth_getBalance']);
    expect(
      await provider.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: '0x7a69' }],
      }),
    ).toBeNull();
    await expect(
      provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0x1' }] }),
    ).rejects.toMatchObject({ code: 4902 });
  });

  it('NO key material is ever sent: every RPC request of a full session is free of the phrase, its words and the private key', async () => {
    const { provider, account, sent } = makeProvider();
    await provider.request({ method: 'eth_requestAccounts' });
    await provider.request({
      method: 'personal_sign',
      params: [`0x${Buffer.from('hi').toString('hex')}`, account.address],
    });
    await provider.request({
      method: 'eth_sendTransaction',
      params: [{ from: account.address, to: HARDHAT_ADDRESS, value: '0x1' }],
    });
    await provider.request({ method: 'eth_getBalance', params: [account.address, 'latest'] });
    const privateKey = (await import('viem/accounts').then(
      (m) => m.mnemonicToAccount(HARDHAT_PHRASE).getHdKey().privateKey,
    )) as Uint8Array;
    const keyHex = Buffer.from(privateKey).toString('hex');
    const everything = JSON.stringify(sent, (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    expect(everything).not.toContain('test test');
    expect(everything).not.toContain(keyHex);
    expect(everything.toLowerCase()).not.toContain(keyHex.toLowerCase());
    expect(sent.length).toBeGreaterThan(3);
    expect(hexToBigInt('0x1')).toBe(1n);
  });
});

describe('the wallet code cannot leak a key by construction', () => {
  const dir = path.resolve(import.meta.dirname);
  const sources = readdirSync(dir)
    .filter((f) => /\.ts$/.test(f) && !/\.test\./.test(f))
    .map((f) => ({
      f,
      text: readFileSync(path.join(dir, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1'),
    }));
  const comp = path.resolve(import.meta.dirname, '../../../components/wallet/local');
  const components = readdirSync(comp)
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({
      f: `components/${f}`,
      text: readFileSync(path.join(comp, f), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/.*$/gm, '$1'),
    }));
  const all = [...sources, ...components];

  it('never logs: no console call in any wallet file', () => {
    expect(all.filter((s) => /\bconsole\./.test(s.text)).map((s) => s.f)).toEqual([]);
  });

  it('never calls Tidewire’s own API: no api client import, no /api/ path', () => {
    expect(all.filter((s) => /api-client|['"`]\/api\//.test(s.text)).map((s) => s.f)).toEqual([]);
  });

  it('only the RPC forwarder uses the network, and it sends only the method and params', () => {
    const users = all
      .filter((s) => /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket/.test(s.text))
      .map((s) => s.f);
    expect(users).toEqual(['announce.ts']);
    const announce = sources.find((s) => s.f === 'announce.ts')?.text ?? '';
    expect(announce).toMatch(
      /body: JSON\.stringify\(\{ jsonrpc: '2\.0', id: 1, method, params \}\)/,
    );
  });

  it('only store.ts touches browser storage, and nothing uses a cookie or session storage', () => {
    expect(
      all
        .filter((s) => /localStorage|sessionStorage|document\.cookie|indexedDB/.test(s.text))
        .map((s) => s.f),
    ).toEqual(['store.ts']);
  });
});
