'use client';

import { useState } from 'react';
import { NavIcon } from '@/components/app/nav-icon';
import { QrCode } from '@/components/commerce/qr-code';
import { ButtonLink } from '@/components/ui/button-link';
import { CopyButton } from '@/components/ui/copy-button';
import { Dialog } from '@/components/ui/modal';
import { useDisplayAddress } from '@/components/wallet/wallet-link';
import { TILE_BOX, TILE_LABEL } from './tile-styles';

/**
 * "Add cash": a GUIDE to getting money into your own wallet, not an on-ramp. Tidewire does not sell crypto, take cards or
 * move bank money; the sheet says how to send QUSDC to the wallet from somewhere else and links to the QIE swap. A
 * full-screen sheet on a phone, a dialog from md up. Steps are plain rows, not cards.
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
  // The account's wallet, else the one CONNECTED in this browser (the chip's wallet): never "connect a wallet" for a connected one.
  const { address: shown, settling } = useDisplayAddress(address);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className="group flex min-h-11 min-w-16 flex-col items-center gap-2"
      >
        <span className={TILE_BOX}>
          <NavIcon path="M12 5v14M5 12h14" />
        </span>
        <span className={TILE_LABEL}>Add cash</span>
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Add funds to your wallet"
        description="Send money to your own wallet from another wallet or an exchange."
        fullScreenOnPhone
      >
        {shown ? (
          <div className="space-y-6">
            <div className="flex flex-col items-center gap-3">
              <QrCode value={shown} label="QR code of your wallet address" size={176} />
              <div className="flex max-w-full items-center gap-1">
                <p className="min-w-0 break-all text-center font-mono text-caption text-text">
                  {shown}
                </p>
                <CopyButton value={shown} label="wallet address" touch />
              </div>
            </div>

            <ol className="divide-y divide-border border-y border-border">
              {[
                'Open the other wallet or the exchange you are sending from.',
                <>
                  Choose {tokenSymbol} and the <strong>QIE Mainnet</strong> network, then paste this
                  address or scan the code.
                </>,
                'Send it. The money shows here after a few confirmations on QIE.',
              ].map((step, i) => (
                <li key={i} className="flex min-h-14 items-start gap-4 py-3 text-body text-text">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-caption font-semibold text-brand-700">
                    {i + 1}
                  </span>
                  <span className="pt-1">{step}</span>
                </li>
              ))}
            </ol>

            <p className="text-body text-text-muted">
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
        ) : settling ? (
          <p role="status" className="text-body text-text-muted">
            Loading…
          </p>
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
