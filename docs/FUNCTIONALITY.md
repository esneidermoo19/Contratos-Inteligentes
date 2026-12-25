# Functionality – each contract explained in simple language

**English** · [Español](FUNCTIONALITY.es.md)

Every contract is described with the same seven points:
**problem · actors · data received · rules · functions · what happens when a rule is violated · what stays off-chain.**

A note that applies to all of them: when a rule is violated the transaction is **reverted**. Nothing
changes on the blockchain, the sender only pays the gas used, and the client receives a named error
(for example `LoteEnCuarentena(2)`) that says exactly which rule failed.

Units used across the project: decimals are stored multiplied by 100 (e.g. 4.37 °C → `437`), money in
wei (1 ETH = 10¹⁸ wei).

> These documents describe the source code of this repository. The AgroPay and Votacion instances currently on
> Sepolia are the previous version; the differences are listed in the [README](../README.md#-live-deployment-sepolia).

---

## 1. CadenaDeFrio – Cold Chain

**Problem.** Medicines and vaccines must stay between 2 °C and 8 °C while they travel. If the cold
chain breaks, the batch must not reach patients as if nothing had happened. The contract keeps a
tamper-evident record of each reading and automatically blocks a batch that left the range.

**Actors.**
* *Laboratory* – registers batches, chooses the transporter, can quarantine a batch.
* *Transporter* – starts the trip and sends temperature readings.
* *Hospital* – confirms it received the batch.
* *Administrator* – the account that deployed the contract; can add or remove laboratories.

**Data received.**
| Data | Format | Example |
|---|---|---|
| Batch code | text, unique | `VAC-2026-001` |
| Destination hospital, transporter | addresses | `0x3C44…` |
| Temperature | °C x 100, signed integer | 4.37 °C → `437`; −1.5 °C → `-150` |
| Sensor record reference | 32-byte hash | hash of the probe's log file |
| Quarantine reason | 32-byte hash | hash of an incident report |

**Rules.**
1. A temperature from 2.00 °C to 8.00 °C (both included) is valid.
2. A reading outside that range is still saved, and the batch immediately goes into quarantine.
3. A quarantined batch can never be dispatched, receive more readings, or be received by the hospital.
4. The laboratory can also put a batch into quarantine by hand before or during the trip.
5. Only the transporter chosen for that batch can start the trip and send readings.
6. Only the hospital chosen for that batch can register its reception, and only while it is in transit.

**Functions.**
| Function | Who | What it does |
|---|---|---|
| `registrarLote(codigo, hospital)` | laboratory | Creates a batch and returns its id |
| `autorizarTransportista(loteId, transportista)` | laboratory of the batch | Sets (or changes, before departure) the transporter |
| `iniciarTransporte(loteId)` | transporter | Batch goes to *in transit* |
| `registrarTemperatura(loteId, temperatura, referencia)` | transporter | Saves a reading; quarantines if out of range |
| `activarCuarentena(loteId, motivo)` | laboratory of the batch | Manual quarantine |
| `registrarRecepcion(loteId)` | destination hospital | Batch goes to *received* |
| `consultarEstado(loteId)` | anyone | 0 NoRegistrado, 1 Registrado, 2 EnTransito, 3 Cuarentena, 4 Recibido |
| `obtenerLote`, `obtenerHistorialLecturas`, `totalLecturas`, `temperaturaPermitida` | anyone | Batch details, full reading history, number of readings, range check |

**When a rule is violated.** Hospital receives a quarantined batch → `LoteEnCuarentena`. Someone else
sends a reading → `NoEsTransportistaDelLote`. Reading before departure or after reception →
`EstadoInvalido`. Repeated code → `CodigoDuplicado`. Another laboratory touches the batch →
`NoEsLaboratorioDelLote`.

**Off-chain.** The detailed sensor logs, alarms and reports (only their hash is stored); the physical
calibration and placement of the probe; the health authority's decision on what to do with a
quarantined batch.

---

## 2. Miel – Honey

**Problem.** A buyer wants to know that a honey batch passed three laboratory tests (moisture, HMF
and carbon isotope ratio, which detects added cane/corn sugar). The contract applies the thresholds
itself, so the laboratory cannot simply declare a batch "approved".

**Actors.**
* *Cooperative* – registers batches and decides which laboratories are authorized.
* *Laboratory* – submits the test results, issues the assessment and the certificate.
* *Buyer* – checks status, results and certificate (no permission needed).
* *Administrator* – deployer; can add cooperatives.

**Data received (all x100).**
| Parameter | Unit stored | Limit | Example |
|---|---|---|---|
| Moisture | % x 100 | ≤ 2000 (20.00 %) | 18.75 % → `1875` |
| HMF (hydroxymethylfurfural) | mg/kg x 100 | ≤ 4000 (40.00 mg/kg) | 32.4 mg/kg → `3240` |
| δ13C (carbon isotope delta) | ‰ x 100, signed | ≤ −2450 (−24.50 ‰) | −25.10 ‰ → `-2510` |
| Lab report reference | 32-byte hash | — | hash of the PDF report |

**Rules.**
1. The batch is approved only if all three parameters are within their limits (limits included).
2. Results can be submitted once per batch; the assessment is final, there is no re-test.
3. The assessment is calculated by the contract from the stored results.
4. Only an approved batch can be certified; a rejected batch never can.
5. Only the laboratory that submitted the results can assess and certify that batch.

**Functions.**
| Function | Who | What it does |
|---|---|---|
| `autorizarLaboratorio(lab)` / `revocarLaboratorio(lab)` | cooperative | Manage authorized laboratories |
| `registrarLote(codigo)` | cooperative | Creates a batch |
| `enviarResultados(loteId, humedad, hmf, deltaC13, referencia)` | authorized laboratory | Stores the test results |
| `evaluarParametros(humedad, hmf, deltaC13)` | anyone (free, read-only) | Says which parameters pass and whether the batch would be approved |
| `emitirDictamen(loteId)` | laboratory of the batch | Approved or Rejected, final |
| `certificarLote(loteId)` | laboratory of the batch | Issues certificate number + fingerprint |
| `consultarEstado`, `estaCertificado`, `obtenerResultados`, `obtenerDictamen`, `obtenerCertificado`, `obtenerHistorial`, `obtenerLote` | anyone (buyer) | Status 0–5 (NoRegistrado, Registrado, ResultadosEnviados, Aprobado, Rechazado, Certificado), data and full history |

**When a rule is violated.** Certifying a rejected batch → `LoteRechazado`. Non-laboratory submits
results → `AccessControlUnauthorizedAccount`. Another laboratory assesses → `NoEsLaboratorioDelLote`.
Second submission or assessment → `EstadoInvalido`. Moisture over 100 % → `HumedadFueraDeRangoFisico`.
Asking for the certificate of an uncertified batch → `SinCertificado`.

**Off-chain.** The full laboratory report (methods, other parameters, signatures) – only its hash is
on-chain. These three thresholds do not certify general quality or food safety.

---

## 3. Votacion – Voting

**Problem.** Run a vote where only an authorized group can participate, each member votes at most once,
and nobody's personal data is published.

**Actors.**
* *Organizer* – creates the process, defines the voter group, opens and closes it.
* *Voter* – member of the group; votes with a proof of membership.
* *Observer* – anyone; reads participation and results.
* *Administrator* – deployer; can add organizers.

**How eligibility works (without personal data).**
1. Off-chain, the organizer checks each person's identity and collects their wallet address.
2. The organizer builds a Merkle tree of those addresses (tool: `@openzeppelin/merkle-tree`) and
   publishes on-chain only the 32-byte root.
3. Each voter receives the proof for their address. When voting, the contract checks that the proof
   for the *sender's own address* matches the root. A copied proof is useless for another wallet.
4. The contract remembers which addresses already voted in each process.

**Data received.** Title, 2–20 options, Merkle root, number of eligible voters (informational), start
and end times (Unix seconds); for each vote: option index and proof.

**Rules.**
1. Votes are accepted only while the process is open and between start and end (both included).
2. Only members of the group can vote, once per process. The same wallet may vote in other processes.
3. The voter group can be changed only before opening.
4. The organizer can close the process only after the end time.
5. Official results are available after closing, or as soon as the period ends if the organizer never closes it.

**Functions.**
| Function | Who | What it does |
|---|---|---|
| `crearProceso(titulo, opciones, raiz, totalElegibles, inicio, fin)` | organizer | Creates the process with its voter group and period |
| `autorizarVotantes(procesoId, raiz, totalElegibles)` | its organizer | Replaces the voter group before opening |
| `abrirVotacion(procesoId)` | its organizer | Opens it |
| `emitirVoto(procesoId, opcion, prueba)` | eligible voter | Casts the vote |
| `haVotado(procesoId, direccion)` | anyone | Checks previous participation |
| `esVotanteElegible(procesoId, direccion, prueba)` | anyone | Checks membership without voting |
| `cerrarVotacion(procesoId)` | its organizer | Closes it after the end time |
| `obtenerResultados(procesoId)` | anyone | Options, votes per option, total, winner, tie flag |
| `obtenerProceso`, `obtenerOpciones`, `consultarEstado`, `totalVotos`, `hojaVotante` | anyone | Details and helpers |

**When a rule is violated.** Not in the group → `VotanteNoAutorizado`. Second vote → `VotoDuplicado`.
Outside the period → `FueraDelPeriodo`. Closed or not yet open → `EstadoInvalido`. Closing early →
`PeriodoNoFinalizado`. Results before closing and before the period ends → `ResultadosNoDisponibles`. Wrong option →
`OpcionInexistente`.

**Off-chain.** Identity verification of each person and the list of eligible addresses (only the root is
on-chain); distribution of proofs to voters.

**Important.** Votes are **not secret**: each vote is a public transaction linking a wallet to an
option. The contract does not meet the legal, privacy and security requirements of a public election.

---

## 4. AgroPay

**Problem.** A buyer and a producer agree on a price for a batch. The buyer's money should reach the
producer only if an independent evaluator approves the batch, and should go back to the buyer if it
is rejected.

**Actors.**
* *Producer* – registers the batch and collects the payment.
* *Buyer* – creates the transaction, deposits the price, confirms after approval, gets refunds.
* *Evaluating oracle* – sends temperature and acidity data and decides approve / reject.
* *Auditor* – deployer; authorizes oracles and reviews the payment history. Cannot move money.

**Data received.**
| Data | Format | Example |
|---|---|---|
| Batch code | text, unique | `CAFE-001` |
| Price | wei | 1.5 ETH → `1500000000000000000` |
| Temperature | °C x 100, signed | 12.50 °C → `1250` |
| Acidity | pH x 100 (0–1400) | pH 6.35 → `635` |
| Report / justification | 32-byte hashes | hash of the evaluator's report |
| Decision | true / false | `true` = approved |

**Rules.**
1. One transaction per batch, ever: a batch cannot be paid twice.
2. The buyer deposits exactly the agreed price, once.
3. The contract has no temperature or acidity limits: the exercise gives none, so the authorized
   oracle decides.
4. Payment requires: oracle approval → buyer confirmation (or 7 days without it: tacit acceptance) → full deposit. Then only the producer can
   withdraw it, once.
5. A rejected transaction never releases payment; the buyer can withdraw the deposit.

**Functions.**
| Function | Who | What it does |
|---|---|---|
| `autorizarEvaluador` / `revocarEvaluador` | auditor | Manage oracles |
| `registrarLote(codigo)` | producer | Registers a batch |
| `crearTransaccion(loteId, precio)` | buyer | Creates the purchase |
| `depositarFondos(transaccionId)` + ETH | buyer | Puts the price in escrow |
| `enviarResultados(transaccionId, temperatura, acidez, referencia)` | oracle | Sends the batch data |
| `emitirDictamen(transaccionId, aprobado, motivo)` | the same oracle | Final approve / reject |
| `aprobarTransaccion(transaccionId)` | buyer | Confirms after approval |
| `liberarPago(transaccionId)` | producer | Withdraws the payment (after confirmation, or after `PLAZO_CONFIRMACION` without it) |
| `reembolsarComprador(transaccionId)` | buyer | Withdraws the deposit after rejection |
| `consultarEstado`, `obtenerTransaccion`, `obtenerEvaluacion`, `obtenerLote` | anyone | State 0–7 (Inexistente, Creada, ResultadosRecibidos, Aprobada, Rechazada, Confirmada, Pagada, Reembolsada) and details |
| `obtenerHistorialPagos(id)`, `obtenerMovimientos(desde, cantidad)`, `totalMovimientos`, `totalEnCustodia` | anyone (auditor) | Deposits, payments and refunds |

**When a rule is violated.** Payment of a rejected transaction → `TransaccionRechazada`. Payment without
assessment → `EstadoInvalido`; approved but not confirmed and within the 7-day period → `PlazoConfirmacionVigente`. Buyer or producer submitting the evaluation → `EvaluadorConConflicto`. No deposit → `FondosInsuficientes`. Second payment →
`EstadoInvalido`. Wrong deposit amount → `MontoIncorrecto`. Second deposit → `DepositoDuplicado`.
Batch already sold → `LoteYaComprometido`. Someone else tries to collect → `NoEsProductor`.

**Off-chain.** The physical evaluation of the batch, the laboratory methods and the thresholds the
oracle applies; the full reports (hashes only). The result is only as trustworthy as the oracle.

---

## 5. GovTrust

**Problem.** A public entity hires a contractor and pays in milestones. The money is put in escrow at
the start, and each milestone is paid only after the supervisor approves the work, never twice and
never beyond the deposited funds.

**Actors.**
* *Purchasing entity* – creates the contract, deposits the guarantee, defines milestones.
* *Contractor* – reports progress and collects approved payments.
* *Supervisor* – approves or rejects reported milestones.
* *Administrator* – deployer; can add purchasing entities.

**Data received.** Contractor and supervisor addresses, legal contract reference (hash), guarantee
deposits (ETH), milestone description and amount (wei), progress evidence (hash), supervisor
observations (hash).

**Rules.**
1. Entity, contractor and supervisor are three different accounts.
2. Each contract has its own balance; one contract's money never pays another's milestones.
3. A milestone is paid only after the supervisor approves it, and only once.
4. A payment larger than the available balance is refused (the entity can top up the guarantee).
5. A rejected milestone can be reported again with new evidence; every approval and rejection is
   recorded.

**Functions.**
| Function | Who | What it does |
|---|---|---|
| `crearContrato(contratista, supervisor, referencia)` | entity | Creates the contract |
| `registrarGarantia(contratoId)` + ETH | its entity | Deposits / tops up the guarantee |
| `registrarHito(contratoId, descripcion, monto)` | its entity | Adds a milestone |
| `reportarAvance(contratoId, hitoId, evidencia)` | contractor | Reports progress |
| `aprobarHito` / `rechazarHito(contratoId, hitoId, observacion)` | supervisor | Reviews the milestone |
| `liberarPago(contratoId, hitoId)` | contractor | Withdraws the payment of an approved milestone |
| `consultarSaldo(contratoId)` | anyone | Available balance |
| `montoPendiente(contratoId)` | anyone | Total of unpaid milestones |
| `obtenerHistorialAprobaciones(contratoId)` | anyone | All approvals and rejections |
| `obtenerContrato`, `obtenerHito` | anyone | Details; milestone state 1–5 (Pendiente, Reportado, Aprobado, Rechazado, Pagado) |

**When a rule is violated.** Payment without approval → `HitoNoAprobado`. Second payment →
`HitoYaPagado`. Not enough balance → `SaldoInsuficiente`. Someone else reviews → `NoEsSupervisor`.
Someone else reports or collects → `NoEsContratista`. Review of a milestone that was not reported →
`EstadoInvalido`.

**Off-chain.** The legal contract, technical reports and milestone evidence (hashes only), contractual
evaluation and legal procedures. Unused guarantee funds cannot be withdrawn by this contract.
