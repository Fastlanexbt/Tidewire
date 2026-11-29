'use client';

import { useToast } from '@/components/ui/toast';

/**
 * "Share": the phone's share sheet (the Web Share API) when there is one, otherwise the text is copied and the person is told so.
 * Closing the share sheet is not an error.
 */
export function useShare(): (text: string) => Promise<void> {
  const toast = useToast();
  return async (text: string) => {
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: 'Tidewire', text });
        return;
      }
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // the person closed the share sheet
    }
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Paste it into a message.');
    } catch {
      toast('Could not copy. Select the text and copy it by hand.', 'danger');
    }
  };
}
