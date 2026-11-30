import { ButtonLink } from '@/components/ui/button-link';
import { Card, CardTitle } from '@/components/ui/card';
import { WalletChecklistText, WalletLinkCta } from '@/components/wallet/wallet-link';

const ITEMS = [
  {
    key: 'wallet',
    title: 'Connect your wallet',
    body: 'QIE Wallet or MetaMask. It is where you receive payments and pay from. Tidewire never holds your money.',
    href: '/onboarding',
    action: 'Set up a wallet',
  },
  {
    key: 'recipient',
    title: 'Add someone to pay',
    body: 'Save a recipient’s name and wallet once, then pay them in a few clicks or in a batch.',
    href: '/app/recipients',
    action: 'Add a recipient',
  },
  {
    key: 'invoice',
    title: 'Create your first invoice',
    body: 'Send a customer a link where they pay you in digital dollars from their own wallet.',
    href: '/app/invoices/new',
    action: 'Create an invoice',
  },
] as const;

/** A new organization's first screen: three steps, each ticked when it is done. It replaces the rows of zeros. */
export function SetupChecklist({
  checklist,
}: {
  checklist: { wallet: boolean; recipient: boolean; invoice: boolean };
}) {
  const done = ITEMS.filter((i) => checklist[i.key]).length;
  return (
    <Card as="section" className="space-y-4">
      <div>
        <CardTitle id="setup">Get set up</CardTitle>
        <p className="mt-1 text-body text-text-muted">
          {done} of {ITEMS.length} done. Your numbers and activity appear here after your first
          payment or invoice.
        </p>
      </div>
      <ol aria-labelledby="setup" className="divide-y divide-border">
        {ITEMS.map((item) => {
          const complete = checklist[item.key];
          return (
            <li key={item.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-caption font-semibold ${
                    complete
                      ? 'border-success-600 bg-success-600 text-text-inverse'
                      : 'border-border-strong bg-surface text-text-muted'
                  }`}
                >
                  {complete ? '✓' : ''}
                </span>
                {item.key === 'wallet' && !complete ? (
                  // Words that follow the connection: "Connect your wallet", or "Link your wallet" once one is connected here.
                  <WalletChecklistText />
                ) : (
                  <div>
                    <p className="text-body font-medium text-text">
                      {item.title}
                      {complete ? <span className="sr-only"> (done)</span> : null}
                    </p>
                    <p className="text-caption text-text-muted">{item.body}</p>
                  </div>
                )}
              </div>
              {complete ? null : item.key === 'wallet' ? (
                // Connect, or (when a wallet is already connected here) link it: never "Connect" for a connected wallet.
                <WalletLinkCta linked={[]} />
              ) : (
                <ButtonLink href={item.href} variant="secondary" size="sm">
                  {item.action}
                </ButtonLink>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
