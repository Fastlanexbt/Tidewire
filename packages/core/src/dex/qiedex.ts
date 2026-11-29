/**
 * A typed client for the QIEDEX public API (https://api.dex.qie.digital), matched to its `/openapi.json` of 26 Nov 2026
 * (version 0.2.0). GET only; the API quotes and builds UNSIGNED transactions and never signs or sends anything. Amounts
 * are raw integer strings (`amountIn`, `amountOut`) with `*Decimal` twins; USD values are JSON numbers.
 *
 * Only what Tidewire uses is modelled: `/health`, `/tokens`, `/tokens/verified`, `/quote` and `/swap`. Responses are
 * checked field by field: an answer that does not have the expected shape is an error, never a guess. The `fetch` is
 * injectable so tests run against a mocked API.
 */

export const QIEDEX_BASE_URL = 'https://api.dex.qie.digital';
/** The API's name for native QIE as a token (an alias `QIE` is also accepted). */
export const NATIVE_QIE = 'QIE';
export const NATIVE_QIE_ADDRESS = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';

export class QiedexError extends Error {
  constructor(
    readonly kind: 'http' | 'network' | 'bad_response' | 'rate_limited',
    message: string,
    readonly status?: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'QiedexError';
  }
}

export interface QuoteWarning {
  code: string;
  severity: 'info' | 'warning' | 'danger';
  message: string;
}

export interface SwapToken {
  address: string;
  symbol: string;
  decimals: number;
  status: string;
  isNative: boolean;
}

export interface SizeGuidance {
  /** The largest swap, in USD, that keeps price impact at or below 3% on this route right now. */
  maxUsdFor3PctImpact: number | null;
}

export interface Quote {
  tradeType: 'exactIn' | 'exactOut';
  tokenIn: SwapToken;
  tokenOut: SwapToken;
  /** Raw units. For exact output, `amountIn` is the expected cost and `maxAmountIn` the most that can be spent. */
  amountIn: string;
  amountOut: string;
  minAmountOut: string | null;
  maxAmountIn: string | null;
  slippageBps: number;
  /** The price impact in PERCENT (0.1098 means 0.11%); the 0.3% pool fee is not included. */
  priceImpactPct: number;
  totalCostPct: number;
  /** The liquidity providers' fee in PERCENT (0.3), from the quote's fee.totalPercent; null when the API did not say. */
  poolFeePct: number | null;
  path: string[];
  warnings: QuoteWarning[];
  /** True when any warning is `danger`. */
  requiresConfirmation: boolean;
  /** The router to call (and, for an ERC-20 input, to approve). */
  router: string | null;
  spender: string | null;
  method: string;
  sizeGuidance: SizeGuidance | null;
  quotedAt: number;
}

export interface TxRequest {
  to: string;
  data: string;
  /** Hex wei. */
  value: string;
  chainId: number;
  from: string | null;
}

export interface SwapBuild extends Quote {
  recipient: string;
  deadline: number;
  tx: TxRequest;
  /** For an ERC-20 input: the approval to sign first. Null for native QIE in. */
  approval: {
    needed: boolean | null;
    spender: string;
    amount: string;
    tx: TxRequest | null;
  } | null;
}

export interface VerifiedList {
  tokens: { chainId: number; address: string; symbol: string; decimals: number }[];
}

export interface TokenPrice {
  address: string;
  symbol: string;
  priceUsd: number | null;
}

export interface SwapParams {
  tokenIn: string;
  tokenOut: string;
  /** Exactly one of `amountIn` and `amountOut` (raw integer units). */
  amountIn?: bigint;
  amountOut?: bigint;
  /** Default 50 (0.5%); at most 5000. */
  slippageBps?: number;
  recipient: string;
  from?: string;
  /** Unix seconds, or seconds from now when below 1e9. */
  deadline?: number;
  simulate?: boolean;
  approve?: 'exact' | 'max';
}

export type QuoteParams = Omit<
  SwapParams,
  'recipient' | 'from' | 'deadline' | 'simulate' | 'approve'
