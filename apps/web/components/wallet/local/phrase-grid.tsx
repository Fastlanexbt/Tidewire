'use client';

import { CopyButton } from '@/components/ui/copy-button';

/** The recovery phrase as a numbered list of words, with a copy button. Shown only while a person is backing it up. */
export function PhraseGrid({ phrase }: { phrase: string }) {
  const words = phrase.split(' ');
  return (
    <div className="space-y-2">
      <ol
        aria-label="Your recovery phrase"
        className="grid grid-cols-2 gap-2 rounded-card border border-border-strong bg-surface-2 p-3 sm:grid-cols-3"
      >
        {words.map((word, i) => (
          <li
            key={`${i}-${word}`}
            className="flex min-h-11 items-center gap-2 font-mono text-body text-text"
          >
            <span aria-hidden="true" className="w-6 text-right text-caption text-text-muted">
              {i + 1}
            </span>
            {word}
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-end gap-2 text-caption text-text-muted">
        Copy all 12 words
        <CopyButton value={phrase} label="recovery phrase" touch />
      </div>
    </div>
  );
}

/** The one warning that must be read before the phrase is shown. */
export const LOSS_WARNING = 'Tidewire cannot recover this. Lose it and the funds are gone.';
