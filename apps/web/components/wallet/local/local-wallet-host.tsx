'use client';

import { formatAmount } from '@tidewire/core/money';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useConnect, useConnectors } from 'wagmi';
import { Dialog } from '@/components/ui/modal';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { shortAddress } from '@/lib/format';
import {
  LOCAL_WALLET_RDNS,
  startLocalWalletAnnouncer,
  unlockSavedWallet,
} from '@/lib/wallet/local/announce';
import { WrongPasscodeError } from '@/lib/wallet/local/crypto';
import {
  announceWalletReady,
  closeWalletDialog,
  currentWalletDialog,
  subscribeWalletDialog,
} from '@/lib/wallet/local/dialogs';
import {
  getLocalWalletState,
  NO_LOCAL_WALLET,
  subscribeLocalWalletState,
} from '@/lib/wallet/local/state';
import { currentPrompt, subscribePrompt } from '@/lib/wallet/local/ui-bridge';
import type { Prompt, TxDetails } from '@/lib/wallet/local/ui-bridge';
import { BackupDialog } from './backup-dialog';
import { CreateWalletDialog } from './create-wallet-dialog';
import { ImportWalletDialog } from './import-wallet-dialog';

/** The saved wallet of this browser, live (is there one, which address, is it unlocked). */
export function useLocalWallet() {
  return useSyncExternalStore(
    subscribeLocalWalletState,
    getLocalWalletState,
    () => NO_LOCAL_WALLET,
  );
}

/**
 * Mounted once inside the wallet providers. It makes the wallet saved in this browser show up in every "connect a wallet" list
 * (it announces itself like any wallet), draws the create / import / back-up screens, and draws the two prompts the wallet needs:
 * the passcode to open it and the approval of a transaction before it is signed.
 */
export function LocalWalletHost() {
  const connectors = useConnectors();
  const { connectAsync } = useConnect();
  const dialog = useSyncExternalStore(subscribeWalletDialog, currentWalletDialog, () => null);
  const prompt = useSyncExternalStore(subscribePrompt, currentPrompt, () => null);
  const { stored } = useLocalWallet();
  const pendingConnect = useRef(false);

  useEffect(() => {
    const announcer = startLocalWalletAnnouncer(window);
    return announcer.stop;
  }, []);

  // After a wallet was created or imported and no page took over, connect it (the connector appears a moment after it announces).
  useEffect(() => {
    if (!pendingConnect.current) return;
    const connector = connectors.find((c) => c.id === LOCAL_WALLET_RDNS);
    if (!connector) return;
    pendingConnect.current = false;
    void connectAsync({ connector }).catch(() => undefined);
  }, [connectors, connectAsync]);

  const ready = () => {
    closeWalletDialog();
    if (announceWalletReady()) return; // a page (the onboarding connect button) carries on by itself
    const connector = connectors.find((c) => c.id === LOCAL_WALLET_RDNS);
    if (connector) void connectAsync({ connector }).catch(() => undefined);
    else pendingConnect.current = true;
  };

  return (
    <>
      {/* Mounted only while open: a closed dialog would still put its passcode fields in every page's HTML, and a fresh mount
          also means nothing of an earlier phrase or passcode is left in state. */}
      {dialog === 'create' ? (
        <CreateWalletDialog open onClose={closeWalletDialog} onCreated={ready} />
      ) : null}
      {dialog === 'import' ? (
        <ImportWalletDialog
          open
          onClose={closeWalletDialog}
          onImported={ready}
          replaces={stored !== null}
        />
      ) : null}
      {dialog === 'backup' ? <BackupDialog open onClose={closeWalletDialog} /> : null}
      {prompt?.kind === 'unlock' ? <UnlockPrompt prompt={prompt} /> : null}
      {prompt?.kind === 'confirm' ? <ConfirmPrompt prompt={prompt} /> : null}
    </>
  );
}

/** The passcode, asked when the wallet is opened for this page session. Cancelling is the same as rejecting a wallet request. */
function UnlockPrompt({ prompt }: { prompt: Extract<Prompt, { kind: 'unlock' }> }) {
  const { stored } = useLocalWallet();
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const settled = useRef(false);

  const cancel = () => {
    if (settled.current) return;
    settled.current = true;
    prompt.reject(Object.assign(new Error('You cancelled.'), { code: 4001 }));
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await unlockSavedWallet(passcode);
      settled.current = true;
      prompt.resolve();
    } catch (e) {
      setError(e instanceof WrongPasscodeError ? e.message : 'The wallet could not be opened.');
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onClose={cancel}
      title="Open your wallet"
      description={stored ? `Tidewire Wallet ${shortAddress(stored.address)}` : undefined}
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
        {error ? <Alert>{error}</Alert> : null}
        <TextField
          label="Passcode"
          type="password"
          autoComplete="current-password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
        />
        <Button type="submit" size="lg" busy={busy} disabled={passcode === ''}>
          Open wallet
        </Button>
      </form>
    </Dialog>
  );
}

/** The approval of one transaction, before it is signed on this device. */
function ConfirmPrompt({ prompt }: { prompt: Extract<Prompt, { kind: 'confirm' }> }) {
  const d: TxDetails = prompt.details;
  const settled = useRef(false);
  const answer = (approved: boolean) => {
    if (settled.current) return;
    settled.current = true;
    prompt.resolve(approved);
  };
  return (
    <Dialog
      open
      onClose={() => answer(false)}
      title="Approve this transaction"
      description="It is signed on this device with your wallet key."
      footer={
        <>
          <Button full={false} variant="secondary" onClick={() => answer(false)}>
            Reject
          </Button>
          <Button full={false} onClick={() => answer(true)}>
            Approve
          </Button>
        </>
      }
    >
      <dl className="space-y-2 text-body">
        <Row label="Network" value={d.chainName} />
        <Row label="To" value={d.to ?? 'A new contract'} mono />
        <Row label="Amount" value={`${formatAmount(d.valueWei, 18, { minFraction: 2 })} QIE`} />
        {d.hasData ? (
          <Row label="Type" value="A contract call (a payment, approval or swap)" />
        ) : null}
      </dl>
      <p className="mt-3 text-caption text-text-muted">
        The network fee is paid in QIE from this wallet.
      </p>
    </Dialog>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-text-muted">{label}</dt>
      <dd
        className={`min-w-0 break-all text-right text-text ${mono ? 'font-mono text-caption' : ''}`}
      >
        {value}
      </dd>
    </div>
  );
}
