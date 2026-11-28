import { ForbiddenError, isPlatformAdmin } from '@tidewire/core';
import { sendTestEmail } from '@tidewire/email';
import { handler } from '@/lib/api';

/**
 * POST /api/v1/admin/test-email: sends ONE test email to the signed-in platform admin's OWN address, to check delivery
 * after a deployment. Not public: it needs a signed-in, email-verified user whose `platformRole` is PLATFORM_ADMIN, it
 * takes no input (so it cannot be pointed at anyone else), it is limited to 3 per 5 minutes, and the email holds no token
 * and no link. Run it from the browser console while signed in:
 *   fetch('/api/v1/admin/test-email', { method: 'POST' }).then((r) => r.json()).then(console.log)
 */
export const POST = handler({
  name: 'admin.test-email',
  auth: 'user',
  rateLimit: { limit: 3, windowSeconds: 300, by: 'user' },
  async run({ deps, session }) {
    if (!session || !(await isPlatformAdmin(deps.db, session.user.id))) {
      throw new ForbiddenError('Platform admin only');
    }
    try {
      await sendTestEmail(deps.mailer, session.user.email, {
        transport: deps.mailer.name,
        appUrl: deps.appUrl,
        sentAt: deps.clock.now().toISOString(),
      });
    } catch {
      // The provider's own message could name an account or a key: say only that it failed.
      return {
        status: 502,
        body: {
          sent: false,
          transport: deps.mailer.name,
          error:
            'The email provider did not accept the message. Check the provider dashboard and the sender setup.',
        },
      };
    }
    return { body: { sent: true, transport: deps.mailer.name } };
  },
});
