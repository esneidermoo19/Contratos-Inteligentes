// End-to-end demonstration on a LOCAL node, using the addresses written by scripts/deploy.js.
//
//   npx hardhat node                                         (terminal 1)
//   npx hardhat run scripts/deploy.js --network localhost    (terminal 2)
//   npx hardhat run scripts/demo.js   --network localhost    (terminal 2)
//
// For each contract it runs a valid flow and at least one operation that the business rules must
// reject, printing the emitted events and the custom error of every rejected operation.
// It moves the local chain's clock (evm_increaseTime), so it only runs on chainId 31337.
import { network } from "hardhat";
import { readFile } from "node:fs/promises";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

const conexion = await network.create();
const { ethers } = conexion;

const { chainId } = await ethers.provider.getNetwork();
if (chainId !== 31337n) throw new Error(`Demo only runs on the local chain (31337), got ${chainId}.`);

let despliegue;
try {
  despliegue = JSON.parse(await readFile(`deployments/${conexion.networkName}.json`, "utf8"));
} catch {
  throw new Error(`deployments/${conexion.networkName}.json not found: run scripts/deploy.js on this network first.`);
}
const at = (nombre) => ethers.getContractAt(nombre, despliegue.contracts[nombre]);
const [admin, a1, a2, a3, a4, a5] = await ethers.getSigners();
const ETH = ethers.parseEther;

// ---------------------------------------------------------------- helpers
const fmt = (v) => (typeof v === "bigint" ? v.toString() : Array.isArray(v) ? `[${v.map(fmt).join(", ")}]` : String(v));

