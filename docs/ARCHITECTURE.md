# Architecture

**English** · [Español](ARCHITECTURE.es.md)

## 1. Overview

Five independent Solidity contracts, each solving one business case of the exercise. They do not
call each other; each one can be deployed, tested and used on its own. A static website (`web/`, §9) reads
them from Sepolia and lets MetaMask users send transactions.

| Contract | Business case | Holds ETH? | OpenZeppelin components |
|---|---|---|---|
| `CadenaDeFrio` | Temperature monitoring of a batch in transport | No | `AccessControl` |
| `Miel` | Quality certification of honey batches | No | `AccessControl` |
| `Votacion` | One-vote-per-identity voting for an authorized group | No | `AccessControl`, `MerkleProof` |
| `AgroPay` | Escrow payment conditioned on an oracle assessment | Yes | `AccessControl`, `ReentrancyGuard` |
| `GovTrust` | Guarantee escrow and milestone payments | Yes | `AccessControl`, `ReentrancyGuard` |

## 2. Technology stack

| Layer | Tool | Version | Why |
|---|---|---|---|
| Language | Solidity | 0.8.28 (pinned) | Built-in overflow checks, custom errors; compatible with OpenZeppelin 5 |
| Framework | Hardhat | 3.25.0 | Compile, local simulated chain (EDR), local node, scripts, coverage, gas stats |
| Library | OpenZeppelin Contracts | 5.6.1 | Audited, widely used implementations of roles, reentrancy guard and Merkle proofs |
| Client | ethers.js | 6.17.0 | Contract interaction in tests and scripts |
| Tests | Mocha + Chai (+ Hardhat chai matchers) | 12 / 5 | Requested by the exercise; revert, event and balance assertions |
| Tooling | @openzeppelin/merkle-tree | 1.0.8 (tests, demo, frontend) | Builds the off-chain voter tree with exactly the leaf format the contract verifies |
| Frontend | React / Vite | 19.3 / 8.4 | Static site, no backend; served by nginx in a container |
| Runtime | Node.js / npm | ≥ 22.10 (tested on 22.24 and 24.16) | Required by Hardhat 3 |

Compiler settings: optimizer enabled (200 runs), EVM target `cancun`. Only local networks are
configured in Hardhat (`default` in-process chain and `localhost` node, chainId 31337).

Additional dev tool: `solc` 0.8.28 (solc-js, the compiler Remix uses), only to prove that the flattened
Remix files compile to the tested bytecode.

## 3. Project structure

```
contracts/
  CadenaDeFrio.sol  Miel.sol  Votacion.sol  AgroPay.sol  GovTrust.sol
  mocks/                    TEST ONLY - malicious receivers used by the reentrancy tests
    AgroPayAtacante.sol
    GovTrustAtacante.sol
test/                       one independent Mocha suite per contract
scripts/
  deploy.js                 deploys the five contracts to a local chain (refuses other chains)
  demo.js                   end-to-end scenario on a running local node
  prepare-remix.js          flatten + ABI export + bytecode/ABI equivalence check (no network)
  check-sepolia.js          read-only verification of the Sepolia deployment (Sepolia only)
remix/                      generated flattened single-file sources for Remix / Etherscan
abi/                        generated ABIs + index.json (roles, units, compiler settings)
config/sepolia.json         chain id, public RPC endpoints, explorer, deployed addresses
web/                        public frontend (see §9)
  src/comun/                chain access (cadena.js), app state (contexto.jsx), shared UI (ui.jsx)
  src/mundos/               one page per contract
  src/estilos/              styles
  Dockerfile  nginx.conf    container image: build with Node, serve with nginx
docs/                       this documentation
reports/                    raw outputs of compile, tests, coverage, gas and npm audit
hardhat.config.js  package.json  .gitignore  README.md  README.es.md
```

Adaptation compared with the structure proposed in the exercise: `contracts/mocks/`, `scripts/demo.js`,
`docs/TEST_RESULTS.md`, `reports/`, `remix/`, `abi/`, `config/` and `web/` were added. Hardhat 3 normally deploys with Ignition modules; a
plain `scripts/deploy.js` was kept because the exercise asked for it.

## 4. Development and deployment workflow

Local development and public deployment are deliberately separated:

```
LOCAL (Hardhat, no keys, chainId 31337)          PUBLIC (manual, Ethereum Sepolia 11155111)
contracts/*.sol → compile → 220 tests            remix/*.sol → Remix IDE → MetaMask → Sepolia
             └── npm run remix:prepare ──────────────┘                                  │
                 (flatten, export ABI, prove same bytecode as tested)                   │
config/sepolia.json ◄────────── deployed addresses (public) ────────────────────────────┘
      ├── npm run sepolia:check (read-only: right chain, same bytecode, deployer roles)
      └── web/ (reads the addresses and abi/ at build time) → container → https://contratos.ttr.lat
```

