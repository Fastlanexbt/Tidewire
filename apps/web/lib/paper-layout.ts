/**
 * The words and column order of an invoice, in ONE place: the on-screen paper (InvoicePaper) and the PDF both read
 * them, so they cannot drift apart (DESIGN_SYSTEM §3 "mirrored in the PDF"). All amounts are shown in US dollars.
 */
export const PAPER = {
  title: 'Invoice',
  billedTo: 'Billed to',
  issued: 'Issued',
  due: 'Due',
  columns: {
    description: 'Description',
    quantity: 'Qty',
    unitPrice: 'Unit price',
    amount: 'Amount',
  },
  totals: {
    subtotal: 'Subtotal',
    discount: 'Discount',
    tax: (rate: string) => `Tax (${rate}%)`,
    total: 'Total',
    paid: 'Paid',
    due: 'Amount due',
  },
  notes: 'Notes',
  currency: 'USD',
  payNote:
    'Pay in digital dollars (QUSDC) on QIE from your own wallet. Tidewire never holds the money.',
} as const;

export const RECEIPT = {
  title: 'Receipt',
  verified: 'Verified on QIE',
  from: 'From',
  to: 'To',
  amount: 'Amount',
  fee: 'Tidewire fee',
  net: 'Received by the merchant',
  date: 'Date',
  reference: 'Reference',
  txId: 'Transaction ID',
} as const;
