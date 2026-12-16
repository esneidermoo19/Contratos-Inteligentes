import { useEffect, useMemo, useState } from "react";
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
import { getAddress, isAddress, getBytes, hexlify } from "ethers";
import { useApp, useDatos, useRoles } from "../comun/contexto.jsx";
import { CON_ACCIONES, ROLES, desplegado, fecha, leer, lector } from "../comun/cadena.js";
import { Accion, CabeceraMundo, Cargando, Contador, Direccion, ErrorCaja, NoDesplegado, PanelRoles, TusRoles } from "../comun/ui.jsx";
import { aLocal, aUnix, ultimosIds } from "./util.js";

const C = "Votacion";
const ESTADOS = ["—", "Preparación", "Abierta", "Cerrada"];

// ---------------------------------------------------------------- voter roll (padrón)
/** Parses a list of addresses separated by spaces, commas or new lines. Throws on invalid entries. */
export function leerPadron(texto) {
  const partes = String(texto).split(/[\s,;]+/).filter(Boolean);
  const malas = partes.filter((p) => !isAddress(p));
  if (malas.length) throw new Error(`Direcciones inválidas en el padrón: ${malas.slice(0, 3).join(", ")}${malas.length > 3 ? "…" : ""}`);
  const unicas = [...new Set(partes.map((p) => getAddress(p)))];
  if (!unicas.length) throw new Error("El padrón está vacío.");
  return unicas;
}
/** Same leaf format as Votacion.sol: keccak256(bytes.concat(keccak256(abi.encode(address)))). */
export const arbol = (padron) => StandardMerkleTree.of(padron.map((a) => [a]), ["address"]);

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const desdeB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const codificarPadron = (padron) => b64url(getBytes("0x" + padron.map((a) => a.slice(2)).join("")));
export function decodificarPadron(s) {
  const hex = hexlify(desdeB64url(s)).slice(2);
  const out = [];
  for (let i = 0; i + 40 <= hex.length; i += 40) out.push(getAddress("0x" + hex.slice(i, i + 40)));
  return out;
}
const guardar = (raiz, padron) => {
  try {
    localStorage.setItem(`padron:${raiz}`, JSON.stringify(padron));
  } catch {
    /* private mode */
  }
};
const recuperar = (raiz) => {
  try {
    return JSON.parse(localStorage.getItem(`padron:${raiz}`) ?? "null");
  } catch {
    return null;
  }
};
function paramsHash() {
  const q = window.location.hash.split("?")[1] ?? "";
  return new URLSearchParams(q);
}

// ---------------------------------------------------------------- views
function Resultados({ id, sinSellar = false }) {
  const r = useDatos(async () => {
    const c = await leer(C);
    const x = await c.obtenerResultados(id);
    return { opciones: [...x.opciones], votos: x.votos.map(Number), total: Number(x.total), ganadora: Number(x.opcionGanadora), empate: x.empate };
  }, [id]);
  if (r.cargando && !r.datos) return <Cargando texto="Contando…" />;
  if (!r.datos) return <ErrorCaja error={r.error} />;
  const { opciones, votos, total, ganadora, empate } = r.datos;
  const max = Math.max(1, ...votos);
  return (
    <div className="resultados">
      <h3>Escrutinio oficial</h3>
      {sinSellar && <p className="nota">El periodo terminó y ya no se aceptan votos, así que este conteo es definitivo aunque el organizador aún no haya sellado la urna.</p>}
      {opciones.map((o, i) => (
        <div key={i} className={`barra-res ${!empate && i === ganadora && total ? "gana" : ""}`}>
          <span className="op">{o}</span>
          <span className="pista-barra">
            <span className="llena" style={{ width: `${(votos[i] / max) * 100}%` }} />
          </span>
          <span className="cuenta">
            {votos[i]} <small>{total ? Math.round((votos[i] / total) * 100) : 0} %</small>
          </span>
        </div>
      ))}
      <p className="veredicto-voto">{!total ? "Nadie votó." : empate ? "Empate en el primer lugar." : `Gana: ${opciones[ganadora]}`}</p>
    </div>
  );
}

