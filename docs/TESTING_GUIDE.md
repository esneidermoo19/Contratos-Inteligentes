# Testing Guide

**English** · [Español](TESTING_GUIDE.es.md)

## 1. Prerequisites

* Node.js ≥ 22.10 (tested with 22.24 and 24.16) and npm.
* From the project folder, install dependencies once:

```bash
npm install
```

> **Windows PowerShell:** if `npm`/`npx` fail with "running scripts is disabled on this system", use
> `npm.cmd` / `npx.cmd` instead (e.g. `npx.cmd hardhat test`), or run the commands from Git Bash or CMD.

## 2. Commands

| Goal | Command |
|---|---|
| Compile | `npm run compile` (= `npx hardhat compile`) |
| Run all tests | `npm test` (= `npx hardhat test mocha`) |
| Run one contract's tests | `npx hardhat test mocha test/Miel.test.js` |
| Run tests matching a name | `npx hardhat test mocha --grep "quarantine"` |
| Coverage | `npm run coverage` → summary in the terminal, HTML in `coverage/html/index.html` |
| Gas usage per function | `npm run gas` |
| Start a local node | `npm run node` (= `npx hardhat node`, http://127.0.0.1:8545, chainId 31337) |
| Deploy to the local node | `npm run deploy:local` (second terminal) |
| End-to-end demo on the local node | `npm run demo:local` (after deploying) |
| Deploy to a throw-away in-process chain | `npm run deploy:inprocess` |
| Generate Remix files + ABIs and prove they match the tested bytecode | `npm run remix:prepare` |
| Read-only check of the Sepolia deployment | `npm run sepolia:check` |
| Frontend against Sepolia / the local node | `cd web && npm install`, then `npm run dev` / `npm run dev:local` |
| Frontend production build | `cd web && npm run build` |

Expected result of `npm test`: `220 passing`. The frontend has no automated tests.

`npm run sepolia:check` needs the compiled artifacts (`npm run compile`). It currently reports `DOES NOT MATCH` for
AgroPay and Votacion and exits with code 1, because both are pending redeployment (see
[DEPLOY_SEPOLIA_REMIX.md §9](DEPLOY_SEPOLIA_REMIX.md#9-redeploying-a-contract)).

## 3. How the tests are organized

One independent file per contract in `test/`. Every file:

1. Creates its own simulated network with `network.create()` (Hardhat 3).
2. Defines **fixtures** – functions that bring the contract to a known state (e.g. `loteEnTransito`,
   `transaccionConfirmada`, `hitoAprobado`). `loadFixture` runs each fixture once and restores a
   blockchain snapshot before every test, so tests are fast and never affect each other.
3. Groups tests with `describe` per function or concern.
4. Uses Hardhat's Chai matchers:
   * `.to.be.revertedWithCustomError(contract, "Name").withArgs(...)` – the exact rule that failed;
   * `.to.emit(contract, "Event").withArgs(...)` – events;
   * `.to.changeEtherBalances(ethers, [accounts], [deltas])` – ETH movements.

> Hardhat 3 does not allow chaining `changeEtherBalances` after `.emit`. Send the transaction once and
> assert twice:
> ```js
> const tx = agro.connect(productor).liberarPago(1);
> await expect(tx).to.emit(agro, "PagoLiberado");
> await expect(tx).to.changeEtherBalances(ethers, [agro, productor], [-PRECIO, PRECIO]);
> ```

### Test categories required by the exercise

| Category | Examples |
|---|---|
| Successful execution | full lifecycle of each contract |
| Rejection | invalid codes, wrong amounts, unknown ids |
| Boundary conditions | 2.00/8.00 vs 1.99/8.01 °C; 20.00/20.01 %; 40.00/40.01 mg/kg; −24.50/−24.49 ‰; vote at `inicio`, at `fin`, at `fin+1`; exact deposit ±1 wei; payment equal to the whole balance |
| Permissions | outsiders, other laboratories/organizers/entities, revoked roles, wrong transporter/hospital/supervisor/oracle |
| Duplicate operations | repeated code, second vote, second deposit, second payment, second certification, second reception |
| State transitions | operations before / after the allowed state, final states |
| Transfers | balance changes, custody invariant, reentrancy attackers, receivers that reject ETH |

### Time-dependent tests (Votacion, AgroPay)

`networkHelpers.time` controls the clock of the simulated chain:

```js
await time.increaseTo(inicio);              // mine a block at `inicio`
await time.setNextBlockTimestamp(fin);      // the NEXT transaction runs exactly at `fin`
```

A reverted transaction is rejected during gas estimation and mines no block, so a timestamp set with
`setNextBlockTimestamp` is still pending afterwards.

### Merkle proofs (Votacion)

```js
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
const arbol = StandardMerkleTree.of(addresses.map((a) => [a]), ["address"]);
await votacion.crearProceso("Title", ["A", "B"], arbol.root, addresses.length, inicio, fin);
await votacion.connect(voter).emitirVoto(1, 0, arbol.getProof([voter.address]));
```

### Reentrancy tests (AgroPay, GovTrust)

`contracts/mocks/AgroPayAtacante.sol` and `GovTrustAtacante.sol` act as malicious producer / buyer /
contractor. When they receive ETH they either call back into the contract once (`Reentrar…`) or revert
(`RechazarEth`). The fixtures put **extra ETH from another honest transaction** in the contract, so a
vulnerable implementation would really pay twice; the tests assert that the whole operation reverts
and that balances and states are unchanged. The mocks are test-only and are never deployed by the
scripts.

## 4. Checking that the tests are strong (mutation checks)

Coverage shows that every line ran, not that the assertions would notice a bug. To check a rule:

1. Back up the contract, change one rule (e.g. `>=` → `>` in `temperaturaPermitida`).
2. Run that contract's tests: at least one must fail.
3. Restore the backup and confirm it is identical (`cmp` / `fc /b`).

Results of the 16 mutations performed are in [TEST_RESULTS.md §5](TEST_RESULTS.md).

## 5. Manual end-to-end run on a local node

```bash
# terminal 1
npx hardhat node
# terminal 2
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/demo.js   --network localhost
```

`deploy.js` writes the addresses to `deployments/localhost.json`; `demo.js` reads them and, for each
contract, runs a valid flow and several forbidden operations, printing the events of the valid ones and
`rejected with: <Error>` for each forbidden one. It ends with
`Demo finished: every expected rejection was rejected, every valid operation succeeded.` and throws
`UNEXPECTED` if a forbidden operation is ever accepted. The demo can be run repeatedly on the same node.

To interact manually, open a console attached to the node:

```bash
npx hardhat console --network localhost
```

## 6. Rehearsing the Remix deployment locally

`npm run remix:prepare` already recompiles every `remix/*.sol` with solc-js 0.8.28 and compares it with
the tested artifacts. To rehearse the whole public flow without Sepolia:

1. `npx hardhat node`.
2. Compile `remix/*.sol` with solc-js (settings of the file header) and deploy that bytecode to
   `http://127.0.0.1:8545` with no constructor arguments (exactly what Remix does).
3. Write a config like `config/sepolia.json` with `"rpcUrls": ["http://127.0.0.1:8545"]` and the addresses,
   then run `node scripts/check-sepolia.js <that-config> --local-test`. The `--local-test` flag is
   accepted only for localhost RPC URLs and chainId 31337.

This rehearsal was run on 2026-12-09: the five Remix-compiled contracts matched the tested bytecode,
the deployer held its roles, wrong/swapped addresses were reported, and `npm run demo:local` against
them finished with its 13 expected rejections.

## 7. Adding a test

1. Reuse or create a fixture that reaches the required state.
2. Write one `it` per behaviour, with the expected error name *and* arguments.
3. For a new rule, also verify it with a mutation check (§4).
4. Run `npm test` and `npm run coverage`; coverage should stay at 100 %.

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `WARNING: hre.network.connect() is deprecated` | use `network.create()` |
| `cannot be chained after "emit"` | assert balances in a separate `expect` (see §3) |
| Later tests fail with "already deposited"/unexpected state after one failure | an un-awaited transaction from the failing test was mined later; fix the first failure |
| `deployments/localhost.json not found` | run `scripts/deploy.js --network localhost` first |
| `HHE905` or a failed compiler download | the network blocks `binaries.soliditylang.org`; allow it, or point `solidity.path` in a local, uncommitted copy of the config to a solc 0.8.28 binary |
| `ECONNREFUSED 127.0.0.1:8545` | the local node is not running |
| Addresses differ from the docs | normal after transactions on the node; a fresh node always gives the same first addresses |
