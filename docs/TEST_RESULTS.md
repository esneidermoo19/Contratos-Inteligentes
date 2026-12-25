# Test Results Report (Phase 4 – Validation)

**English** · [Español](TEST_RESULTS.es.md)

All results below were produced by commands actually executed on 2026-12-09 in this workspace; the test counts, coverage and gas were re-run on 2026-12-16 after the AgroPay/Votacion fixes. On 2026-12-25 compilation, tests, coverage, local deployment, demo, Remix check, Sepolia check and audit were run again, with the results below. The mutation checks (section 5) are from 2026-12-09, before those fixes.
The raw, unedited outputs are kept in [`reports/`](../reports):

| File | Content |
|---|---|
| `reports/compile-output.txt` | Clean compilation (`npx hardhat clean` + `npx hardhat compile`) |
| `reports/test-output.txt` | Full Mocha run, every test name and result |
| `reports/coverage-summary.txt` | `npx hardhat test mocha --coverage` summary |
| `reports/gas-stats.txt` | `npx hardhat test mocha --gas-stats` per-function gas and bytecode size |
| `reports/npm-audit.txt` | `npm audit` with and without dev dependencies |

The HTML coverage report is generated in `coverage/html/index.html` (git-ignored, regenerate with the command above).

## 1. Environment

| Item | Version |
|---|---|
| OS | Windows 11 Pro (2026-12-09); Linux (2026-12-16 and 2026-12-25) |
| Node.js / npm | 24.16.0 / 12.2.2 on Windows; 22.24.0 / 10.9.9 on Linux (2026-12-25) |
| Hardhat | 3.25.0 (simulated chain EDR, chainId 31337) |
| Solidity | 0.8.28, optimizer 200 runs, EVM target `cancun` |
| OpenZeppelin Contracts | 5.6.1 |
| Test stack | Mocha 12.0.3, Chai 5.3.3, ethers 6.17.0, hardhat-toolbox-mocha-ethers 4.0.0 |

## 2. Compilation

`Compiled 7 Solidity files with solc 0.8.28 (evm target: cancun)` – **0 errors, 0 warnings**
(5 contracts + 2 test-only attacker mocks).

## 3. Automated tests

**220 passing, 0 failing, 0 pending** (`npx hardhat test mocha`, ~1 s).

| Contract | Tests | Success | Rejection | Boundary | Permission | Duplicate | State transition | Transfers / reentrancy |
|---|---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| CadenaDeFrio | 53 | ✓ | ✓ | ✓ 1.99 / 2.00 / 8.00 / 8.01 °C, 9 °C, 1 °C, −1.5 °C | ✓ | ✓ | ✓ | n/a (no funds) |
| Miel | 43 | ✓ | ✓ | ✓ 20.00/20.01 %, 40.00/40.01 mg/kg, −24.50/−24.49 ‰ | ✓ | ✓ | ✓ | n/a (no funds) |
| Votacion | 36 | ✓ | ✓ | ✓ vote at `inicio`, at `fin`, at `fin+1`; close at `fin` / after | ✓ | ✓ | ✓ | n/a (no funds) |
| AgroPay | 51 | ✓ | ✓ | ✓ exact price ±1 wei, pH 14.00/14.01 | ✓ | ✓ | ✓ | ✓ balances, reentrancy, rejecting receiver |
| GovTrust | 37 | ✓ | ✓ | ✓ payment = exact balance, balance − 1 ETH | ✓ | ✓ | ✓ | ✓ balances, reentrancy, rejecting receiver |
| **Total** | **220** | | | | | | | |

### Required scenarios from the exercise

| Contract | Required scenario | Test result |
|---|---|---|
| CadenaDeFrio | 2 °C accepted | ✓ stays `EnTransito` |
| | 8 °C accepted | ✓ stays `EnTransito` |
| | 9 °C | ✓ reading stored, batch → `Cuarentena`, `CuarentenaActivada` emitted |
| | 1 °C | ✓ batch → `Cuarentena` |
| | Deliver a quarantined batch | ✓ reverts `LoteEnCuarentena` |
| Miel | All parameters within limits | ✓ `Aprobado` → `Certificado` |
| | Moisture > 20 % | ✓ `Rechazado` |
| | HMF > 40 mg/kg | ✓ `Rechazado` |
| | δ13C > −24.5 ‰ | ✓ `Rechazado` |
| | Certify a rejected batch | ✓ reverts `LoteRechazado` |
| Votacion | Authorized voter | ✓ vote counted |
| | Unauthorized voter | ✓ reverts `VotanteNoAutorizado` (also with a stolen proof) |
| | Second vote, same identity | ✓ reverts `VotoDuplicado` |
| | Closed process | ✓ reverts `EstadoInvalido(…, Cerrado)` |
| | Results consultation | ✓ counts, winner, tie flag; unavailable until the process is closed or its period ends |
| AgroPay | Approved assessment | ✓ producer receives exactly the price |
| | Rejected assessment | ✓ release reverts `TransaccionRechazada`; buyer refunded |
| | Payment without assessment | ✓ reverts `EstadoInvalido` |
| | Duplicate payment | ✓ reverts `EstadoInvalido(…, Pagada)` |
| | Insufficient balance | ✓ reverts `FondosInsuficientes` |
| GovTrust | Contract creation | ✓ |
| | Guarantee deposit | ✓ (and top-up) |
| | Approved milestone | ✓ paid to contractor |
| | Rejected milestone | ✓ cannot be paid; can be re-reported |
| | Payment without supervisor authorization | ✓ reverts `HitoNoAprobado` |
| | Same milestone paid twice | ✓ reverts `HitoYaPagado` |
| | Insufficient balance | ✓ reverts `SaldoInsuficiente` |

