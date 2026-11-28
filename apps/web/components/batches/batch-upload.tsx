'use client';

import { useId, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { Card, CardTitle } from '@/components/ui/card';
import { Alert, Spinner } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api-client';
import type { BatchValidationView } from '@/lib/api';

const MAX_BYTES = 1024 * 1024;

/**
 * Step 1 of /app/batches: the template and the dropzone. The file is sent to the server to be checked (nothing is
 * stored); the answer lists every row with its errors. A click or a keyboard press on the zone opens the file picker,
 * and a file can also be dropped on it.
 */
export function BatchUpload({
  onValidated,
}: {
  onValidated: (validation: BatchValidationView, fileName: string) => void;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  async function send(file: File) {
    setError(null);
    if (file.size > MAX_BYTES) {
      setError(
        'This file is larger than 1 MB. A batch has at most 200 rows, so it should be far smaller.',
      );
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set('file', file);
      onValidated(
        await api.postForm<BatchValidationView>('/api/v1/batches/validate', form),
        file.name,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = ''; // the same file can be chosen again after a fix
    }
  }

  function drop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) void send(file);
  }

  return (
    <Card as="section" className="space-y-5">
      <div className="space-y-1">
        <CardTitle>Upload a CSV file</CardTitle>
        <p className="text-body text-text-muted">
          Pay up to 200 people in one transaction. Each row is one payment: name, wallet and amount
          (email and reference are optional).{' '}
          <a
            href="/api/v1/batches/template.csv"
            className="font-medium text-brand-600 underline underline-offset-4"
          >
            Download the template
          </a>
          .
        </p>
      </div>

      <label
        htmlFor={inputId}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={`flex min-h-40 cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-4 py-8 text-center focus-within:ring-2 focus-within:ring-brand-600 ${
          dragging ? 'border-brand-600 bg-brand-50' : 'border-border-strong bg-surface-2'
        }`}
      >
        {busy ? (
          <span role="status" className="flex items-center gap-2 text-body text-text">
            <Spinner /> Checking your file…
          </span>
        ) : (
          <>
            <span className="text-body font-medium text-text">
              Drop your CSV file here, or choose one
            </span>
            <span className="text-caption text-text-muted">CSV, up to 1 MB and 200 rows</span>
          </>
        )}
        <input
          ref={input}
          id={inputId}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void send(file);
          }}
        />
      </label>

      <div aria-live="polite">{error ? <Alert>{error}</Alert> : null}</div>
    </Card>
  );
}