/** Sends a transaction and prints the events it emitted. */
async function ok(contrato, etiqueta, promesa) {
  const recibo = await (await promesa).wait();
  const eventos = recibo.logs
    .map((log) => {
      try {
        return contrato.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .map((e) => `${e.name}(${e.args.map(fmt).join(", ")})`);
  console.log(`  ✔ ${etiqueta}${eventos.length ? "\n      events: " + eventos.join("\n              ") : ""}`);
  return recibo;
}

/** Expects the transaction to be rejected and prints the custom error. */
async function rechazo(contrato, etiqueta, promesa) {
  try {
    await (await promesa).wait();
  } catch (e) {
    let nombre = e.revert?.name;
    if (!nombre && e.data) nombre = contrato.interface.parseError(e.data)?.name;
    console.log(`  ✘ ${etiqueta}\n      rejected with: ${nombre ?? e.shortMessage ?? e.message}`);
    return;
  }
  throw new Error(`UNEXPECTED: "${etiqueta}" was NOT rejected`);
}

const titulo = (t) => console.log(`\n=== ${t} ${"=".repeat(Math.max(0, 60 - t.length))}`);

// ============================================================ CadenaDeFrio
{
  titulo("CadenaDeFrio");
  const c = await at("CadenaDeFrio");
  const total = await c.totalLotes();
  const [l1, l2] = [total + 1n, total + 2n];
  const sufijo = Date.now();
  console.log(`  actors: laboratory=${admin.address.slice(0, 8)} transporter=${a1.address.slice(0, 8)} hospital=${a2.address.slice(0, 8)}`);
  await ok(c, `register batch ${l1}`, c.registrarLote(`VAC-${sufijo}-A`, a2.address));
  await ok(c, `register batch ${l2}`, c.registrarLote(`VAC-${sufijo}-B`, a2.address));
  for (const id of [l1, l2]) {
    await ok(c, `authorize transporter for batch ${id}`, c.autorizarTransportista(id, a1.address));
    await ok(c, `start transport of batch ${id}`, c.connect(a1).iniciarTransporte(id));
  }
  await ok(c, `batch ${l1}: reading 4.50 °C`, c.connect(a1).registrarTemperatura(l1, 450, ethers.id("log-1")));
  await ok(c, `batch ${l1}: reading 8.00 °C (limit)`, c.connect(a1).registrarTemperatura(l1, 800, ethers.id("log-2")));
  await ok(c, `batch ${l2}: reading 9.10 °C -> quarantine`, c.connect(a1).registrarTemperatura(l2, 910, ethers.id("log-3")));
  await rechazo(c, `hospital receives quarantined batch ${l2}`, c.connect(a2).registrarRecepcion(l2));
  await rechazo(c, `non-transporter records a reading`, c.connect(a3).registrarTemperatura(l1, 500, ethers.ZeroHash));
  await ok(c, `hospital receives batch ${l1}`, c.connect(a2).registrarRecepcion(l1));
  console.log(`  states: batch ${l1}=${await c.consultarEstado(l1)} (4=Recibido), batch ${l2}=${await c.consultarEstado(l2)} (3=Cuarentena)`);
  console.log(`  history of batch ${l1}: ${(await c.obtenerHistorialLecturas(l1)).map((r) => Number(r.temperatura) / 100 + " °C").join(", ")}`);
}

// ==================================================================== Miel
{
  titulo("Miel");
  const m = await at("Miel");
  const total = await m.totalLotes();
  const [l1, l2] = [total + 1n, total + 2n];
  const sufijo = Date.now();
  if (!(await m.hasRole(await m.LABORATORIO_ROLE(), a1.address))) {
    await ok(m, "cooperative authorizes laboratory", m.autorizarLaboratorio(a1.address));
  }
  await ok(m, `register batch ${l1}`, m.registrarLote(`MIEL-${sufijo}-A`));
  await ok(m, `register batch ${l2}`, m.registrarLote(`MIEL-${sufijo}-B`));
  await ok(m, `batch ${l1}: 18.00 %, 25.00 mg/kg, -26.00 ‰`, m.connect(a1).enviarResultados(l1, 1800, 2500, -2600, ethers.id("inf-1")));
  await ok(m, `batch ${l1}: issue assessment`, m.connect(a1).emitirDictamen(l1));
  await ok(m, `batch ${l1}: certify`, m.connect(a1).certificarLote(l1));
  await ok(m, `batch ${l2}: 18.00 %, 41.00 mg/kg (HMF too high), -26.00 ‰`, m.connect(a1).enviarResultados(l2, 1800, 4100, -2600, ethers.id("inf-2")));
  await ok(m, `batch ${l2}: issue assessment`, m.connect(a1).emitirDictamen(l2));
  await rechazo(m, `certify rejected batch ${l2}`, m.connect(a1).certificarLote(l2));
  await rechazo(m, `buyer submits results`, m.connect(a3).enviarResultados(l2, 1, 1, -3000, ethers.ZeroHash));
  const cert = await m.connect(a3).obtenerCertificado(l1);
  console.log(`  buyer view: batch ${l1} certified=${await m.estaCertificado(l1)} (cert #${cert.numero}), batch ${l2} certified=${await m.estaCertificado(l2)}`);
}

// ================================================================ Votacion
{
  titulo("Votacion");
  const v = await at("Votacion");
  const arbol = StandardMerkleTree.of([[a1.address], [a2.address], [a3.address]], ["address"]);
  const prueba = (s) => arbol.getProof([s.address]);
  const ahora = (await ethers.provider.getBlock("latest")).timestamp;
  const id = (await v.totalProcesos()) + 1n;
  console.log(`  eligible voters (off-chain list, only the Merkle root goes on-chain): a1, a2, a3`);
  await ok(v, `create process ${id}`, v.crearProceso("Demo vote", ["Option A", "Option B"], arbol.root, 3, ahora, ahora + 600));
  await ok(v, `open process ${id}`, v.abrirVotacion(id));
  await ok(v, "a1 votes B", v.connect(a1).emitirVoto(id, 1, prueba(a1)));
  await ok(v, "a2 votes B", v.connect(a2).emitirVoto(id, 1, prueba(a2)));
  await ok(v, "a3 votes A", v.connect(a3).emitirVoto(id, 0, prueba(a3)));
  await rechazo(v, "a1 votes again", v.connect(a1).emitirVoto(id, 0, prueba(a1)));
  await rechazo(v, "a5 (not in the group) votes with a1's proof", v.connect(a5).emitirVoto(id, 0, prueba(a1)));
  await rechazo(v, "organizer closes before the period ends", v.cerrarVotacion(id));
  await ethers.provider.send("evm_increaseTime", [601]);
  await ethers.provider.send("evm_mine", []);
  await ok(v, `close process ${id} (after the period)`, v.cerrarVotacion(id));
  const [opciones, votos, total, ganadora, empate] = await v.connect(a4).obtenerResultados(id);
  console.log(`  observer view: ${opciones.map((o, i) => `${o}=${votos[i]}`).join(", ")}; total=${total}; winner="${opciones[ganadora]}"; tie=${empate}`);
}

// ================================================================= AgroPay
{
  titulo("AgroPay");
  const p = await at("AgroPay");
  const sufijo = Date.now();
  if (!(await p.hasRole(await p.EVALUADOR_ROLE(), a1.address))) {
    await ok(p, "auditor authorizes oracle a1", p.autorizarEvaluador(a1.address));
  }
  const lote1 = (await p.totalLotes()) + 1n;
  const tx1 = (await p.totalTransacciones()) + 1n;
  await ok(p, `producer a2 registers batch ${lote1}`, p.connect(a2).registrarLote(`CAFE-${sufijo}-A`));
  await ok(p, `buyer a3 creates transaction ${tx1} (1 ETH)`, p.connect(a3).crearTransaccion(lote1, ETH("1")));
  await ok(p, "buyer deposits 1 ETH", p.connect(a3).depositarFondos(tx1, { value: ETH("1") }));
  await rechazo(p, "producer releases before any assessment", p.connect(a2).liberarPago(tx1));
  await ok(p, "oracle submits 12.50 °C, pH 6.35", p.connect(a1).enviarResultados(tx1, 1250, 635, ethers.id("agro-1")));
  await ok(p, "oracle approves", p.connect(a1).emitirDictamen(tx1, true, ethers.id("ok")));
  await ok(p, "buyer approves the transaction", p.connect(a3).aprobarTransaccion(tx1));
  await ok(p, "producer releases payment", p.connect(a2).liberarPago(tx1));
  await rechazo(p, "producer releases the same payment again", p.connect(a2).liberarPago(tx1));

  const lote2 = lote1 + 1n;
  const tx2 = tx1 + 1n;
  await ok(p, `producer registers batch ${lote2}`, p.connect(a2).registrarLote(`CAFE-${sufijo}-B`));
  await ok(p, `buyer a3 creates transaction ${tx2} (0.5 ETH)`, p.connect(a3).crearTransaccion(lote2, ETH("0.5")));
  await ok(p, "buyer deposits 0.5 ETH", p.connect(a3).depositarFondos(tx2, { value: ETH("0.5") }));
  await ok(p, "oracle submits data", p.connect(a1).enviarResultados(tx2, 2900, 410, ethers.id("agro-2")));
  await ok(p, "oracle REJECTS", p.connect(a1).emitirDictamen(tx2, false, ethers.id("fuera-de-especificacion")));
  await rechazo(p, "producer tries to release a rejected transaction", p.connect(a2).liberarPago(tx2));
  await ok(p, "buyer is refunded", p.connect(a3).reembolsarComprador(tx2));
  const h = await p.obtenerHistorialPagos(tx1);
  console.log(`  auditor view tx ${tx1}: ${h.map((x) => ["Deposit", "Payment", "Refund"][Number(x.tipo)] + " " + ethers.formatEther(x.monto)).join(" -> ")}; in custody=${ethers.formatEther(await p.totalEnCustodia())} ETH`);
}

// ================================================================ GovTrust
{
  titulo("GovTrust");
  const g = await at("GovTrust");
  const id = (await g.totalContratos()) + 1n;
  await ok(g, `entity creates contract ${id} (contractor a1, supervisor a2)`, g.crearContrato(a1.address, a2.address, ethers.id("contrato-demo")));
  await ok(g, "entity deposits 2 ETH guarantee", g.registrarGarantia(id, { value: ETH("2") }));
  await ok(g, "milestone 1: Design, 1 ETH", g.registrarHito(id, "Design", ETH("1")));
  await ok(g, "milestone 2: Construction, 1.5 ETH", g.registrarHito(id, "Construction", ETH("1.5")));
  await ok(g, "contractor reports milestone 1", g.connect(a1).reportarAvance(id, 1, ethers.id("acta-1")));
  await rechazo(g, "contractor releases payment without approval", g.connect(a1).liberarPago(id, 1));
  await ok(g, "supervisor approves milestone 1", g.connect(a2).aprobarHito(id, 1, ethers.id("obs-1")));
  await ok(g, "contractor releases milestone 1", g.connect(a1).liberarPago(id, 1));
  await rechazo(g, "contractor releases milestone 1 again", g.connect(a1).liberarPago(id, 1));
  await ok(g, "contractor reports milestone 2", g.connect(a1).reportarAvance(id, 2, ethers.id("acta-2")));
  await ok(g, "supervisor rejects milestone 2", g.connect(a2).rechazarHito(id, 2, ethers.id("faltan-planos")));
  await ok(g, "contractor reports milestone 2 again", g.connect(a1).reportarAvance(id, 2, ethers.id("acta-2b")));
  await ok(g, "supervisor approves milestone 2", g.connect(a2).aprobarHito(id, 2, ethers.id("obs-2")));
  await rechazo(g, "contractor releases 1.5 ETH with 1 ETH balance", g.connect(a1).liberarPago(id, 2));
  console.log(`  balance=${ethers.formatEther(await g.consultarSaldo(id))} ETH, pending milestones=${ethers.formatEther(await g.montoPendiente(id))} ETH`);
  const hist = await g.obtenerHistorialAprobaciones(id);
  console.log(`  approval history: ${hist.map((r) => `milestone ${r.hitoId} ${r.aprobado ? "approved" : "rejected"}`).join(", ")}`);
}

console.log("\nDemo finished: every expected rejection was rejected, every valid operation succeeded.");