>;

export interface QiedexOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// ── response checks ───────────────────────────────────────────────────────────────────────────────

const bad = (what: string): never => {
  throw new QiedexError('bad_response', `QIEDEX answered with an unexpected shape (${what})`);
};
const obj = (v: unknown, what: string): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : bad(what);
const str = (v: unknown, what: string): string => (typeof v === 'string' ? v : bad(what));
const num = (v: unknown, what: string): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : bad(what);
const optStr = (v: unknown): string | null => (typeof v === 'string' ? v : null);

function parseToken(v: unknown, what: string): SwapToken {
  const t = obj(v, what);
  return {
    address: str(t.address, `${what}.address`),
    symbol: str(t.symbol, `${what}.symbol`),
    decimals: num(t.decimals, `${what}.decimals`),
    status: str(t.status, `${what}.status`),
    isNative: t.isNative === true,
  };
}

export function parseQuote(json: unknown): Quote {
  const q = obj(json, 'quote');
  const tradeType = q.tradeType;
  if (tradeType !== 'exactIn' && tradeType !== 'exactOut') bad('tradeType');
  if (!Array.isArray(q.path)) bad('path');
  if (!Array.isArray(q.warnings)) bad('warnings');
  const guidance = q.sizeGuidance;
  return {
    tradeType: tradeType as Quote['tradeType'],
    tokenIn: parseToken(q.tokenIn, 'tokenIn'),
    tokenOut: parseToken(q.tokenOut, 'tokenOut'),
    amountIn: str(q.amountIn, 'amountIn'),
    amountOut: str(q.amountOut, 'amountOut'),
    minAmountOut: optStr(q.minAmountOut),
    maxAmountIn: optStr(q.maxAmountIn),
    slippageBps: num(q.slippageBps, 'slippageBps'),
    priceImpactPct: num(q.priceImpactPct, 'priceImpactPct'),
    totalCostPct: num(q.totalCostPct, 'totalCostPct'),
    poolFeePct: (() => {
      const fee = q.fee;
      const total =
        fee && typeof fee === 'object' ? (fee as Record<string, unknown>).totalPercent : undefined;
      return typeof total === 'number' && Number.isFinite(total) ? total : null;
    })(),
    path: (q.path as unknown[]).map((p) => str(p, 'path[]')),
    warnings: (q.warnings as unknown[]).map((w) => {
      const x = obj(w, 'warning');
      const severity = x.severity;
      return {
        code: str(x.code, 'warning.code'),
        severity: severity === 'danger' || severity === 'warning' ? severity : 'info',
        message: str(x.message, 'warning.message'),
      };
    }),
    requiresConfirmation: q.requiresConfirmation === true,
    router: optStr(q.router),
    spender: optStr(q.spender),
    method: str(q.method, 'method'),
    sizeGuidance:
      guidance && typeof guidance === 'object'
        ? {
            maxUsdFor3PctImpact:
              typeof (guidance as Record<string, unknown>).maxUsdFor3PctImpact === 'number'
                ? ((guidance as Record<string, unknown>).maxUsdFor3PctImpact as number)
                : null,
          }
        : null,
    quotedAt: num(q.quotedAt, 'quotedAt'),
  };
}

function parseTx(v: unknown, what: string): TxRequest {
  const t = obj(v, what);
  return {
    to: str(t.to, `${what}.to`),
    data: str(t.data, `${what}.data`),
    value: str(t.value, `${what}.value`),
    chainId: num(t.chainId, `${what}.chainId`),
    from: optStr(t.from),
  };
}

export function parseSwapBuild(json: unknown): SwapBuild {
  const s = obj(json, 'swap');
  const approval = s.approval;
  const a = approval && typeof approval === 'object' ? (approval as Record<string, unknown>) : null;
  return {
    ...parseQuote(json),
    recipient: str(s.recipient, 'recipient'),
    deadline: num(s.deadline, 'deadline'),
    tx: parseTx(s.tx, 'tx'),
    approval: a
      ? {
          needed: typeof a.needed === 'boolean' ? a.needed : null,
          spender: str(a.spender, 'approval.spender'),
          amount: str(a.amount, 'approval.amount'),
          tx: a.tx ? parseTx(a.tx, 'approval.tx') : null,
        }
      : null,
  };
}

