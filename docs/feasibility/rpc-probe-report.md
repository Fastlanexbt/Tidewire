# QIE RPC + explorer probe

- Run at: 2026-11-24T15:04:32.958Z
- Script: `tools/qie-probe/scripts/rpc-probe.ts` (read-only, no key)

## qieMainnet (chain 1990)

### Endpoint health

| Endpoint | Methods OK | Median latency | Burst 20× ok/fail | Burst total | Rate limited? | Max getLogs range (filtered / unfiltered) |
|---|---|---|---|---|---|---|
| rpc1mainnet | 12/12 | 300 ms | 20/0 | 968 ms | no | 10,000 / 10,000 |
| rpc2mainnet | 12/12 | 307 ms | 20/0 | 1062 ms | no | 10,000 / 10,000 |
| rpc3mainnet | 12/12 | 292 ms | 20/0 | 990 ms | no | 10,000 / 10,000 |
| rpc4mainnet | 12/12 | 321 ms | 20/0 | 1154 ms | no | 10,000 / 10,000 |
| rpc5mainnet | 12/12 | 222 ms | 20/0 | 897 ms | no | 10,000 / 10,000 |

### Method results (latency, ✅ ok / ❌ error)

| Method | rpc1mainnet | rpc2mainnet | rpc3mainnet | rpc4mainnet | rpc5mainnet |
|---|---|---|---|---|---|
| eth_chainId | ✅ 1057 ms | ✅ 924 ms | ✅ 1112 ms | ✅ 959 ms | ✅ 757 ms |
| eth_blockNumber | ✅ 974 ms | ✅ 922 ms | ✅ 854 ms | ✅ 914 ms | ✅ 729 ms |
| eth_getBlockByNumber(latest) | ✅ 289 ms | ✅ 307 ms | ✅ 292 ms | ✅ 306 ms | ✅ 210 ms |
| eth_gasPrice | ✅ 288 ms | ✅ 287 ms | ✅ 291 ms | ✅ 301 ms | ✅ 290 ms |
| eth_feeHistory | ✅ 332 ms | ✅ 411 ms | ✅ 378 ms | ✅ 406 ms | ✅ 284 ms |
| eth_maxPriorityFeePerGas | ✅ 288 ms | ✅ 326 ms | ✅ 282 ms | ✅ 306 ms | ✅ 209 ms |
| eth_getCode(QUSDC) | ✅ 281 ms | ✅ 288 ms | ✅ 287 ms | ✅ 321 ms | ✅ 204 ms |
| eth_call(QUSDC.symbol()) | ✅ 300 ms | ✅ 282 ms | ✅ 288 ms | ✅ 297 ms | ✅ 207 ms |
| eth_call(QUSDC.decimals()) | ✅ 282 ms | ✅ 290 ms | ✅ 287 ms | ✅ 294 ms | ✅ 204 ms |
| eth_estimateGas(transfer) | ✅ 294 ms | ✅ 293 ms | ✅ 281 ms | ✅ 303 ms | ✅ 222 ms |
| eth_getLogs(QUSDC Transfer, 1k blocks) | ✅ 400 ms | ✅ 490 ms | ✅ 350 ms | ✅ 406 ms | ✅ 253 ms |
| eth_getTransactionReceipt | ✅ 308 ms | ✅ 292 ms | ✅ 307 ms | ✅ 336 ms | ✅ 216 ms |

### Details

