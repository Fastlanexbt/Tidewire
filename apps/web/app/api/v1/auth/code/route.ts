import { createHash } from 'node:crypto';
import { emailSchema, RateLimitedError } from '@tidewire/core';
import { z } from 'zod';
import { handler } from '@/lib/api';
import { CODES_PER_EMAIL_PER_HOUR, CODES_PER_IP_PER_HOUR } from '@/lib/auth/code-limits';

const minutes = (seconds: number) => Math.max(1, Math.ceil(seconds / 60));

/**
 * POST /api/v1/auth/code {email}: emails a six-digit sign-in code. The same page serves new and returning people, so the answer
 * is the SAME for every address, registered or not ({"status":"sent"}), and it takes about as long: nothing here reveals whether
 * an account exists. A refusal is only for too many requests: 5 codes per email per hour and 20 per IP per hour, each with its
 * own clear message. The code is stored hashed, is valid for 10 minutes and is locked after 5 wrong attempts (Better Auth's
 * email-OTP plugin; see lib/auth/create-auth.ts). It never appears in a response or a log.
 */
export const POST = handler({
  name: 'auth.code',
  auth: 'public',
  rateLimit: {
    limit: CODES_PER_IP_PER_HOUR,
    windowSeconds: 3600,
    by: 'ip',
    message: 'Too many codes were requested from this network. Try again in an hour.',
  },
  body: z.object({ email: emailSchema }).strict(),
  async run({ body, deps }) {
    // The address is hashed in the limiter's key, so a stored key is not a list of email addresses.
    const key = createHash('sha256').update(body.email).digest('hex').slice(0, 32);
    const result = await deps.rateLimiter.check(`auth.code:email:${key}`, {
      limit: CODES_PER_EMAIL_PER_HOUR,
      windowSeconds: 3600,
    });
    if (!result.allowed) {
      throw new RateLimitedError(
        result.retryAfterSeconds,
        `Too many codes were requested for this email. Try again in ${minutes(result.retryAfterSeconds)} minutes.`,
      );
    }
    await deps.auth.api.sendVerificationOTP({ body: { email: body.email, type: 'sign-in' } });
    return { body: { status: 'sent' } };
  },
});
