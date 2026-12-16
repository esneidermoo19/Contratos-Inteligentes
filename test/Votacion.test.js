import { expect } from "chai";
import { network } from "hardhat";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";

const { ethers, networkHelpers } = await network.create();
const { loadFixture, time } = networkHelpers;

// Mirrors Votacion.EstadoProceso
const Estado = { NoExiste: 0n, Creado: 1n, Abierto: 2n, Cerrado: 3n };
const OPCIONES = ["Propuesta A", "Propuesta B", "Propuesta C"];

/** Builds the off-chain eligibility tree exactly as the organizer would. */
function construirArbol(direcciones) {
  return StandardMerkleTree.of(
    direcciones.map((d) => [d]),
    ["address"],
  );
}
const prueba = (arbol, direccion) => arbol.getProof([direccion]);

describe("Votacion", function () {
  // ------------------------------------------------------------------ fixtures
  async function desplegar() {
    const signers = await ethers.getSigners();
    const [organizador, organizador2, v1, v2, v3, v4, extrano, observador] = signers;
    const votacion = await ethers.deployContract("Votacion");
    const ORG_ROLE = await votacion.ORGANIZADOR_ROLE();

    const elegibles = [v1, v2, v3, v4].map((s) => s.address);
    const arbol = construirArbol(elegibles);

    const ahora = await time.latest();
    const inicio = ahora + 100;
    const fin = ahora + 3600;

    return { votacion, organizador, organizador2, v1, v2, v3, v4, extrano, observador, ORG_ROLE, arbol, inicio, fin };
  }

  /** Process 1 created (not yet open). */
  async function procesoCreado() {
    const ctx = await desplegar();
    await ctx.votacion.crearProceso("Eleccion 2026", OPCIONES, ctx.arbol.root, 4, ctx.inicio, ctx.fin);
    return ctx;
  }

  /** Process 1 open and inside its voting period. */
  async function procesoEnCurso() {
    const ctx = await procesoCreado();
    await ctx.votacion.abrirVotacion(1);
    await time.increaseTo(ctx.inicio);
    return ctx;
  }

  const votar = (ctx, votante, opcion, arbol = ctx.arbol) =>
    ctx.votacion.connect(votante).emitirVoto(1, opcion, prueba(arbol, votante.address));

  // ---------------------------------------------------------------- deployment
  describe("Deployment", function () {
    it("grants admin and organizer roles to the deployer", async function () {
      const { votacion, organizador, ORG_ROLE } = await loadFixture(desplegar);
      expect(await votacion.hasRole(await votacion.DEFAULT_ADMIN_ROLE(), organizador.address)).to.equal(true);
      expect(await votacion.hasRole(ORG_ROLE, organizador.address)).to.equal(true);
      expect(await votacion.totalProcesos()).to.equal(0n);
    });
  });

  // -------------------------------------------------------------- creation
  describe("crearProceso", function () {
    it("creates a process with options, voter root and period", async function () {
      const { votacion, organizador, arbol, inicio, fin } = await loadFixture(desplegar);
      await expect(votacion.crearProceso("Eleccion 2026", OPCIONES, arbol.root, 4, inicio, fin))
        .to.emit(votacion, "ProcesoCreado")
        .withArgs(1n, organizador.address, "Eleccion 2026", inicio, fin)
        .and.to.emit(votacion, "VotantesAutorizados")
        .withArgs(1n, arbol.root, 4n);

      const p = await votacion.obtenerProceso(1);
      expect(p.titulo).to.equal("Eleccion 2026");
      expect(p.organizador).to.equal(organizador.address);
      expect(p.raizVotantes).to.equal(arbol.root);
      expect(p.totalElegibles).to.equal(4n);
      expect(p.estado).to.equal(Estado.Creado);
      expect(await votacion.obtenerOpciones(1)).to.deep.equal(OPCIONES);
    });

    it("rejects accounts without ORGANIZADOR_ROLE", async function () {
      const { votacion, extrano, arbol, inicio, fin, ORG_ROLE } = await loadFixture(desplegar);
      await expect(votacion.connect(extrano).crearProceso("X", OPCIONES, arbol.root, 4, inicio, fin))
        .to.be.revertedWithCustomError(votacion, "AccessControlUnauthorizedAccount")
        .withArgs(extrano.address, ORG_ROLE);
    });

    it("validates title, options, root and period", async function () {
      const { votacion, arbol, inicio, fin } = await loadFixture(desplegar);
      const r = arbol.root;
      await expect(votacion.crearProceso("", OPCIONES, r, 4, inicio, fin)).to.be.revertedWithCustomError(
        votacion,
        "TituloInvalido",
      );
      await expect(votacion.crearProceso("X", ["Solo una"], r, 4, inicio, fin))
        .to.be.revertedWithCustomError(votacion, "NumeroDeOpcionesInvalido")
        .withArgs(1n);
      const muchas = Array.from({ length: 21 }, (_, i) => `Op ${i}`);
      await expect(votacion.crearProceso("X", muchas, r, 4, inicio, fin))
        .to.be.revertedWithCustomError(votacion, "NumeroDeOpcionesInvalido")
        .withArgs(21n);
      await expect(votacion.crearProceso("X", ["A", ""], r, 4, inicio, fin))
        .to.be.revertedWithCustomError(votacion, "OpcionVacia")
        .withArgs(1n);
      await expect(votacion.crearProceso("X", OPCIONES, ethers.ZeroHash, 4, inicio, fin)).to.be.revertedWithCustomError(
        votacion,
        "RaizInvalida",
      );
      await expect(votacion.crearProceso("X", OPCIONES, r, 4, fin, inicio)).to.be.revertedWithCustomError(
        votacion,
        "PeriodoInvalido",
      );
      await expect(votacion.crearProceso("X", OPCIONES, r, 4, inicio, inicio)).to.be.revertedWithCustomError(
        votacion,
        "PeriodoInvalido",
      );
      const pasado = (await time.latest()) - 10;
      await expect(votacion.crearProceso("X", OPCIONES, r, 4, pasado - 100, pasado)).to.be.revertedWithCustomError(
        votacion,
        "PeriodoInvalido",
      );
    });

    it("accepts exactly 20 options (upper bound)", async function () {
      const { votacion, arbol, inicio, fin } = await loadFixture(desplegar);
      const veinte = Array.from({ length: 20 }, (_, i) => `Op ${i}`);
      await votacion.crearProceso("X", veinte, arbol.root, 4, inicio, fin);
      expect((await votacion.obtenerOpciones(1)).length).to.equal(20);
    });
  });

  // ----------------------------------------------------- voter authorization
  describe("autorizarVotantes", function () {
    it("replaces the voter group before opening; old members lose eligibility", async function () {
      const ctx = await loadFixture(procesoCreado);
      const { votacion, v1, v2, extrano } = ctx;
      const nuevoArbol = construirArbol([v2.address, extrano.address]);
      await expect(votacion.autorizarVotantes(1, nuevoArbol.root, 2))
        .to.emit(votacion, "VotantesAutorizados")
        .withArgs(1n, nuevoArbol.root, 2n);

      await votacion.abrirVotacion(1);
      await time.increaseTo(ctx.inicio);
      // v1 was in the old tree only
      await expect(votar(ctx, v1, 0))
        .to.be.revertedWithCustomError(votacion, "VotanteNoAutorizado")
        .withArgs(1n, v1.address);
      await votar(ctx, extrano, 1, nuevoArbol);
      expect(await votacion.haVotado(1, extrano.address)).to.equal(true);
    });

    it("the voter group is frozen once the process is open", async function () {
      const { votacion, arbol } = await loadFixture(procesoEnCurso);
      await expect(votacion.autorizarVotantes(1, arbol.root, 4))
        .to.be.revertedWithCustomError(votacion, "EstadoInvalido")
        .withArgs(1n, Estado.Abierto);
    });

    it("only the organizer of the process can change it; zero root rejected", async function () {
      const { votacion, organizador2, extrano, arbol, ORG_ROLE } = await loadFixture(procesoCreado);
      await votacion.grantRole(ORG_ROLE, organizador2.address);
      for (const cuenta of [organizador2, extrano]) {
        await expect(votacion.connect(cuenta).autorizarVotantes(1, arbol.root, 4))
          .to.be.revertedWithCustomError(votacion, "NoEsOrganizador")
          .withArgs(1n, cuenta.address);
      }
      await expect(votacion.autorizarVotantes(1, ethers.ZeroHash, 0)).to.be.revertedWithCustomError(
        votacion,
        "RaizInvalida",
      );
    });
  });

  // ------------------------------------------------------------------ open
  describe("abrirVotacion", function () {
    it("the organizer opens the process", async function () {
      const { votacion } = await loadFixture(procesoCreado);
      await expect(votacion.abrirVotacion(1)).to.emit(votacion, "VotacionAbierta").withArgs(1n);
      expect(await votacion.consultarEstado(1)).to.equal(Estado.Abierto);
    });

    it("cannot be opened twice, by others, or after the period ended", async function () {
      const { votacion, organizador2, fin, ORG_ROLE } = await loadFixture(procesoCreado);
      await votacion.grantRole(ORG_ROLE, organizador2.address);
      await expect(votacion.connect(organizador2).abrirVotacion(1)).to.be.revertedWithCustomError(
        votacion,
        "NoEsOrganizador",
      );

      const snapshot = await networkHelpers.takeSnapshot();
      await time.increaseTo(fin + 1);
      await expect(votacion.abrirVotacion(1))
        .to.be.revertedWithCustomError(votacion, "PeriodoFinalizado")
        .withArgs(1n, fin);
      await snapshot.restore();

      await votacion.abrirVotacion(1);
      await expect(votacion.abrirVotacion(1))
        .to.be.revertedWithCustomError(votacion, "EstadoInvalido")
        .withArgs(1n, Estado.Abierto);
    });

    it("rejects unknown processes", async function () {
      const { votacion } = await loadFixture(desplegar);
      await expect(votacion.abrirVotacion(9)).to.be.revertedWithCustomError(votacion, "ProcesoInexistente").withArgs(9n);
    });
  });

  // ------------------------------------------------------------------ voting
  describe("emitirVoto", function () {
    it("an authorized voter casts a vote", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await expect(votar(ctx, ctx.v1, 2)).to.emit(ctx.votacion, "VotoEmitido").withArgs(1n, ctx.v1.address, 2n);
      expect(await ctx.votacion.haVotado(1, ctx.v1.address)).to.equal(true);
      expect(await ctx.votacion.haVotado(1, ctx.v2.address)).to.equal(false);
      expect(await ctx.votacion.totalVotos(1)).to.equal(1n);
    });

    it("an unauthorized voter (not in the group) is rejected", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      // A tree that contains the outsider produces a valid-looking proof, but not for the stored root
      const otroArbol = construirArbol([ctx.extrano.address, ctx.observador.address]);
      await expect(ctx.votacion.connect(ctx.extrano).emitirVoto(1, 0, prueba(otroArbol, ctx.extrano.address)))
        .to.be.revertedWithCustomError(ctx.votacion, "VotanteNoAutorizado")
        .withArgs(1n, ctx.extrano.address);
      await expect(ctx.votacion.connect(ctx.extrano).emitirVoto(1, 0, []))
        .to.be.revertedWithCustomError(ctx.votacion, "VotanteNoAutorizado")
        .withArgs(1n, ctx.extrano.address);
    });

    it("a stolen proof cannot be used by another account", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      const pruebaDeV1 = prueba(ctx.arbol, ctx.v1.address);
      await expect(ctx.votacion.connect(ctx.extrano).emitirVoto(1, 0, pruebaDeV1)).to.be.revertedWithCustomError(
        ctx.votacion,
        "VotanteNoAutorizado",
      );
      // v1 can still use its own proof
      await ctx.votacion.connect(ctx.v1).emitirVoto(1, 0, pruebaDeV1);
    });

    it("a second vote from the same identity is rejected (same or different option)", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 0);
      for (const opcion of [0, 1]) {
        await expect(votar(ctx, ctx.v1, opcion))
          .to.be.revertedWithCustomError(ctx.votacion, "VotoDuplicado")
          .withArgs(1n, ctx.v1.address);
      }
      expect(await ctx.votacion.totalVotos(1)).to.equal(1n);
    });

    it("rejects a nonexistent option", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await expect(votar(ctx, ctx.v1, 3))
        .to.be.revertedWithCustomError(ctx.votacion, "OpcionInexistente")
        .withArgs(1n, 3n);
    });

    it("rejects votes while the process is not open", async function () {
      const ctx = await loadFixture(procesoCreado);
      await time.increaseTo(ctx.inicio);
      await expect(votar(ctx, ctx.v1, 0))
        .to.be.revertedWithCustomError(ctx.votacion, "EstadoInvalido")
        .withArgs(1n, Estado.Creado);
    });

    it("rejects votes before the period starts even if open", async function () {
      const ctx = await loadFixture(procesoCreado);
      await ctx.votacion.abrirVotacion(1);
      await expect(votar(ctx, ctx.v1, 0)).to.be.revertedWithCustomError(ctx.votacion, "FueraDelPeriodo");
    });

    it("accepts a vote at exactly `inicio` and at exactly `fin`", async function () {
      const ctx = await loadFixture(procesoCreado);
      await ctx.votacion.abrirVotacion(1);
      await time.setNextBlockTimestamp(ctx.inicio);
      await votar(ctx, ctx.v1, 0);
      await time.setNextBlockTimestamp(ctx.fin);
      await votar(ctx, ctx.v2, 1);
      expect(await ctx.votacion.totalVotos(1)).to.equal(2n);
    });

    it("rejects votes after the period ends (fin + 1)", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.setNextBlockTimestamp(ctx.fin + 1);
      await expect(votar(ctx, ctx.v1, 0))
        .to.be.revertedWithCustomError(ctx.votacion, "FueraDelPeriodo")
        .withArgs(1n, BigInt(ctx.fin + 1));
    });

    it("rejects votes in a closed process", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.cerrarVotacion(1);
      await expect(votar(ctx, ctx.v1, 0))
        .to.be.revertedWithCustomError(ctx.votacion, "EstadoInvalido")
        .withArgs(1n, Estado.Cerrado);
    });

    it("the same identity can vote once in each different process", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      const ahora = await time.latest();
      await ctx.votacion.crearProceso("Consulta 2", ["Si", "No"], ctx.arbol.root, 4, ahora, ahora + 1000);
      await ctx.votacion.abrirVotacion(2);
      const p = prueba(ctx.arbol, ctx.v1.address);
      await ctx.votacion.connect(ctx.v1).emitirVoto(1, 0, p);
      await ctx.votacion.connect(ctx.v1).emitirVoto(2, 1, p);
      expect(await ctx.votacion.haVotado(1, ctx.v1.address)).to.equal(true);
      expect(await ctx.votacion.haVotado(2, ctx.v1.address)).to.equal(true);
      await expect(ctx.votacion.connect(ctx.v1).emitirVoto(2, 0, p)).to.be.revertedWithCustomError(
        ctx.votacion,
        "VotoDuplicado",
      );
    });
  });

  // ------------------------------------------------------------------ close
  describe("cerrarVotacion", function () {
    it("cannot close before or at `fin`; can close after it", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await expect(ctx.votacion.cerrarVotacion(1))
        .to.be.revertedWithCustomError(ctx.votacion, "PeriodoNoFinalizado")
        .withArgs(1n, ctx.fin);

      await time.setNextBlockTimestamp(ctx.fin);
      await expect(ctx.votacion.cerrarVotacion(1)).to.be.revertedWithCustomError(ctx.votacion, "PeriodoNoFinalizado");

      await time.setNextBlockTimestamp(ctx.fin + 10);
      await expect(ctx.votacion.cerrarVotacion(1)).to.emit(ctx.votacion, "VotacionCerrada").withArgs(1n, 0n);
      expect(await ctx.votacion.consultarEstado(1)).to.equal(Estado.Cerrado);
    });

    it("only the organizer of the process can close it", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.increaseTo(ctx.fin + 1);
      for (const cuenta of [ctx.v1, ctx.observador]) {
        await expect(ctx.votacion.connect(cuenta).cerrarVotacion(1))
          .to.be.revertedWithCustomError(ctx.votacion, "NoEsOrganizador")
          .withArgs(1n, cuenta.address);
      }
    });

    it("an organizer whose role was revoked can no longer manage the process", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.revokeRole(ctx.ORG_ROLE, ctx.organizador.address);
      await expect(ctx.votacion.cerrarVotacion(1)).to.be.revertedWithCustomError(ctx.votacion, "NoEsOrganizador");
    });

    it("cannot close twice or close a process that was never opened", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.cerrarVotacion(1);
      await expect(ctx.votacion.cerrarVotacion(1))
        .to.be.revertedWithCustomError(ctx.votacion, "EstadoInvalido")
        .withArgs(1n, Estado.Cerrado);

      const ahora = await time.latest();
      await ctx.votacion.crearProceso("Nunca abierto", ["Si", "No"], ctx.arbol.root, 4, ahora, ahora + 50);
      await time.increase(100);
      await expect(ctx.votacion.cerrarVotacion(2))
        .to.be.revertedWithCustomError(ctx.votacion, "EstadoInvalido")
        .withArgs(2n, Estado.Creado);
    });
  });

  // ---------------------------------------------------------------- results
  describe("obtenerResultados", function () {
    it("results are not available before closing", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 0);
      await expect(ctx.votacion.obtenerResultados(1))
        .to.be.revertedWithCustomError(ctx.votacion, "ResultadosNoDisponibles")
        .withArgs(1n);
    });

    it("results are available once the period ends even if the organizer never closes the process", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 2);
      await votar(ctx, ctx.v2, 2);
      // still inside the period (fin inclusive): not available
      await expect(ctx.votacion.obtenerResultados(1))
        .to.be.revertedWithCustomError(ctx.votacion, "ResultadosNoDisponibles")
        .withArgs(1n);
      await time.increaseTo(ctx.fin + 1);
      expect(await ctx.votacion.consultarEstado(1)).to.equal(Estado.Abierto);
      const [, votos, total, ganadora, empate] = await ctx.votacion.connect(ctx.observador).obtenerResultados(1);
      expect(votos).to.deep.equal([0n, 0n, 2n]);
      expect(total).to.equal(2n);
      expect(ganadora).to.equal(2n);
      expect(empate).to.equal(false);
    });

    it("results stay available after the organizer loses its role and can no longer close", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 0);
      await ctx.votacion.revokeRole(await ctx.votacion.ORGANIZADOR_ROLE(), ctx.organizador.address);
      await time.increaseTo(ctx.fin + 1);
      await expect(ctx.votacion.connect(ctx.organizador).cerrarVotacion(1)).to.be.revertedWithCustomError(
        ctx.votacion,
        "NoEsOrganizador",
      );
      const [, votos] = await ctx.votacion.obtenerResultados(1);
      expect(votos).to.deep.equal([1n, 0n, 0n]);
    });

    it("an observer reads correct counts and the winning option after closing", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 1);
      await votar(ctx, ctx.v2, 1);
      await votar(ctx, ctx.v3, 0);
      // v4 abstains
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.cerrarVotacion(1);

      const [opciones, votos, total, ganadora, empate] = await ctx.votacion
        .connect(ctx.observador)
        .obtenerResultados(1);
      expect(opciones).to.deep.equal(OPCIONES);
      expect(votos).to.deep.equal([1n, 2n, 0n]);
      expect(total).to.equal(3n);
      expect(ganadora).to.equal(1n);
      expect(empate).to.equal(false);

      const p = await ctx.votacion.obtenerProceso(1);
      expect(p.totalVotos).to.equal(3n);
      expect(p.totalElegibles).to.equal(4n); // participation 3/4
    });

    it("reports a tie", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await votar(ctx, ctx.v1, 0);
      await votar(ctx, ctx.v2, 2);
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.cerrarVotacion(1);
      const [, votos, total, ganadora, empate] = await ctx.votacion.obtenerResultados(1);
      expect(votos).to.deep.equal([1n, 0n, 1n]);
      expect(total).to.equal(2n);
      expect(ganadora).to.equal(0n);
      expect(empate).to.equal(true);
    });

    it("a process with no votes reports zero counts and a tie", async function () {
      const ctx = await loadFixture(procesoEnCurso);
      await time.increaseTo(ctx.fin + 1);
      await ctx.votacion.cerrarVotacion(1);
      const [, votos, total, , empate] = await ctx.votacion.obtenerResultados(1);
      expect(votos).to.deep.equal([0n, 0n, 0n]);
      expect(total).to.equal(0n);
      expect(empate).to.equal(true);
    });
  });

  // ---------------------------------------------------------------- helpers
  describe("Eligibility helpers", function () {
    it("esVotanteElegible verifies membership without voting", async function () {
      const ctx = await loadFixture(procesoCreado);
      expect(await ctx.votacion.esVotanteElegible(1, ctx.v3.address, prueba(ctx.arbol, ctx.v3.address))).to.equal(true);
      expect(await ctx.votacion.esVotanteElegible(1, ctx.extrano.address, prueba(ctx.arbol, ctx.v3.address))).to.equal(
        false,
      );
    });

    it("on-chain leaf format matches the OpenZeppelin JS library", async function () {
      const ctx = await loadFixture(desplegar);
      expect(await ctx.votacion.hojaVotante(ctx.v1.address)).to.equal(ctx.arbol.leafHash([ctx.v1.address]));
    });

    it("only the Merkle root (no voter list or personal data) is stored on-chain", async function () {
      const ctx = await loadFixture(procesoCreado);
      const p = await ctx.votacion.obtenerProceso(1);
      expect(p.raizVotantes).to.equal(ctx.arbol.root);
      expect(Object.keys(p.toObject())).to.not.include("votantes");
    });

    it("unknown process: state NoExiste, queries revert", async function () {
      const { votacion, v1 } = await loadFixture(desplegar);
      expect(await votacion.consultarEstado(5)).to.equal(Estado.NoExiste);
      await expect(votacion.haVotado(5, v1.address)).to.be.revertedWithCustomError(votacion, "ProcesoInexistente");
      await expect(votacion.obtenerResultados(5)).to.be.revertedWithCustomError(votacion, "ProcesoInexistente");
    });
  });
});
