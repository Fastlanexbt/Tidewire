import {
  assert,
  BadRequestError,
  clientIp,
  EmailNotVerifiedError,
  ForbiddenError,
  hashRequest,
  isAllowedOrigin,
  newRequestId,
  NotFoundError,
  RateLimitedError,
  toProblem,
  UnauthenticatedError,
  withIdempotency,
} from '@tidewire/core';
import type { Actor, Ctx, Permission, RateRule, Role } from '@tidewire/core';
import { serviceCtx } from '@tidewire/core/system';
import type { ZodType } from 'zod';
import { getApiDeps } from './deps';
import type { ApiDeps } from './deps';
import { readSession } from './session';
import type { SessionInfo } from './session';

/**
 * THE ROUTE-HANDLER TOOLKIT. Every endpoint under /api/v1 is `handler({...})`, so request ids, CSRF origin
 * check, rate limiting, authentication, organization membership, permissions, input validation, idempotency and
 * problem+json errors are written once (CLAUDE.md rules 8 to 10, API_SPECIFICATION §1).
 *
 * Order, deliberately: request id → CSRF origin check → IP rate limit → authenticate → email-verified gate →
 * organization (header or session, membership verified) → permission → parse input → idempotency → run.
 * An anonymous caller therefore learns nothing about the input schema, and a signed-in caller without the
 * permission gets 403 before any validation message.
 */

/** `public` = nobody signed in; `user` = a signed-in person with no organization context; `org` = in an organization. */
export type AuthMode = 'public' | 'user' | 'org';

export interface RunArgs<B, Q, P> {
  ctx: Ctx;
  body: B;
  query: Q;
  params: P;
  req: Request;
  /** Null for `public` handlers. */
  session: SessionInfo | null;
  deps: ApiDeps;
  requestId: string;
}

export interface JsonResult {
  /** Default 200. */
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface HandlerSpec<B = undefined, Q = undefined, P = undefined> {
  /** Names the route in logs and in its rate-limit key, for example "wallets.link". */
  name: string;
  auth: AuthMode;
  /** Required in `org` mode for anything that is not plain reading by every member. */
  permission?: Permission;
  /** Default true for `user` and `org`. Only /me style endpoints opt out. */
  verifiedEmail?: boolean;
  /** Overrides the default limit (public: 60/min per IP; signed-in: 300/min per user). */
  rateLimit?: RateRule & {
    by?: 'ip' | 'user';
    /** What a refused caller reads (the default is "Too many requests. Try again shortly."). */
    message?: string;
  };
  body?: ZodType<B>;
  query?: ZodType<Q>;
  params?: ZodType<P>;
  /** Requires an `Idempotency-Key` header and replays the stored response for the same request. */
  idempotent?: boolean;
  run(args: RunArgs<B, Q, P>): Promise<JsonResult | Response>;
}

type RouteContext = { params?: Promise<Record<string, string | string[] | undefined>> };
export type RouteHandler = (req: Request, route?: RouteContext) => Promise<Response>;

const DEFAULT_PUBLIC: RateRule = { limit: 60, windowSeconds: 60 };
const DEFAULT_SIGNED_IN: RateRule = { limit: 300, windowSeconds: 60 };
const MAX_BODY_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function json(
  status: number,
  body: unknown,
  requestId: string,
  extra: Record<string, string> = {},
): Response {
  const headers = new Headers({ 'content-type': 'application/json', ...extra });
  headers.set('x-request-id', requestId);
  headers.set('cache-control', 'no-store');
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}

async function parseBody<B>(req: Request, schema: ZodType<B>): Promise<B> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) throw new BadRequestError('The request body is too large');
  const text = await req.text();
  if (text.length > MAX_BODY_BYTES) throw new BadRequestError('The request body is too large');
  let raw: unknown;
  try {
    raw = text.length === 0 ? {} : JSON.parse(text);
  } catch {
    throw new BadRequestError('The request body must be valid JSON');
  }
  return schema.parse(raw);
}

function parseQuery<Q>(req: Request, schema: ZodType<Q>): Q {
  const raw: Record<string, string> = {};
  new URL(req.url).searchParams.forEach((value, key) => {
    raw[key] = value;
  });
  return schema.parse(raw);
}

async function parseParams<P>(route: RouteContext | undefined, schema: ZodType<P>): Promise<P> {
  return schema.parse((await route?.params) ?? {});
}

/** Resolves the organization from `x-org-id`, else the session's active org, else the first membership. */
async function resolveOrg(
  deps: ApiDeps,
  req: Request,
  session: SessionInfo,
): Promise<{ orgId: string; role: Role }> {
  const memberships = await deps.db.membership.findMany({
    where: { userId: session.user.id },
    orderBy: { createdAt: 'asc' },
    select: { organizationId: true, role: true },
  });
  const pick = (m: { organizationId: string; role: Role }) => ({
    orgId: m.organizationId,
    role: m.role,
  });

  const header = req.headers.get('x-org-id');
  if (header) {
    const found = memberships.find((m) => m.organizationId === header);
    // An org the user does not belong to is "not found", never "forbidden": no hint that it exists.
    if (!found) throw new NotFoundError('Organization not found');
    return pick(found);
  }
  const active = session.session.activeOrganizationId;
  const chosen =
    (active ? memberships.find((m) => m.organizationId === active) : undefined) ?? memberships[0];
  if (!chosen) throw new ForbiddenError('You are not a member of any organization');
  return pick(chosen);
}

