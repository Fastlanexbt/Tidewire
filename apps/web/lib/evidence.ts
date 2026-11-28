/**
 * The facts on the Evidence log page. Every value here is copied from docs/MAINNET_LIVE_TEST.md (the results section of
 * the 26 Nov 2026 live test), and `apps/web/test/public-pages.test.ts` checks that each transaction hash, address and
 * block number appears in that document, so nothing on the page can be invented. Never add a value that is not in the
 * document.
 */

export const EVIDENCE_DATE = '26 Nov 2026';

export const DEPLOYMENT = {
  /** The block the router was deployed in. */
  block: '12188993',
  /** The commit the verified source was built from. */
  sourceCommit: '4ac5e8563de46f93d17dc460d3d65a715218af73',
  /** Settlement fees in basis points, as set at deployment. */
  collectionBps: 50,
  payoutBps: 0,
} as const;

export type EvidenceTx = { step: string; hash: string };

/** The setup transactions, in the order they happened. */
export const SETUP_TXS: readonly EvidenceTx[] = [
  {
    step: 'Deploy the router',
    hash: '0xdf7a477ec345f77f90cbf41e136d2e29d8a303834659b2951d1232d1fa79e800',
  },
  {
    step: 'Allow QUSDC as the settlement token',
    hash: '0xb1c96cb3fa4a780953405eeb6c21d06cc403c26ab900db0b50eb91f182f58457',
  },
  {
    step: 'Start the ownership transfer',
    hash: '0xd7d962aef351282ee51c44b8c7b871b5db701180d2b6bca5d949c952f1bc09e7',
  },
  {
    step: 'Accept ownership (the owner wallet)',
    hash: '0xb3078710df40c155b1f82df4d8a109a9074962c14d428aa5102c6ccfbf7a55e8',
  },
];

export type LivePayment = {
  title: string;
  /** What the page says happened, as recorded in the document. */
  summary: string;
  txs: readonly EvidenceTx[];
  /** Rows of "what moved", as recorded on chain in the document. */
  moved: readonly { label: string; value: string }[];
};

export const LIVE_TESTS: readonly LivePayment[] = [
  {
    title: 'Payment 1: a 0.10 USD invoice paid in QUSDC',
    summary:
      'Tidewire’s chain indexer marked the payment Completed after 3 confirmations, the invoice showed Paid, and the receipt page showed “Verified on QIE”.',
    txs: [
      {
        step: 'Approve exactly 0.10 QUSDC',
        hash: '0x56f88b580b0831e316deb1e29c0ef959fea47f62e0c9c978607bdb8f7f142cf3',
      },
      {
        step: 'Pay 0.10 through the router',
        hash: '0x84b8be774c00c68116977fc808a7f26866d4c92c26ea336eb4da23e045bf53e9',
      },
    ],
    moved: [
      { label: 'Merchant received', value: '0.099500 QUSDC' },
      { label: 'Fee recipient received', value: '0.000500 QUSDC (0.10 × 50 bps, rounded down)' },
      { label: 'Left in the router afterwards', value: '0' },
      { label: 'Allowance left to the router', value: '0' },
    ],
  },
  {
    title: 'Payment 2: a 0.05 USD single-use link paid with Pay with QIE',
    summary:
      'The payer was short of QUSDC, so Pay with QIE swapped exactly the missing 0.04 QUSDC on QIEDEX, then paid the link. The swap cost 0.253196 QIE; the unspent part of the quote’s maximum was refunded.',
    txs: [
      {
        step: 'Swap QIE for QUSDC on QIEDEX',
        hash: '0x7cc32d7092a0eb452722f40bf2f570cd4c5e444802f054d07d7280681fa28431',
      },
      {
        step: 'Approve exactly 0.05 QUSDC',
        hash: '0x1078df58958e01a689ae8fe3a4d1a6f78e73d09c74c0fa8722db16551d51ea5c',
      },
      {
        step: 'Pay 0.05 through the router',
        hash: '0xbb4f45e96938b49431302ab8f5df7c2cd35ad9c240f62e26f2566c83b54eec5a',
      },
    ],
    moved: [
      { label: 'Merchant received', value: '0.049750 QUSDC' },
      { label: 'Fee recipient received', value: '0.000250 QUSDC' },
      { label: 'Left in the router afterwards', value: '0' },
      { label: 'Allowance left to the router', value: '0' },
    ],
  },
];

/** What the live test did not cover, word for word in spirit from the document's "Not covered" section. */
export const NOT_COVERED = [
  'Batches and payouts on mainnet.',
  'A swap above 3% price impact on mainnet.',
  'The real QIE Wallet extension (the payer used Rabby).',
  'The network-fee estimate display (it needs the price oracle to be fresh).',
] as const;

/** Every hash on the page, for the test that checks them against the document. */
export function allEvidenceHashes(): string[] {
  return [
    ...SETUP_TXS.map((tx) => tx.hash),
    ...LIVE_TESTS.flatMap((test) => test.txs.map((tx) => tx.hash)),
  ];
}

/** A hash shortened for reading ("0xdf7a477e…79e800"); the link and the document hold the whole value. */
export function shortHash(hash: string): string {
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}
