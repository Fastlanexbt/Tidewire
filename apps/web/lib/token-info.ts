/**
 * What the checkout can honestly say about the token a customer is about to pay with (BLOCKCHAIN_ARCHITECTURE §3:
 * other tokens on QIE also call themselves "QUSDC", so the token is identified by ADDRESS and the address is shown).
 *
 * "Verified" means exactly one thing: the address equals the QUSDC address recorded in docs/QIE_FEASIBILITY.md
 * (confirmed on the QIE explorer: verified source, 6 decimals). On the local chain the token is a test token and the
 * page says so instead.
 */
export const QUSDC_MAINNET_ADDRESS = '0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5';
export const QIE_MAINNET_CHAIN_ID = 1990;
const LOCAL_CHAIN_ID = 31337;

export type TokenNote =
  | { kind: 'verified'; text: string }
  | { kind: 'test'; text: string }
  | { kind: 'unverified'; text: string };

export function tokenNote(chainId: number, address: string): TokenNote {
  if (chainId === QIE_MAINNET_CHAIN_ID) {
    return address.toLowerCase() === QUSDC_MAINNET_ADDRESS.toLowerCase()
      ? { kind: 'verified', text: 'Verified QUSDC on QIE Mainnet' }
      : {
          kind: 'unverified',
          text: 'This is not the QUSDC address Tidewire expects. Do not pay.',
        };
  }
  if (chainId === LOCAL_CHAIN_ID) {
    return { kind: 'test', text: 'Test token on a local network. It is not real money.' };
  }
  return { kind: 'unverified', text: 'Unknown network. Do not pay.' };
}
