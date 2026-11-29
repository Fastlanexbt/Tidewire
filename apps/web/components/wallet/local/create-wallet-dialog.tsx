'use client';

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Dialog } from '@/components/ui/modal';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { MIN_PASSCODE_LENGTH } from '@/lib/wallet/local/crypto';
import {
  confirmationMatches,
  generateRecoveryPhrase,
  pickConfirmationPositions,
} from '@/lib/wallet/local/phrase';
import { saveNewWallet } from '@/lib/wallet/local/actions';
import { LOSS_WARNING, PhraseGrid } from './phrase-grid';

type Step = 'intro' | 'phrase' | 'confirm' | 'passcode' | 'done';

/**
 * "Create a wallet for me", for a person who signed up with an email and has no wallet. Everything happens on this device: the
 * phrase is generated here, shown once, checked word by word, then encrypted with a passcode and kept only as an encrypted blob.
 * The server never sees the phrase, a key or the passcode; it later learns only the public address (the usual "link a wallet").
 * 1 show the phrase with the warning, 2 type back 3 random words, 3 set a passcode, 4 done.
 */
export function CreateWalletDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  /** Called with the new wallet's public address when the person presses Continue on the last step. */
  onCreated: (address: string) => void;
}) {
  const [step, setStep] = useState<Step>('intro');
  const [phrase, setPhrase] = useState('');
  const [written, setWritten] = useState(false);
  const [typed, setTyped] = useState(['', '', '']);
  const [passcode, setPasscode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [address, setAddress] = useState('');
  const positions = useMemo(() => (phrase ? pickConfirmationPositions() : []), [phrase]);

  function close() {
    // Nothing of the phrase outlives the dialog.
    setStep('intro');
    setPhrase('');
    setWritten(false);
    setTyped(['', '', '']);
    setPasscode('');
    setAgain('');
    setError(null);
    onClose();
  }

  function checkWords(event: FormEvent) {
    event.preventDefault();
    if (!confirmationMatches(phrase, positions, typed)) {
      setError('One of the words is not right. Check your written copy and try again.');
      return;
    }
    setError(null);
    setStep('passcode');
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (passcode.length < MIN_PASSCODE_LENGTH)
      return setError(`Use at least ${MIN_PASSCODE_LENGTH} characters.`);
    if (passcode !== again) return setError('The two passcodes are not the same.');
    setBusy(true);
    setError(null);
    try {
      setAddress(await saveNewWallet(phrase, passcode));
      setPhrase('');
      setStep('done');
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The wallet could not be created. Nothing was saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Create a wallet for me"
      description={
        step === 'done'
          ? undefined
          : 'Created and kept on this device. Tidewire never sees your keys.'
      }
      fullScreenOnPhone
    >
      {step === 'intro' ? (
        <div className="space-y-4">
          <p className="text-body text-text">
            You will get 12 secret words. They are the only way to get your money back if you lose
            this device or clear this browser.
          </p>
          <Alert tone="warning">{LOSS_WARNING}</Alert>
          <Button
            size="lg"
            onClick={() => {
              setPhrase(generateRecoveryPhrase());
              setStep('phrase');
            }}
          >
            Create my wallet
          </Button>
        </div>
      ) : null}

      {step === 'phrase' ? (
        <div className="space-y-4">
          <p className="text-body text-text">Write these 12 words down, in order, on paper.</p>
          <PhraseGrid phrase={phrase} />
          <Alert tone="danger">{LOSS_WARNING}</Alert>
          <label className="flex min-h-11 items-center gap-3 text-body text-text">
            <input
              type="checkbox"
              checked={written}
              onChange={(e) => setWritten(e.target.checked)}
              className="size-5"
            />
            I have written down all 12 words
          </label>
          <Button size="lg" disabled={!written} onClick={() => setStep('confirm')}>
            Continue
          </Button>
        </div>
      ) : null}

      {step === 'confirm' ? (
        <form onSubmit={checkWords} className="space-y-4" noValidate>
          <p className="text-body text-text">
            Type these words from your written copy, to be sure you have them.
          </p>
          {error ? <Alert>{error}</Alert> : null}
          {positions.map((position, i) => (
            <TextField
              key={position}
              label={`Word ${position + 1}`}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={typed[i] ?? ''}
              onChange={(e) => setTyped((t) => t.map((w, j) => (j === i ? e.target.value : w)))}
            />
          ))}
          <Button type="submit" size="lg" disabled={typed.some((w) => w.trim() === '')}>
            Continue
          </Button>
        </form>
      ) : null}

      {step === 'passcode' ? (
        <form onSubmit={(e) => void create(e)} className="space-y-4" noValidate>
          <p className="text-body text-text">
            Choose a passcode. You type it to open the wallet in this browser. It protects the saved
            wallet on this device; it cannot recover your words.
          </p>
          {error ? <Alert>{error}</Alert> : null}
          <TextField
            label="Passcode"
            type="password"
            autoComplete="new-password"
            hint={`At least ${MIN_PASSCODE_LENGTH} characters.`}
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
          <TextField
            label="Passcode again"
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
          <Button type="submit" size="lg" busy={busy}>
            {busy ? 'Protecting your wallet…' : 'Create wallet'}
          </Button>
        </form>
      ) : null}

      {step === 'done' ? (
        <div className="space-y-4" aria-live="polite">
          <Alert tone="success">
            <p>
              <strong>Wallet created.</strong>
            </p>
            <p className="mt-1 break-all font-mono text-caption">{address}</p>
          </Alert>
          <Alert tone="warning">
            This wallet lives in this browser. If you clear this browser&apos;s data without a
            backup of your 12 words, the wallet and its funds are gone. You can see your words again
            from the wallet menu with your passcode.
          </Alert>
          <Button
            size="lg"
            onClick={() => {
              const created = address;
              close();
              onCreated(created);
            }}
          >
            Continue
          </Button>
        </div>
      ) : null}
    </Dialog>
  );
}