function Cabina({ id, P, opciones, ahora }) {
  const { cuenta, enviar } = useApp();
  const [padronTxt, setPadronTxt] = useState("");
  const [eleccion, setEleccion] = useState(null);
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  // padrón: from the shared link, or remembered in this browser
  const desdeLink = useMemo(() => {
    const p = paramsHash();
    if (p.get("p") !== String(id) || !p.get("padron")) return null;
    try {
      return decodificarPadron(p.get("padron"));
    } catch {
      return null;
    }
  }, [id]);
  const padron = useMemo(() => {
    if (padronTxt.trim()) {
      try {
        return leerPadron(padronTxt);
      } catch {
        return null;
      }
    }
    return desdeLink ?? recuperar(P.raizVotantes);
  }, [padronTxt, desdeLink, P.raizVotantes]);
  const t = useMemo(() => (padron ? arbol(padron) : null), [padron]);
  const coincide = t && t.root === P.raizVotantes;
  const yoEnPadron = coincide && cuenta && padron.some((a) => a.toLowerCase() === cuenta);
  const prueba = yoEnPadron ? t.getProof([getAddress(cuenta)]) : null;

  const ya = useDatos(async () => (cuenta ? (await leer(C)).haVotado(id, cuenta) : false), [cuenta, id]);
  const enPeriodo = ahora >= Number(P.inicio) && ahora <= Number(P.fin);

  async function votar() {
    setError(null);
    if (eleccion === null) return setError("Marca una opción en la papeleta.");
    setOcupado(true);
    await enviar(C, "emitirVoto", [id, eleccion, prueba], {}, "Depositar voto");
    setOcupado(false);
  }

  return (
    <div className="cabina">
      <h3>Cabina de votación</h3>
      {!enPeriodo && <p className="nota">{ahora < Number(P.inicio) ? `La votación empieza el ${fecha(P.inicio)}.` : "El periodo de votación terminó."}</p>}
      {!coincide && (
        <div className="padron-entrada">
          <p>
            Para votar necesitas el <b>padrón</b> (la lista de cuentas habilitadas) que publicó el organizador. Ábrelo con su enlace o pégalo aquí:
          </p>
          <textarea rows={3} value={padronTxt} onChange={(e) => setPadronTxt(e.target.value)} placeholder="0xabc…, 0xdef…" />
          {padron && !coincide && <p className="error-caja">Ese padrón no corresponde a la raíz registrada en el contrato.</p>}
        </div>
      )}
      {coincide && (
        <p className="nota ok">
          Padrón verificado contra la raíz on-chain ({padron.length} cuentas).{" "}
          {!cuenta ? "Conecta tu billetera para votar." : yoEnPadron ? "Tu cuenta está habilitada." : "Tu cuenta NO está en el padrón."}
        </p>
      )}
      {ya.datos === true && <div className="veredicto ok">✓ Esta cuenta ya votó. Un voto por cuenta: no se puede repetir.</div>}
      {yoEnPadron && ya.datos === false && (
        <div className="papeleta">
          {opciones.map((o, i) => (
            <label key={i} className={`casilla ${eleccion === i ? "marcada" : ""}`}>
              <input type="radio" name={`op-${id}`} checked={eleccion === i} onChange={() => setEleccion(i)} />
              <span className="equis" aria-hidden>
                {eleccion === i ? "✕" : ""}
              </span>
              {o}
            </label>
          ))}
          {error && <div className="error-caja">{error}</div>}
          <button className="depositar" disabled={ocupado || !enPeriodo} onClick={votar}>
            {ocupado ? "Depositando…" : "Depositar en la urna"}
          </button>
          <small className="pista">Tu voto es una transacción pública: cualquiera puede ver qué cuenta votó por qué opción. No es un voto secreto.</small>
        </div>
      )}
    </div>
  );
}

