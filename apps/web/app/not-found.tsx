import type { Metadata } from 'next';
import { ButtonLink } from '@/components/ui/button-link';
import { StatusPage } from '@/components/ui/status-page';

export const metadata: Metadata = { title: 'Page not found' };

/** 404: the page does not exist, or a link or invoice was mistyped (the same answer for both, never a hint). */
export default function NotFound() {
  return (
    <StatusPage
      code="404"
      title="We can’t find that page"
      actions={
        <>
          <ButtonLink href="/" variant="dark" size="lg">
            Go to home
          </ButtonLink>
          {/* /continue sends a signed-in person to their own home (Individual or Business) and a visitor to sign in. */}
          <ButtonLink href="/continue" variant="secondary" size="lg">
            Open my account
          </ButtonLink>
        </>
      }
    >
      The link may be mistyped, or the page may have moved. Nothing has been sent or taken from your
      wallet.
    </StatusPage>
  );
}
