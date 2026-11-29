'use client';

import { useState } from 'react';
import { QrCode } from '@/components/commerce/qr-code';
import { ButtonLink } from '@/components/ui/button-link';
import { buttonClass } from '@/components/ui/button-styles';
import { CopyButton } from '@/components/ui/copy-button';
import { Dialog } from '@/components/ui/modal';

/**
 * "Add cash": a GUIDE to getting money into your own wallet, not an on-ramp. Tidewire does not sell crypto, take cards or
 * move bank money; the dialog says how to send QUSDC to the wallet from somewhere else and links to the QIE swap. A
 * full-screen sheet on a phone, a dialog from md up.
 */
export function AddCash({
  address,
  tokenSymbol,
}: {
  /** The primary wallet's address; null until a wallet is connected. */
  address: string | null;
  tokenSymbol: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={buttonClass({ variant: 'secondary', size: 'lg', full: true })}
      >
        Add cash
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add funds to your wallet"
        description="Send money to your own wallet from another wallet or an exchange."
        fullScreenOnPhone
      >
        {address ? (
          <div className="space-y-6">
            <div className="flex flex-col items-center gap-3">
              <QrCode value={address} label="QR code of your wallet address" size={176} />
              <div className="flex max-w-full items-center gap-1">
                <p className="min-w-0 break-all text-center font-mono text-caption text-text">
                  {address}
                </p>
                <CopyButton value={address} label="wallet address" touch />
              </div>
            </div>

            <ol className="list-decimal space-y-2 pl-5 text-body text-text">
              <li>Open the other wallet or the exchange you are sending from.</li>
              <li>
                Choose {tokenSymbol} and the <strong>QIE Mainnet</strong> network, then paste this
                address or scan the code.
              </li>
              <li>Send it. The money shows here after a few confirmations on QIE.</li>
            </ol>

            <p className="rounded-card border border-border bg-surface-2 px-4 py-3 text-body text-text-muted">
              Only send {tokenSymbol} and QIE on QIE Mainnet to this address. Anything else, or
              another network, can be lost. Tidewire does not sell crypto or take card or bank
              payments.
            </p>

            <div className="space-y-2">
              <p className="text-body text-text-muted">Have QIE but not {tokenSymbol}?</p>
              <ButtonLink href="/swap" size="lg" className="w-full sm:w-auto">
                Swap QIE for {tokenSymbol}
              </ButtonLink>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-body text-text-muted">
              You need a wallet before you can add funds. Connect QIE Wallet or MetaMask first.
            </p>
            <ButtonLink href="/onboarding" size="lg" className="w-full sm:w-auto">
              Connect a wallet
            </ButtonLink>
          </div>
        )}
      </Dialog>
    </>
  );
}
