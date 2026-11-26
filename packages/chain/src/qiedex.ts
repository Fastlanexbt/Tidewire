import type { Hex } from 'viem';

/**
 * The QIEDEX router (QIE_ECOSYSTEM.md §4, from the QIEDEX docs and confirmed in its `/openapi.json` of 26 Nov 2026).
 * "Pay with QIE" only ever signs a swap that goes to THIS contract: the transaction QIEDEX's API builds is refused if it
 * points anywhere else. There is no QIEDEX on the local chain; a local development setup names its mock router with
 * `QIEDEX_ROUTER` (honoured only off mainnet).
 */
export const QIEDEX_ROUTER_ADDRESSES: Readonly<Record<number, Hex>> = {
  1990: '0x08cd2e72e156D8563B4351eb4065C262A9f553Ef',
};

export const qiedexRouter = (chainId: number): Hex | undefined => QIEDEX_ROUTER_ADDRESSES[chainId];
