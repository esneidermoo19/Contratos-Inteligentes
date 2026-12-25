# Contratos Inteligentes – five academic smart contracts

**English** · [Español](README.es.md)

Five independent Ethereum smart contracts written in Solidity, built and tested locally with Hardhat 3,
deployed on the Ethereum Sepolia testnet and browsable at <https://contratos.ttr.lat>.

| Contract | What it does |
|---|---|
| ❅ **CadenaDeFrio** (Cold Chain) | Records the temperature of a batch in transport; a reading outside 2–8 °C puts it in quarantine, and a quarantined batch can never be dispatched or delivered. |
| ⬢ **Miel** (Honey) | Laboratories submit moisture, HMF and δ13C results; the contract approves or rejects the batch with the thresholds 20 %, 40 mg/kg and −24.5 ‰, and certifies only approved batches. |
| ✎ **Votacion** (Voting) | Only members of an authorized group (proved with a Merkle proof, no personal data on-chain) can vote, once per process, within a voting period. |
| ⇄ **AgroPay** | Escrow for a purchase: the buyer's deposit reaches the producer only after an authorized oracle approves the batch and the buyer confirms (or lets 7 days pass without confirming); rejected → refund. |
| ⌂ **GovTrust** | Escrow of a public-contract guarantee: each milestone is paid only after supervisor approval, once, and never beyond the available balance. |

> **Academic project.** Not audited. Public deployment is limited to the **Ethereum Sepolia testnet**,
> done manually with Remix + MetaMask; never Ethereum Mainnet, never real funds.
> Votacion does not provide vote secrecy. See [docs/SECURITY.md](docs/SECURITY.md).

## ◆ Status

| Check | Result (2026-12-25) |
|---|---|
| Compilation | 5 contracts + 2 test mocks, solc 0.8.28, 0 warnings |
| Tests | **220 passing, 0 failing** |
| Coverage | 100 % lines and statements |
| Local deployment + demo | all valid flows succeed, all 13 forbidden operations rejected |
| Remix files | the 5 flattened files compile to the tested bytecode and ABI |
| Sepolia deployment | 5 contracts live; 3 match this repository, **AgroPay and Votacion are pending redeployment** |

Details: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) · raw outputs in [`reports/`](reports).

## ◆ Live deployment (Sepolia)