| Endpoint | Method | OK | Latency | Detail / error |
|---|---|---|---|---|
| rpc1mainnet | eth_chainId | ok | 1057 ms | 1990 |
| rpc1mainnet | eth_blockNumber | ok | 974 ms | 12140828 |
| rpc1mainnet | eth_getBlockByNumber(latest) | ok | 289 ms | #12140828, gasLimit 4294967295, baseFee 1000000000, 0 txs, ts 1795532584 |
| rpc1mainnet | eth_gasPrice | ok | 288 ms | 1125000000 wei |
| rpc1mainnet | eth_feeHistory | ok | 332 ms | baseFee(next) 1000000000, reward rows 5, gasUsedRatio[0] 0 |
| rpc1mainnet | eth_maxPriorityFeePerGas | ok | 288 ms | 125000000 wei |
| rpc1mainnet | eth_getCode(QUSDC) | ok | 281 ms | 6096 bytes |
| rpc1mainnet | eth_call(QUSDC.symbol()) | ok | 300 ms | QUSDC |
| rpc1mainnet | eth_call(QUSDC.decimals()) | ok | 282 ms | 6 |
| rpc1mainnet | eth_estimateGas(transfer) | ok | 294 ms | 24000 gas |
| rpc1mainnet | eth_getLogs(QUSDC Transfer, 1k blocks) | ok | 400 ms | 1 logs |
| rpc1mainnet | eth_getTransactionReceipt | ok | 308 ms | 0xde6b53d5… status 0x1, block 12139856, gasUsed 94955, 2 logs |
| rpc2mainnet | eth_chainId | ok | 924 ms | 1990 |
| rpc2mainnet | eth_blockNumber | ok | 922 ms | 12140832 |
| rpc2mainnet | eth_getBlockByNumber(latest) | ok | 307 ms | #12140832, gasLimit 4294967295, baseFee 1000000000, 1 txs, ts 1795532599 |
| rpc2mainnet | eth_gasPrice | ok | 287 ms | 1125000000 wei |
| rpc2mainnet | eth_feeHistory | ok | 411 ms | baseFee(next) 1000000000, reward rows 5, gasUsedRatio[0] 0 |
| rpc2mainnet | eth_maxPriorityFeePerGas | ok | 326 ms | 125000000 wei |
| rpc2mainnet | eth_getCode(QUSDC) | ok | 288 ms | 6096 bytes |
| rpc2mainnet | eth_call(QUSDC.symbol()) | ok | 282 ms | QUSDC |
| rpc2mainnet | eth_call(QUSDC.decimals()) | ok | 290 ms | 6 |
| rpc2mainnet | eth_estimateGas(transfer) | ok | 293 ms | 24000 gas |
| rpc2mainnet | eth_getLogs(QUSDC Transfer, 1k blocks) | ok | 490 ms | 1 logs |
| rpc2mainnet | eth_getTransactionReceipt | ok | 292 ms | 0xde6b53d5… status 0x1, block 12139856, gasUsed 94955, 2 logs |
| rpc3mainnet | eth_chainId | ok | 1112 ms | 1990 |
| rpc3mainnet | eth_blockNumber | ok | 854 ms | 12140837 |
| rpc3mainnet | eth_getBlockByNumber(latest) | ok | 292 ms | #12140837, gasLimit 4294967295, baseFee 1000000000, 0 txs, ts 1795532617 |
| rpc3mainnet | eth_gasPrice | ok | 291 ms | 1125000000 wei |
| rpc3mainnet | eth_feeHistory | ok | 378 ms | baseFee(next) 1000000000, reward rows 5, gasUsedRatio[0] 0 |
| rpc3mainnet | eth_maxPriorityFeePerGas | ok | 282 ms | 125000000 wei |
| rpc3mainnet | eth_getCode(QUSDC) | ok | 287 ms | 6096 bytes |
| rpc3mainnet | eth_call(QUSDC.symbol()) | ok | 288 ms | QUSDC |
| rpc3mainnet | eth_call(QUSDC.decimals()) | ok | 287 ms | 6 |
| rpc3mainnet | eth_estimateGas(transfer) | ok | 281 ms | 24000 gas |
| rpc3mainnet | eth_getLogs(QUSDC Transfer, 1k blocks) | ok | 350 ms | 1 logs |
| rpc3mainnet | eth_getTransactionReceipt | ok | 307 ms | 0xde6b53d5… status 0x1, block 12139856, gasUsed 94955, 2 logs |
| rpc4mainnet | eth_chainId | ok | 959 ms | 1990 |
| rpc4mainnet | eth_blockNumber | ok | 914 ms | 12140841 |
| rpc4mainnet | eth_getBlockByNumber(latest) | ok | 306 ms | #12140842, gasLimit 4294967295, baseFee 1000000000, 0 txs, ts 1795532635 |
| rpc4mainnet | eth_gasPrice | ok | 301 ms | 1125000000 wei |
| rpc4mainnet | eth_feeHistory | ok | 406 ms | baseFee(next) 1000000000, reward rows 5, gasUsedRatio[0] 0 |
| rpc4mainnet | eth_maxPriorityFeePerGas | ok | 306 ms | 125000000 wei |
| rpc4mainnet | eth_getCode(QUSDC) | ok | 321 ms | 6096 bytes |
| rpc4mainnet | eth_call(QUSDC.symbol()) | ok | 297 ms | QUSDC |
| rpc4mainnet | eth_call(QUSDC.decimals()) | ok | 294 ms | 6 |
| rpc4mainnet | eth_estimateGas(transfer) | ok | 303 ms | 24000 gas |
| rpc4mainnet | eth_getLogs(QUSDC Transfer, 1k blocks) | ok | 406 ms | 1 logs |
| rpc4mainnet | eth_getTransactionReceipt | ok | 336 ms | 0xde6b53d5… status 0x1, block 12139856, gasUsed 94955, 2 logs |
| rpc5mainnet | eth_chainId | ok | 757 ms | 1990 |
| rpc5mainnet | eth_blockNumber | ok | 729 ms | 12140846 |
| rpc5mainnet | eth_getBlockByNumber(latest) | ok | 210 ms | #12140846, gasLimit 4294967295, baseFee 1000000000, 0 txs, ts 1795532649 |
| rpc5mainnet | eth_gasPrice | ok | 290 ms | 1125000000 wei |
| rpc5mainnet | eth_feeHistory | ok | 284 ms | baseFee(next) 1000000000, reward rows 5, gasUsedRatio[0] 0 |
| rpc5mainnet | eth_maxPriorityFeePerGas | ok | 209 ms | 125000000 wei |
| rpc5mainnet | eth_getCode(QUSDC) | ok | 204 ms | 6096 bytes |
| rpc5mainnet | eth_call(QUSDC.symbol()) | ok | 207 ms | QUSDC |
| rpc5mainnet | eth_call(QUSDC.decimals()) | ok | 204 ms | 6 |
| rpc5mainnet | eth_estimateGas(transfer) | ok | 222 ms | 24000 gas |
| rpc5mainnet | eth_getLogs(QUSDC Transfer, 1k blocks) | ok | 253 ms | 1 logs |
| rpc5mainnet | eth_getTransactionReceipt | ok | 216 ms | 0xde6b53d5… status 0x1, block 12139856, gasUsed 94955, 2 logs |

