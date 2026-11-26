/**
 * The pure, browser-safe part of invoices: the totals maths and the quantity / tax-rate parsing. The invoice editor's
 * live preview imports THIS (via `@tidewire/core/invoices`) so it shows exactly the numbers the server will compute,
 * without pulling the database client into the browser bundle.
 */
export * from './parse';
export * from './totals';