| Contract | Address on Sepolia | Same bytecode as this repository |
|---|---|---|
| CadenaDeFrio | [`0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4`](https://sepolia.etherscan.io/address/0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4) | ✓ |
| Miel | [`0x6509A9Ce9788164763A95a89fB9374CCe216B1De`](https://sepolia.etherscan.io/address/0x6509A9Ce9788164763A95a89fB9374CCe216B1De) | ✓ |
| Votacion | [`0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2`](https://sepolia.etherscan.io/address/0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2) | ✗ previous version |
| AgroPay | [`0xE94E31Cae3e11458558bE72030A217FedfFaD7a4`](https://sepolia.etherscan.io/address/0xE94E31Cae3e11458558bE72030A217FedfFaD7a4) | ✗ previous version |
| GovTrust | [`0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad`](https://sepolia.etherscan.io/address/0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad) | ✓ |

The contracts are not upgradeable. The AgroPay and Votacion instances on Sepolia were deployed before the
2026-12-16 fixes, so until they are redeployed they behave differently from the source and from the rest of
this documentation:

* **AgroPay:** no tacit acceptance (a buyer who never confirms keeps the payment locked), and the buyer or the
  producer could also act as evaluator.
* **Votacion:** results can be read only after the organizer closes the process.

Steps to replace them: [DEPLOY_SEPOLIA_REMIX.md §9](docs/DEPLOY_SEPOLIA_REMIX.md#9-redeploying-a-contract).

## ◆ Quick start

Requirements: Node.js ≥ 22.10 and npm (checked with Node 22.24 and 24.16).

```bash
npm install          # install dependencies
npm run compile      # compile the contracts
npm test             # run the 220 tests
npm run coverage     # coverage report
```

Deploy and try everything on a local blockchain:

```bash
npm run node         # terminal 1: local node at http://127.0.0.1:8545 (chainId 31337)
npm run deploy:local # terminal 2: deploy the five contracts
npm run demo:local   # terminal 2: run a scenario per contract (valid + forbidden operations)
```

On Windows PowerShell, if scripts are blocked, use `npm.cmd` / `npx.cmd`.

## ◆ Public frontend (`web/`)

Site with one themed "room" per contract (Criolab, La Colmena, La Asamblea, El Mercado, La Obra),
published at <https://contratos.ttr.lat>. Without a wallet it reads the contracts through a public Sepolia RPC
(nothing to install). Visitors with MetaMask on Sepolia can also "Conectar MetaMask" and send the transactions
their account's roles allow; the contracts enforce the permissions and every transaction re-checks the chainId
(11155111), so nothing can be sent to Mainnet. The container build enables this with `VITE_ACCIONES=1`
(build arg in `web/Dockerfile`; pass `--build-arg VITE_ACCIONES=0` for a read-only build).
Contract addresses come from `config/sepolia.json` and ABIs from `abi/`.

```bash
cd web && npm install
npm run dev          # Sepolia, read-only (VITE_ACCIONES=1 npm run dev adds MetaMask + forms)
npm run dev:local    # local `npx hardhat node` + `npm run deploy:local`, with transaction forms for testing
npm run build        # static site in web/dist
```

Container: `web/Dockerfile` (build context = repository root) serves `web/dist` with nginx on port 80
(`/salud` health check).

## ◆ Deployment workflow

Local development and public deployment are independent:

| Stage | Tool | Command / guide |
|---|---|---|
| Develop, compile, test | Hardhat (local only, no keys) | `npm test` |
| Prepare files for Remix | Hardhat flatten + solc-js check | `npm run remix:prepare` → `remix/*.sol`, `abi/*.json` |
| Deploy to Sepolia | **You**, with Remix IDE + MetaMask | [docs/DEPLOY_SEPOLIA_REMIX.md](docs/DEPLOY_SEPOLIA_REMIX.md) |
| Record addresses | edit `config/sepolia.json` | addresses are public |
| Verify the deployment (read-only) | public Sepolia RPC | `npm run sepolia:check` |

`remix:prepare` checks that every flattened file compiles, with the Remix settings, to **exactly the
runtime bytecode and ABI that passed the tests**. `sepolia:check` refuses any chain other than Sepolia.

Test a single contract:

```bash
npx hardhat test mocha test/CadenaDeFrio.test.js
npx hardhat test mocha test/Miel.test.js
npx hardhat test mocha test/Votacion.test.js
npx hardhat test mocha test/AgroPay.test.js
npx hardhat test mocha test/GovTrust.test.js
```

## ◆ Project structure

```
contracts/             CadenaDeFrio.sol, Miel.sol, Votacion.sol, AgroPay.sol, GovTrust.sol
contracts/mocks/       attacker contracts used only by the reentrancy tests
test/                  one Mocha + Chai suite per contract
scripts/deploy.js      deployment to a local chain (refuses any other chain)
scripts/demo.js        end-to-end demonstration on the local node
scripts/prepare-remix.js  flatten + ABI export + bytecode equivalence check for Remix
scripts/check-sepolia.js  read-only verification of the Sepolia deployment
remix/                 flattened single-file sources to deploy with Remix (generated)
abi/                   ABI of each contract + index.json with roles, units and settings (generated)
web/                   public frontend: React + Vite, Dockerfile and nginx.conf
config/sepolia.json    Sepolia chain id, public RPC endpoints and deployed addresses
docs/                  documentation (below)
reports/               raw outputs of compile, tests, coverage, gas and npm audit
hardhat.config.js      Hardhat 3 configuration (local networks only)
```

## ◆ Documentation

Every document is available in English (`NAME.md`) and Spanish (`NAME.es.md`), with the same content.

| Document | Content |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Stack, structure, shared design decisions, roles, state diagrams, relation to the reference project |
| [BUSINESS_RULES.md](docs/BUSINESS_RULES.md) | Every rule of the exercise, where it is enforced, and the decisions taken where the exercise was silent |
| [FUNCTIONALITY.md](docs/FUNCTIONALITY.md) | Each contract in simple language: problem, actors, data, rules, functions, violations, off-chain data |
| [SECURITY.md](docs/SECURITY.md) | Security measures, privacy, trust assumptions, limitations, what was and was not verified |
| [TESTING_GUIDE.md](docs/TESTING_GUIDE.md) | How to run, read and extend the tests; local node walkthrough |
| [TEST_RESULTS.md](docs/TEST_RESULTS.md) | Test results report with coverage, mutation checks, deployment and demo results |
| [DEPLOY_SEPOLIA_REMIX.md](docs/DEPLOY_SEPOLIA_REMIX.md) | Step-by-step manual deployment to Sepolia with Remix + MetaMask, role setup, verification |

## ◆ Units

Decimals are stored as integers multiplied by 100:

| Value | Stored as |
|---|---|
| 4.37 °C | `437` |
| 18.75 % moisture | `1875` |
| 32.4 mg/kg HMF | `3240` |
| −25.10 ‰ δ13C | `-2510` |
| pH 6.35 | `635` |

Money is in wei (1 ETH = 10¹⁸ wei). Off-chain documents are referenced by a `bytes32` hash.

## ◆ Technology

Solidity 0.8.28 · Hardhat 3.25 · OpenZeppelin Contracts 5.6.1 (`AccessControl`, `ReentrancyGuard`,
`MerkleProof`) · ethers 6 · Mocha + Chai · @openzeppelin/merkle-tree (tests, demo and frontend).
Frontend: React 19 · Vite 8 · nginx.

## ◆ Reference project

A classmate's project (`Trabajos_BlockChain.zip`) was consulted read-only to identify tools. No code was
copied and its files were not modified; this is an independent implementation (see
[ARCHITECTURE.md §8](docs/ARCHITECTURE.md#8-relationship-with-the-reference-project)).

## ◆ License

MIT (SPDX headers in each contract).