## 4. Code coverage

`npx hardhat test mocha --coverage`

| File | Line % | Statement % |
|---|---:|---:|
| AgroPay.sol | 100.00 | 100.00 |
| CadenaDeFrio.sol | 100.00 | 100.00 |
| GovTrust.sol | 100.00 | 100.00 |
| Miel.sol | 100.00 | 100.00 |
| Votacion.sol | 100.00 | 100.00 |
| **Total** | **100.00** | **100.00** |

Coverage only proves every line ran; it does not prove the assertions are strong. That is what
the mutation checks below are for.

## 5. Mutation checks (test-strength verification)

A rule was deliberately broken in the source, the tests were re-run, and the original file was
restored and verified byte-identical (`cmp`) afterwards. A mutant is "caught" when at least one test fails.

| Contract | Mutation | Result |
|---|---|---|
| CadenaDeFrio | Lower limit made exclusive (`>` instead of `>=`) | Caught (2 tests failed) |
| CadenaDeFrio | Quarantined batch can be received | Caught (3) |
| Miel | δ13C limit made exclusive | Caught (3) |
| Miel | Rejected batch can be certified | Caught (1) |
| Votacion | Duplicate-vote check removed | Caught (2) |
| Votacion | Merkle membership proof skipped | Caught (3) |
| Votacion | Early close allowed | Caught (1) |
| AgroPay | M1 vulnerable release: no `nonReentrant`, transfer before state change | Caught (3) |
| AgroPay | M2 only `nonReentrant` removed (CEI kept) | **Survived – expected**: CEI alone already blocks the double payment; the guard is defence in depth |
| AgroPay | M3 release allowed without assessment / confirmation | Caught (3) |
| AgroPay | M4 deposit check removed | Caught (2) |
| AgroPay | M5 re-deposit guard after Pagada/Reembolsada removed | Caught (1) – test added in Phase 4 |
| GovTrust | M1 vulnerable release (no guard, interaction first) | Caught (2) |
| GovTrust | M2 only `nonReentrant` removed | Caught (1) – nested payment of another milestone is blocked only by the guard |
| GovTrust | M3 supervisor approval not required | Caught (1) |
| GovTrust | M4 balance check removed | Caught (2) |

**15 of 16 mutants caught**; the survivor is explained above.

## 6. Deployment and end-to-end demo on a local node

```
npx hardhat node                                          # terminal 1
npx hardhat run scripts/deploy.js --network localhost     # terminal 2
npx hardhat run scripts/demo.js   --network localhost     # terminal 2
```

