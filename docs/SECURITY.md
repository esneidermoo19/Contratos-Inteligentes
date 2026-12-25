# Security

**English** · [Español](SECURITY.es.md)

> **These contracts are an academic exercise. They have not been professionally audited.** Public
> deployment is authorized **only on the Ethereum Sepolia testnet** (test ETH, no real value), done
> manually with Remix + MetaMask. **Never deploy to Ethereum Mainnet or use real funds.** Compiling and
> passing tests does not make a contract secure.

## 1. Measures implemented

| Requirement of the exercise | How it is implemented | Where it is verified |
|---|---|---|
| Role-based access control | OpenZeppelin `AccessControl`; managers must hold the role *and* own the record; per-record actors checked with `msg.sender` | Permission tests in every suite (outsiders, other labs/organizers/entities, revoked roles) |
| Parameter validation | Zero addresses, empty codes/titles, zero prices/amounts, invalid periods, out-of-scale inputs (moisture > 100 %, pH > 14), distinct roles | Rejection tests |
| Protection against duplicate operations | Unique codes, state machines with final states, `_yaVoto` map, one transaction per batch, one deposit per transaction | Duplicate tests |
| Reentrancy protection | `ReentrancyGuard` on every function that receives or sends ETH, **and** checks-effects-interactions (state updated before the transfer) | Attacker contracts in `contracts/mocks/` + mutation checks |
| Proper state management | `enum` states; each function checks the allowed source state; quarantine, rejection, certification, payment, refund and closing are final | State-transition tests |
| Balance validation | Exact deposit (AgroPay), per-contract balance and `SaldoInsuficiente` (GovTrust), custody invariant `totalEnCustodia == balance` | Transfer and invariant tests |
| Events | Every state change emits an event; role changes emit OpenZeppelin `RoleGranted` / `RoleRevoked` | Event assertions |
| No unauthorized transfers | Only two ETH exits, each to a beneficiary fixed in the record (producer, buyer, contractor); no `receive`/`fallback`; no admin withdrawal | "only the producer/contractor can release", plain ETH transfer reverts |
| No sensitive data | Only hashes of documents and a Merkle root of wallet addresses | Design (see §3) |
| Results cannot be arbitrarily modified | Miel's assessment computed by the contract; assessments, reviews and closures are final; voter group frozen once open; Votacion closes only after `fin` | Tests "is final", "cannot be re-tested", "frozen once open" |

Other properties:

* Solidity 0.8.28: arithmetic overflow/underflow reverts automatically; no `unchecked` blocks.
* No `tx.origin`, `delegatecall`, `selfdestruct`, inline assembly, `.transfer` or `.send`.
* ETH is sent with `call` and the result is checked (`TransferenciaFallida`); a receiver that rejects
  ETH makes the whole operation revert without losing state (tested).
* Contracts are not upgradeable and have no pause or owner-withdrawal function: once deployed, nobody
  can change the rules or take custody funds.

## 2. Why each OpenZeppelin dependency is used

| Component | Used in | Benefit |
|---|---|---|
| `AccessControl` | all five | Audited role management, role admins (cooperative → laboratories, auditor → oracles), standard events |
| `ReentrancyGuard` | AgroPay, GovTrust | Second, independent barrier against reentrancy in the only functions that move ETH |
| `MerkleProof` | Votacion | Audited proof verification, compatible with `@openzeppelin/merkle-tree` leaf format |

Nothing else (no ERC-20, no Ownable, no proxies) was added because the exercise did not need it.

## 3. Privacy

* **No personal data on-chain.** Identities, lab reports, sensor logs, legal contracts and evidence are
  represented only by `bytes32` references (e.g. keccak256 of the document). A reference proves that a
  document existed unchanged; it does not reveal it. Do not hash low-entropy personal data (e.g. an ID
  number alone): it could be guessed by brute force.
* **Votacion is not secret.** Every vote is a public transaction linking a wallet to an option, and
  running counts can be rebuilt from `VotoEmitido` events before closing. Wallet addresses are
  pseudonymous, not anonymous. Achieving secrecy would need a different mechanism (e.g.
  commit-reveal, or zero-knowledge proofs such as Semaphore), which is **not** implemented.

## 4. Trust assumptions and residual risks

