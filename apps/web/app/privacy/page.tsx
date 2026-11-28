import type { Metadata } from 'next';
import Link from 'next/link';
import { DraftNotice } from '@/components/marketing/draft-notice';
import { PageShell } from '@/components/marketing/page-shell';

export const metadata: Metadata = {
  title: 'Privacy policy',
  description:
    'What information Tidewire collects, what is public on the blockchain, and what we do not do with it.',
};

export default function PrivacyPage() {
  return (
    <PageShell
      eyebrow="Privacy policy"
      title="What we collect, and what we don’t do with it."
      intro="A short, plain-language description of the information Tidewire handles."
    >
      <DraftNotice />

      <h2 id="collect">What we collect</h2>
      <ul>
        <li>
          <strong>Your account:</strong> your email address, your name, and the password you choose
          (stored only as a hash).
        </li>
        <li>
          <strong>Your organisation:</strong> the organisation name and details you enter.
        </li>
        <li>
          <strong>Wallet addresses:</strong> the wallet you connect, and the receiving wallets you
          save for your recipients.
        </li>
        <li>
          <strong>Invoice and payment data:</strong> what you enter on invoices and payment links
          (for example customer names and emails, line items and amounts), and the status of each
          payment.
        </li>
        <li>
          <strong>Technical data:</strong> your IP address, used to run the service, limit abuse and
          keep it secure. A cookie keeps you signed in.
        </li>
      </ul>
      <p>
        We do not ask for government IDs, and we never ask for or store private keys or seed
        phrases.
      </p>

      <h2 id="use">How we use it</h2>
      <p>
        To run Tidewire: to show your records, to prepare and confirm payments, to send the emails
        about your account (such as verifying your address or resetting a password), and to keep the
        service secure.
      </p>

      <h2 id="no-sale">What we don’t do</h2>
      <ul>
        <li>We do not sell your data.</li>
        <li>We do not show advertising or run advertising trackers.</li>
      </ul>
      <p>
        We use service providers to host the database and the website and to send email. They handle
        data only to provide those services to us.
      </p>

      <h2 id="public">What is public</h2>
      <ul>
        <li>
          <strong>On the blockchain:</strong> every payment on QIE is public and permanent. Anyone
          can see the wallet addresses, the amount and the time. Tidewire cannot edit or delete
          anything on the blockchain.
        </li>
        <li>
          <strong>Invoice and payment links:</strong> anyone who has a link can open that invoice or
          payment page, which shows what you put on it.
        </li>
      </ul>

      <h2 id="your-choices">Your choices</h2>
      <p>
        You can ask us to show, correct or delete the information we hold about you. An automatic
        account deletion tool is not built yet, so for now please{' '}
        <Link href="/security#report">contact us</Link>. Payment records are tied to blockchain
        history, so some records may have to be kept, with personal details removed where we can.
      </p>

      <h2 id="changes">Changes</h2>
      <p>
        This is a draft. When it changes, the new version will replace this page. It makes no
        promise about any law or certification.
      </p>
    </PageShell>
  );
}
