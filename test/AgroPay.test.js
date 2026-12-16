import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { loadFixture, time } = networkHelpers;

// Mirrors AgroPay.EstadoTransaccion
const Estado = {
  Inexistente: 0n,
  Creada: 1n,
  ResultadosRecibidos: 2n,
  Aprobada: 3n,
  Rechazada: 4n,
  Confirmada: 5n,
  Pagada: 6n,
  Reembolsada: 7n,
};
// Mirrors AgroPay.TipoMovimiento
const Tipo = { Deposito: 0n, Pago: 1n, Reembolso: 2n };
// Mirrors AgroPayAtacante.Modo
const Modo = { Ninguno: 0, ReentrarPago: 1, ReentrarReembolso: 2, RechazarEth: 3 };

const PRECIO = ethers.parseEther("1.5");
const INFORME = ethers.id("informe-evaluacion-001");
const MOTIVO = ethers.id("justificacion-oraculo-001");
const TEMP = 1250; // 12.50 °C
const PH = 635; // pH 6.35

describe("AgroPay", function () {
  // ------------------------------------------------------------------ fixtures
  async function desplegar() {
    const [auditor, evaluador, evaluador2, productor, comprador, extrano] = await ethers.getSigners();
    const agro = await ethers.deployContract("AgroPay");
    const AUDITOR_ROLE = await agro.AUDITOR_ROLE();
    const EVALUADOR_ROLE = await agro.EVALUADOR_ROLE();
    return { agro, auditor, evaluador, evaluador2, productor, comprador, extrano, AUDITOR_ROLE, EVALUADOR_ROLE };
  }

  /** Evaluator authorized, batch 1 registered by the producer, transaction 1 created by the buyer. */
  async function transaccionCreada() {
    const ctx = await desplegar();
    await ctx.agro.autorizarEvaluador(ctx.evaluador.address);
    await ctx.agro.connect(ctx.productor).registrarLote("CAFE-001");
    await ctx.agro.connect(ctx.comprador).crearTransaccion(1, PRECIO);
    return ctx;
  }

  async function evaluar(ctx, aprobado) {
    await ctx.agro.connect(ctx.evaluador).enviarResultados(1, TEMP, PH, INFORME);
    await ctx.agro.connect(ctx.evaluador).emitirDictamen(1, aprobado, MOTIVO);
  }

  /** Deposit made and oracle approved. */
  async function transaccionAprobada() {
    const ctx = await transaccionCreada();
    await ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO });
    await evaluar(ctx, true);
    return ctx;
  }

  /** Approved by the oracle and confirmed by the buyer. */
  async function transaccionConfirmada() {
    const ctx = await transaccionAprobada();
    await ctx.agro.connect(ctx.comprador).aprobarTransaccion(1);
    return ctx;
  }

  /** Deposit made and oracle rejected. */
  async function transaccionRechazada() {
    const ctx = await transaccionCreada();
    await ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO });
    await evaluar(ctx, false);
    return ctx;
  }

  const saldoContrato = async (agro) => ethers.provider.getBalance(await agro.getAddress());

  // ---------------------------------------------------------------- deployment
  describe("Deployment", function () {
    it("deployer is admin and auditor; auditor administers evaluators", async function () {
      const { agro, auditor, AUDITOR_ROLE, EVALUADOR_ROLE } = await loadFixture(desplegar);
      expect(await agro.hasRole(await agro.DEFAULT_ADMIN_ROLE(), auditor.address)).to.equal(true);
      expect(await agro.hasRole(AUDITOR_ROLE, auditor.address)).to.equal(true);
      expect(await agro.getRoleAdmin(EVALUADOR_ROLE)).to.equal(AUDITOR_ROLE);
    });

    it("rejects plain ETH transfers (no receive/fallback)", async function () {
      const { agro, extrano } = await loadFixture(desplegar);
      await expect(extrano.sendTransaction({ to: await agro.getAddress(), value: 1n })).to.be.revert(ethers);
      expect(await saldoContrato(agro)).to.equal(0n);
    });
  });

  // -------------------------------------------------- evaluator authorization
  describe("autorizarEvaluador / revocarEvaluador", function () {
    it("the auditor authorizes and revokes evaluators", async function () {
      const { agro, auditor, evaluador, EVALUADOR_ROLE } = await loadFixture(desplegar);
      await expect(agro.autorizarEvaluador(evaluador.address))
        .to.emit(agro, "EvaluadorAutorizado")
        .withArgs(evaluador.address, auditor.address);
      expect(await agro.hasRole(EVALUADOR_ROLE, evaluador.address)).to.equal(true);
      await expect(agro.revocarEvaluador(evaluador.address))
        .to.emit(agro, "EvaluadorRevocado")
        .withArgs(evaluador.address, auditor.address);
      expect(await agro.hasRole(EVALUADOR_ROLE, evaluador.address)).to.equal(false);
    });

    it("only the auditor can authorize; zero, duplicate and unknown addresses are rejected", async function () {
      const { agro, evaluador, extrano, AUDITOR_ROLE } = await loadFixture(desplegar);
      await expect(agro.connect(extrano).autorizarEvaluador(extrano.address))
        .to.be.revertedWithCustomError(agro, "AccessControlUnauthorizedAccount")
        .withArgs(extrano.address, AUDITOR_ROLE);
      await expect(agro.autorizarEvaluador(ethers.ZeroAddress)).to.be.revertedWithCustomError(agro, "DireccionInvalida");
      await agro.autorizarEvaluador(evaluador.address);
      await expect(agro.autorizarEvaluador(evaluador.address)).to.be.revertedWithCustomError(agro, "YaAutorizado");
      await expect(agro.revocarEvaluador(extrano.address)).to.be.revertedWithCustomError(agro, "NoAutorizado");
    });
  });

  // ------------------------------------------------------- batch & transaction
  describe("registrarLote / crearTransaccion", function () {
    it("a producer registers a batch and a buyer creates a transaction", async function () {
      const { agro, productor, comprador } = await loadFixture(desplegar);
      await expect(agro.connect(productor).registrarLote("CAFE-001"))
        .to.emit(agro, "LoteRegistrado")
        .withArgs(1n, "CAFE-001", productor.address);
      await expect(agro.connect(comprador).crearTransaccion(1, PRECIO))
        .to.emit(agro, "TransaccionCreada")
        .withArgs(1n, 1n, comprador.address, productor.address, PRECIO);

      const t = await agro.obtenerTransaccion(1);
      expect(t.comprador).to.equal(comprador.address);
      expect(t.productor).to.equal(productor.address);
      expect(t.precio).to.equal(PRECIO);
      expect(t.depositado).to.equal(0n);
      expect(t.estado).to.equal(Estado.Creada);
      expect((await agro.obtenerLote(1)).transaccionId).to.equal(1n);
    });

    it("validates batch code (empty / duplicate)", async function () {
      const { agro, productor, extrano } = await loadFixture(transaccionCreada);
      await expect(agro.connect(productor).registrarLote("")).to.be.revertedWithCustomError(agro, "CodigoInvalido");
      await expect(agro.connect(extrano).registrarLote("CAFE-001"))
        .to.be.revertedWithCustomError(agro, "CodigoDuplicado")
        .withArgs("CAFE-001");
    });

    it("rejects unknown batch, zero price and producer buying its own batch", async function () {
      const { agro, productor, comprador } = await loadFixture(desplegar);
      await expect(agro.connect(comprador).crearTransaccion(1, PRECIO))
        .to.be.revertedWithCustomError(agro, "LoteInexistente")
        .withArgs(1n);
      await agro.connect(productor).registrarLote("CAFE-001");
      await expect(agro.connect(comprador).crearTransaccion(1, 0)).to.be.revertedWithCustomError(agro, "PrecioInvalido");
      await expect(agro.connect(productor).crearTransaccion(1, PRECIO)).to.be.revertedWithCustomError(
        agro,
        "CompradorEsProductor",
      );
    });

    it("a batch can only be part of one transaction", async function () {
      const { agro, extrano } = await loadFixture(transaccionCreada);
      await expect(agro.connect(extrano).crearTransaccion(1, PRECIO))
        .to.be.revertedWithCustomError(agro, "LoteYaComprometido")
        .withArgs(1n, 1n);
    });
  });

  // ---------------------------------------------------------------- deposit
  describe("depositarFondos", function () {
    it("the buyer deposits exactly the price into escrow", async function () {
      const { agro, comprador } = await loadFixture(transaccionCreada);
      // Hardhat 3 does not allow chaining balance matchers after .emit: send once, assert twice
      const tx = agro.connect(comprador).depositarFondos(1, { value: PRECIO });
      await expect(tx).to.emit(agro, "FondosDepositados").withArgs(1n, comprador.address, PRECIO);
      await expect(tx).to.changeEtherBalances(ethers, [comprador, agro], [-PRECIO, PRECIO]);
      expect((await agro.obtenerTransaccion(1)).depositado).to.equal(PRECIO);
      expect(await agro.totalEnCustodia()).to.equal(PRECIO);
    });

    it("rejects a wrong amount (less, more, zero)", async function () {
      const { agro, comprador } = await loadFixture(transaccionCreada);
      for (const valor of [PRECIO - 1n, PRECIO + 1n, 0n]) {
        await expect(agro.connect(comprador).depositarFondos(1, { value: valor }))
          .to.be.revertedWithCustomError(agro, "MontoIncorrecto")
          .withArgs(PRECIO, valor);
      }
    });

    it("rejects a duplicate deposit", async function () {
      const { agro, comprador } = await loadFixture(transaccionCreada);
      await agro.connect(comprador).depositarFondos(1, { value: PRECIO });
      await expect(agro.connect(comprador).depositarFondos(1, { value: PRECIO }))
        .to.be.revertedWithCustomError(agro, "DepositoDuplicado")
        .withArgs(1n);
    });

    it("only the buyer can deposit", async function () {
      const { agro, productor, extrano } = await loadFixture(transaccionCreada);
      for (const cuenta of [productor, extrano]) {
        await expect(agro.connect(cuenta).depositarFondos(1, { value: PRECIO }))
          .to.be.revertedWithCustomError(agro, "NoEsComprador")
          .withArgs(1n, cuenta.address);
      }
    });

    it("cannot deposit into a rejected transaction", async function () {
      const ctx = await loadFixture(transaccionCreada);
      await evaluar(ctx, false);
      await expect(ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO }))
        .to.be.revertedWithCustomError(ctx.agro, "TransaccionRechazada")
        .withArgs(1n);
    });

    it("cannot deposit again after the transaction was paid or refunded (funds would be locked)", async function () {
      const ctx = await loadFixture(transaccionConfirmada);
      await ctx.agro.connect(ctx.productor).liberarPago(1);
      await expect(ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO }))
        .to.be.revertedWithCustomError(ctx.agro, "EstadoInvalido")
        .withArgs(1n, Estado.Pagada);

      const ctx2 = await loadFixture(transaccionRechazada);
      await ctx2.agro.connect(ctx2.comprador).reembolsarComprador(1);
      await expect(ctx2.agro.connect(ctx2.comprador).depositarFondos(1, { value: PRECIO }))
        .to.be.revertedWithCustomError(ctx2.agro, "EstadoInvalido")
        .withArgs(1n, Estado.Reembolsada);
      expect(await saldoContrato(ctx2.agro)).to.equal(0n);
    });

    it("rejects unknown transactions", async function () {
      const { agro, comprador } = await loadFixture(desplegar);
      await expect(agro.connect(comprador).depositarFondos(3, { value: PRECIO }))
        .to.be.revertedWithCustomError(agro, "TransaccionInexistente")
        .withArgs(3n);
    });
  });

  // ------------------------------------------------------ oracle evaluation
  describe("enviarResultados / emitirDictamen", function () {
    it("an authorized oracle submits temperature and acidity data", async function () {
      const { agro, evaluador } = await loadFixture(transaccionCreada);
      await expect(agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME))
        .to.emit(agro, "ResultadosEvaluacionEnviados")
        .withArgs(1n, evaluador.address, TEMP, PH, INFORME);
      const e = await agro.obtenerEvaluacion(1);
      expect(e.temperatura).to.equal(BigInt(TEMP));
      expect(e.acidez).to.equal(BigInt(PH));
      expect(e.dictamenEmitido).to.equal(false);
      expect(await agro.consultarEstado(1)).to.equal(Estado.ResultadosRecibidos);
      expect((await agro.obtenerTransaccion(1)).evaluador).to.equal(evaluador.address);
    });

    it("accepts negative temperatures and the pH scale limits (0 and 14.00); rejects pH > 14", async function () {
      const { agro, evaluador } = await loadFixture(transaccionCreada);
      await expect(agro.connect(evaluador).enviarResultados(1, -500, 1401, INFORME))
        .to.be.revertedWithCustomError(agro, "AcidezFueraDeEscala")
        .withArgs(1401n);
      await agro.connect(evaluador).enviarResultados(1, -500, 1400, INFORME);
      expect((await agro.obtenerEvaluacion(1)).temperatura).to.equal(-500n);
    });

    it("non-evaluators cannot submit data", async function () {
      const { agro, comprador, productor, auditor, EVALUADOR_ROLE } = await loadFixture(transaccionCreada);
      for (const cuenta of [comprador, productor, auditor]) {
        await expect(agro.connect(cuenta).enviarResultados(1, TEMP, PH, INFORME))
          .to.be.revertedWithCustomError(agro, "AccessControlUnauthorizedAccount")
          .withArgs(cuenta.address, EVALUADOR_ROLE);
      }
    });

    it("the buyer and the producer can never evaluate their own transaction, even with EVALUADOR_ROLE", async function () {
      const { agro, comprador, productor } = await loadFixture(transaccionCreada);
      for (const cuenta of [comprador, productor]) {
        await agro.autorizarEvaluador(cuenta.address);
        await expect(agro.connect(cuenta).enviarResultados(1, TEMP, PH, INFORME))
          .to.be.revertedWithCustomError(agro, "EvaluadorConConflicto")
          .withArgs(1n, cuenta.address);
      }
      expect(await agro.consultarEstado(1)).to.equal(Estado.Creada);
    });

    it("data can only be submitted once", async function () {
      const { agro, evaluador, evaluador2 } = await loadFixture(transaccionCreada);
      await agro.autorizarEvaluador(evaluador2.address);
      await agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME);
      await expect(agro.connect(evaluador2).enviarResultados(1, 500, 700, INFORME))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.ResultadosRecibidos);
    });

    it("approved assessment moves the transaction to Aprobada", async function () {
      const { agro, evaluador } = await loadFixture(transaccionCreada);
      await agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME);
      await expect(agro.connect(evaluador).emitirDictamen(1, true, MOTIVO))
        .to.emit(agro, "DictamenEmitido")
        .withArgs(1n, evaluador.address, true, MOTIVO);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Aprobada);
      const e = await agro.obtenerEvaluacion(1);
      expect(e.dictamenEmitido).to.equal(true);
      expect(e.aprobado).to.equal(true);
    });

    it("rejected assessment moves the transaction to Rechazada", async function () {
      const ctx = await loadFixture(transaccionCreada);
      await evaluar(ctx, false);
      expect(await ctx.agro.consultarEstado(1)).to.equal(Estado.Rechazada);
      expect((await ctx.agro.obtenerEvaluacion(1)).aprobado).to.equal(false);
    });

    it("the assessment needs data first, and is final", async function () {
      const { agro, evaluador } = await loadFixture(transaccionCreada);
      // no data yet -> no evaluator bound
      await expect(agro.connect(evaluador).emitirDictamen(1, true, MOTIVO)).to.be.revertedWithCustomError(
        agro,
        "NoEsEvaluadorDeLaTransaccion",
      );
      await agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME);
      await agro.connect(evaluador).emitirDictamen(1, false, MOTIVO);
      await expect(agro.connect(evaluador).emitirDictamen(1, true, MOTIVO))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Rechazada);
    });

    it("only the oracle that submitted the data can assess (and only while authorized)", async function () {
      const { agro, evaluador, evaluador2, comprador } = await loadFixture(transaccionCreada);
      await agro.autorizarEvaluador(evaluador2.address);
      await agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME);
      for (const cuenta of [evaluador2, comprador]) {
        await expect(agro.connect(cuenta).emitirDictamen(1, true, MOTIVO))
          .to.be.revertedWithCustomError(agro, "NoEsEvaluadorDeLaTransaccion")
          .withArgs(1n, cuenta.address);
      }
      await agro.revocarEvaluador(evaluador.address);
      await expect(agro.connect(evaluador).emitirDictamen(1, true, MOTIVO)).to.be.revertedWithCustomError(
        agro,
        "NoEsEvaluadorDeLaTransaccion",
      );
    });
  });

  // ---------------------------------------------------- buyer confirmation
  describe("aprobarTransaccion", function () {
    it("the buyer approves the transaction after an approved assessment", async function () {
      const { agro, comprador } = await loadFixture(transaccionAprobada);
      await expect(agro.connect(comprador).aprobarTransaccion(1))
        .to.emit(agro, "TransaccionAprobada")
        .withArgs(1n, comprador.address);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Confirmada);
    });

    it("cannot approve without an assessment", async function () {
      const { agro, comprador } = await loadFixture(transaccionCreada);
      await expect(agro.connect(comprador).aprobarTransaccion(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Creada);
    });

    it("cannot approve a rejected transaction", async function () {
      const { agro, comprador } = await loadFixture(transaccionRechazada);
      await expect(agro.connect(comprador).aprobarTransaccion(1))
        .to.be.revertedWithCustomError(agro, "TransaccionRechazada")
        .withArgs(1n);
    });

    it("only the buyer can approve, and only once", async function () {
      const { agro, comprador, productor, evaluador } = await loadFixture(transaccionAprobada);
      for (const cuenta of [productor, evaluador]) {
        await expect(agro.connect(cuenta).aprobarTransaccion(1))
          .to.be.revertedWithCustomError(agro, "NoEsComprador")
          .withArgs(1n, cuenta.address);
      }
      await agro.connect(comprador).aprobarTransaccion(1);
      await expect(agro.connect(comprador).aprobarTransaccion(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Confirmada);
    });
  });

  // ------------------------------------------------------------ release
  describe("liberarPago", function () {
    it("approved assessment: the producer receives exactly the price", async function () {
      const { agro, productor } = await loadFixture(transaccionConfirmada);
      const tx = agro.connect(productor).liberarPago(1);
      await expect(tx).to.emit(agro, "PagoLiberado").withArgs(1n, productor.address, PRECIO);
      await expect(tx).to.changeEtherBalances(ethers, [agro, productor], [-PRECIO, PRECIO]);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Pagada);
      expect((await agro.obtenerTransaccion(1)).depositado).to.equal(0n);
      expect(await agro.totalEnCustodia()).to.equal(0n);
      expect(await saldoContrato(agro)).to.equal(0n);
    });

    it("rejected assessment: payment can never be released", async function () {
      const { agro, productor } = await loadFixture(transaccionRechazada);
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "TransaccionRechazada")
        .withArgs(1n);
      expect(await saldoContrato(agro)).to.equal(PRECIO);
    });

    it("payment attempt without an assessment is rejected", async function () {
      const { agro, comprador, productor, evaluador } = await loadFixture(transaccionCreada);
      await agro.connect(comprador).depositarFondos(1, { value: PRECIO });
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Creada);
      await agro.connect(evaluador).enviarResultados(1, TEMP, PH, INFORME);
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.ResultadosRecibidos);
    });

    it("payment attempt with approved assessment but without buyer approval is rejected while the confirmation period runs", async function () {
      const { agro, productor } = await loadFixture(transaccionAprobada);
      const venceEn = (await agro.obtenerEvaluacion(1)).dictamenEn + (await agro.PLAZO_CONFIRMACION());
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "PlazoConfirmacionVigente")
        .withArgs(1n, venceEn);
      await time.increaseTo(venceEn - 1n); // next block is exactly venceEn: still within the period
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "PlazoConfirmacionVigente")
        .withArgs(1n, venceEn);
    });

    it("tacit acceptance: once the confirmation period ends without confirmation, the producer can withdraw", async function () {
      const { agro, productor } = await loadFixture(transaccionAprobada);
      expect(await agro.PLAZO_CONFIRMACION()).to.equal(7n * 24n * 3600n);
      const venceEn = (await agro.obtenerEvaluacion(1)).dictamenEn + (await agro.PLAZO_CONFIRMACION());
      await time.increaseTo(venceEn);
      const tx = agro.connect(productor).liberarPago(1);
      await expect(tx).to.emit(agro, "ConfirmacionTacita").withArgs(1n, venceEn);
      await expect(tx).to.emit(agro, "PagoLiberado").withArgs(1n, productor.address, PRECIO);
      await expect(tx).to.changeEtherBalances(ethers, [agro, productor], [-PRECIO, PRECIO]);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Pagada);
      expect(await agro.totalEnCustodia()).to.equal(0n);
    });

    it("tacit acceptance still requires the full deposit and only the producer", async function () {
      const ctx = await loadFixture(transaccionCreada);
      await evaluar(ctx, true); // approved, never funded
      await time.increase(8 * 24 * 3600);
      await expect(ctx.agro.connect(ctx.extrano).liberarPago(1))
        .to.be.revertedWithCustomError(ctx.agro, "NoEsProductor")
        .withArgs(1n, ctx.extrano.address);
      await expect(ctx.agro.connect(ctx.productor).liberarPago(1))
        .to.be.revertedWithCustomError(ctx.agro, "FondosInsuficientes")
        .withArgs(1n, PRECIO, 0n);
    });

    it("the buyer can still confirm after the period, and an explicit confirmation emits no tacit event", async function () {
      const { agro, comprador, productor } = await loadFixture(transaccionAprobada);
      await time.increase(8 * 24 * 3600);
      await agro.connect(comprador).aprobarTransaccion(1);
      await expect(agro.connect(productor).liberarPago(1)).to.not.emit(agro, "ConfirmacionTacita");
    });

    it("a rejected transaction is never paid, however much time passes", async function () {
      const { agro, productor } = await loadFixture(transaccionRechazada);
      await time.increase(30 * 24 * 3600);
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "TransaccionRechazada")
        .withArgs(1n);
    });

    it("insufficient balance: confirmed but never funded", async function () {
      const ctx = await loadFixture(transaccionCreada);
      await evaluar(ctx, true);
      await ctx.agro.connect(ctx.comprador).aprobarTransaccion(1);
      await expect(ctx.agro.connect(ctx.productor).liberarPago(1))
        .to.be.revertedWithCustomError(ctx.agro, "FondosInsuficientes")
        .withArgs(1n, PRECIO, 0n);
      // the buyer can still fund it afterwards and the payment then succeeds
      await ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO });
      await expect(ctx.agro.connect(ctx.productor).liberarPago(1)).to.changeEtherBalance(ethers, ctx.productor, PRECIO);
    });

    it("duplicate payment attempt is rejected", async function () {
      const { agro, productor } = await loadFixture(transaccionConfirmada);
      await agro.connect(productor).liberarPago(1);
      await expect(agro.connect(productor).liberarPago(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Pagada);
    });

    it("only the producer can release (no unauthorized transfers)", async function () {
      const { agro, comprador, evaluador, auditor, extrano } = await loadFixture(transaccionConfirmada);
      for (const cuenta of [comprador, evaluador, auditor, extrano]) {
        await expect(agro.connect(cuenta).liberarPago(1))
          .to.be.revertedWithCustomError(agro, "NoEsProductor")
          .withArgs(1n, cuenta.address);
      }
      expect(await saldoContrato(agro)).to.equal(PRECIO);
    });

    it("funds of one transaction cannot pay another", async function () {
      const ctx = await loadFixture(transaccionAprobada); // tx 1 funded with PRECIO
      await ctx.agro.connect(ctx.productor).registrarLote("CAFE-002");
      await ctx.agro.connect(ctx.comprador).crearTransaccion(2, PRECIO); // tx 2, never funded
      await ctx.agro.connect(ctx.evaluador).enviarResultados(2, TEMP, PH, INFORME);
      await ctx.agro.connect(ctx.evaluador).emitirDictamen(2, true, MOTIVO);
      await ctx.agro.connect(ctx.comprador).aprobarTransaccion(2);
      await expect(ctx.agro.connect(ctx.productor).liberarPago(2))
        .to.be.revertedWithCustomError(ctx.agro, "FondosInsuficientes")
        .withArgs(2n, PRECIO, 0n);
    });
  });

  // ------------------------------------------------------------- refund
  describe("reembolsarComprador", function () {
    it("a rejected transaction refunds the buyer", async function () {
      const { agro, comprador } = await loadFixture(transaccionRechazada);
      const tx = agro.connect(comprador).reembolsarComprador(1);
      await expect(tx).to.emit(agro, "CompradorReembolsado").withArgs(1n, comprador.address, PRECIO);
      await expect(tx).to.changeEtherBalances(ethers, [agro, comprador], [-PRECIO, PRECIO]);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Reembolsada);
      expect(await agro.totalEnCustodia()).to.equal(0n);
    });

    it("cannot refund twice, nor refund an approved transaction", async function () {
      const { agro, comprador } = await loadFixture(transaccionRechazada);
      await agro.connect(comprador).reembolsarComprador(1);
      await expect(agro.connect(comprador).reembolsarComprador(1))
        .to.be.revertedWithCustomError(agro, "EstadoInvalido")
        .withArgs(1n, Estado.Reembolsada);

      const ctx2 = await loadFixture(transaccionAprobada);
      await expect(ctx2.agro.connect(ctx2.comprador).reembolsarComprador(1))
        .to.be.revertedWithCustomError(ctx2.agro, "EstadoInvalido")
        .withArgs(1n, Estado.Aprobada);
    });

    it("cannot refund when nothing was deposited", async function () {
      const ctx = await loadFixture(transaccionCreada);
      await evaluar(ctx, false);
      await expect(ctx.agro.connect(ctx.comprador).reembolsarComprador(1))
        .to.be.revertedWithCustomError(ctx.agro, "SinFondosParaReembolsar")
        .withArgs(1n);
    });

    it("only the buyer can request the refund", async function () {
      const { agro, productor, extrano } = await loadFixture(transaccionRechazada);
      for (const cuenta of [productor, extrano]) {
        await expect(agro.connect(cuenta).reembolsarComprador(1))
          .to.be.revertedWithCustomError(agro, "NoEsComprador")
          .withArgs(1n, cuenta.address);
      }
    });
  });

  // ----------------------------------------------------------- history
  describe("Payment history", function () {
    it("records deposit and payment for a paid transaction", async function () {
      const { agro, comprador, productor } = await loadFixture(transaccionConfirmada);
      await agro.connect(productor).liberarPago(1);
      const agroAddr = await agro.getAddress();
      const h = await agro.obtenerHistorialPagos(1);
      expect(h.length).to.equal(2);
      expect([h[0].tipo, h[0].desde, h[0].hacia, h[0].monto]).to.deep.equal([
        Tipo.Deposito,
        comprador.address,
        agroAddr,
        PRECIO,
      ]);
      expect([h[1].tipo, h[1].desde, h[1].hacia, h[1].monto]).to.deep.equal([
        Tipo.Pago,
        agroAddr,
        productor.address,
        PRECIO,
      ]);
    });

    it("records deposit and refund for a rejected transaction; global paginated view", async function () {
      const { agro, comprador } = await loadFixture(transaccionRechazada);
      await agro.connect(comprador).reembolsarComprador(1);
      const h = await agro.obtenerHistorialPagos(1);
      expect(h.map((m) => m.tipo)).to.deep.equal([Tipo.Deposito, Tipo.Reembolso]);

      expect(await agro.totalMovimientos()).to.equal(2n);
      expect((await agro.obtenerMovimientos(0, 10)).length).to.equal(2);
      expect((await agro.obtenerMovimientos(1, 10)).length).to.equal(1);
      expect((await agro.obtenerMovimientos(5, 10)).length).to.equal(0);
    });

    it("unknown transaction: state Inexistente, detail queries revert", async function () {
      const { agro } = await loadFixture(desplegar);
      expect(await agro.consultarEstado(9)).to.equal(Estado.Inexistente);
      await expect(agro.obtenerTransaccion(9)).to.be.revertedWithCustomError(agro, "TransaccionInexistente");
      await expect(agro.obtenerHistorialPagos(9)).to.be.revertedWithCustomError(agro, "TransaccionInexistente");
      await expect(agro.obtenerLote(9)).to.be.revertedWithCustomError(agro, "LoteInexistente");
    });
  });

  // ------------------------------------------------- reentrancy / transfers
  describe("Reentrancy and failed transfers", function () {
    async function conAtacanteProductor() {
      const ctx = await desplegar();
      const atacante = await ethers.deployContract("AgroPayAtacante", [await ctx.agro.getAddress()]);
      await ctx.agro.autorizarEvaluador(ctx.evaluador.address);
      await atacante.registrarLote("LOTE-MALICIOSO");
      await ctx.agro.connect(ctx.comprador).crearTransaccion(1, PRECIO);
      await ctx.agro.connect(ctx.comprador).depositarFondos(1, { value: PRECIO });
      await evaluar(ctx, true);
      await ctx.agro.connect(ctx.comprador).aprobarTransaccion(1);
      // A second, honest, funded transaction: extra ETH in escrow that a vulnerable
      // contract would let the attacker steal through reentrancy.
      await ctx.agro.connect(ctx.productor).registrarLote("CAFE-HONESTO");
      await ctx.agro.connect(ctx.comprador).crearTransaccion(2, PRECIO);
      await ctx.agro.connect(ctx.comprador).depositarFondos(2, { value: PRECIO });
      return { ...ctx, atacante };
    }

    it("a producer contract re-entering liberarPago cannot be paid twice", async function () {
      const { agro, atacante } = await loadFixture(conAtacanteProductor);
      expect(await saldoContrato(agro)).to.equal(PRECIO * 2n); // enough ETH for a double payment
      await atacante.configurar(Modo.ReentrarPago, 1);
      await expect(atacante.liberarPago(1)).to.be.revertedWithCustomError(agro, "TransferenciaFallida");
      // whole call reverted: state and funds untouched
      expect(await agro.consultarEstado(1)).to.equal(Estado.Confirmada);
      expect(await saldoContrato(agro)).to.equal(PRECIO * 2n);
      expect(await agro.totalEnCustodia()).to.equal(PRECIO * 2n);
      expect(await ethers.provider.getBalance(await atacante.getAddress())).to.equal(0n);
    });

    it("a receiver that rejects ETH makes the release revert without losing funds", async function () {
      const { agro, atacante } = await loadFixture(conAtacanteProductor);
      await atacante.configurar(Modo.RechazarEth, 1);
      await expect(atacante.liberarPago(1)).to.be.revertedWithCustomError(agro, "TransferenciaFallida");
      expect(await saldoContrato(agro)).to.equal(PRECIO * 2n);
      // once it accepts ETH it can be paid exactly once
      await atacante.configurar(Modo.Ninguno, 1);
      await expect(atacante.liberarPago(1)).to.changeEtherBalance(ethers, atacante, PRECIO);
      expect(await agro.consultarEstado(1)).to.equal(Estado.Pagada);
    });

    it("a buyer contract re-entering reembolsarComprador cannot be refunded twice", async function () {
      const ctx = await desplegar();
      const atacante = await ethers.deployContract("AgroPayAtacante", [await ctx.agro.getAddress()]);
      await ctx.agro.autorizarEvaluador(ctx.evaluador.address);
      await ctx.agro.connect(ctx.productor).registrarLote("CAFE-777");
      await atacante.crearTransaccion(1, PRECIO);
      await atacante.depositar(1, { value: PRECIO });
      await evaluar(ctx, false);
      // second honest funded transaction (ETH a vulnerable contract would leak)
      await ctx.agro.connect(ctx.productor).registrarLote("CAFE-778");
      await ctx.agro.connect(ctx.comprador).crearTransaccion(2, PRECIO);
      await ctx.agro.connect(ctx.comprador).depositarFondos(2, { value: PRECIO });

      await atacante.configurar(Modo.ReentrarReembolso, 1);
      await expect(atacante.reembolsar(1)).to.be.revertedWithCustomError(ctx.agro, "TransferenciaFallida");
      expect(await ctx.agro.consultarEstado(1)).to.equal(Estado.Rechazada);
      expect(await saldoContrato(ctx.agro)).to.equal(PRECIO * 2n);

      await atacante.configurar(Modo.Ninguno, 1);
      await expect(atacante.reembolsar(1)).to.changeEtherBalance(ethers, atacante, PRECIO);
    });
  });

  // ----------------------------------------------------------- invariant
  it("escrow invariant: totalEnCustodia always equals the contract balance", async function () {
    const ctx = await loadFixture(transaccionConfirmada);
    const { agro, productor, comprador, evaluador } = ctx;
    await agro.connect(productor).registrarLote("CAFE-002");
    await agro.connect(comprador).crearTransaccion(2, PRECIO * 2n);
    await agro.connect(comprador).depositarFondos(2, { value: PRECIO * 2n });
    expect(await agro.totalEnCustodia()).to.equal(await saldoContrato(agro));

    await agro.connect(productor).liberarPago(1);
    expect(await agro.totalEnCustodia()).to.equal(await saldoContrato(agro));

    await agro.connect(evaluador).enviarResultados(2, TEMP, PH, INFORME);
    await agro.connect(evaluador).emitirDictamen(2, false, MOTIVO);
    await agro.connect(comprador).reembolsarComprador(2);
    expect(await agro.totalEnCustodia()).to.equal(0n);
    expect(await saldoContrato(agro)).to.equal(0n);
  });
});