| Contract | Assumption / risk |
|---|---|
| All | The administrator (deployer) can grant and revoke management roles. A compromised admin key can authorize malicious laboratories, organizers, oracles or entities. In a real system the admin should be a multisig. |
| CadenaDeFrio | Readings are only as reliable as the transporter account and its sensor. The contract cannot detect a falsified reading or a badly placed probe. |
| Miel | The laboratory supplies the measurements; the contract only guarantees the thresholds are applied correctly. A revoked laboratory leaves its pending batch without assessment. |
| Votacion | Eligibility is only as good as the organizer's off-chain verification (one person could receive several addresses). Block timestamps can be shifted by validators by a few seconds. No vote secrecy, no coercion resistance. Results become readable once the period ends even if the organizer never closes the process. |
| AgroPay | The oracle decides approval; a dishonest or compromised oracle can approve or reject anything. If the oracle is revoked before assessing, the buyer's deposit stays locked. The buyer and producer of a transaction can never act as its oracle (`EvaluadorConConflicto`). A buyer who never confirms cannot lock the payment: after `PLAZO_CONFIRMACION` (7 days) the approval counts as tacit acceptance. |
| GovTrust | The supervisor decides approval. Unused guarantee funds stay locked forever (no withdrawal procedure in the exercise). Contractor and supervisor cannot be replaced. |
| AgroPay, GovTrust | A beneficiary contract that rejects ETH cannot be paid until it accepts ETH (funds stay safe in escrow). |

## 5. Verification performed

See [TEST_RESULTS.md](TEST_RESULTS.md) for full details.

* 220 automated tests, 100 % line and statement coverage.
* Reentrancy attacks with malicious receiver contracts (same and different milestone, payment and refund).
* 16 mutation checks (deliberately broken rules), 15 detected; the survivor is a redundant protection.
* Static search for dangerous constructs (none found).
* The flattened Remix sources compile (solc-js 0.8.28, optimizer 200, cancun) to the same runtime
  bytecode and ABI as the tested artifacts (`npm run remix:prepare`); changing the optimizer runs, the
  EVM version or one constant is detected as different.
* `npm audit`: 0 vulnerabilities in the runtime dependency; 22 in dev-only tooling (2026-12-25),
  not part of the deployed bytecode.

**Not performed:** professional audit, Slither or other static analyzers, fuzzing / invariant testing
tools, formal verification.

**Sepolia status (checked 2026-12-25 with `npm run sepolia:check`):** CadenaDeFrio, Miel and GovTrust match the
tested bytecode and the deployer holds its roles. **AgroPay and Votacion do not match:** the live instances
predate the 2026-12-16 fixes. On them, a buyer who never confirms can lock an approved payment, the buyer or
producer can be the evaluator, and results stay hidden if the organizer never closes the process. The table in
§4 describes the source code; it applies on Sepolia once both contracts are redeployed
(see [DEPLOY_SEPOLIA_REMIX.md §9](DEPLOY_SEPOLIA_REMIX.md#9-redeploying-a-contract)).

## 6. Keys and networks

* **Hardhat is local only.** `hardhat.config.js` defines only local networks; `scripts/deploy.js` and
  `scripts/demo.js` refuse any chainId other than 31337. There is no Hardhat keystore or key configuration.
* **Public deployment is manual:** Remix IDE + MetaMask on **Sepolia** (see
  [DEPLOY_SEPOLIA_REMIX.md](DEPLOY_SEPOLIA_REMIX.md)). The private key stays inside MetaMask; it is never
  requested, typed into a terminal, stored in this repository or sent to any assistant or service.
* Use a **dedicated MetaMask account** with no real funds for the deployment. Never share a seed phrase.
* **Mainnet is never a target:** `scripts/check-sepolia.js` only reads, and aborts if the RPC chainId is
  not 11155111 (tested against a Mainnet RPC: it refuses). Before confirming any Remix transaction,
  check that Remix shows chain `11155111` and MetaMask shows *Sepolia*.
* `config/sepolia.json` contains only public data (chain id, public RPC URLs, contract addresses).
* The accounts of `npx hardhat node` use **publicly known** test private keys. Never send real funds to
  them and never reuse them on a real network.
* The project contains no private keys, seed phrases or API keys. `.env*` and `*.key` files are
  git-ignored. An Etherscan API key, if used for verification, belongs in the Remix plugin, not here.
* **Integrity of what is deployed:** `npm run remix:prepare` proves each `remix/*.sol` compiles to the
  tested runtime bytecode, and `npm run sepolia:check` reports whether the code at each Sepolia
  address is that same bytecode (see §5 for the current result).

## 7. Frontend

* The site has no backend, stores no keys and never asks for one; signing happens inside MetaMask.
* It accepts only chainId 11155111 and checks it again before every transaction.
* Hiding or showing buttons is a convenience. Permissions are enforced by the contracts.
* nginx sends `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` and
  `X-Frame-Options: SAMEORIGIN`. There is no Content-Security-Policy header.
