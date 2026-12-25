# Deploying to Ethereum Sepolia with Remix IDE + MetaMask

**English** · [Español](DEPLOY_SEPOLIA_REMIX.es.md)

This guide is for the **manual** public deployment. Hardhat is used only for local compilation and
tests; it has no public network configured and never holds a private key.

> **Sepolia testnet only (chainId 11155111). Never Ethereum Mainnet (chainId 1).**
> Never share your seed phrase or private key with anyone (or any tool, chat or website).
> Use a MetaMask account created only for this project that holds no real funds.

**Current state (2026-12-25).** All five contracts are deployed and recorded in `config/sepolia.json`. AgroPay and
Votacion changed afterwards and are pending redeployment: go to [§9](#9-redeploying-a-contract). The other
sections describe a deployment from scratch.

| Contract | Address on Sepolia | Same bytecode as this repository |
|---|---|---|
| CadenaDeFrio | [`0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4`](https://sepolia.etherscan.io/address/0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4) | ✓ |
| Miel | [`0x6509A9Ce9788164763A95a89fB9374CCe216B1De`](https://sepolia.etherscan.io/address/0x6509A9Ce9788164763A95a89fB9374CCe216B1De) | ✓ |
| Votacion | [`0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2`](https://sepolia.etherscan.io/address/0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2) | ✗ previous version |
| AgroPay | [`0xE94E31Cae3e11458558bE72030A217FedfFaD7a4`](https://sepolia.etherscan.io/address/0xE94E31Cae3e11458558bE72030A217FedfFaD7a4) | ✗ previous version |
| GovTrust | [`0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad`](https://sepolia.etherscan.io/address/0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad) | ✓ |

## 0. Workflow at a glance

```
local (Hardhat)                               public (you, manually)
───────────────                               ──────────────────────
contracts/*.sol ──npm test (220 tests)──┐
                                        ├──npm run remix:prepare──► remix/*.sol  ──Remix + MetaMask──► Sepolia
artifacts (tested bytecode) ────────────┘     (flatten + ABI export      abi/*.json                       │
                                               + bytecode check)                                         │
config/sepolia.json ◄── you paste the 5 addresses ───────────────────────────────────────────────────────┘
        │
        └──npm run sepolia:check──► read-only check: right chain, code present, bytecode = tested, roles
```

## 1. Before you start

1. Run the tests and regenerate the Remix files (must end without errors):
   ```bash
   npm test
   npm run remix:prepare
   ```
   The second command prints `bytecode identical, ABI identical` for every contract. If any line says
   `DIFFERENT`, do not deploy.
2. MetaMask: create (or select) a dedicated account and switch the network to **Sepolia**
   (MetaMask → network selector → enable "Show test networks" → *Sepolia*).
3. Get Sepolia test ETH from a faucet (search "Sepolia faucet"; some require a small Mainnet balance or a
   login). **0.05 SepoliaETH is enough**: the five deployments use about 9.65 million gas in total
   (see the table in §3) and Sepolia gas prices are usually a few gwei or less.

## 2. Load the files in Remix

1. Open <https://remix.ethereum.org>.
2. In the *File explorer*, create a workspace (e.g. `contratos-sepolia`) and upload the five files from
   the `remix/` folder: `CadenaDeFrio.sol`, `Miel.sol`, `Votacion.sol`, `AgroPay.sol`, `GovTrust.sol`.
   They are self-contained (OpenZeppelin 5.6.1 is included), so Remix does not need to download imports.
   Do **not** upload `contracts/*.sol` instead: those use npm imports that Remix could resolve to a
   different OpenZeppelin version.
3. Open the *Solidity compiler* tab and set **exactly** (the header of every file repeats this):

   | Setting | Value |
   |---|---|
   | Compiler | `0.8.28+commit.7893614a` |
   | Advanced configurations → Optimization | **enabled**, runs **200** |
   | Advanced configurations → EVM version | **cancun** |

   With these settings Remix produces the same runtime bytecode as the tested artifacts. Different
   settings give different bytecode, and `npm run sepolia:check` will report it.
4. Compile each file (`Ctrl+S` or *Compile*). There must be no errors or warnings.

## 3. Deploy each contract

1. Open the *Deploy & run transactions* tab.
2. **Environment:** *Injected Provider - MetaMask*. Approve the connection in MetaMask.
3. Check that Remix shows **`Custom (11155111) network`** or **`Sepolia (11155111)`** under the
   environment. If you see `(1)` you are on Mainnet: **stop** and switch MetaMask to Sepolia.
4. **Account:** your dedicated deployment account (it will receive the admin roles).
5. For each file, select the contract with the same name in the **Contract** dropdown (not the
   OpenZeppelin ones such as `AccessControl`), and click **Deploy**. None of the constructors take
   arguments. Confirm the transaction in MetaMask and wait for it to be mined.

| Contract | Constructor args | Approx. deployment gas | Roles given to the deployer |
|---|---|---:|---|
| CadenaDeFrio | none | 1 556 888 | `DEFAULT_ADMIN_ROLE`, `LABORATORIO_ROLE` |
| Miel | none | 1 931 571 | `DEFAULT_ADMIN_ROLE`, `COOPERATIVA_ROLE` |
| Votacion | none | 1 804 156 | `DEFAULT_ADMIN_ROLE`, `ORGANIZADOR_ROLE` |
| AgroPay | none | 2 467 825 | `DEFAULT_ADMIN_ROLE`, `AUDITOR_ROLE` |
| GovTrust | none | 1 888 661 | `DEFAULT_ADMIN_ROLE`, `ENTIDAD_ROLE` |

6. After each deployment, copy from *Deployed Contracts* (or the Remix terminal) the **contract
   address** and the **transaction hash**.

## 4. Record and verify the addresses

1. Fill in `config/sepolia.json` (or send the five addresses and the deployer address so they can be
   filled in for you):
   ```json
   "deployer": "0xYourDeploymentAccount",
   "contracts": {
     "CadenaDeFrio": { "address": "0x…", "deploymentTx": "0x…" },
     …
   }
   ```
   Addresses are public information; they are safe to commit.
2. Run the read-only check (no key needed; it only reads from a public Sepolia RPC):
   ```bash
   npm run sepolia:check
   ```
   Expected on each contract's line: `bytecode matches tested artifact  deployer roles OK`.
   The script aborts if the RPC is not Sepolia, so it can never act on Mainnet.

## 5. Optional: verify the source on Etherscan

Verification lets anyone (e.g. your professor) read the source on
<https://sepolia.etherscan.io>. Either:

* **Remix plugin:** *Plugin manager* → activate **Contract Verification** → choose *Etherscan* (needs a
  free Etherscan API key, entered in the plugin, never in this repository), or
* **Etherscan website:** open the contract address → *Contract* → *Verify and Publish* →
  Compiler type **Solidity (Single file)**, version **v0.8.28+commit.7893614a**, license **MIT** →
  paste the whole `remix/<Contract>.sol` → Optimization **Yes**, runs **200**, EVM version **cancun**.

## 6. Give roles to other people (optional)

Your deployment account holds the admin roles. To let other accounts act (e.g. a classmate as
laboratory), call these functions from Remix (*Deployed Contracts* → expand the contract) with your
deployment account. Each call is a Sepolia transaction.

| Contract | To authorize | Call |
|---|---|---|
| CadenaDeFrio | a laboratory | `grantRole(LABORATORIO_ROLE, address)` |
| Miel | a laboratory | `autorizarLaboratorio(address)` |
| Miel | a cooperative | `grantRole(COOPERATIVA_ROLE, address)` |
| Votacion | an organizer | `grantRole(ORGANIZADOR_ROLE, address)` |
| AgroPay | an evaluating oracle | `autorizarEvaluador(address)` |
| GovTrust | a purchasing entity | `grantRole(ENTIDAD_ROLE, address)` |

Transporters, hospitals, buyers, producers, contractors, supervisors and voters need **no role**: they are
assigned per record (batch, transaction, contract) or proven with a Merkle proof.

Role identifiers (also in `abi/index.json`; you can read them in Remix by clicking the constant):

| Role | bytes32 value |
|---|---|
| `DEFAULT_ADMIN_ROLE` | `0x0000000000000000000000000000000000000000000000000000000000000000` |
| `LABORATORIO_ROLE` | `0x5c57bb64063879199c0533fd028c4cbdf3ad00d95de437135297e51e923000e8` |
| `COOPERATIVA_ROLE` | `0x0cd8845b4b956d27e001c46ea17d2f1776f316e775498d97bb07febb1f183c3a` |
| `ORGANIZADOR_ROLE` | `0xb5a8500bfe367dcb5097d7702e43b3d33235d251d19bd314285641aa4a4af0a2` |
| `AUDITOR_ROLE` | `0x59a1c48e5837ad7a7f3dcedcbe129bf3249ec4fbf651fd4f5e2600ead39fe2f5` |
| `EVALUADOR_ROLE` | `0x884bb259f7d9a6db955745b14379ecf16f0e920e0e48cfff5d982b05bbfad830` |
| `ENTIDAD_ROLE` | `0xb390a29e13677cb353b6480b2a0671fcef8e408f6aaf25ff1c13b0b76122b817` |

## 7. Files provided for deployment and for the frontend

| Path | Content |
|---|---|
| `remix/<Contract>.sol` | Flattened, self-contained source with the exact Remix settings in its header |
| `abi/<Contract>.json` | ABI of each contract (Remix *At Address*, frontend, Etherscan) |
| `abi/index.json` | Compiler settings, network, units, constructor arguments, role hashes, roles of the deployer |
| `config/sepolia.json` | Chain id, public RPC endpoints, explorer, and the deployed addresses |

The public frontend (<https://contratos.ttr.lat>, code in `web/`) bundles `abi/` and `config/sepolia.json`: anyone
can browse the five contracts read-only through the public RPC, and MetaMask users on Sepolia can send the
transactions their roles allow.

## 8. If something goes wrong

| Problem | What to do |
|---|---|
| MetaMask shows a very high fee or "Ethereum Mainnet" | Reject; switch to Sepolia |
| `insufficient funds` | Get more SepoliaETH from a faucet |
| Remix compiles a different contract than expected | Select the contract with the file's name in the *Contract* dropdown |
| `sepolia:check` says `DOES NOT MATCH` | Compiler settings differed (see §2.3) or the wrong address was pasted; redeploy with the right settings. For AgroPay and Votacion it is expected until §9 is done |
| `sepolia:check` says `no contract code` | Wrong address, or the transaction was not mined yet |
| A contract was deployed twice | Use the latest address in `config/sepolia.json`; the old one is simply unused |

## 9. Redeploying a contract

Contracts are not upgradeable: a change in `contracts/` reaches Sepolia only as a new contract at a new address.
Pending on 2026-12-25: **AgroPay** and **Votacion**.

1. Run `npm test` and `npm run remix:prepare` (§1).
2. Upload the new `remix/AgroPay.sol` and `remix/Votacion.sol` to Remix, replacing the old copies, and compile
   them with the settings of §2.
3. Deploy both with the same dedicated account (§3).
4. Replace their `address` and `deploymentTx` in `config/sepolia.json`.
5. Run `npm run sepolia:check`. It must end with `No problems found.`
6. Grant the roles again (§6): a new contract starts with only the deployer's roles. AgroPay needs
   `autorizarEvaluador` for each oracle.
7. Commit the new addresses, then rebuild and redeploy the site, because the addresses are bundled at build time.
   Do not use `[skip ci]` / `[skip cd]` in this commit if the site is deployed automatically.
8. Update the address tables in `README.md`, `README.es.md` and both versions of this guide.

The new contracts start empty. Existing batches and voting processes stay readable at the old addresses, but the
site will no longer show them. Before replacing AgroPay, check that `totalEnCustodia` is 0 on the old address so
no deposit is left behind (it was 0 on 2026-12-25).