* Hardhat never connects to a public network and stores no private key; there is no Hardhat keystore.
* The person deploying uses Remix + MetaMask; their key never leaves MetaMask.
* Flattened files are used in Remix so OpenZeppelin is pinned to 5.6.1 (Remix would otherwise resolve
  npm imports on its own) and so Etherscan can verify them as a single file.
* Nothing targets Ethereum Mainnet: `check-sepolia.js` aborts on any chainId other than 11155111, and
  every generated file and guide states "Sepolia only".

## 5. Design decisions shared by all contracts

| Decision | How it is applied | Reason |
|---|---|---|
| **Registry pattern** | One deployment manages many batches / processes / transactions / contracts, identified by sequential ids starting at 1 | No need to deploy a contract per case; id 0 always means "does not exist" |
| **Role-based access control** | `AccessControl` roles for organizational actors (laboratory, cooperative, organizer, auditor, entity) | Standard, audited, roles can be granted / revoked and are observable through events |
| **Per-record binding** | Actors that only matter for one record (transporter, hospital, contractor, supervisor, buyer, producer, the lab/oracle that submitted the data) are stored in the record and checked with `msg.sender ==` | A transporter of batch 1 cannot act on batch 2; an oracle cannot assess data it did not submit |
| **Role still required** | Managers must hold the role *and* be the record's owner (`soloLaboratorioDelLote`, `soloOrganizadorDelProceso`, `soloEntidadDelContrato`, …) | Revoking a role immediately removes the power to manage existing records |
| **Explicit state machines** | Each record has an `enum` state; every function checks the allowed source state | Prevents duplicate or out-of-order operations (pay twice, certify before assessment, vote when closed) |
| **Final states** | Quarantine, rejection, certification, payment, refund and closing cannot be undone | Results cannot be arbitrarily modified afterwards |
| **Custom errors** | e.g. `LoteEnCuarentena(loteId)`, `SaldoInsuficiente(id, requerido, disponible)` | Cheaper than strings and self-explanatory for clients and tests |
| **Events for every state change** | e.g. `CuarentenaActivada`, `DictamenEmitido`, `VotoEmitido`, `PagoLiberado` | Off-chain systems and auditors can follow everything |
| **Scaled integers** | Decimals multiplied by 100 (°C, %, mg/kg, ‰, pH) | The EVM has no decimals; avoids rounding errors |
| **Off-chain documents as `bytes32`** | Sensor logs, lab reports, legal contracts, evidence, justifications are referenced by a hash | No personal or bulky data on-chain; anyone holding the document can verify it matches |
| **Pull payments** | The beneficiary calls `liberarPago` / `reembolsarComprador` | The contract never pushes funds to arbitrary addresses on someone else's call |
| **Checks-Effects-Interactions + `nonReentrant`** | State is updated and events emitted *before* the ETH transfer; functions moving ETH are `nonReentrant` | Two independent protections against reentrancy |
| **No `receive` / `fallback`** | Plain ETH sent to AgroPay / GovTrust reverts | Every wei in custody is attributed to a transaction / contract |
| **Custody accounting** | `totalEnCustodia` and per-record balances | Lets anyone check that recorded balances equal the real ETH balance |

## 6. Roles per contract

| Contract | Global roles (AccessControl) | Per-record actors |
|---|---|---|
| CadenaDeFrio | `DEFAULT_ADMIN_ROLE`, `LABORATORIO_ROLE` (deployer has both) | laboratory that registered the batch, transporter, destination hospital |
| Miel | `DEFAULT_ADMIN_ROLE`, `COOPERATIVA_ROLE` (deployer), `LABORATORIO_ROLE` (administered by the cooperative role) | cooperative that registered, laboratory that submitted results |
| Votacion | `DEFAULT_ADMIN_ROLE`, `ORGANIZADOR_ROLE` (deployer) | organizer that created the process; voters proven by Merkle proof |
| AgroPay | `DEFAULT_ADMIN_ROLE`, `AUDITOR_ROLE` (deployer), `EVALUADOR_ROLE` (administered by the auditor role) | producer of the batch, buyer, oracle that submitted the data |
| GovTrust | `DEFAULT_ADMIN_ROLE`, `ENTIDAD_ROLE` (deployer) | entity that created the contract, contractor, supervisor |

Observers, buyers (Miel) and voters need no role: queries are public and voting is authorized by proof.

## 7. State machines

### CadenaDeFrio – batch
```mermaid
stateDiagram-v2
  [*] --> Registrado: registrarLote
  Registrado --> EnTransito: iniciarTransporte
  Registrado --> Cuarentena: activarCuarentena
  EnTransito --> Cuarentena: reading outside 2-8 °C / activarCuarentena
  EnTransito --> Recibido: registrarRecepcion
  Cuarentena --> [*]
  Recibido --> [*]
```

