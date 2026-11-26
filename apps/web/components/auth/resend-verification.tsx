'use client';

import { useEffect, useState } from 'react';
import { Alert, Button } from '@/components/ui/primitives';
import { authClient } from '@/lib/auth/client';

const COOLDOWN_SECONDS = 60;

/** "Resend email" with a visible cooldown (the server also rate limits). Announces the result politely. */
export function ResendVerification({ email }: { email: string }) {
  const [wait, setWait] = useState(0);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function resend() {
    setBusy(true);
    setMessage(null);
    const { error } = await authClient.sendVerificationEmail({ email, callbackURL: '/continue' });
    setBusy(false);
    if (error) {
      setMessage({
        tone: 'danger',
        text:
          error.status === 429
            ? 'Please wait a moment before asking again.'
            : 'We could not send the email. Try again shortly.',
      });
      return;
    }
    setWait(COOLDOWN_SECONDS);
    setMessage({
      tone: 'success',
      text: 'If that address has an account, a new link is on its way.',
    });
  }

  return (
    <div className="space-y-3">
      <div aria-live="polite">
        {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      </div>
      <Button variant="secondary" busy={busy} disabled={wait > 0} onClick={() => void resend()}>
        {wait > 0 ? `Resend email (${wait}s)` : 'Resend email'}
      </Button>
    </div>
  );
}
