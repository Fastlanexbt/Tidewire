import { formatUnits, getAddress, isAddress } from 'viem';
import type { Address } from 'viem';
import type { HardhatRuntimeEnvironment } from 'hardhat/types';
import { getPublicClient, currentChainId } from './lib/clients';
import { CANONICAL_QUSDC, QIE_MAINNET_CHAIN_ID, explorerAddressUrl } from './lib/qie';

const erc20ReadAbi = [
  {
    type: 'function',
    name: 'symbol',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'string' }],
  },
  {
    type: 'function',
    name: 'decimals',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'totalSupply',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ type: 'uint256' }],
  },
] as const;

export interface TokenReport {
  chainId: number;
  address: Address;
  hasCode: boolean;
  symbol?: string;
  decimals?: number;
  totalSupply?: bigint;
  isCanonicalQusdc: boolean;
  problems: string[];
}

/** Read-only token inspection. Never sends a transaction. */
export async function inspectToken(
  hre: HardhatRuntimeEnvironment,
  rawAddress: string,
): Promise<TokenReport> {
  if (!isAddress(rawAddress)) throw new Error('The token address is not a valid 0x address.');
  const address = getAddress(rawAddress);
  const chainId = currentChainId(hre);
  const pc = await getPublicClient(hre);
  const report: TokenReport = {
    chainId,
    address,
    hasCode: false,
    isCanonicalQusdc: address === CANONICAL_QUSDC,
    problems: [],
  };

  const code = await pc.getCode({ address });
  report.hasCode = !!code && code !== '0x';
  if (!report.hasCode) {
    report.problems.push('no contract code at this address');
    return report;
  }

  try {
    [report.symbol, report.decimals, report.totalSupply] = await Promise.all([
      pc.readContract({ address, abi: erc20ReadAbi, functionName: 'symbol' }),
      pc.readContract({ address, abi: erc20ReadAbi, functionName: 'decimals' }),
      pc.readContract({ address, abi: erc20ReadAbi, functionName: 'totalSupply' }),
    ]);
  } catch {
    report.problems.push(
      'symbol(), decimals() or totalSupply() could not be read: not a standard ERC-20',
    );
    return report;
  }

  if (report.decimals !== 6)
    report.problems.push(`decimals is ${report.decimals}, Tidewire requires 6`);
  if (chainId === QIE_MAINNET_CHAIN_ID) {
    if (!report.isCanonicalQusdc) {
      report.problems.push(
        `address is not the canonical QUSDC (${CANONICAL_QUSDC}): possible impersonator`,
      );
    }
    if (report.symbol !== 'QUSDC')
      report.problems.push(`symbol is "${report.symbol}", expected "QUSDC"`);
  }
  return report;
}

export function formatReport(r: TokenReport): string {
  const link = explorerAddressUrl(r.chainId, r.address);
  const lines = [
    `Token report (chain ${r.chainId})`,
    `  address:      ${r.address}${r.isCanonicalQusdc ? '  (canonical QUSDC)' : ''}`,
    `  code present: ${r.hasCode}`,
  ];
  if (r.symbol !== undefined) lines.push(`  symbol:       ${r.symbol}`);
  if (r.decimals !== undefined) lines.push(`  decimals:     ${r.decimals}`);
  if (r.totalSupply !== undefined && r.decimals !== undefined) {
    lines.push(
      `  totalSupply:  ${r.totalSupply} units (${formatUnits(r.totalSupply, r.decimals)})`,
    );
  }
  if (link) lines.push(`  explorer:     ${link}`);
  lines.push(
    r.problems.length === 0
      ? '  RESULT: OK'
      : `  RESULT: PROBLEMS\n${r.problems.map((p) => `   - ${p}`).join('\n')}`,
  );
  return lines.join('\n');
}

/** Prints the report; resolves true when there are no problems. */
export async function verifyToken(
  hre: HardhatRuntimeEnvironment,
  address: string,
): Promise<boolean> {
  const report = await inspectToken(hre, address);
  console.log(formatReport(report));
  return report.problems.length === 0;
}
