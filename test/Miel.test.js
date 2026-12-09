import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { loadFixture } = networkHelpers;

// Mirrors Miel.EstadoLote
const Estado = {
  NoRegistrado: 0n,
  Registrado: 1n,
  ResultadosEnviados: 2n,
  Aprobado: 3n,
  Rechazado: 4n,
  Certificado: 5n,
};

// All values are scaled x100
const x100 = (v) => Math.round(v * 100);
const INFORME = ethers.id("lab-report-0001.pdf");

// A sample that passes all three thresholds
const OK = { humedad: x100(18), hmf: x100(25), delta: x100(-26) };

describe("Miel", function () {
  // ------------------------------------------------------------------ fixtures
  async function desplegar() {
    const [cooperativa, cooperativa2, laboratorio, laboratorio2, comprador, extrano] = await ethers.getSigners();
    const miel = await ethers.deployContract("Miel");
    const COOP_ROLE = await miel.COOPERATIVA_ROLE();
    const LAB_ROLE = await miel.LABORATORIO_ROLE();
    return { miel, cooperativa, cooperativa2, laboratorio, laboratorio2, comprador, extrano, COOP_ROLE, LAB_ROLE };
  }

  /** Laboratory authorized and batch 1 registered. */
  async function loteRegistrado() {
    const ctx = await desplegar();
    await ctx.miel.autorizarLaboratorio(ctx.laboratorio.address);
    await ctx.miel.registrarLote("MIEL-001");
    return ctx;
  }

  /** Helper: submit results and issue the assessment for batch 1. */
  async function evaluar(ctx, { humedad, hmf, delta }) {
    await ctx.miel.connect(ctx.laboratorio).enviarResultados(1, humedad, hmf, delta, INFORME);
    return ctx.miel.connect(ctx.laboratorio).emitirDictamen(1);
  }

  async function loteAprobado() {
    const ctx = await loteRegistrado();
    await evaluar(ctx, OK);
    return ctx;
  }

  // ---------------------------------------------------------------- deployment
  describe("Deployment", function () {
    it("grants admin and cooperative roles to the deployer; cooperative administers labs", async function () {
      const { miel, cooperativa, COOP_ROLE, LAB_ROLE } = await loadFixture(desplegar);
      expect(await miel.hasRole(await miel.DEFAULT_ADMIN_ROLE(), cooperativa.address)).to.equal(true);
      expect(await miel.hasRole(COOP_ROLE, cooperativa.address)).to.equal(true);
      expect(await miel.getRoleAdmin(LAB_ROLE)).to.equal(COOP_ROLE);
    });

    it("exposes thresholds as scaled integers (x100)", async function () {
      const { miel } = await loadFixture(desplegar);
      expect(await miel.HUMEDAD_MAXIMA()).to.equal(2000n);
      expect(await miel.HMF_MAXIMO()).to.equal(4000n);
      expect(await miel.DELTA_C13_MAXIMO()).to.equal(-2450n);
    });
  });

  // ------------------------------------------------------ laboratory authorization
  describe("autorizarLaboratorio / revocarLaboratorio", function () {
    it("the cooperative authorizes a laboratory", async function () {
      const { miel, cooperativa, laboratorio, LAB_ROLE } = await loadFixture(desplegar);
      await expect(miel.autorizarLaboratorio(laboratorio.address))
        .to.emit(miel, "LaboratorioAutorizado")
        .withArgs(laboratorio.address, cooperativa.address);
      expect(await miel.hasRole(LAB_ROLE, laboratorio.address)).to.equal(true);
    });

    it("rejects authorization by non-cooperative accounts", async function () {
      const { miel, laboratorio, extrano, COOP_ROLE } = await loadFixture(desplegar);
      await expect(miel.connect(extrano).autorizarLaboratorio(laboratorio.address))
        .to.be.revertedWithCustomError(miel, "AccessControlUnauthorizedAccount")
        .withArgs(extrano.address, COOP_ROLE);
    });

    it("rejects zero address and duplicate authorization", async function () {
      const { miel, laboratorio } = await loadFixture(desplegar);
      await expect(miel.autorizarLaboratorio(ethers.ZeroAddress)).to.be.revertedWithCustomError(miel, "DireccionInvalida");
      await miel.autorizarLaboratorio(laboratorio.address);
      await expect(miel.autorizarLaboratorio(laboratorio.address))
        .to.be.revertedWithCustomError(miel, "YaAutorizado")
        .withArgs(laboratorio.address);
    });

    it("revokes a laboratory, which then cannot submit results", async function () {
      const { miel, cooperativa, laboratorio, LAB_ROLE } = await loadFixture(loteRegistrado);
      await expect(miel.revocarLaboratorio(laboratorio.address))
        .to.emit(miel, "LaboratorioRevocado")
        .withArgs(laboratorio.address, cooperativa.address);
      await expect(miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME))
        .to.be.revertedWithCustomError(miel, "AccessControlUnauthorizedAccount")
        .withArgs(laboratorio.address, LAB_ROLE);
    });

    it("rejects revoking an account that is not a laboratory", async function () {
      const { miel, extrano } = await loadFixture(desplegar);
      await expect(miel.revocarLaboratorio(extrano.address))
        .to.be.revertedWithCustomError(miel, "NoAutorizado")
        .withArgs(extrano.address);
    });

    it("a laboratory cannot authorize other laboratories", async function () {
      const { miel, laboratorio, laboratorio2 } = await loadFixture(loteRegistrado);
      await expect(miel.connect(laboratorio).autorizarLaboratorio(laboratorio2.address)).to.be.revertedWithCustomError(
        miel,
        "AccessControlUnauthorizedAccount",
      );
      await expect(
        miel.connect(laboratorio).grantRole(await miel.LABORATORIO_ROLE(), laboratorio2.address),
      ).to.be.revertedWithCustomError(miel, "AccessControlUnauthorizedAccount");
    });
  });

  // -------------------------------------------------------------- registration
  describe("registrarLote", function () {
    it("registers a batch and records it in the history", async function () {
      const { miel, cooperativa } = await loadFixture(desplegar);
      await expect(miel.registrarLote("MIEL-001"))
        .to.emit(miel, "LoteRegistrado")
        .withArgs(1n, "MIEL-001", cooperativa.address);
      expect(await miel.totalLotes()).to.equal(1n);
      expect(await miel.consultarEstado(1)).to.equal(Estado.Registrado);
      const lote = await miel.obtenerLote(1);
      expect(lote.cooperativa).to.equal(cooperativa.address);
      expect(lote.laboratorio).to.equal(ethers.ZeroAddress);
      const historial = await miel.obtenerHistorial(1);
      expect(historial.length).to.equal(1);
      expect(historial[0].estado).to.equal(Estado.Registrado);
    });

    it("rejects non-cooperative accounts (including laboratories and buyers)", async function () {
      const { miel, laboratorio, comprador } = await loadFixture(loteRegistrado);
      for (const cuenta of [laboratorio, comprador]) {
        await expect(miel.connect(cuenta).registrarLote("MIEL-X")).to.be.revertedWithCustomError(
          miel,
          "AccessControlUnauthorizedAccount",
        );
      }
    });

    it("rejects an empty code and a duplicate code", async function () {
      const { miel } = await loadFixture(loteRegistrado);
      await expect(miel.registrarLote("")).to.be.revertedWithCustomError(miel, "CodigoInvalido");
      await expect(miel.registrarLote("MIEL-001"))
        .to.be.revertedWithCustomError(miel, "CodigoDuplicado")
        .withArgs("MIEL-001");
    });
  });

  // ----------------------------------------------------------- submit results
  describe("enviarResultados", function () {
    it("an authorized laboratory submits results; values are stored scaled", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      await expect(miel.connect(laboratorio).enviarResultados(1, 1875, 3240, -2510, INFORME))
        .to.emit(miel, "ResultadosEnviados")
        .withArgs(1n, laboratorio.address, 1875n, 3240n, -2510n, INFORME);

      expect(await miel.consultarEstado(1)).to.equal(Estado.ResultadosEnviados);
      const r = await miel.obtenerResultados(1);
      expect(r.humedad).to.equal(1875n); // 18.75 %
      expect(r.hmf).to.equal(3240n); // 32.40 mg/kg
      expect(r.deltaC13).to.equal(-2510n); // -25.10 ‰
      expect(r.referenciaInforme).to.equal(INFORME);
      expect((await miel.obtenerLote(1)).laboratorio).to.equal(laboratorio.address);
    });

    it("rejects accounts without LABORATORIO_ROLE", async function () {
      const { miel, cooperativa, comprador, LAB_ROLE } = await loadFixture(loteRegistrado);
      for (const cuenta of [cooperativa, comprador]) {
        await expect(miel.connect(cuenta).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME))
          .to.be.revertedWithCustomError(miel, "AccessControlUnauthorizedAccount")
          .withArgs(cuenta.address, LAB_ROLE);
      }
    });

    it("results can be submitted only once (by any lab)", async function () {
      const { miel, laboratorio, laboratorio2 } = await loadFixture(loteRegistrado);
      await miel.autorizarLaboratorio(laboratorio2.address);
      await miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME);
      for (const cuenta of [laboratorio, laboratorio2]) {
        await expect(miel.connect(cuenta).enviarResultados(1, 1000, 1000, -3000, INFORME))
          .to.be.revertedWithCustomError(miel, "EstadoInvalido")
          .withArgs(1n, Estado.ResultadosEnviados);
      }
    });

    it("rejects a nonexistent batch", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      await expect(miel.connect(laboratorio).enviarResultados(7, OK.humedad, OK.hmf, OK.delta, INFORME))
        .to.be.revertedWithCustomError(miel, "LoteInexistente")
        .withArgs(7n);
    });

    it("rejects physically impossible moisture (> 100 %)", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      await expect(miel.connect(laboratorio).enviarResultados(1, 10001, OK.hmf, OK.delta, INFORME))
        .to.be.revertedWithCustomError(miel, "HumedadFueraDeRangoFisico")
        .withArgs(10001n);
      // 100.00 % is accepted as input (and will simply be rejected by the assessment)
      await miel.connect(laboratorio).enviarResultados(1, 10000, OK.hmf, OK.delta, INFORME);
    });
  });

  // ------------------------------------------------------- evaluate parameters
  describe("evaluarParametros (pure)", function () {
    it("all parameters within limits -> approved", async function () {
      const { miel } = await loadFixture(desplegar);
      const r = await miel.evaluarParametros(OK.humedad, OK.hmf, OK.delta);
      expect([...r]).to.deep.equal([true, true, true, true]);
    });

    it("exact boundaries are inclusive (20.00 %, 40.00 mg/kg, -24.50 ‰)", async function () {
      const { miel } = await loadFixture(desplegar);
      const r = await miel.evaluarParametros(2000, 4000, -2450);
      expect([...r]).to.deep.equal([true, true, true, true]);
    });

    it("each parameter fails individually just past its limit", async function () {
      const { miel } = await loadFixture(desplegar);
      expect([...(await miel.evaluarParametros(2001, 4000, -2450))]).to.deep.equal([false, true, true, false]);
      expect([...(await miel.evaluarParametros(2000, 4001, -2450))]).to.deep.equal([true, false, true, false]);
      expect([...(await miel.evaluarParametros(2000, 4000, -2449))]).to.deep.equal([true, true, false, false]);
    });
  });

  // --------------------------------------------------------- issue assessment
  describe("emitirDictamen", function () {
    it("all three parameters within limits -> Aprobado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await expect(evaluar(ctx, OK)).to.emit(ctx.miel, "DictamenEmitido").withArgs(1n, true, true, true, true);
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Aprobado);
      const d = await ctx.miel.obtenerDictamen(1);
      expect(d.aprobado).to.equal(true);
      expect(d.emitidoEn).to.be.greaterThan(0n);
    });

    it("exact boundary values -> Aprobado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await evaluar(ctx, { humedad: 2000, hmf: 4000, delta: -2450 });
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Aprobado);
    });

    it("moisture above 20 % (20.01 %) -> Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await expect(evaluar(ctx, { ...OK, humedad: 2001 }))
        .to.emit(ctx.miel, "DictamenEmitido")
        .withArgs(1n, false, false, true, true);
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Rechazado);
    });

    it("HMF above 40 mg/kg (40.01) -> Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await expect(evaluar(ctx, { ...OK, hmf: 4001 }))
        .to.emit(ctx.miel, "DictamenEmitido")
        .withArgs(1n, false, true, false, true);
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Rechazado);
    });

    it("carbon isotope delta above -24.5 ‰ (-24.49) -> Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await expect(evaluar(ctx, { ...OK, delta: -2449 }))
        .to.emit(ctx.miel, "DictamenEmitido")
        .withArgs(1n, false, true, true, false);
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Rechazado);
    });

    it("carbon isotope delta well above the limit (-20.00 ‰) -> Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await evaluar(ctx, { ...OK, delta: -2000 });
      expect(await ctx.miel.consultarEstado(1)).to.equal(Estado.Rechazado);
    });

    it("all three parameters failing -> Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await expect(evaluar(ctx, { humedad: 2500, hmf: 6000, delta: -1500 }))
        .to.emit(ctx.miel, "DictamenEmitido")
        .withArgs(1n, false, false, false, false);
    });

    it("cannot be issued before results are submitted", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      // No lab is bound to the batch yet, so the caller is not "the lab of the batch"
      await expect(miel.connect(laboratorio).emitirDictamen(1))
        .to.be.revertedWithCustomError(miel, "NoEsLaboratorioDelLote")
        .withArgs(1n, laboratorio.address);
    });

    it("only the laboratory that submitted the results can issue it", async function () {
      const { miel, laboratorio, laboratorio2, cooperativa, comprador } = await loadFixture(loteRegistrado);
      await miel.autorizarLaboratorio(laboratorio2.address);
      await miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME);
      for (const cuenta of [laboratorio2, cooperativa, comprador]) {
        await expect(miel.connect(cuenta).emitirDictamen(1))
          .to.be.revertedWithCustomError(miel, "NoEsLaboratorioDelLote")
          .withArgs(1n, cuenta.address);
      }
    });

    it("a lab revoked after submitting results can no longer issue the assessment", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      await miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME);
      await miel.revocarLaboratorio(laboratorio.address);
      await expect(miel.connect(laboratorio).emitirDictamen(1)).to.be.revertedWithCustomError(
        miel,
        "NoEsLaboratorioDelLote",
      );
    });

    it("the assessment is final: it cannot be issued twice", async function () {
      const ctx = await loadFixture(loteAprobado);
      await expect(ctx.miel.connect(ctx.laboratorio).emitirDictamen(1))
        .to.be.revertedWithCustomError(ctx.miel, "EstadoInvalido")
        .withArgs(1n, Estado.Aprobado);
    });

    it("a rejected batch cannot be re-tested", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await evaluar(ctx, { ...OK, humedad: 2200 });
      await expect(ctx.miel.connect(ctx.laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME))
        .to.be.revertedWithCustomError(ctx.miel, "EstadoInvalido")
        .withArgs(1n, Estado.Rechazado);
      await expect(ctx.miel.connect(ctx.laboratorio).emitirDictamen(1))
        .to.be.revertedWithCustomError(ctx.miel, "EstadoInvalido")
        .withArgs(1n, Estado.Rechazado);
    });
  });

  // ------------------------------------------------------------ certification
  describe("certificarLote / obtenerCertificado", function () {
    it("certifies an approved batch and returns the certificate", async function () {
      const { miel, laboratorio } = await loadFixture(loteAprobado);
      await expect(miel.connect(laboratorio).certificarLote(1)).to.emit(miel, "LoteCertificado");

      expect(await miel.consultarEstado(1)).to.equal(Estado.Certificado);
      expect(await miel.estaCertificado(1)).to.equal(true);
      expect(await miel.totalCertificados()).to.equal(1n);

      const cert = await miel.obtenerCertificado(1);
      expect(cert.numero).to.equal(1n);
      expect(cert.loteId).to.equal(1n);
      expect(cert.laboratorio).to.equal(laboratorio.address);
      expect(cert.huella).to.not.equal(ethers.ZeroHash);
      expect(cert.emitidoEn).to.be.greaterThan(0n);
    });

    it("the certificate fingerprint matches the certified data", async function () {
      const { miel, laboratorio } = await loadFixture(loteAprobado);
      await miel.connect(laboratorio).certificarLote(1);
      const esperada = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(
          ["address", "uint256", "string", "address", "uint16", "uint32", "int32", "bytes32"],
          [await miel.getAddress(), 1n, "MIEL-001", laboratorio.address, OK.humedad, OK.hmf, OK.delta, INFORME],
        ),
      );
      expect((await miel.obtenerCertificado(1)).huella).to.equal(esperada);
    });

    it("attempting to certify a rejected batch reverts", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await evaluar(ctx, { ...OK, hmf: 4500 });
      await expect(ctx.miel.connect(ctx.laboratorio).certificarLote(1))
        .to.be.revertedWithCustomError(ctx.miel, "LoteRechazado")
        .withArgs(1n);
      expect(await ctx.miel.estaCertificado(1)).to.equal(false);
      await expect(ctx.miel.obtenerCertificado(1))
        .to.be.revertedWithCustomError(ctx.miel, "SinCertificado")
        .withArgs(1n);
    });

    it("cannot certify before the assessment", async function () {
      const { miel, laboratorio } = await loadFixture(loteRegistrado);
      await miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME);
      await expect(miel.connect(laboratorio).certificarLote(1))
        .to.be.revertedWithCustomError(miel, "EstadoInvalido")
        .withArgs(1n, Estado.ResultadosEnviados);
    });

    it("cannot certify twice", async function () {
      const { miel, laboratorio } = await loadFixture(loteAprobado);
      await miel.connect(laboratorio).certificarLote(1);
      await expect(miel.connect(laboratorio).certificarLote(1))
        .to.be.revertedWithCustomError(miel, "EstadoInvalido")
        .withArgs(1n, Estado.Certificado);
      expect(await miel.totalCertificados()).to.equal(1n);
    });

    it("only the laboratory of the batch can certify", async function () {
      const { miel, laboratorio2, cooperativa, comprador } = await loadFixture(loteAprobado);
      await miel.autorizarLaboratorio(laboratorio2.address);
      for (const cuenta of [laboratorio2, cooperativa, comprador]) {
        await expect(miel.connect(cuenta).certificarLote(1))
          .to.be.revertedWithCustomError(miel, "NoEsLaboratorioDelLote")
          .withArgs(1n, cuenta.address);
      }
    });

    it("obtenerCertificado reverts for an approved but not yet certified batch", async function () {
      const { miel } = await loadFixture(loteAprobado);
      await expect(miel.obtenerCertificado(1)).to.be.revertedWithCustomError(miel, "SinCertificado");
    });
  });

  // ----------------------------------------------------------- buyer / history
  describe("Buyer queries and history", function () {
    it("a buyer (no role) can read status, results, assessment, certificate and history", async function () {
      const { miel, laboratorio, comprador } = await loadFixture(loteAprobado);
      await miel.connect(laboratorio).certificarLote(1);
      const m = miel.connect(comprador);
      expect(await m.consultarEstado(1)).to.equal(Estado.Certificado);
      expect(await m.estaCertificado(1)).to.equal(true);
      expect((await m.obtenerResultados(1)).humedad).to.equal(BigInt(OK.humedad));
      expect((await m.obtenerDictamen(1)).aprobado).to.equal(true);
      expect((await m.obtenerCertificado(1)).numero).to.equal(1n);
    });

    it("history records every transition with its actor", async function () {
      const { miel, cooperativa, laboratorio } = await loadFixture(loteAprobado);
      await miel.connect(laboratorio).certificarLote(1);
      const h = await miel.obtenerHistorial(1);
      expect(h.map((e) => e.estado)).to.deep.equal([
        Estado.Registrado,
        Estado.ResultadosEnviados,
        Estado.Aprobado,
        Estado.Certificado,
      ]);
      expect(h.map((e) => e.actor)).to.deep.equal([
        cooperativa.address,
        laboratorio.address,
        laboratorio.address,
        laboratorio.address,
      ]);
    });

    it("history of a rejected batch ends in Rechazado", async function () {
      const ctx = await loadFixture(loteRegistrado);
      await evaluar(ctx, { ...OK, humedad: 2100 });
      const h = await ctx.miel.obtenerHistorial(1);
      expect(h[h.length - 1].estado).to.equal(Estado.Rechazado);
    });

    it("unknown batches: status NoRegistrado, detail queries revert", async function () {
      const { miel } = await loadFixture(desplegar);
      expect(await miel.consultarEstado(3)).to.equal(Estado.NoRegistrado);
      expect(await miel.estaCertificado(3)).to.equal(false);
      await expect(miel.obtenerHistorial(3)).to.be.revertedWithCustomError(miel, "LoteInexistente");
      await expect(miel.obtenerCertificado(3)).to.be.revertedWithCustomError(miel, "LoteInexistente");
    });
  });

  // ---------------------------------------------------------------- isolation
  it("batches are independent: one certified, one rejected, certificates numbered sequentially", async function () {
    const { miel, laboratorio, laboratorio2 } = await loadFixture(loteRegistrado);
    await miel.autorizarLaboratorio(laboratorio2.address);
    await miel.registrarLote("MIEL-002");
    await miel.registrarLote("MIEL-003");

    await miel.connect(laboratorio).enviarResultados(1, OK.humedad, OK.hmf, OK.delta, INFORME);
    await miel.connect(laboratorio2).enviarResultados(2, 2300, OK.hmf, OK.delta, INFORME);
    await miel.connect(laboratorio2).enviarResultados(3, OK.humedad, OK.hmf, OK.delta, INFORME);
    await miel.connect(laboratorio).emitirDictamen(1);
    await miel.connect(laboratorio2).emitirDictamen(2);
    await miel.connect(laboratorio2).emitirDictamen(3);
    await miel.connect(laboratorio2).certificarLote(3);
    await miel.connect(laboratorio).certificarLote(1);

    expect(await miel.consultarEstado(2)).to.equal(Estado.Rechazado);
    expect((await miel.obtenerCertificado(3)).numero).to.equal(1n);
    expect((await miel.obtenerCertificado(1)).numero).to.equal(2n);
  });
});
