'use client';

import { useState } from 'react';
import { useToast } from './toast';

/** Copies `value` to the clipboard and confirms with a toast. `label` says what is copied, for screen readers. */
export function CopyButton({
  value,
  label,
  touch = false,
}: {
  value: string;
  label: string;
  /** A 44px target, for rows people tap on a phone. */
  touch?: boolean;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast(`${label} copied`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast('Could not copy. Select the text and copy it by hand.', 'danger');
    }
  }
  return (
    <button
      type="button"
      onClick={() => void copy()}
      aria-label={`Copy ${label}`}
      className={`inline-flex shrink-0 items-center justify-center rounded-input text-text-muted hover:bg-surface-2 hover:text-text ${
        touch ? 'size-11' : 'size-7'
      }`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      >
        {copied ? (
          <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
        ) : (
          <>
            <rect x="9" y="9" width="11" height="11" rx="2" />
            <path d="M5 15V6a2 2 0 0 1 2-2h9" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  );
}
