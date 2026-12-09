import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { loadFixture } = networkHelpers;

// Mirrors GovTrust.EstadoHito
const Estado = { NoExiste: 0n, Pendiente: 1n, Reportado: 2n, Aprobado: 3n, Rechazado: 4n, Pagado: 5n };
// Mirrors GovTrustAtacante.Modo
const Modo = { Ninguno: 0, Reentrar: 1, RechazarEth: 2 };

const ETH = (v) => ethers.parseEther(String(v));
const DOC = ethers.id("contrato-legal-2026-045.pdf");
const EVIDENCIA = ethers.id("acta-avance-hito-1");
const EVIDENCIA2 = ethers.id("acta-avance-hito-1-v2");
const OBS = ethers.id("informe-supervision-1");

describe("GovTrust", function () {
  // ------------------------------------------------------------------ fixtures
  async function desplegar() {
    const [entidad, entidad2, contratista, supervisor, extrano] = await ethers.getSigners();
    const gov = await ethers.deployContract("GovTrust");
    const ENTIDAD_ROLE = await gov.ENTIDAD_ROLE();
    return { gov, entidad, entidad2, contratista, supervisor, extrano, ENTIDAD_ROLE };
  }

  /** Contract 1 created. */
  async function contratoCreado() {
    const ctx = await desplegar();
    await ctx.gov.crearContrato(ctx.contratista.address, ctx.supervisor.address, DOC);
    return ctx;
  }

  /** Contract 1 with a 3 ETH guarantee and two milestones: #1 = 1 ETH, #2 = 2 ETH. */
  async function contratoConHitos() {
    const ctx = await contratoCreado();
    await ctx.gov.registrarGarantia(1, { value: ETH(3) });
    await ctx.gov.registrarHito(1, "Diseno", ETH(1));
    await ctx.gov.registrarHito(1, "Construccion", ETH(2));
    return ctx;
  }

  /** Milestone 1 reported and approved. */
  async function hitoAprobado() {
    const ctx = await contratoConHitos();
    await ctx.gov.connect(ctx.contratista).reportarAvance(1, 1, EVIDENCIA);
    await ctx.gov.connect(ctx.supervisor).aprobarHito(1, 1, OBS);
    return ctx;
  }

  const saldoEth = async (gov) => ethers.provider.getBalance(await gov.getAddress());

  // ---------------------------------------------------------------- deployment
  describe("Deployment", function () {
    it("deployer is admin and purchasing entity", async function () {
      const { gov, entidad, ENTIDAD_ROLE } = await loadFixture(desplegar);
      expect(await gov.hasRole(await gov.DEFAULT_ADMIN_ROLE(), entidad.address)).to.equal(true);
      expect(await gov.hasRole(ENTIDAD_ROLE, entidad.address)).to.equal(true);
    });

    it("rejects plain ETH transfers", async function () {
      const { gov, extrano } = await loadFixture(desplegar);
      await expect(extrano.sendTransaction({ to: await gov.getAddress(), value: 1n })).to.be.revert(ethers);
    });
  });

  // --------------------------------------------------------- contract creation
  describe("crearContrato", function () {
    it("creates a contract registering contractor and supervisor", async function () {
      const { gov, entidad, contratista, supervisor } = await loadFixture(desplegar);
      await expect(gov.crearContrato(contratista.address, supervisor.address, DOC))
        .to.emit(gov, "ContratoCreado")
        .withArgs(1n, entidad.address, contratista.address, supervisor.address, DOC);
      const c = await gov.obtenerContrato(1);
      expect(c.entidad).to.equal(entidad.address);
      expect(c.contratista).to.equal(contratista.address);
      expect(c.supervisor).to.equal(supervisor.address);
      expect(c.referenciaDocumento).to.equal(DOC);
      expect(c.saldo).to.equal(0n);
      expect(await gov.totalContratos()).to.equal(1n);
    });

    it("only purchasing entities can create contracts", async function () {
      const { gov, contratista, supervisor, extrano, ENTIDAD_ROLE } = await loadFixture(desplegar);
      await expect(gov.connect(extrano).crearContrato(contratista.address, supervisor.address, DOC))
        .to.be.revertedWithCustomError(gov, "AccessControlUnauthorizedAccount")
        .withArgs(extrano.address, ENTIDAD_ROLE);
    });

    it("rejects zero addresses and roles that are not three distinct accounts", async function () {
      const { gov, entidad, contratista, supervisor } = await loadFixture(desplegar);
      await expect(gov.crearContrato(ethers.ZeroAddress, supervisor.address, DOC)).to.be.revertedWithCustomError(
        gov,
        "DireccionInvalida",
      );
      await expect(gov.crearContrato(contratista.address, ethers.ZeroAddress, DOC)).to.be.revertedWithCustomError(
        gov,
        "DireccionInvalida",
      );
      for (const [c, s] of [
        [contratista, contratista],
        [entidad, supervisor],
        [contratista, entidad],
      ]) {
        await expect(gov.crearContrato(c.address, s.address, DOC)).to.be.revertedWithCustomError(gov, "RolesNoDistintos");
      }
    });
  });

  // ------------------------------------------------------------- guarantee
  describe("registrarGarantia", function () {
    it("the entity deposits the guarantee; balance can be topped up", async function () {
      const { gov, entidad } = await loadFixture(contratoCreado);
      const tx = gov.registrarGarantia(1, { value: ETH(2) });
      await expect(tx).to.emit(gov, "GarantiaRegistrada").withArgs(1n, entidad.address, ETH(2), ETH(2));
      await expect(tx).to.changeEtherBalances(ethers, [entidad, gov], [-ETH(2), ETH(2)]);

      await gov.registrarGarantia(1, { value: ETH(1) });
      expect(await gov.consultarSaldo(1)).to.equal(ETH(3));
      expect((await gov.obtenerContrato(1)).totalDepositado).to.equal(ETH(3));
      expect(await gov.totalEnCustodia()).to.equal(ETH(3));
    });

    it("rejects a zero deposit", async function () {
      const { gov } = await loadFixture(contratoCreado);
      await expect(gov.registrarGarantia(1, { value: 0 })).to.be.revertedWithCustomError(gov, "MontoInvalido");
    });

    it("only the entity of the contract can deposit", async function () {
      const { gov, entidad2, contratista, ENTIDAD_ROLE } = await loadFixture(contratoCreado);
      await gov.grantRole(ENTIDAD_ROLE, entidad2.address);
      for (const cuenta of [entidad2, contratista]) {
        await expect(gov.connect(cuenta).registrarGarantia(1, { value: ETH(1) }))
          .to.be.revertedWithCustomError(gov, "NoEsEntidadDelContrato")
          .withArgs(1n, cuenta.address);
      }
    });

    it("rejects unknown contracts", async function () {
      const { gov } = await loadFixture(desplegar);
      await expect(gov.registrarGarantia(4, { value: ETH(1) }))
        .to.be.revertedWithCustomError(gov, "ContratoInexistente")
        .withArgs(4n);
    });
  });

  // ------------------------------------------------------------- milestones
  describe("registrarHito", function () {
    it("the entity registers milestones with sequential ids", async function () {
      const { gov } = await loadFixture(contratoCreado);
      await expect(gov.registrarHito(1, "Diseno", ETH(1)))
        .to.emit(gov, "HitoRegistrado")
        .withArgs(1n, 1n, "Diseno", ETH(1));
      await gov.registrarHito(1, "Construccion", ETH(2));
      const h2 = await gov.obtenerHito(1, 2);
      expect(h2.descripcion).to.equal("Construccion");
      expect(h2.monto).to.equal(ETH(2));
      expect(h2.estado).to.equal(Estado.Pendiente);
      expect((await gov.obtenerContrato(1)).totalHitos).to.equal(2n);
    });

    it("validates description and amount", async function () {
      const { gov } = await loadFixture(contratoCreado);
      await expect(gov.registrarHito(1, "", ETH(1))).to.be.revertedWithCustomError(gov, "DescripcionInvalida");
      await expect(gov.registrarHito(1, "Diseno", 0)).to.be.revertedWithCustomError(gov, "MontoInvalido");
    });

    it("only the entity of the contract can register milestones", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoCreado);
      for (const cuenta of [contratista, supervisor]) {
        await expect(gov.connect(cuenta).registrarHito(1, "X", ETH(1)))
          .to.be.revertedWithCustomError(gov, "NoEsEntidadDelContrato")
          .withArgs(1n, cuenta.address);
      }
    });

    it("an entity whose role was revoked cannot manage its contract", async function () {
      const { gov, entidad, ENTIDAD_ROLE } = await loadFixture(contratoCreado);
      await gov.revokeRole(ENTIDAD_ROLE, entidad.address);
      await expect(gov.registrarHito(1, "X", ETH(1))).to.be.revertedWithCustomError(gov, "NoEsEntidadDelContrato");
    });
  });

  // -------------------------------------------------------- progress report
  describe("reportarAvance", function () {
    it("the contractor reports progress", async function () {
      const { gov, contratista } = await loadFixture(contratoConHitos);
      await expect(gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA))
        .to.emit(gov, "AvanceReportado")
        .withArgs(1n, 1n, EVIDENCIA, 1n);
      const h = await gov.obtenerHito(1, 1);
      expect(h.estado).to.equal(Estado.Reportado);
      expect(h.evidencia).to.equal(EVIDENCIA);
      expect(h.reportes).to.equal(1n);
    });

    it("only the contractor can report", async function () {
      const { gov, entidad, supervisor, extrano } = await loadFixture(contratoConHitos);
      for (const cuenta of [entidad, supervisor, extrano]) {
        await expect(gov.connect(cuenta).reportarAvance(1, 1, EVIDENCIA))
          .to.be.revertedWithCustomError(gov, "NoEsContratista")
          .withArgs(1n, cuenta.address);
      }
    });

    it("cannot report twice while under review, nor after approval", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await expect(gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Reportado);
      await gov.connect(supervisor).aprobarHito(1, 1, OBS);
      await expect(gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Aprobado);
    });

    it("rejects unknown milestones", async function () {
      const { gov, contratista } = await loadFixture(contratoConHitos);
      for (const hitoId of [0, 3]) {
        await expect(gov.connect(contratista).reportarAvance(1, hitoId, EVIDENCIA))
          .to.be.revertedWithCustomError(gov, "HitoInexistente")
          .withArgs(1n, BigInt(hitoId));
      }
    });
  });

  // ------------------------------------------------------- supervisor review
  describe("aprobarHito / rechazarHito", function () {
    it("the supervisor approves a reported milestone", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await expect(gov.connect(supervisor).aprobarHito(1, 1, OBS))
        .to.emit(gov, "HitoAprobado")
        .withArgs(1n, 1n, supervisor.address, OBS);
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Aprobado);
    });

    it("the supervisor rejects a milestone; the contractor can report it again and get it approved", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await expect(gov.connect(supervisor).rechazarHito(1, 1, OBS))
        .to.emit(gov, "HitoRechazado")
        .withArgs(1n, 1n, supervisor.address, OBS);
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Rechazado);

      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA2);
      const h = await gov.obtenerHito(1, 1);
      expect(h.reportes).to.equal(2n);
      expect(h.evidencia).to.equal(EVIDENCIA2);
      await gov.connect(supervisor).aprobarHito(1, 1, OBS);
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Aprobado);
    });

    it("cannot review a milestone that was not reported", async function () {
      const { gov, supervisor } = await loadFixture(contratoConHitos);
      await expect(gov.connect(supervisor).aprobarHito(1, 1, OBS))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Pendiente);
      await expect(gov.connect(supervisor).rechazarHito(1, 1, OBS))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Pendiente);
    });

    it("an approval is final: cannot be approved twice or rejected afterwards", async function () {
      const { gov, supervisor } = await loadFixture(hitoAprobado);
      await expect(gov.connect(supervisor).aprobarHito(1, 1, OBS))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Aprobado);
      await expect(gov.connect(supervisor).rechazarHito(1, 1, OBS))
        .to.be.revertedWithCustomError(gov, "EstadoInvalido")
        .withArgs(1n, 1n, Estado.Aprobado);
    });

    it("only the contract's supervisor can review", async function () {
      const { gov, entidad, contratista, extrano } = await loadFixture(contratoConHitos);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      for (const cuenta of [entidad, contratista, extrano]) {
        await expect(gov.connect(cuenta).aprobarHito(1, 1, OBS))
          .to.be.revertedWithCustomError(gov, "NoEsSupervisor")
          .withArgs(1n, cuenta.address);
        await expect(gov.connect(cuenta).rechazarHito(1, 1, OBS))
          .to.be.revertedWithCustomError(gov, "NoEsSupervisor")
          .withArgs(1n, cuenta.address);
      }
    });

    it("the supervisor of one contract cannot review another contract", async function () {
      const { gov, contratista, extrano, supervisor } = await loadFixture(contratoConHitos);
      await gov.crearContrato(contratista.address, extrano.address, DOC); // contract 2, supervisor = extrano
      await gov.registrarHito(2, "Otro", ETH(1));
      await gov.connect(contratista).reportarAvance(2, 1, EVIDENCIA);
      await expect(gov.connect(supervisor).aprobarHito(2, 1, OBS)).to.be.revertedWithCustomError(gov, "NoEsSupervisor");
    });
  });

  // ---------------------------------------------------------------- payment
  describe("liberarPago", function () {
    it("an approved milestone is paid to the contractor", async function () {
      const { gov, contratista } = await loadFixture(hitoAprobado);
      const tx = gov.connect(contratista).liberarPago(1, 1);
      await expect(tx).to.emit(gov, "PagoLiberado").withArgs(1n, 1n, contratista.address, ETH(1), ETH(2));
      await expect(tx).to.changeEtherBalances(ethers, [gov, contratista], [-ETH(1), ETH(1)]);

      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Pagado);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(2));
      expect((await gov.obtenerContrato(1)).totalPagado).to.equal(ETH(1));
    });

    it("payment without supervisor authorization is rejected (pending, reported, rejected)", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      await expect(gov.connect(contratista).liberarPago(1, 1))
        .to.be.revertedWithCustomError(gov, "HitoNoAprobado")
        .withArgs(1n, 1n, Estado.Pendiente);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await expect(gov.connect(contratista).liberarPago(1, 1))
        .to.be.revertedWithCustomError(gov, "HitoNoAprobado")
        .withArgs(1n, 1n, Estado.Reportado);
      await gov.connect(supervisor).rechazarHito(1, 1, OBS);
      await expect(gov.connect(contratista).liberarPago(1, 1))
        .to.be.revertedWithCustomError(gov, "HitoNoAprobado")
        .withArgs(1n, 1n, Estado.Rechazado);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(3));
    });

    it("the same milestone cannot be paid twice", async function () {
      const { gov, contratista } = await loadFixture(hitoAprobado);
      await gov.connect(contratista).liberarPago(1, 1);
      await expect(gov.connect(contratista).liberarPago(1, 1))
        .to.be.revertedWithCustomError(gov, "HitoYaPagado")
        .withArgs(1n, 1n);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(2));
    });

    it("insufficient balance: payment exceeding the guarantee is rejected", async function () {
      const { gov, entidad, contratista, supervisor } = await loadFixture(contratoCreado);
      await gov.registrarGarantia(1, { value: ETH(1) });
      await gov.registrarHito(1, "Grande", ETH(2));
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await gov.connect(supervisor).aprobarHito(1, 1, OBS);

      await expect(gov.connect(contratista).liberarPago(1, 1))
        .to.be.revertedWithCustomError(gov, "SaldoInsuficiente")
        .withArgs(1n, ETH(2), ETH(1));
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Aprobado);

      // after the entity tops up the guarantee, the approved milestone can be paid
      await gov.connect(entidad).registrarGarantia(1, { value: ETH(1) });
      await expect(gov.connect(contratista).liberarPago(1, 1)).to.changeEtherBalance(ethers, contratista, ETH(2));
      expect(await gov.consultarSaldo(1)).to.equal(0n);
    });

    it("payment equal to the exact balance is allowed (boundary)", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoCreado);
      await gov.registrarGarantia(1, { value: ETH(2) });
      await gov.registrarHito(1, "Exacto", ETH(2));
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await gov.connect(supervisor).aprobarHito(1, 1, OBS);
      await gov.connect(contratista).liberarPago(1, 1);
      expect(await gov.consultarSaldo(1)).to.equal(0n);
    });

    it("funds of one contract cannot pay another contract's milestone", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos); // contract 1 has 3 ETH
      await gov.crearContrato(contratista.address, supervisor.address, DOC); // contract 2, unfunded
      await gov.registrarHito(2, "Sin fondos", ETH(1));
      await gov.connect(contratista).reportarAvance(2, 1, EVIDENCIA);
      await gov.connect(supervisor).aprobarHito(2, 1, OBS);
      await expect(gov.connect(contratista).liberarPago(2, 1))
        .to.be.revertedWithCustomError(gov, "SaldoInsuficiente")
        .withArgs(2n, ETH(1), 0n);
      expect(await saldoEth(gov)).to.equal(ETH(3));
    });

    it("only the contractor can release payments (no unauthorized transfers)", async function () {
      const { gov, entidad, supervisor, extrano } = await loadFixture(hitoAprobado);
      for (const cuenta of [entidad, supervisor, extrano]) {
        await expect(gov.connect(cuenta).liberarPago(1, 1))
          .to.be.revertedWithCustomError(gov, "NoEsContratista")
          .withArgs(1n, cuenta.address);
      }
      expect(await saldoEth(gov)).to.equal(ETH(3));
    });
  });

  // ----------------------------------------------------- balance & history
  describe("Balance and approval history", function () {
    it("consultarSaldo and montoPendiente track the contract's funds", async function () {
      const { gov, contratista } = await loadFixture(hitoAprobado);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(3));
      expect(await gov.montoPendiente(1)).to.equal(ETH(3));
      await gov.connect(contratista).liberarPago(1, 1);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(2));
      expect(await gov.montoPendiente(1)).to.equal(ETH(2));
    });

    it("records every approval and rejection in chronological order", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA);
      await gov.connect(supervisor).rechazarHito(1, 1, ethers.id("faltan-planos"));
      await gov.connect(contratista).reportarAvance(1, 1, EVIDENCIA2);
      await gov.connect(supervisor).aprobarHito(1, 1, OBS);
      await gov.connect(contratista).reportarAvance(1, 2, EVIDENCIA);
      await gov.connect(supervisor).aprobarHito(1, 2, OBS);

      const h = await gov.obtenerHistorialAprobaciones(1);
      expect(h.length).to.equal(3);
      expect(h.map((r) => [r.hitoId, r.aprobado])).to.deep.equal([
        [1n, false],
        [1n, true],
        [2n, true],
      ]);
      expect(h[0].evidenciaRevisada).to.equal(EVIDENCIA);
      expect(h[1].evidenciaRevisada).to.equal(EVIDENCIA2);
      expect(h[0].observacion).to.equal(ethers.id("faltan-planos"));
      expect(h.every((r) => r.supervisor === supervisor.address)).to.equal(true);
    });

    it("unknown contract / milestone queries revert", async function () {
      const { gov } = await loadFixture(contratoCreado);
      await expect(gov.consultarSaldo(9)).to.be.revertedWithCustomError(gov, "ContratoInexistente");
      await expect(gov.obtenerHistorialAprobaciones(9)).to.be.revertedWithCustomError(gov, "ContratoInexistente");
      await expect(gov.obtenerHito(1, 1)).to.be.revertedWithCustomError(gov, "HitoInexistente");
    });

    it("full lifecycle pays all milestones and the custody invariant holds", async function () {
      const { gov, contratista, supervisor } = await loadFixture(contratoConHitos);
      for (const hitoId of [1, 2]) {
        await gov.connect(contratista).reportarAvance(1, hitoId, EVIDENCIA);
        await gov.connect(supervisor).aprobarHito(1, hitoId, OBS);
        await gov.connect(contratista).liberarPago(1, hitoId);
        expect(await gov.totalEnCustodia()).to.equal(await saldoEth(gov));
      }
      expect(await gov.consultarSaldo(1)).to.equal(0n);
      expect((await gov.obtenerContrato(1)).totalPagado).to.equal(ETH(3));
    });
  });

  // ------------------------------------------------- reentrancy / transfers
  describe("Reentrancy and failed transfers", function () {
    /** Contract 1 with the attacker as contractor: 2 ETH guarantee, two approved 1 ETH milestones,
     *  plus contract 2 (honest contractor) holding 5 ETH that a vulnerable contract could leak. */
    async function conAtacante() {
      const ctx = await desplegar();
      const atacante = await ethers.deployContract("GovTrustAtacante", [await ctx.gov.getAddress()]);
      const dir = await atacante.getAddress();
      await ctx.gov.crearContrato(dir, ctx.supervisor.address, DOC);
      await ctx.gov.registrarGarantia(1, { value: ETH(2) });
      await ctx.gov.registrarHito(1, "H1", ETH(1));
      await ctx.gov.registrarHito(1, "H2", ETH(1));
      for (const hitoId of [1, 2]) {
        await atacante.reportarAvance(1, hitoId, EVIDENCIA);
        await ctx.gov.connect(ctx.supervisor).aprobarHito(1, hitoId, OBS);
      }
      await ctx.gov.crearContrato(ctx.contratista.address, ctx.supervisor.address, DOC);
      await ctx.gov.registrarGarantia(2, { value: ETH(5) });
      return { ...ctx, atacante, dir };
    }

    it("re-entering liberarPago for the same milestone does not pay it twice", async function () {
      const { gov, atacante, dir } = await loadFixture(conAtacante);
      await atacante.configurar(Modo.Reentrar, 1, 1);
      await expect(atacante.liberarPago(1, 1)).to.be.revertedWithCustomError(gov, "TransferenciaFallida");
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Aprobado);
      expect(await gov.consultarSaldo(1)).to.equal(ETH(2));
      expect(await saldoEth(gov)).to.equal(ETH(7));
      expect(await ethers.provider.getBalance(dir)).to.equal(0n);
    });

    it("re-entering liberarPago for another milestone is also blocked", async function () {
      const { gov, atacante } = await loadFixture(conAtacante);
      await atacante.configurar(Modo.Reentrar, 1, 2);
      await expect(atacante.liberarPago(1, 1)).to.be.revertedWithCustomError(gov, "TransferenciaFallida");
      expect(await gov.consultarSaldo(1)).to.equal(ETH(2));
    });

    it("a contractor rejecting ETH leaves state and funds intact; it can be paid later exactly once", async function () {
      const { gov, atacante } = await loadFixture(conAtacante);
      await atacante.configurar(Modo.RechazarEth, 0, 0);
      await expect(atacante.liberarPago(1, 1)).to.be.revertedWithCustomError(gov, "TransferenciaFallida");
      expect((await gov.obtenerHito(1, 1)).estado).to.equal(Estado.Aprobado);

      await atacante.configurar(Modo.Ninguno, 0, 0);
      await expect(atacante.liberarPago(1, 1)).to.changeEtherBalance(ethers, atacante, ETH(1));
      await expect(atacante.liberarPago(1, 1)).to.be.revertedWithCustomError(gov, "HitoYaPagado");
      expect(await gov.totalEnCustodia()).to.equal(await saldoEth(gov));
    });
  });
});