Deployment result (fresh node, deployer = account #0):

| Contract | Address (fresh node) | Deployment gas | Bytecode size (limit 24 576 B) |
|---|---|---:|---:|
| CadenaDeFrio | `0x5FbDB2315678afecb367f032d93F642f64180aa3` | 1 556 888 | 6 711 B |
| Miel | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | 1 931 571 | 8 322 B |
| Votacion | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` | 1 804 156 | 7 852 B |
| AgroPay | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` | 2 467 825 | 10 695 B |
| GovTrust | `0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9` | 1 888 661 | 8 139 B |

The demo executed, over JSON-RPC against the running node, a valid flow per contract and
13 operations that must be rejected. Every one was rejected with the expected custom error:

| Contract | Rejected operation | Error |
|---|---|---|
| CadenaDeFrio | Hospital receives a quarantined batch | `LoteEnCuarentena` |
| CadenaDeFrio | Non-transporter records a reading | `NoEsTransportistaDelLote` |
| Miel | Certify a rejected batch (HMF 41 mg/kg) | `LoteRechazado` |
| Miel | Buyer submits results | `AccessControlUnauthorizedAccount` |
| Votacion | Second vote | `VotoDuplicado` |
| Votacion | Non-member uses another voter's proof | `VotanteNoAutorizado` |
| Votacion | Close before the period ends | `PeriodoNoFinalizado` |
| AgroPay | Release before assessment | `EstadoInvalido` |
| AgroPay | Release the same payment again | `EstadoInvalido` |
| AgroPay | Release a rejected transaction | `TransaccionRechazada` |
| GovTrust | Release without approval | `HitoNoAprobado` |
| GovTrust | Release the same milestone again | `HitoYaPagado` |
| GovTrust | Release 1.5 ETH with 1 ETH balance | `SaldoInsuficiente` |

The demo was run twice on the same
node to confirm it is repeatable; the second run also finished without unexpected results.

## 7. Static checks

| Check | Result |
|---|---|
| Compiler warnings | none |
| `tx.origin`, `selfdestruct`, `delegatecall`, inline `assembly`, `unchecked`, `.transfer`/`.send` | none in the five contracts |
| External calls with value | 2 (AgroPay `_enviar`, GovTrust `liberarPago`) – both after state updates, both `nonReentrant`, both covered by attacker tests |
| `payable` functions | 2 (`AgroPay.depositarFondos`, `GovTrust.registrarGarantia`); no `receive`/`fallback`, plain ETH transfers revert (tested) |
| `block.timestamp` in decisions | Votacion (voting period) and AgroPay (7-day confirmation period). Validators can shift timestamps by a few seconds; irrelevant for periods of minutes/days |
| Custody invariant | `totalEnCustodia == contract balance` asserted after deposits, payments and refunds (AgroPay, GovTrust) |
| Slither / formal verification / fuzzing | **Not performed** (Slither is not installed in this environment) |

## 8. Dependency audit

* `npm audit --omit=dev` (runtime dependency `@openzeppelin/contracts`): **0 vulnerabilities**.
* `npm audit` including dev tooling (re-run 2026-12-25): 22 (7 moderate, 15 high) in packages used only
  by Hardhat and the test-only Merkle library (full list in `reports/npm-audit.txt`). npm offers
  no fix for all of them without breaking changes; none of them is part of the deployed bytecode. The `tmp` advisory (reached through `solc`)
  is fixed with an npm `overrides` entry (`tmp` ^0.2.7), which keeps the pinned `solc` 0.8.28.

## 9. Issues found during development and validation

| # | Issue | Where | Resolution |
|---|---|---|---|
| 1 | `network.connect()` deprecated in Hardhat 3.25 | tests/scripts | Use `network.create()` |
| 2 | A Votacion test would have voted at a pending timestamp equal to `fin` | test | Line removed before execution |
| 3 | Hardhat 3 forbids chaining `changeEtherBalances` after `.emit()`; the un-awaited tx leaked into later tests (6 failures) | AgroPay tests | Send once, assert separately |
| 4 | First reentrancy test could not detect a vulnerable contract (not enough ETH in escrow) | AgroPay tests | Second funded transaction added; attacker re-enters once; verified with mutant M1 |
| 5 | Re-deposit guard (AgroPay line 278) had no test – coverage 99.28 % | AgroPay tests | Test added; verified with mutant M5; coverage 100 % |
| 6 | Misleading label in the demo output | scripts/demo.js | Fixed |

No defect was found in the contract logic itself during Phase 4.

## 10. What this validation does NOT prove

* It does not prove the contracts are secure: no professional audit, no Slither, no fuzzing or
  formal verification was performed.
* The tests and the demo ran on a local simulated chain. On Sepolia only a read-only check was made (section 11).
* The business limitations of each contract (sensor reliability, oracle trust, no vote secrecy,
  locked unused guarantee in GovTrust, stuck batch/transaction when a lab/oracle is revoked) are
  design limitations, not test failures; they are documented in [SECURITY.md](SECURITY.md).

## 11. Sepolia check (2026-12-25)

`npm run sepolia:check`, chainId 11155111, read-only:

| Contract | Bytecode | Deployer roles | Public counters |
|---|---|---|---|
| CadenaDeFrio | ✓ matches | ✓ | 3 batches |
| Miel | ✓ matches | ✓ | 4 batches, 2 certificates |
| Votacion | ✗ does not match | not checked | 3 processes |
| AgroPay | ✗ does not match | not checked | 3 batches, 0 transactions, 0 wei in custody |
| GovTrust | ✓ matches | ✓ | 1 contract, 0.0001 ETH in custody |

The command ends with `2 problem(s) found.` and exit code 1. This is expected: AgroPay and Votacion on Sepolia
predate the 2026-12-16 fixes and are pending redeployment
([DEPLOY_SEPOLIA_REMIX.md §9](DEPLOY_SEPOLIA_REMIX.md#9-redeploying-a-contract)). The script checks the
roles only when the bytecode matches.