### Burst: 20 parallel eth_blockNumber

| Endpoint | OK | Failed | Total | Slowest call | Rate limited | Errors |
|---|---|---|---|---|---|---|
| rpc1mainnet | 20 | 0 | 968 ms | 962 ms | no | - |
| rpc2mainnet | 20 | 0 | 1062 ms | 1058 ms | no | - |
| rpc3mainnet | 20 | 0 | 990 ms | 981 ms | no | - |
| rpc4mainnet | 20 | 0 | 1154 ms | 1151 ms | no | - |
| rpc5mainnet | 20 | 0 | 897 ms | 879 ms | no | - |

### eth_getLogs range test

| Endpoint | Filter | Range (blocks) | OK | Latency | Detail / error |
|---|---|---|---|---|---|
| rpc1mainnet | QUSDC address + Transfer topic | 1,000 | ok | 379 ms | 1 logs |
| rpc1mainnet | QUSDC address + Transfer topic | 5,000 | ok | 652 ms | 2 logs |
| rpc1mainnet | QUSDC address + Transfer topic | 10,000 | ok | 884 ms | 8 logs |
| rpc1mainnet | QUSDC address + Transfer topic | 50,000 | **error** | 281 ms | maximum [from, to] blocks distance: 10000 |
| rpc1mainnet | no filter | 1,000 | ok | 1237 ms | 156 logs |
| rpc1mainnet | no filter | 5,000 | ok | 2804 ms | 649 logs |
| rpc1mainnet | no filter | 10,000 | ok | 3356 ms | 1196 logs |
| rpc1mainnet | no filter | 50,000 | **error** | 283 ms | maximum [from, to] blocks distance: 10000 |
| rpc2mainnet | QUSDC address + Transfer topic | 1,000 | ok | 349 ms | 1 logs |
| rpc2mainnet | QUSDC address + Transfer topic | 5,000 | ok | 752 ms | 2 logs |
| rpc2mainnet | QUSDC address + Transfer topic | 10,000 | ok | 1194 ms | 8 logs |
| rpc2mainnet | QUSDC address + Transfer topic | 50,000 | **error** | 278 ms | maximum [from, to] blocks distance: 10000 |
| rpc2mainnet | no filter | 1,000 | ok | 1191 ms | 160 logs |
| rpc2mainnet | no filter | 5,000 | ok | 2672 ms | 653 logs |
| rpc2mainnet | no filter | 10,000 | ok | 4059 ms | 1200 logs |
| rpc2mainnet | no filter | 50,000 | **error** | 1368 ms | maximum [from, to] blocks distance: 10000 |
| rpc3mainnet | QUSDC address + Transfer topic | 1,000 | ok | 336 ms | 1 logs |
| rpc3mainnet | QUSDC address + Transfer topic | 5,000 | ok | 612 ms | 2 logs |
| rpc3mainnet | QUSDC address + Transfer topic | 10,000 | ok | 1065 ms | 8 logs |
| rpc3mainnet | QUSDC address + Transfer topic | 50,000 | **error** | 277 ms | maximum [from, to] blocks distance: 10000 |
| rpc3mainnet | no filter | 1,000 | ok | 1219 ms | 159 logs |
| rpc3mainnet | no filter | 5,000 | ok | 2303 ms | 650 logs |
| rpc3mainnet | no filter | 10,000 | ok | 3735 ms | 1200 logs |
| rpc3mainnet | no filter | 50,000 | **error** | 277 ms | maximum [from, to] blocks distance: 10000 |
| rpc4mainnet | QUSDC address + Transfer topic | 1,000 | ok | 386 ms | 1 logs |
| rpc4mainnet | QUSDC address + Transfer topic | 5,000 | ok | 813 ms | 2 logs |
| rpc4mainnet | QUSDC address + Transfer topic | 10,000 | ok | 1127 ms | 8 logs |
| rpc4mainnet | QUSDC address + Transfer topic | 50,000 | **error** | 315 ms | maximum [from, to] blocks distance: 10000 |
| rpc4mainnet | no filter | 1,000 | ok | 1325 ms | 153 logs |
| rpc4mainnet | no filter | 5,000 | ok | 3847 ms | 648 logs |
| rpc4mainnet | no filter | 10,000 | ok | 3807 ms | 1200 logs |
| rpc4mainnet | no filter | 50,000 | **error** | 291 ms | maximum [from, to] blocks distance: 10000 |
| rpc5mainnet | QUSDC address + Transfer topic | 1,000 | ok | 260 ms | 1 logs |
| rpc5mainnet | QUSDC address + Transfer topic | 5,000 | ok | 727 ms | 2 logs |
| rpc5mainnet | QUSDC address + Transfer topic | 10,000 | ok | 1847 ms | 8 logs |
| rpc5mainnet | QUSDC address + Transfer topic | 50,000 | **error** | 208 ms | maximum [from, to] blocks distance: 10000 |
| rpc5mainnet | no filter | 1,000 | ok | 1425 ms | 153 logs |
| rpc5mainnet | no filter | 5,000 | ok | 2664 ms | 648 logs |
| rpc5mainnet | no filter | 10,000 | ok | 3470 ms | 1200 logs |
| rpc5mainnet | no filter | 50,000 | **error** | 230 ms | maximum [from, to] blocks distance: 10000 |

### Explorer (https://mainnet.qie.digital)

| Endpoint | OK | HTTP | Latency | Detail |
|---|---|---|---|---|
| `GET /api/v2/stats` | ok | 200 | 1017 ms | avg block time 3606 ms, total blocks 12004229, total txs 554718, tx today 2369, gas prices {"slow":1.78,"average":1.78,"fast":1.78} |
| `GET /api/v2/tokens/0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` | ok | 200 | 851 ms | name QUSDC, symbol QUSDC, decimals 6, holders 107, supply 8929088928, type ERC-20 |
| `GET /api?module=contract&action=getabi&address=0x3F43DA82eC9A4f5285F10FaF1F26EcA7319E5DA5` | ok | 200 | 289 ms | status 1, message "OK", ABI returned (33 entries) |
