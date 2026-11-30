/** Display helpers shared by the payment screens. Dates are formatted in UTC so server and browser agree. */

const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'UTC',
});

export const formatDateTimeUtc = (value: Date | string): string =>
  `${dateTime.format(new Date(value))} UTC`;

const dateOnly = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });

/** "9 Dec 2026": a calendar date (invoice dates have no time of day). */
export const formatDateUtc = (value: Date | string): string => dateOnly.format(new Date(value));

/** "2026-12-09" for an <input type=date>. */
export const isoDate = (value: Date): string => value.toISOString().slice(0, 10);

export const shortAddress = (address: string): string =>
  `${address.slice(0, 6)}…${address.slice(-4)}`;

/** Why a payment ended badly, in words (failureCode is a machine code; the person never sees it raw). */
export function failureText(code: string | null, message: string | null): string | null {
  if (!code && !message) return null;
  switch (code) {
    case 'intent_expired':
      return 'This payment was not signed in time and expired. Nothing was sent.';
    case 'settlement_mismatch':
      return 'A transfer that did not match this payment was received. It is under review.';
    case 'late_settlement':
      return 'The money arrived after this payment had closed. It is under review.';
    case 'unexpected_sender':
      return 'The money was sent from a wallet that is not linked to your organization. It is under review.';
    case 'reverted':
      return 'The network rejected this transaction, so the payment was not made and no money moved.';
    case 'tx_not_found':
      return 'The network never confirmed this transaction, so the payment was not made.';
    default:
      return message ?? 'This payment did not complete.';
  }
}