### Miel – batch
```mermaid
stateDiagram-v2
  [*] --> Registrado: registrarLote
  Registrado --> ResultadosEnviados: enviarResultados
  ResultadosEnviados --> Aprobado: emitirDictamen (3 parameters OK)
  ResultadosEnviados --> Rechazado: emitirDictamen (any parameter fails)
  Aprobado --> Certificado: certificarLote
  Rechazado --> [*]
  Certificado --> [*]
```

### Votacion – process
```mermaid
stateDiagram-v2
  [*] --> Creado: crearProceso
  Creado --> Creado: autorizarVotantes (replace root)
  Creado --> Abierto: abrirVotacion (before fin)
  Abierto --> Abierto: emitirVoto (inicio <= now <= fin)
  Abierto --> Cerrado: cerrarVotacion (now > fin)
  Cerrado --> [*]
  note right of Abierto: results readable once now > fin, closed or not
```

### AgroPay – transaction
```mermaid
stateDiagram-v2
  [*] --> Creada: crearTransaccion
  Creada --> ResultadosRecibidos: enviarResultados (oracle)
  ResultadosRecibidos --> Aprobada: emitirDictamen(true)
  ResultadosRecibidos --> Rechazada: emitirDictamen(false)
  Aprobada --> Confirmada: aprobarTransaccion (buyer)
  Aprobada --> Pagada: liberarPago after PLAZO_CONFIRMACION (tacit acceptance)
  Confirmada --> Pagada: liberarPago (needs full deposit)
  Rechazada --> Reembolsada: reembolsarComprador (needs deposit)
  Pagada --> [*]
  Reembolsada --> [*]
```
The deposit (`depositarFondos`) is independent of the state and may happen at any point before
`Pagada` / `Rechazada` / `Reembolsada`.

### GovTrust – milestone
```mermaid
stateDiagram-v2
  [*] --> Pendiente: registrarHito
  Pendiente --> Reportado: reportarAvance
  Reportado --> Aprobado: aprobarHito
  Reportado --> Rechazado: rechazarHito
  Rechazado --> Reportado: reportarAvance (new evidence)
  Aprobado --> Pagado: liberarPago (balance >= amount)
  Pagado --> [*]
```

## 8. Relationship with the reference project

The classmate's project (`Trabajos_BlockChain.zip`) was only read, never extracted, copied or
modified. It was used to identify tools (Solidity ^0.8.20, Remix, ethers v6, a Hardhat node) and
ideas common to the field (custom errors, `bytes32` document hashes, scaled values).

This implementation is independent:

| Aspect | Reference | This project |
|---|---|---|
| Contracts | 3 (no Votacion, no AgroPay) | 5 |
| Workflow | Remix + Hardhat node only | Hardhat 3 compile/test/deploy from the terminal |
| Actors | One fixed address per role (`immutable`) | Registries with roles and per-record actors |
| Access control | Hand-written modifiers | OpenZeppelin `AccessControl` |
| Reentrancy | Hand-written lock | OpenZeppelin `ReentrancyGuard` + CEI, verified with attacker contracts |
| Scale | Tenths (x10) | Hundredths (x100) |
| GovTrust payment | Paid inside the approval | Separate approval and pull-payment release, per-contract balance, approval history |
| Tests | None | 220 automated tests, 100 % coverage, mutation checks |

## 9. Public frontend (`web/`)

A single-page React site with hash routes and no backend. The interface is in Spanish.

| Route | Page | Contract |
|---|---|---|
| `#/` | Portal | all five |
| `#/frio` | Criolab | CadenaDeFrio |
| `#/miel` | La Colmena | Miel |
| `#/votacion` | La Asamblea | Votacion |
| `#/agropay` | El Mercado | AgroPay |
| `#/govtrust` | La Obra | GovTrust |

* **Reading** uses a public Sepolia RPC from `config/sepolia.json`; if one does not answer, the next is tried.
  No wallet is needed.
* **Writing** uses the visitor's MetaMask. Each transaction re-checks the chainId and is simulated first
  (`staticCall`), so a rule violation is explained before MetaMask asks for a signature.
* **Modes:** `VITE_ACCIONES=1` shows the transaction forms (the container default), any other value builds a
  read-only site. `npm run dev:local` targets the local Hardhat node with its unlocked test accounts.
* **Addresses and ABIs are bundled at build time.** After editing `config/sepolia.json` or `abi/`, the site
  must be rebuilt and redeployed to show the change.
* **Container:** `web/Dockerfile`, build context = repository root, port 80, health check at `/salud`. nginx
  sends `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options` on every page and asset.
