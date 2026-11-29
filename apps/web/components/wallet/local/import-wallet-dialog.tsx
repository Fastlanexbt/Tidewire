'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Dialog } from '@/components/ui/modal';
import { Alert, Button, TextareaField, TextField } from '@/components/ui/primitives';
import { saveNewWallet } from '@/lib/wallet/local/actions';
import { MIN_PASSCODE_LENGTH } from '@/lib/wallet/local/crypto';
import { isValidPhrase } from '@/lib/wallet/local/phrase';

/**
 * "Import with recovery phrase": a returning person on a new device (or browser) types their 12 or 24 words and sets a passcode for
 * this browser. The words are checked here (words and checksum), encrypted here and kept here; they go nowhere else.
 */
export function ImportWalletDialog({
  open,
  onClose,
  onImported,
  replaces,
}: {
  open: boolean;
  onClose: () => void;
  onImported: (address: string) => void;
  /** A wallet is already saved in this browser: importing replaces it, so say so. */
  replaces: boolean;
}) {
  const [phrase, setPhrase] = useState('');
  const [passcode, setPasscode] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setPhrase('');
    setPasscode('');
    setAgain('');
    setError(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!(await isValidPhrase(phrase))) {
      return setError('That recovery phrase is not valid. Check every word and their order.');
    }
    if (passcode.length < MIN_PASSCODE_LENGTH)
      return setError(`Use at least ${MIN_PASSCODE_LENGTH} characters.`);
    if (passcode !== again) return setError('The two passcodes are not the same.');
    setBusy(true);
    try {
      const address = await saveNewWallet(phrase, passcode);
      close();
      onImported(address);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'The wallet could not be imported. Nothing was saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Import with recovery phrase"
      description="Use the 12 or 24 words of a wallet you already have. They stay on this device."
      fullScreenOnPhone
    >
      <form onSubmit={(e) => void submit(e)} className="space-y-4" noValidate>
        {replaces ? (
          <Alert tone="warning">
            A wallet is already saved in this browser. Importing replaces it: make sure you have its
            12 words first.
          </Alert>
        ) : null}
        {error ? <Alert>{error}</Alert> : null}
        <TextareaField
          label="Recovery phrase"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          hint="Separate the words with spaces."
          value={phrase}
          onChange={(e) => setPhrase(e.target.value)}
        />
        <TextField
          label="New passcode for this browser"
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
        <Button type="submit" size="lg" busy={busy} disabled={phrase.trim() === ''}>
          {busy ? 'Protecting your wallet…' : 'Import wallet'}
        </Button>
      </form>
    </Dialog>
  );
}
