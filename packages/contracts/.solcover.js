// solidity-coverage options. The reentrancy test helper is test scaffolding, not product code,
// so it is not instrumented (TidewireRouter.sol and MockUSDC.sol are).
module.exports = {
  skipFiles: ['test/ReentrantToken.sol'],
};
