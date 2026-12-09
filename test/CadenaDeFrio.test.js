import { expect } from "chai";
import { network } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-ethers-chai-matchers/withArgs";

const { ethers, networkHelpers } = await network.create();
const { loadFixture } = networkHelpers;

// Mirrors CadenaDeFrio.EstadoLote
const Estado = { NoRegistrado: 0n, Registrado: 1n, EnTransito: 2n, Cuarentena: 3n, Recibido: 4n };
// Mirrors CadenaDeFrio.CausaCuarentena
const Causa = { Ninguna: 0n, TemperaturaFueraDeRango: 1n, Manual: 2n };

// Temperatures are °C x 100
const C = (grados) => Math.round(grados * 100);
const REF = ethers.id("sensor-log-001"); // off-chain record reference
const MOTIVO = ethers.id("incident-report-17");

describe("CadenaDeFrio", function () {
  // ------------------------------------------------------------------ fixtures
  async function desplegar() {
    const [laboratorio, laboratorio2, transportista, transportista2, hospital, extrano] =
      await ethers.getSigners();
    const cadena = await ethers.deployContract("CadenaDeFrio");
    const LAB_ROLE = await cadena.LABORATORIO_ROLE();
    return { cadena, laboratorio, laboratorio2, transportista, transportista2, hospital, extrano, LAB_ROLE };
  }

  /** Batch 1 registered and its transporter authorized. */
  async function loteConTransportista() {
    const ctx = await desplegar();
    await ctx.cadena.registrarLote("VAC-001", ctx.hospital.address);
    await ctx.cadena.autorizarTransportista(1, ctx.transportista.address);
    return ctx;
  }

  /** Batch 1 in transit. */
  async function loteEnTransito() {
    const ctx = await loteConTransportista();
    await ctx.cadena.connect(ctx.transportista).iniciarTransporte(1);
    return ctx;
  }

  // ---------------------------------------------------------------- deployment
  describe("Deployment", function () {
    it("grants admin and laboratory roles to the deployer", async function () {
      const { cadena, laboratorio, LAB_ROLE } = await loadFixture(desplegar);
      expect(await cadena.hasRole(await cadena.DEFAULT_ADMIN_ROLE(), laboratorio.address)).to.equal(true);
      expect(await cadena.hasRole(LAB_ROLE, laboratorio.address)).to.equal(true);
    });

    it("exposes the permitted range in °C x 100", async function () {
      const { cadena } = await loadFixture(desplegar);
      expect(await cadena.TEMPERATURA_MINIMA()).to.equal(200n);
      expect(await cadena.TEMPERATURA_MAXIMA()).to.equal(800n);
      expect(await cadena.totalLotes()).to.equal(0n);
    });
  });

  // -------------------------------------------------------------- registration
  describe("registrarLote", function () {
    it("registers a batch with its destination hospital", async function () {
      const { cadena, laboratorio, hospital } = await loadFixture(desplegar);
      await expect(cadena.registrarLote("VAC-001", hospital.address))
        .to.emit(cadena, "LoteRegistrado")
        .withArgs(1n, "VAC-001", laboratorio.address, hospital.address);

      expect(await cadena.totalLotes()).to.equal(1n);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Registrado);
      const lote = await cadena.obtenerLote(1);
      expect(lote.codigo).to.equal("VAC-001");
      expect(lote.laboratorio).to.equal(laboratorio.address);
      expect(lote.hospital).to.equal(hospital.address);
      expect(lote.transportista).to.equal(ethers.ZeroAddress);
      expect(lote.causaCuarentena).to.equal(Causa.Ninguna);
    });

    it("assigns sequential ids", async function () {
      const { cadena, hospital } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      await cadena.registrarLote("VAC-002", hospital.address);
      expect(await cadena.totalLotes()).to.equal(2n);
      expect((await cadena.obtenerLote(2)).codigo).to.equal("VAC-002");
    });

    it("rejects accounts without LABORATORIO_ROLE", async function () {
      const { cadena, extrano, hospital, LAB_ROLE } = await loadFixture(desplegar);
      await expect(cadena.connect(extrano).registrarLote("VAC-001", hospital.address))
        .to.be.revertedWithCustomError(cadena, "AccessControlUnauthorizedAccount")
        .withArgs(extrano.address, LAB_ROLE);
    });

    it("rejects an empty code", async function () {
      const { cadena, hospital } = await loadFixture(desplegar);
      await expect(cadena.registrarLote("", hospital.address)).to.be.revertedWithCustomError(cadena, "CodigoInvalido");
    });

    it("rejects a zero hospital or the laboratory itself as hospital", async function () {
      const { cadena, laboratorio } = await loadFixture(desplegar);
      await expect(cadena.registrarLote("VAC-001", ethers.ZeroAddress)).to.be.revertedWithCustomError(
        cadena,
        "DireccionInvalida",
      );
      await expect(cadena.registrarLote("VAC-001", laboratorio.address)).to.be.revertedWithCustomError(
        cadena,
        "DireccionInvalida",
      );
    });

    it("rejects a duplicate batch code", async function () {
      const { cadena, hospital } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      await expect(cadena.registrarLote("VAC-001", hospital.address))
        .to.be.revertedWithCustomError(cadena, "CodigoDuplicado")
        .withArgs("VAC-001");
    });
  });

  // ---------------------------------------------------- transporter authorization
  describe("autorizarTransportista", function () {
    it("authorizes the transporter of a batch", async function () {
      const { cadena, hospital, transportista } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      await expect(cadena.autorizarTransportista(1, transportista.address))
        .to.emit(cadena, "TransportistaAutorizado")
        .withArgs(1n, transportista.address);
      expect((await cadena.obtenerLote(1)).transportista).to.equal(transportista.address);
    });

    it("allows replacing the transporter before transport starts", async function () {
      const { cadena, transportista2 } = await loadFixture(loteConTransportista);
      await cadena.autorizarTransportista(1, transportista2.address);
      expect((await cadena.obtenerLote(1)).transportista).to.equal(transportista2.address);
    });

    it("cannot change the transporter once transport has started", async function () {
      const { cadena, transportista2 } = await loadFixture(loteEnTransito);
      await expect(cadena.autorizarTransportista(1, transportista2.address))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.EnTransito);
    });

    it("only the laboratory that owns the batch can authorize", async function () {
      const { cadena, laboratorio2, extrano, transportista, hospital, LAB_ROLE } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      await cadena.grantRole(LAB_ROLE, laboratorio2.address);

      await expect(cadena.connect(laboratorio2).autorizarTransportista(1, transportista.address))
        .to.be.revertedWithCustomError(cadena, "NoEsLaboratorioDelLote")
        .withArgs(1n, laboratorio2.address);
      await expect(cadena.connect(extrano).autorizarTransportista(1, transportista.address))
        .to.be.revertedWithCustomError(cadena, "NoEsLaboratorioDelLote")
        .withArgs(1n, extrano.address);
    });

    it("rejects zero, laboratory or hospital addresses as transporter", async function () {
      const { cadena, laboratorio, hospital } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      for (const addr of [ethers.ZeroAddress, laboratorio.address, hospital.address]) {
        await expect(cadena.autorizarTransportista(1, addr)).to.be.revertedWithCustomError(cadena, "DireccionInvalida");
      }
    });

    it("rejects a nonexistent batch", async function () {
      const { cadena, transportista } = await loadFixture(desplegar);
      await expect(cadena.autorizarTransportista(99, transportista.address))
        .to.be.revertedWithCustomError(cadena, "LoteInexistente")
        .withArgs(99n);
    });
  });

  // ---------------------------------------------------------- transport start
  describe("iniciarTransporte", function () {
    it("the authorized transporter starts the transport", async function () {
      const { cadena, transportista } = await loadFixture(loteConTransportista);
      await expect(cadena.connect(transportista).iniciarTransporte(1))
        .to.emit(cadena, "TransporteIniciado")
        .withArgs(1n, transportista.address, anyValue);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.EnTransito);
      expect((await cadena.obtenerLote(1)).inicioTransporteEn).to.be.greaterThan(0n);
    });

    it("fails when no transporter has been authorized", async function () {
      const { cadena, hospital, transportista } = await loadFixture(desplegar);
      await cadena.registrarLote("VAC-001", hospital.address);
      await expect(cadena.connect(transportista).iniciarTransporte(1))
        .to.be.revertedWithCustomError(cadena, "TransportistaNoAutorizado")
        .withArgs(1n);
    });

    it("rejects any account other than the authorized transporter", async function () {
      const { cadena, laboratorio, transportista2 } = await loadFixture(loteConTransportista);
      for (const cuenta of [laboratorio, transportista2]) {
        await expect(cadena.connect(cuenta).iniciarTransporte(1))
          .to.be.revertedWithCustomError(cadena, "NoEsTransportistaDelLote")
          .withArgs(1n, cuenta.address);
      }
    });

    it("cannot be started twice", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).iniciarTransporte(1))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.EnTransito);
    });

    it("rejects a nonexistent batch", async function () {
      const { cadena, transportista } = await loadFixture(desplegar);
      await expect(cadena.connect(transportista).iniciarTransporte(5)).to.be.revertedWithCustomError(
        cadena,
        "LoteInexistente",
      );
    });
  });

  // ------------------------------------------------- temperature + boundaries
  describe("registrarTemperatura", function () {
    it("2.00 °C (lower boundary) is accepted and the batch stays in transit", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).registrarTemperatura(1, C(2), REF))
        .to.emit(cadena, "TemperaturaRegistrada")
        .withArgs(1n, 200n, transportista.address, REF)
        .and.not.to.emit(cadena, "CuarentenaActivada");
      expect(await cadena.consultarEstado(1)).to.equal(Estado.EnTransito);
    });

    it("8.00 °C (upper boundary) is accepted and the batch stays in transit", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).registrarTemperatura(1, C(8), REF)).not.to.emit(
        cadena,
        "CuarentenaActivada",
      );
      expect(await cadena.consultarEstado(1)).to.equal(Estado.EnTransito);
    });

    it("a normal value (4.37 °C) is accepted", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 437, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.EnTransito);
    });

    it("9.00 °C puts the batch in quarantine (reading is still recorded)", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).registrarTemperatura(1, C(9), REF))
        .to.emit(cadena, "TemperaturaRegistrada")
        .withArgs(1n, 900n, transportista.address, REF)
        .and.to.emit(cadena, "CuarentenaActivada")
        .withArgs(1n, Causa.TemperaturaFueraDeRango, 900n, REF, anyValue);

      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
      const lote = await cadena.obtenerLote(1);
      expect(lote.causaCuarentena).to.equal(Causa.TemperaturaFueraDeRango);
      expect(lote.cuarentenaEn).to.be.greaterThan(0n);
      expect(await cadena.totalLecturas(1)).to.equal(1n);
    });

    it("1.00 °C puts the batch in quarantine", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).registrarTemperatura(1, C(1), REF))
        .to.emit(cadena, "CuarentenaActivada")
        .withArgs(1n, Causa.TemperaturaFueraDeRango, 100n, REF, anyValue);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
    });

    it("8.01 °C (just above the limit) puts the batch in quarantine", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 801, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
    });

    it("1.99 °C (just below the limit) puts the batch in quarantine", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 199, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
    });

    it("negative temperatures (-1.50 °C) put the batch in quarantine", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, -150, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
      expect((await cadena.obtenerHistorialLecturas(1))[0].temperatura).to.equal(-150n);
    });

    it("quarantine happens after several valid readings", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 450, REF);
      await cadena.connect(transportista).registrarTemperatura(1, 610, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.EnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 1020, REF);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
      expect(await cadena.totalLecturas(1)).to.equal(3n);
    });

    it("rejects readings from accounts that are not the batch transporter", async function () {
      const { cadena, laboratorio, hospital, transportista2 } = await loadFixture(loteEnTransito);
      for (const cuenta of [laboratorio, hospital, transportista2]) {
        await expect(cadena.connect(cuenta).registrarTemperatura(1, 500, REF))
          .to.be.revertedWithCustomError(cadena, "NoEsTransportistaDelLote")
          .withArgs(1n, cuenta.address);
      }
    });

    it("rejects readings before the transport starts", async function () {
      const { cadena, transportista } = await loadFixture(loteConTransportista);
      await expect(cadena.connect(transportista).registrarTemperatura(1, 500, REF))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.Registrado);
    });

    it("rejects readings once the batch is quarantined", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 900, REF);
      await expect(cadena.connect(transportista).registrarTemperatura(1, 500, REF))
        .to.be.revertedWithCustomError(cadena, "LoteEnCuarentena")
        .withArgs(1n);
    });

    it("rejects readings once the batch has been received", async function () {
      const { cadena, transportista, hospital } = await loadFixture(loteEnTransito);
      await cadena.connect(hospital).registrarRecepcion(1);
      await expect(cadena.connect(transportista).registrarTemperatura(1, 500, REF))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.Recibido);
    });

    it("rejects readings for a nonexistent batch", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      await expect(cadena.connect(transportista).registrarTemperatura(2, 500, REF))
        .to.be.revertedWithCustomError(cadena, "LoteInexistente")
        .withArgs(2n);
    });
  });

  // -------------------------------------------------------- manual quarantine
  describe("activarCuarentena", function () {
    it("the laboratory can quarantine a registered batch, which can then not be dispatched", async function () {
      const { cadena, transportista } = await loadFixture(loteConTransportista);
      await expect(cadena.activarCuarentena(1, MOTIVO))
        .to.emit(cadena, "CuarentenaActivada")
        .withArgs(1n, Causa.Manual, 0n, MOTIVO, anyValue);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
      expect((await cadena.obtenerLote(1)).causaCuarentena).to.equal(Causa.Manual);

      await expect(cadena.connect(transportista).iniciarTransporte(1))
        .to.be.revertedWithCustomError(cadena, "LoteEnCuarentena")
        .withArgs(1n);
    });

    it("the laboratory can quarantine a batch in transit", async function () {
      const { cadena } = await loadFixture(loteEnTransito);
      await cadena.activarCuarentena(1, MOTIVO);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
    });

    it("cannot quarantine twice (duplicate operation)", async function () {
      const { cadena } = await loadFixture(loteEnTransito);
      await cadena.activarCuarentena(1, MOTIVO);
      await expect(cadena.activarCuarentena(1, MOTIVO))
        .to.be.revertedWithCustomError(cadena, "LoteEnCuarentena")
        .withArgs(1n);
    });

    it("cannot quarantine a batch that was already received", async function () {
      const { cadena, hospital } = await loadFixture(loteEnTransito);
      await cadena.connect(hospital).registrarRecepcion(1);
      await expect(cadena.activarCuarentena(1, MOTIVO))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.Recibido);
    });

    it("only the owning laboratory can activate quarantine", async function () {
      const { cadena, laboratorio2, transportista, hospital, LAB_ROLE } = await loadFixture(loteEnTransito);
      await cadena.grantRole(LAB_ROLE, laboratorio2.address);
      for (const cuenta of [laboratorio2, transportista, hospital]) {
        await expect(cadena.connect(cuenta).activarCuarentena(1, MOTIVO))
          .to.be.revertedWithCustomError(cadena, "NoEsLaboratorioDelLote")
          .withArgs(1n, cuenta.address);
      }
    });
  });

  // -------------------------------------------------------- hospital reception
  describe("registrarRecepcion", function () {
    it("the destination hospital receives a valid batch", async function () {
      const { cadena, transportista, hospital } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 500, REF);
      await expect(cadena.connect(hospital).registrarRecepcion(1))
        .to.emit(cadena, "RecepcionRegistrada")
        .withArgs(1n, hospital.address, anyValue);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Recibido);
      expect((await cadena.obtenerLote(1)).recibidoEn).to.be.greaterThan(0n);
    });

    it("rejects delivery of a batch quarantined by temperature", async function () {
      const { cadena, transportista, hospital } = await loadFixture(loteEnTransito);
      await cadena.connect(transportista).registrarTemperatura(1, 900, REF);
      await expect(cadena.connect(hospital).registrarRecepcion(1))
        .to.be.revertedWithCustomError(cadena, "LoteEnCuarentena")
        .withArgs(1n);
      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
    });

    it("rejects delivery of a batch quarantined manually", async function () {
      const { cadena, hospital } = await loadFixture(loteEnTransito);
      await cadena.activarCuarentena(1, MOTIVO);
      await expect(cadena.connect(hospital).registrarRecepcion(1)).to.be.revertedWithCustomError(
        cadena,
        "LoteEnCuarentena",
      );
    });

    it("only the destination hospital can register reception", async function () {
      const { cadena, laboratorio, transportista, extrano } = await loadFixture(loteEnTransito);
      for (const cuenta of [laboratorio, transportista, extrano]) {
        await expect(cadena.connect(cuenta).registrarRecepcion(1))
          .to.be.revertedWithCustomError(cadena, "NoEsHospitalDelLote")
          .withArgs(1n, cuenta.address);
      }
    });

    it("cannot receive a batch that is not in transit", async function () {
      const { cadena, hospital } = await loadFixture(loteConTransportista);
      await expect(cadena.connect(hospital).registrarRecepcion(1))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.Registrado);
    });

    it("cannot receive the same batch twice", async function () {
      const { cadena, hospital } = await loadFixture(loteEnTransito);
      await cadena.connect(hospital).registrarRecepcion(1);
      await expect(cadena.connect(hospital).registrarRecepcion(1))
        .to.be.revertedWithCustomError(cadena, "EstadoInvalido")
        .withArgs(1n, Estado.Recibido);
    });
  });

  // ------------------------------------------------------------ history/queries
  describe("Queries and history", function () {
    it("returns the full reading history in chronological order", async function () {
      const { cadena, transportista } = await loadFixture(loteEnTransito);
      const valores = [300, 450, 799];
      for (let i = 0; i < valores.length; i++) {
        await cadena.connect(transportista).registrarTemperatura(1, valores[i], ethers.id(`log-${i}`));
      }
      const historial = await cadena.obtenerHistorialLecturas(1);
      expect(historial.length).to.equal(3);
      for (let i = 0; i < valores.length; i++) {
        expect(historial[i].temperatura).to.equal(BigInt(valores[i]));
        expect(historial[i].registradaPor).to.equal(transportista.address);
        expect(historial[i].referenciaDatos).to.equal(ethers.id(`log-${i}`));
      }
      expect(historial[1].fecha).to.be.greaterThanOrEqual(historial[0].fecha);
      expect(await cadena.totalLecturas(1)).to.equal(3n);
    });

    it("an empty history is returned for a batch with no readings", async function () {
      const { cadena } = await loadFixture(loteConTransportista);
      expect((await cadena.obtenerHistorialLecturas(1)).length).to.equal(0);
    });

    it("consultarEstado returns NoRegistrado for unknown ids; detail queries revert", async function () {
      const { cadena } = await loadFixture(desplegar);
      expect(await cadena.consultarEstado(42)).to.equal(Estado.NoRegistrado);
      await expect(cadena.obtenerLote(42)).to.be.revertedWithCustomError(cadena, "LoteInexistente");
      await expect(cadena.obtenerHistorialLecturas(42)).to.be.revertedWithCustomError(cadena, "LoteInexistente");
    });

    it("temperaturaPermitida applies the inclusive range", async function () {
      const { cadena } = await loadFixture(desplegar);
      expect(await cadena.temperaturaPermitida(199)).to.equal(false);
      expect(await cadena.temperaturaPermitida(200)).to.equal(true);
      expect(await cadena.temperaturaPermitida(800)).to.equal(true);
      expect(await cadena.temperaturaPermitida(801)).to.equal(false);
    });
  });

  // ------------------------------------------------------------ roles/isolation
  describe("Roles and batch isolation", function () {
    it("a second laboratory manages only its own batches", async function () {
      const { cadena, laboratorio2, transportista, hospital, LAB_ROLE } = await loadFixture(loteConTransportista);
      await cadena.grantRole(LAB_ROLE, laboratorio2.address);
      await cadena.connect(laboratorio2).registrarLote("VAC-002", hospital.address);
      await cadena.connect(laboratorio2).autorizarTransportista(2, transportista.address);
      expect((await cadena.obtenerLote(2)).laboratorio).to.equal(laboratorio2.address);
      await expect(cadena.activarCuarentena(2, MOTIVO)).to.be.revertedWithCustomError(cadena, "NoEsLaboratorioDelLote");
    });

    it("a laboratory whose role is revoked can no longer manage its batches", async function () {
      const { cadena, laboratorio2, transportista, hospital, LAB_ROLE } = await loadFixture(desplegar);
      await cadena.grantRole(LAB_ROLE, laboratorio2.address);
      await cadena.connect(laboratorio2).registrarLote("VAC-009", hospital.address);
      await cadena.revokeRole(LAB_ROLE, laboratorio2.address);
      await expect(
        cadena.connect(laboratorio2).autorizarTransportista(1, transportista.address),
      ).to.be.revertedWithCustomError(cadena, "NoEsLaboratorioDelLote");
    });

    it("only the admin can grant the laboratory role", async function () {
      const { cadena, extrano, LAB_ROLE } = await loadFixture(desplegar);
      await expect(cadena.connect(extrano).grantRole(LAB_ROLE, extrano.address)).to.be.revertedWithCustomError(
        cadena,
        "AccessControlUnauthorizedAccount",
      );
    });

    it("quarantining one batch does not affect another", async function () {
      const { cadena, transportista, hospital } = await loadFixture(loteEnTransito);
      await cadena.registrarLote("VAC-002", hospital.address);
      await cadena.autorizarTransportista(2, transportista.address);
      await cadena.connect(transportista).iniciarTransporte(2);

      await cadena.connect(transportista).registrarTemperatura(1, 900, REF);
      await cadena.connect(transportista).registrarTemperatura(2, 500, REF);
      await cadena.connect(hospital).registrarRecepcion(2);

      expect(await cadena.consultarEstado(1)).to.equal(Estado.Cuarentena);
      expect(await cadena.consultarEstado(2)).to.equal(Estado.Recibido);
    });
  });

  // ------------------------------------------------------------- full lifecycle
  it("full valid lifecycle: register -> authorize -> start -> readings -> receive", async function () {
    const { cadena, transportista, hospital } = await loadFixture(desplegar);
    await cadena.registrarLote("VAC-100", hospital.address);
    await cadena.autorizarTransportista(1, transportista.address);
    await cadena.connect(transportista).iniciarTransporte(1);
    for (const t of [250, 400, 600, 780]) {
      await networkHelpers.time.increase(600); // 10 minutes between readings
      await cadena.connect(transportista).registrarTemperatura(1, t, REF);
    }
    await cadena.connect(hospital).registrarRecepcion(1);
    expect(await cadena.consultarEstado(1)).to.equal(Estado.Recibido);
    expect(await cadena.totalLecturas(1)).to.equal(4n);
  });
});
