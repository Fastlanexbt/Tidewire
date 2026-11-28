import { describe, expect, it } from 'vitest';
import { findDeployment } from './deployments';
import {
  assertProductionDeployment,
  productionDeploymentProblems,
  QIE_MAINNET_QUSDC,
} from './production-guard';

describe('the production deployment guard', () => {
  it('accepts QIE Mainnet with the recorded router and the real QUSDC', () => {
    expect(productionDeploymentProblems(1990)).toEqual([]);
    expect(() => assertProductionDeployment(1990)).not.toThrow();
    const deployment = findDeployment(1990);
    expect(deployment?.token.address.toLowerCase()).toBe(QIE_MAINNET_QUSDC.toLowerCase());
    expect(deployment?.token.symbol).toBe('QUSDC');
  });

  it('refuses the local chain and any unknown chain, naming the chain id only', () => {
    for (const chainId of [31337, 1, 0]) {
      const problems = productionDeploymentProblems(chainId);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(String(chainId));
      expect(() => assertProductionDeployment(chainId)).toThrow(/not fit to run in production/);
    }
  });

  it('the local deployment record is a mock token and a different router (so it could never pass)', () => {
    const local = findDeployment(31337);
    const mainnet = findDeployment(1990);
    expect(local?.token.symbol).toMatch(/^mock|^mQUSDC/i);
    expect(local?.router.toLowerCase()).not.toBe(mainnet?.router.toLowerCase());
    expect(local?.token.address.toLowerCase()).not.toBe(QIE_MAINNET_QUSDC.toLowerCase());
  });
});
