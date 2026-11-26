/**
 * The PUBLISHED fee rates shown on the landing page (PRODUCT_REQUIREMENTS D3): 0.50% on invoices and payment links
 * (deducted from what the merchant receives), 0% on payouts, and a hard cap of 1.00% in the contract. They mirror
 * the router's initial values. Every confirmation screen shows the LIVE rate read from the deployed router
 * (`collectionFeeBps()` / `payoutFeeBps()`, M5 onwards); this file only feeds the marketing copy, in one place.
 */
export const PUBLISHED_FEES = { collectionBps: 50, payoutBps: 0, capBps: 100 } as const;
