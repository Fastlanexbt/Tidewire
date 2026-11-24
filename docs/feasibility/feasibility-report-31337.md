# Tidewire × QIE feasibility report

- Network: hardhat (chain 31337)
- Run at: 2026-11-24T15:02:18.618Z
- Verdict: **FEASIBLE** (0 fail, 0 warn)

| ID | Check | Status | Detail |
|---|---|---|---|
| R1 | Chain ID | PASS | expected 31337, got 31337 |
| R2 | RPC endpoints | SKIP | local network |
| R3 | Average block time | SKIP | chain too short |
| R3 | Block gas limit | PASS | 30000000 |
| R3 | EIP-1559 base fee | PASS | 1000000000 wei |
| R3 | Gas price | PASS | 1875000000 wei |
| R4 | Opcode PUSH0 (Shanghai) | PASS | supported (informational; Tidewire compiles for paris and does not need it) |
| R4 | Opcode TLOAD (Cancun) | PASS | supported (informational; Tidewire compiles for paris and does not need it) |
| R5 | eth_getLogs max range | SKIP | could not test |
| R6 | QUSDC/WUSDC on mainnet | SKIP | not mainnet |
| W1 | Deploy MockUSDC + TidewireRouter | PASS | router 0xe7f1725e7734ce288f8367e1bb143e90bb3f0512 |
| W2 | pay() | PASS | gas 101116, receipt 1 ms, 3 conf 4 ms |
| W3 | payout() | PASS | gas 96677 |
| W4 | batchPayout(10) | PASS | gas 582538 (1.94% of block gas limit) |
| W4 | batchPayout(50) | PASS | gas 2632365 (8.77% of block gas limit) |
| W4 | batchPayout(200) | PASS | gas 10157893 (33.85% of block gas limit) |
| W5 | Event indexing (getLogs + decode) | PASS | fee 6252500 matches floor(amount*50/10000) |
| W5 | Router holds no funds | PASS | balance 0 |
| W6 | Replay protection | PASS | reverted AlreadySettled |