# Business Rules

**English** · [Español](BUSINESS_RULES.es.md)

For each contract: the rules given by the exercise, where each one is enforced, and the decisions
taken where the exercise was silent. All decisions marked **[D]** were proposed in Phase 1 and approved
before implementation. Nothing else was invented: where the exercise gives no number (AgroPay
thresholds), the contract does not contain one.

Notation: `function` → `Error` raised when the rule is violated.

> These documents describe the source code of this repository. The AgroPay and Votacion instances currently on
> Sepolia are the previous version; the differences are listed in the [README](../README.md#-live-deployment-sepolia).

---

## 1. CadenaDeFrio (Cold Chain)

### Rules from the exercise

| # | Rule | Enforcement |
|---|---|---|
| CF-1 | Permitted temperature range is 2 °C to 8 °C | `TEMPERATURA_MINIMA = 200`, `TEMPERATURA_MAXIMA = 800` (°C x 100), `temperaturaPermitida()` |
| CF-2 | A reading outside the range places the batch in quarantine | `registrarTemperatura` stores the reading, then sets `Cuarentena` and emits `CuarentenaActivada` |
| CF-3 | A quarantined batch cannot be dispatched | `iniciarTransporte` → `LoteEnCuarentena` |
| CF-4 | A quarantined batch cannot be delivered as valid | `registrarRecepcion` → `LoteEnCuarentena` |
| CF-5 | Temperature readings are recorded | every reading stored with value, time, sender and data reference; `obtenerHistorialLecturas` |
| CF-6 | States control the lifecycle | `Registrado → EnTransito → Recibido`, `Cuarentena` |
| CF-7 | Laboratory manages batches and authorizations | `registrarLote`, `autorizarTransportista`, `activarCuarentena` require `LABORATORIO_ROLE` and ownership of the batch → `NoEsLaboratorioDelLote` |
| CF-8 | Only the authorized transporter records readings | `registrarTemperatura` → `NoEsTransportistaDelLote` |
| CF-9 | The hospital registers reception | `registrarRecepcion` → `NoEsHospitalDelLote` |

### Decisions

| # | Decision |
|---|---|
| D-CF-1 **[D]** | Range is inclusive: 2.00 °C and 8.00 °C are valid; 1.99 °C and 8.01 °C are not. |
| D-CF-2 **[D]** | Quarantine is automatic (out-of-range reading) and can also be activated manually by the laboratory (`activarCuarentena`, with a reference to the off-chain reason). |
| D-CF-3 **[D]** | Quarantine is final: the exercise defines no release procedure. |
| D-CF-4 **[D]** | The transporter starts the transport; the destination hospital is set per batch at registration. |
| D-CF-5 | Readings are rejected once a batch is quarantined or received (`LoteEnCuarentena`, `EstadoInvalido`). |
| D-CF-6 | The transporter must differ from the laboratory and the hospital; the hospital must differ from the laboratory (separation of duties) → `DireccionInvalida`. |
| D-CF-7 | The transporter can be replaced only before the transport starts. |
| D-CF-8 | Batch codes are unique and non-empty → `CodigoDuplicado`, `CodigoInvalido`. |

---

## 2. Miel (Honey)

### Rules from the exercise

| # | Rule | Enforcement |
|---|---|---|
| MI-1 | Maximum moisture 20 % | `HUMEDAD_MAXIMA = 2000` (% x 100) |
| MI-2 | Maximum HMF 40 mg/kg | `HMF_MAXIMO = 4000` (mg/kg x 100) |
| MI-3 | Carbon isotope delta ≤ −24.5 ‰ | `DELTA_C13_MAXIMO = -2450` (‰ x 100) |
| MI-4 | All three parameters are verified | `evaluarParametros` returns one flag per parameter plus the overall result |
| MI-5 | Approved / rejected assessment | `emitirDictamen` computes the result from stored data → `Aprobado` or `Rechazado` |
| MI-6 | Certificate only when applicable | `certificarLote` only from `Aprobado`; a rejected batch → `LoteRechazado` |
| MI-7 | Only authorized laboratories submit results | `enviarResultados` requires `LABORATORIO_ROLE` → `AccessControlUnauthorizedAccount` |
| MI-8 | Buyers can check status | `consultarEstado`, `estaCertificado`, `obtenerCertificado`, `obtenerHistorial`, … (no role needed) |
| MI-9 | Decimals as scaled integers, units documented | x100 for all three parameters (NatSpec, this file, FUNCTIONALITY.md) |

### Decisions

| # | Decision |
|---|---|
| D-MI-1 **[D]** | The cooperative authorizes / revokes laboratories (`COOPERATIVA_ROLE` administers `LABORATORIO_ROLE`). |
| D-MI-2 **[D]** | Only the laboratory that submitted the results can issue the assessment and the certificate. |
| D-MI-3 **[D]** | Results and assessments are final; a batch cannot be re-tested. |
| D-MI-4 **[D]** | Buyers only query; no purchase function. |
| D-MI-5 | All limits are inclusive (20.00 %, 40.00 mg/kg and −24.50 ‰ pass). |
| D-MI-6 | The assessment result is computed by the contract; the laboratory cannot choose it. |
| D-MI-7 | Moisture above 100.00 % is rejected as physically impossible input (`HumedadFueraDeRangoFisico`); this is not a quality threshold. |
| D-MI-8 | The certificate stores a sequential number and a keccak256 fingerprint of the certified data. |

---

## 3. Votacion (Voting)

### Rules from the exercise

| # | Rule | Enforcement |
|---|---|---|
| VO-1 | The organizer creates and manages voting processes | `crearProceso` requires `ORGANIZADOR_ROLE`; management requires being its creator → `NoEsOrganizador` |
| VO-2 | Only members of the authorized group vote | `emitirVoto` verifies a Merkle proof of `msg.sender` → `VotanteNoAutorizado` |
| VO-3 | A valid proof of membership must exist | OpenZeppelin `MerkleProof.verifyCalldata` against the stored root |
| VO-4 | One vote per identity per process; no duplicates | `_yaVoto[proceso][votante]` → `VotoDuplicado` |
| VO-5 | A voting period is established | `inicio`/`fin` at creation; votes only when `inicio ≤ now ≤ fin` → `FueraDelPeriodo` |
| VO-6 | Results and counts available for consultation | `obtenerResultados` (per option, total, winner, tie), `totalVotos`, `haVotado` |
| VO-7 | No identity documents or sensitive data on-chain | only the Merkle root of wallet addresses is stored |
| VO-8 | No claim of vote secrecy | stated in NatSpec, README and SECURITY.md |

### Decisions

| # | Decision |
|---|---|
| D-VO-1 **[D]** | Identity = wallet address (pseudonymous). The organizer verifies people off-chain and builds a Merkle tree of their addresses (leaf `keccak256(bytes.concat(keccak256(abi.encode(addr))))`). |
| D-VO-2 **[D]** | The voter group can be replaced only before opening; it is frozen once open. |
| D-VO-3 **[D]** | The organizer can close only after `fin` → `PeriodoNoFinalizado` (prevents closing early to protect a partial result). |
| D-VO-4 **[D]** | Official results only after closing, or once the period has ended if the organizer never closes it (no vote can be cast after `fin`, so the count is final) → otherwise `ResultadosNoDisponibles`. A missing or revoked organizer cannot hide the results. Votes are public transactions, so partial counts can be rebuilt from events; this is documented. |
| D-VO-5 | 2 to 20 non-empty options (upper bound keeps loops gas-bounded). |
| D-VO-6 | Tie → `empate = true`, `opcionGanadora` = lowest index among the tied options. |
| D-VO-7 | `totalElegibles` is informational (declared by the organizer, not verified). |

---

## 4. AgroPay

### Rules from the exercise

| # | Rule | Enforcement |
|---|---|---|
| AP-1 | A purchase/sale transaction is registered | `crearTransaccion` (buyer) for a batch registered with `registrarLote` (producer) |
| AP-2 | Temperature and acidity data are received | `enviarResultados` (authorized oracle) |
| AP-3 | Payment only when the evaluator's assessment approves | `liberarPago` only from `Confirmada`, or from `Aprobada` once `PLAZO_CONFIRMACION` has passed; both reachable only after `emitirDictamen(true)` |
| AP-4 | A batch cannot be paid more than once | one transaction per batch (`LoteYaComprometido`), `Pagada` is final (`EstadoInvalido`) |
| AP-5 | A rejected transaction cannot release payment | `liberarPago` → `TransaccionRechazada` |
| AP-6 | No invented thresholds; the oracle decides | the contract stores the data and the oracle's boolean decision; no temperature/acidity limit in code |
| AP-7 | Assessment verified before releasing funds | state checks in `aprobarTransaccion` and `liberarPago` |

### Decisions

| # | Decision |
|---|---|
| D-AP-1 **[D]** | The auditor (deployer) authorizes / revokes evaluators and audits the payment history; it cannot move funds. |
| D-AP-2 **[D]** | "Approve transaction" = the buyer confirms after the oracle approves (`aprobarTransaccion`). |
| D-AP-3 **[D]** | The buyer deposits exactly the agreed price, once (`MontoIncorrecto`, `DepositoDuplicado`). Release fails without the deposit (`FondosInsuficientes`). |
| D-AP-4 **[D]** | On rejection the buyer can recover the deposit (`reembolsarComprador`); otherwise the funds would be locked forever. This is the one extra rule approved in Phase 1. |
| D-AP-5 **[D]** | Units: temperature °C x 100 (signed), acidity pH x 100. |
| D-AP-6 | pH input limited to 0–14.00 (scale validation, not a quality threshold) → `AcidezFueraDeEscala`. |
| D-AP-7 | Only the oracle that submitted the data can assess it, and only while still authorized. |
| D-AP-8 | No deposits after `Pagada`, `Rechazada` or `Reembolsada` (funds could not be recovered). |
| D-AP-9 | A producer cannot buy its own batch (`CompradorEsProductor`); price must be > 0. |
| D-AP-10 **[D]** | Tacit acceptance: if the buyer does not confirm within `PLAZO_CONFIRMACION` (7 days) after an approving assessment, the producer can withdraw the payment anyway (`PlazoConfirmacionVigente` before that, `ConfirmacionTacita` event). Otherwise a buyer could keep the deposit, and the producer's goods, locked forever. |
| D-AP-11 **[D]** | The buyer and the producer of a transaction can never be its oracle, even if they hold `EVALUADOR_ROLE` (`EvaluadorConConflicto`). |

---

## 5. GovTrust

### Rules from the exercise

| # | Rule | Enforcement |
|---|---|---|
| GT-1 | The purchasing entity creates the contract | `crearContrato` requires `ENTIDAD_ROLE` |
| GT-2 | Contractor and authorized supervisor are registered | stored in the contract at creation |
| GT-3 | A guarantee deposit is made | `registrarGarantia` (payable) |
| GT-4 | The contractor reports milestone progress | `reportarAvance` → `NoEsContratista` |
| GT-5 | The supervisor reviews the milestone | `aprobarHito` / `rechazarHito` → `NoEsSupervisor` |
| GT-6 | Payment only after supervisor approval | `liberarPago` → `HitoNoAprobado` |
| GT-7 | The same milestone cannot be paid twice | `Pagado` is final → `HitoYaPagado` |
| GT-8 | No payment beyond the available balance | `liberarPago` → `SaldoInsuficiente`; each contract has its own balance |
| GT-9 | Balance and approval history can be consulted | `consultarSaldo`, `montoPendiente`, `obtenerHistorialAprobaciones` |

### Decisions

| # | Decision |
|---|---|
| D-GT-1 **[D]** | The guarantee is deposited by the purchasing entity into escrow and milestone payments come out of it; it can be topped up. |
| D-GT-2 **[D]** | A rejected milestone can be reported again with new evidence; every review is kept in the history. |
| D-GT-3 **[D]** | No withdrawal of unused funds (not defined by the exercise): they stay locked. Documented limitation. |
| D-GT-4 **[D]** | Release is a separate step called by the contractor after approval (pull payment). |
| D-GT-5 | Entity, contractor and supervisor must be three distinct, non-zero addresses → `RolesNoDistintos`, `DireccionInvalida`. |
| D-GT-6 | Milestones can be registered even when the balance does not yet cover them; only the payment checks the balance. |
| D-GT-7 | An approval is final (cannot be changed to rejected). |
| D-GT-8 | Contractor and supervisor of a contract cannot be replaced (no procedure defined). |

---

## 6. Known open points (could be added if the course requires them)

| Contract | Open point |
|---|---|
| Miel | If a laboratory is revoked after submitting results, that batch cannot be assessed (no reassignment procedure). |
| AgroPay | If an oracle is revoked before assessing, that transaction stays in `ResultadosRecibidos` (the buyer's deposit stays locked). |
| GovTrust | Unused guarantee funds cannot be returned to the entity. |
| CadenaDeFrio | No procedure to release a batch from quarantine (by design of the exercise). |
| Votacion | No cancellation of a process. |
