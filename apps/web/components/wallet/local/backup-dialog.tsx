'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { Dialog } from '@/components/ui/modal';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { revealRecoveryPhrase } from '@/lib/wallet/local/actions';
import { WrongPasscodeError } from '@/lib/wallet/local/crypto';
import { LOSS_WARNING, PhraseGrid } from './phrase-grid';

/** "Back up recovery phrase": the passcode again, then the 12 words (until the dialog is closed). */
export function BackupDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [passcode, setPasscode] = useState('');
  const [phrase, setPhrase] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setPasscode('');
    setPhrase(null);
    setError(null);
    onClose();
  }

  async function reveal(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setPhrase(await revealRecoveryPhrase(passcode));
      setPasscode('');
    } catch (e) {
      setError(
        e instanceof WrongPasscodeError ? e.message : 'The recovery phrase could not be opened.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      title="Back up recovery phrase"
      description="Anyone with these words can take your money. Keep them private."
      fullScreenOnPhone
    >
      {phrase ? (
        <div className="space-y-4">
          <PhraseGrid phrase={phrase} />
          <Alert tone="danger">{LOSS_WARNING}</Alert>
          <Button size="lg" onClick={close}>
            Done
          </Button>
        </div>
      ) : (
        <form onSubmit={(e) => void reveal(e)} className="space-y-4" noValidate>
          {error ? <Alert>{error}</Alert> : null}
          <TextField
            label="Passcode"
            type="password"
            autoComplete="current-password"
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
          />
          <Button type="submit" size="lg" busy={busy} disabled={passcode === ''}>
            Show my 12 words
          </Button>
        </form>
      )}
    </Dialog>
  );
}