function parseVerified(json: unknown): VerifiedList {
  const l = obj(json, 'verified list');
  if (!Array.isArray(l.tokens)) bad('tokens');
  return {
    tokens: (l.tokens as unknown[]).map((t) => {
      const x = obj(t, 'verified token');
      return {
        chainId: num(x.chainId, 'chainId'),
        address: str(x.address, 'address'),
        symbol: str(x.symbol, 'symbol'),
        decimals: num(x.decimals, 'decimals'),
      };
    }),
  };
}

// ── the client ────────────────────────────────────────────────────────────────────────────────────

export class QiedexClient {
  private readonly base: string;
  private readonly doFetch: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: QiedexOptions = {}) {
    this.base = (options.baseUrl ?? QIEDEX_BASE_URL).replace(/\/+$/, '');
    this.doFetch = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
  }

  private async get(
    path: string,
    params: Record<string, string | undefined> = {},
  ): Promise<unknown> {
    const url = new URL(`${this.base}${path}`);
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await this.doFetch(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    } catch {
      throw new QiedexError('network', 'QIEDEX could not be reached');
    }
    if (res.status === 429) {
      const wait = Number(res.headers.get('retry-after') ?? '');
      throw new QiedexError(
        'rate_limited',
        'QIEDEX is busy',
        429,
        Number.isFinite(wait) ? wait : undefined,
      );
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const message =
        body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string'
          ? (body as { error: string }).error
          : `QIEDEX answered ${res.status}`;
      throw new QiedexError('http', message, res.status);
    }
    return body;
  }

  private static amounts(p: QuoteParams): Record<string, string | undefined> {
    if ((p.amountIn === undefined) === (p.amountOut === undefined)) {
      throw new RangeError('Give exactly one of amountIn and amountOut');
    }
    return {
      tokenIn: p.tokenIn,
      tokenOut: p.tokenOut,
      amountIn: p.amountIn?.toString(),
      amountOut: p.amountOut?.toString(),
      slippageBps: p.slippageBps === undefined ? undefined : String(p.slippageBps),
    };
  }

  /** `/health`: the indexer's head and lag (shape not modelled; only "it answered"). */
  health(): Promise<unknown> {
    return this.get('/health');
  }

  /** `/tokens`: USD prices and liquidity of the tokens QIEDEX knows. */
  async tokens(): Promise<TokenPrice[]> {
    const body = obj(await this.get('/tokens'), 'tokens');
    if (!Array.isArray(body.tokens)) bad('tokens');
    return (body.tokens as unknown[]).map((t) => {
      const x = obj(t, 'token');
      return {
        address: str(x.address, 'address'),
        symbol: str(x.symbol, 'symbol'),
        priceUsd: typeof x.priceUsd === 'number' ? x.priceUsd : null,
      };
    });
  }

  /** `/tokens/verified`: the official QIE token list (the only source of "verified"). */
  async verifiedTokens(): Promise<VerifiedList> {
    return parseVerified(await this.get('/tokens/verified'));
  }

  /** `/quote`: expected amounts, price impact and warnings, from live reserves. Builds no transaction. */
  async quote(p: QuoteParams): Promise<Quote> {
    return parseQuote(await this.get('/quote', QiedexClient.amounts(p)));
  }

  /** `/swap`: the same quote plus the UNSIGNED transaction (and the unsigned approval, when one is needed). */
  async swap(p: SwapParams): Promise<SwapBuild> {
    return parseSwapBuild(
      await this.get('/swap', {
        ...QiedexClient.amounts(p),
        recipient: p.recipient,
        from: p.from,
        deadline: p.deadline === undefined ? undefined : String(p.deadline),
        simulate: p.simulate === undefined ? undefined : String(p.simulate),
        approve: p.approve,
      }),
    );
  }
}