function HerramientaPadron({ id, P, esOrganizador }) {
  const { enviar } = useApp();
  const [txt, setTxt] = useState("");
  let padron = null,
    err = null;
  try {
    padron = txt.trim() ? leerPadron(txt) : null;
  } catch (e) {
    err = e.message;
  }
  const t = padron ? arbol(padron) : null;
  const coincide = t && t.root === P.raizVotantes;
  useEffect(() => {
    if (coincide) guardar(t.root, padron);
  }, [coincide]); // eslint-disable-line react-hooks/exhaustive-deps
  const link = coincide ? `${window.location.origin}${window.location.pathname}#/votacion?p=${id}&padron=${codificarPadron(padron)}` : null;
  const recordado = recuperar(P.raizVotantes);

  return (
    <details className="herramienta" open={esOrganizador}>
      <summary>📋 Padrón y enlace para votantes</summary>
      <p>
        El contrato solo guarda la <b>raíz Merkle</b> del padrón, no las direcciones. Pega aquí la lista de cuentas para comprobarla y generar el enlace
        que compartirás con los votantes (la lista viaja dentro del enlace; ninguna cuenta se guarda en un servidor).
      </p>
      {recordado && !txt && (
        <button className="secundario" onClick={() => setTxt(recordado.join("\n"))}>
          Usar el padrón recordado en este navegador ({recordado.length})
        </button>
      )}
      <textarea rows={4} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Una dirección por línea" />
      {err && <div className="error-caja">{err}</div>}
      {t && (
        <p className={coincide ? "nota ok" : "nota"}>
          Raíz calculada <code>{t.root.slice(0, 14)}…</code> · {padron.length} cuentas ·{" "}
          {coincide ? "coincide con la del contrato ✓" : "distinta a la registrada"}
        </p>
      )}
      {link && (
        <div className="enlace-compartir">
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
          <button className="secundario" onClick={() => navigator.clipboard?.writeText(link)}>
            Copiar
          </button>
        </div>
      )}
      {esOrganizador && Number(P.estado) === 1 && t && !coincide && (
        <button
          onClick={async () => {
            const r = await enviar(C, "autorizarVotantes", [id, t.root, padron.length], {}, "Reemplazar padrón");
            if (r) guardar(t.root, padron);
          }}
        >
          Registrar este padrón en el contrato
        </button>
      )}
    </details>
  );
}

function CrearProceso({ puede }) {
  const ahora = Math.floor(Date.now() / 1000);
  return (
    <Accion
      titulo="Convocar una votación"
      contrato={C}
      metodo="crearProceso"
      boton="Crear proceso"
      bloqueo={puede ? null : "Requiere ORGANIZADOR_ROLE."}
      descripcion="El padrón se convierte en una raíz Merkle en tu navegador; solo la raíz va a la cadena. Luego genera el enlace para los votantes desde el proceso."
      campos={[
        { nombre: "titulo", etiqueta: "Pregunta o título", ayuda: "Representante estudiantil 2027" },
        { nombre: "opciones", etiqueta: "Opciones (una por línea, 2 a 20)", tipo: "textarea", filas: 3, ayuda: "Ana\nBruno\nVoto en blanco" },
        { nombre: "padron", etiqueta: "Padrón: cuentas habilitadas", tipo: "textarea", filas: 4, ayuda: "0x… una por línea" },
        { nombre: "inicio", etiqueta: "Inicio", tipo: "datetime-local", inicial: aLocal(ahora + 120) },
        { nombre: "fin", etiqueta: "Fin", tipo: "datetime-local", inicial: aLocal(ahora + 3600 * 24) },
      ]}
      construir={(v) => {
        const opciones = v.opciones.split("\n").map((s) => s.trim()).filter(Boolean);
        const padron = leerPadron(v.padron);
        const t = arbol(padron);
        guardar(t.root, padron);
        return [[v.titulo.trim(), opciones, t.root, padron.length, aUnix(v.inicio), aUnix(v.fin)]];
      }}
    />
  );
}