/**
 * The session of a `user` or `org` handler. The toolkit guarantees it is there; this narrows the type and fails
 * closed (401) instead of letting an empty id reach a service if that guarantee ever broke.
 */
export function signedIn(session: SessionInfo | null): SessionInfo {
  if (!session) throw new UnauthenticatedError();
  return session;
}

export function handler<B = undefined, Q = undefined, P = undefined>(
  spec: HandlerSpec<B, Q, P>,
): RouteHandler {
  return async (req, route) => {
    const requestId = newRequestId();
    let deps: ApiDeps | undefined;
    try {
      deps = getApiDeps();
      const ip = clientIp(req.headers);

      if (!isAllowedOrigin(req.method, req.headers, deps.appUrl)) {
        throw new ForbiddenError('Cross-site request blocked');
      }

      const rule = spec.rateLimit ?? (spec.auth === 'public' ? DEFAULT_PUBLIC : DEFAULT_SIGNED_IN);
      const by = spec.rateLimit?.by ?? (spec.auth === 'public' ? 'ip' : 'user');
      const limit = async (key: string) => {
        const result = await deps!.rateLimiter.check(`${spec.name}:${key}`, rule);
        if (!result.allowed) {
          throw new RateLimitedError(result.retryAfterSeconds, spec.rateLimit?.message);
        }
      };
      if (by === 'ip') await limit(`ip:${ip}`);

      let session: SessionInfo | null = null;
      if (spec.auth !== 'public') {
        session = await readSession(deps.auth, req.headers);
        if (!session) throw new UnauthenticatedError();
        if (by === 'user') await limit(`user:${session.user.id}`);
        if (spec.verifiedEmail !== false && !session.user.emailVerified)
          throw new EmailNotVerifiedError();
      }

      let orgId: string | undefined;
      let role: Role = 'VIEWER'; // `user` mode has no org role; the lowest one makes any stray org check fail closed
      if (spec.auth === 'org' && session) {
        ({ orgId, role } = await resolveOrg(deps, req, session));
      }

      const actor: Actor = session
        ? {
            kind: 'user',
            userId: session.user.id,
            role,
            emailVerified: session.user.emailVerified,
            ip,
            userAgent: req.headers.get('user-agent') ?? undefined,
          }
        : { kind: 'public' };
      // The injected clock (the real one in production), so the services and the views agree on "now".
      const ctx = serviceCtx({ actor, orgId }, deps.db, { clock: deps.clock });
      if (spec.permission) assert(ctx, spec.permission);

      const body = (
        spec.body && BODY_METHODS.has(req.method) ? await parseBody(req, spec.body) : undefined
      ) as B;
      const query = (spec.query ? parseQuery(req, spec.query) : undefined) as Q;
      const params = (spec.params ? await parseParams(route, spec.params) : undefined) as P;
      const args: RunArgs<B, Q, P> = { ctx, body, query, params, req, session, deps, requestId };

      if (!spec.idempotent) return finish(await spec.run(args), requestId);

      const key = req.headers.get('idempotency-key');
      if (!key || !UUID.test(key)) {
        throw new BadRequestError(
          'An Idempotency-Key header (a UUID) is required for this request',
        );
      }
      const scope = orgId ? `org:${orgId}` : session ? `user:${session.user.id}` : `public:${ip}`;
      const stored = await withIdempotency(
        deps.db,
        {
          scope,
          key,
          requestHash: hashRequest(req.method, new URL(req.url).pathname, body),
          clock: deps.clock,
        },
        async () => {
          const result = await spec.run(args);
          if (result instanceof Response) {
            throw new Error(`Idempotent handler "${spec.name}" must return JSON, not a Response`);
          }
          return { code: result.status ?? 200, body: result.body ?? null };
        },
      );
      return json(
        stored.code,
        stored.body,
        requestId,
        stored.replayed ? { 'idempotency-replayed': 'true' } : {},
      );
    } catch (error) {
      // The deployment's own APP_URL names the error types (undefined only if the environment itself is broken).
      const problem = toProblem(error, requestId, deps?.appUrl);
      if (problem.status >= 500) {
        // The message only: an unexpected error is logged with its request id, never with request data.
        const line = `[api] ${spec.name} ${problem.status} ${requestId} ref=${problem.body.error.ref} ${error instanceof Error ? error.name : 'error'}: ${
          error instanceof Error ? error.message.slice(0, 300) : ''
        }`;
        (deps?.logger ?? console).error(line.replace(/postgres(ql)?:\/\/\S+/g, '<url>'));
      }
      const headers = new Headers(problem.headers);
      headers.set('x-request-id', requestId);
      headers.set('cache-control', 'no-store');
      return new Response(JSON.stringify(problem.body), { status: problem.status, headers });
    }
  };
}

function finish(result: JsonResult | Response, requestId: string): Response {
  if (result instanceof Response) {
    const headers = new Headers(result.headers);
    headers.set('x-request-id', requestId);
    headers.set('cache-control', 'no-store');
    return new Response(result.body, { status: result.status, headers });
  }
  return json(result.status ?? 200, result.body, requestId, result.headers);
}
