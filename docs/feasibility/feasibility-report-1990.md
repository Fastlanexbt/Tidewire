# Tidewire × QIE feasibility report

- Network: qieMainnet (chain 1990)
- Run at: 2026-11-24T15:02:58.150Z
- Verdict: **FEASIBLE WITH WARNINGS** (0 fail, 2 warn)

| ID | Check | Status | Detail |
|---|---|---|---|
| R1 | Chain ID | PASS | expected 1990, got 1990 |
| R2 | RPC https://rpc1mainnet.qie.digital/ | PASS | head 12140819, 1097 ms |
| R2 | RPC https://rpc2mainnet.qie.digital/ | PASS | head 12140819, 1381 ms |
| R2 | RPC https://rpc3mainnet.qie.digital/ | PASS | head 12140819, 1419 ms |
| R2 | RPC https://rpc4mainnet.qie.digital/ | PASS | head 12140820, 1248 ms |
| R2 | RPC https://rpc5mainnet.qie.digital/ | PASS | head 12140820, 918 ms |
| R2 | RPC redundancy | PASS | 5/5 endpoints healthy |
| R3 | Average block time | PASS | 3.62 s over last 50 blocks |
| R3 | Block gas limit | PASS | 4294967295 |
| R3 | EIP-1559 base fee | PASS | 1000000000 wei |
| R3 | Gas price | PASS | 1125000000 wei |
| R4 | Opcode PUSH0 (Shanghai) | PASS | supported (informational; Tidewire compiles for paris and does not need it) |
| R4 | Opcode TLOAD (Cancun) | WARN | NOT supported — keep evmVersion 'paris' (already the case) |
| R5 | eth_getLogs max range | PASS | 10000 blocks OK (set INDEXER_MAX_RANGE <= this) |
| R6 | QUSDC 0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5 | PASS | symbol=QUSDC decimals=6 supply=8929088928 |
| R6 | WUSDC 0xA6d5BadE588699aD37dc29110aca0852575e26cb | PASS | symbol=WUSDC decimals=6 supply=8935605028 |
| R6 | WUSDC/QUSDC backing ratio | PASS | 100.07% (WUSDC supply vs QUSDC supply) |
| R6 | QUSDC liquidity | WARN | ~$8,929 QUSDC in existence — payers must bridge USDC → WUSDC → QUSDC |
| W* | Write tests | SKIP | set FEASIBILITY_WRITE=1 to run |