export default function Votacion() {
  const { cuenta } = useApp();
  const inicial = Number(paramsHash().get("p")) || null;
  const [sel, setSel] = useState(inicial);
  const vivo = desplegado(C);
  const { datos: roles } = useRoles(C, ROLES[C]);

  const lista = useDatos(async () => {
    if (!vivo) return null;
    const c = await leer(C);
    const total = Number(await c.totalProcesos());
    const procesos = await Promise.all(ultimosIds(total).map(async (id) => ({ id, ...(await c.obtenerProceso(id)).toObject() })));
    return { total, procesos };
  }, []);
  const elegido = sel ?? lista.datos?.procesos[0]?.id ?? null;
  const detalle = useDatos(async () => {
    if (!vivo || !elegido) return null;
    const c = await leer(C);
    // The contract compares with block.timestamp, so the page uses the chain's clock too.
    const [P, opciones, bloque] = await Promise.all([c.obtenerProceso(elegido), c.obtenerOpciones(elegido), (await lector()).getBlock("latest")]);
    return { P: P.toObject(), opciones: [...opciones], ahora: Number(bloque.timestamp) };
  }, [elegido]);

  const procesos = lista.datos?.procesos ?? [];
  const D = detalle.datos;
  const est = D ? Number(D.P.estado) : 0;
  const esOrg = D && cuenta && D.P.organizador.toLowerCase() === cuenta;
  const ahora = D?.ahora ?? Date.now() / 1000;
  const abiertas = procesos.filter((p) => Number(p.estado) === 2).length;

  return (
    <>
      <CabeceraMundo nombre={C} titulo="La Asamblea" lema="Una cuenta, un voto. El padrón se prueba con un árbol Merkle y el escrutinio solo se abre cuando la urna se sella.">
        <Contador etiqueta="procesos" valor={lista.datos?.total} />
        <Contador etiqueta="abiertos" valor={lista.datos ? abiertas : null} />
        <Contador etiqueta="voto secreto" valor="no" />
      </CabeceraMundo>
      <TusRoles nombre={C} extra={esOrg ? ["organizador de este proceso"] : []} />
      {!vivo && <NoDesplegado nombre={C} />}
      <ErrorCaja error={lista.error} />

      {vivo && (
        <div className="dos-columnas">
          <section className="lista tablon">
            <h2>Convocatorias</h2>
            {lista.cargando && !lista.datos && <Cargando />}
            {lista.datos && !procesos.length && <p className="vacio">No hay convocatorias.</p>}
            {procesos.map((p) => (
              <button key={p.id} className={`ficha estado-${Number(p.estado)} ${p.id === elegido ? "sel" : ""}`} onClick={() => setSel(p.id)}>
                <span className="ficha-id">Nº {p.id}</span>
                <span className="ficha-titulo">{p.titulo}</span>
                <span className="ficha-estado">{ESTADOS[Number(p.estado)]}</span>
              </button>
            ))}
          </section>

          <section className="detalle">
            {detalle.cargando && !D && <Cargando />}
            <ErrorCaja error={detalle.error} />
            {D && (
              <>
                <div className="acta">
                  <p className="acta-num">Proceso Nº {elegido} · {ESTADOS[est]}</p>
                  <h2>{D.P.titulo}</h2>
                  <div className="urna" data-votos={String(D.P.totalVotos)}>
                    <div className="ranura" />
                    <span>{String(D.P.totalVotos)}</span>
                    <small>votos de {String(D.P.totalElegibles)} habilitados</small>
                  </div>
                  <dl>
                    <dt>Organiza</dt><dd><Direccion valor={D.P.organizador} /></dd>
                    <dt>Abre</dt><dd>{fecha(D.P.inicio)}</dd>
                    <dt>Cierra</dt><dd>{fecha(D.P.fin)}</dd>
                    <dt>Raíz del padrón</dt><dd><code title={D.P.raizVotantes}>{D.P.raizVotantes.slice(0, 14)}…</code></dd>
                  </dl>
                  <ul className="opciones-lista">
                    {D.opciones.map((o, i) => (
                      <li key={i}>{o}</li>
                    ))}
                  </ul>
                </div>

                {(est === 3 || (est === 2 && ahora > Number(D.P.fin))) && <Resultados id={elegido} sinSellar={est === 2} />}
                {est === 2 && ahora <= Number(D.P.fin) && (CON_ACCIONES ? <Cabina id={elegido} P={D.P} opciones={D.opciones} ahora={D.ahora} /> : <p className="nota">Urna abierta: los resultados se publican cuando termine el periodo, después del {fecha(D.P.fin)}.</p>)}
                {est === 1 && <p className="nota">El organizador aún no abre la urna. Mientras tanto puede reemplazar el padrón; al abrir, queda congelado.</p>}

                {CON_ACCIONES && <HerramientaPadron id={elegido} P={D.P} esOrganizador={esOrg} />}

                {est === 3 ? null : <div className="acciones-grid">
                  <Accion titulo="Abrir la urna" contrato={C} metodo="abrirVotacion"
                    descripcion="Congela el padrón. Los votos se aceptan solo entre el inicio y el fin."
                    bloqueo={!esOrg ? "Solo el organizador del proceso." : est !== 1 ? "Solo en preparación." : ahora > Number(D.P.fin) ? "El periodo ya terminó." : null}
                    construir={() => [[elegido]]} />
                  <Accion titulo="Sellar y escrutar" contrato={C} metodo="cerrarVotacion"
                    descripcion="Cierra definitivamente y publica los resultados."
                    bloqueo={!esOrg ? "Solo el organizador del proceso." : est !== 2 ? "Solo con la urna abierta." : ahora <= Number(D.P.fin) ? `Disponible después del ${fecha(D.P.fin)}.` : null}
                    construir={() => [[elegido]]} />
                </div>}
              </>
            )}
          </section>
        </div>
      )}

      {vivo && (
        <section className="nuevo">
          <CrearProceso puede={!!roles?.ORGANIZADOR_ROLE} />
          <PanelRoles nombre={C} gestionables={["ORGANIZADOR_ROLE", "DEFAULT_ADMIN_ROLE"]} />
        </section>
      )}
    </>
  );
}
