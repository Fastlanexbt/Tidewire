'use client';

import { Button } from '@/components/ui/primitives';

/** Opens the browser's print dialog (the receipt page hides its buttons when printing). */
export function PrintButton() {
  return (
    <Button full={false} variant="secondary" onClick={() => window.print()}>
      Print
    </Button>
  );
}
