import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/lib/auth';

// Better Auth's own endpoints (sign-in, sign-out, verify-email, forget/reset-password, get-session ...).
// Lazy, so importing this module (for example during `next build`) never reads the environment.
export const dynamic = 'force-dynamic';

export const GET = (req: Request) => toNextJsHandler(getAuth()).GET(req);
export const POST = (req: Request) => toNextJsHandler(getAuth()).POST(req);
