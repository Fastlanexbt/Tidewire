/** The two ways to say who gets the money. Plain data, shared by the server page and the client form. */
export type SendMode = 'handle' | 'address';

export const MODE_TEXT: Record<
  SendMode,
  { title: string; label: string; placeholder: string; hint: string }
> = {
  handle: {
    title: 'Tidewire handle',
    label: 'Recipient @handle',
    placeholder: '@name',
    hint: 'Their @handle on Tidewire.',
  },
  address: {
    title: 'Wallet address',
    label: 'Recipient wallet address',
    placeholder: '0x…',
    hint: 'The address of any QIE wallet.',
  },
};

export const isSendMode = (value: string): value is SendMode =>
  value === 'handle' || value === 'address';
