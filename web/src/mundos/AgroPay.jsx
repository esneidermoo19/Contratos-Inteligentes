import { useState } from "react";
import { formatEther, parseEther } from "ethers";
import { useApp, useDatos, useRoles } from "../comun/contexto.jsx";
import { ROLES, desplegado, escala, aEscala, fecha, leer } from "../comun/cadena.js";
import { Accion, CabeceraMundo, Cargando, Contador, Direccion, ErrorCaja, Final, Flujo, NoDesplegado, PanelRoles, Ref, TusRoles, ref, validarDir } from "../comun/ui.jsx";
import { ultimosIds } from "./util.js";

const C = "AgroPay";
const ESTADOS = ["—", "Esperando evaluación", "Evaluada", "Aprobada por oráculo", "Rechazada", "Confirmada", "Pagada", "Reembolsada"];
const TIPOS = ["Depósito", "Pago", "Reembolso"];
const eth = (w) => `${Number(formatEther(w)).toLocaleString("es-CO", { maximumFractionDigits: 6 })} ETH`;
const aWei = (t) => {
  const s = String(t).replace(",", ".").trim();
  if (!s || Number(s) <= 0) throw new Error("El precio debe ser mayor que cero.");
  return parseEther(s);
};

function Bolsa({ wei }) {
  return (
    <div className={`bolsa ${wei > 0n ? "llena" : ""}`} title="Fondos en custodia del contrato">
      <svg viewBox="0 0 120 120" aria-hidden>
        <path className="saco" d="M40 30 Q60 18 80 30 L74 40 Q100 60 98 88 Q96 110 60 110 Q24 110 22 88 Q20 60 46 40 Z" />
        <path className="cuerda" d="M42 38 Q60 46 78 38" />
        <text x="60" y="86" textAnchor="middle">Ξ</text>
      </svg>
      <span>{eth(wei)}</span>
      <small>en custodia</small>
    </div>
  );
}

export default function AgroPay() {
  const { cuenta } = useApp();
  const [sel, setSel] = useState(null);
  const vivo = desplegado(C);
  const { datos: roles } = useRoles(C, ROLES[C]);

  const lista = useDatos(async () => {
    if (!vivo) return null;
    const c = await leer(C);
    const [tl, tt, tm, custodia] = await Promise.all([c.totalLotes(), c.totalTransacciones(), c.totalMovimientos(), c.totalEnCustodia()]);
    const lotes = await Promise.all(ultimosIds(Number(tl), 24).map(async (id) => ({ id, ...(await c.obtenerLote(id)).toObject() })));
    const tratos = await Promise.all(ultimosIds(Number(tt)).map(async (id) => ({ id, ...(await c.obtenerTransaccion(id)).toObject() })));
    const n = Number(tm);
    const desde = Math.max(0, n - 12);
    const movimientos = n ? [...(await c.obtenerMovimientos(desde, n - desde))].map((m) => m.toObject()).reverse() : [];
    return { totalLotes: Number(tl), totalTratos: Number(tt), custodia, lotes, tratos, movimientos };
  }, []);

  const elegido = sel ?? lista.datos?.tratos[0]?.id ?? null;
  const detalle = useDatos(async () => {
    if (!vivo || !elegido) return null;
    const c = await leer(C);
    const t = (await c.obtenerTransaccion(elegido)).toObject();
    const [lote, ev, pagos, bloque] = await Promise.all([c.obtenerLote(t.loteId), c.obtenerEvaluacion(elegido), c.obtenerHistorialPagos(elegido), c.runner.provider.getBlock("latest")]);
    // Older deployments have no confirmation period (no tacit acceptance): treat it as absent.
    const plazo = await c.PLAZO_CONFIRMACION().catch(() => null);
    return { t, lote: lote.toObject(), ev: ev.toObject(), pagos: pagos.map((p) => p.toObject()), plazo, ahora: BigInt(bloque.timestamp) };
  }, [elegido]);

  const D = detalle.datos;
  const est = D ? Number(D.t.estado) : 0;
  const yo = (d) => cuenta && d && d.toLowerCase() === cuenta;
  const esComprador = D && yo(D.t.comprador);
  const esProductor = D && yo(D.t.productor);
  const esEvaluador = D && yo(D.t.evaluador);
  const lotesLibres = (lista.datos?.lotes ?? []).filter((l) => l.transaccionId === 0n);
  // Tacit acceptance: the buyer's confirmation period after an approving assessment.
  const venceConfirmacion = D && D.plazo !== null && est === 3 ? D.ev.dictamenEn + D.plazo : null;
  const plazoVencido = venceConfirmacion !== null && D.ahora > venceConfirmacion;
  const paso = est === 1 ? 0 : est === 2 ? 1 : est === 3 || est === 4 ? 2 : est === 5 ? 3 : 4;

  return (
    <>
      <CabeceraMundo nombre={C} titulo="El Mercado" lema="Aquí nadie fía. El comprador paga a la bolsa, el oráculo prueba la cosecha y la bolsa solo se abre para quien cumplió.">
        <Contador etiqueta="lotes" valor={lista.datos?.totalLotes} />
        <Contador etiqueta="tratos" valor={lista.datos?.totalTratos} />
        <Contador etiqueta="en custodia" valor={lista.datos ? eth(lista.datos.custodia) : null} />
      </CabeceraMundo>
      <TusRoles nombre={C} extra={[esComprador && "comprador", esProductor && "productor", esEvaluador && "evaluador del trato"].filter(Boolean)} />
      {!vivo && <NoDesplegado nombre={C} />}
      <ErrorCaja error={lista.error} />

      {vivo && (
        <>
          <section className="pizarra">
            <h2>Pizarra de cosechas</h2>
            {lista.cargando && !lista.datos && <Cargando />}
            <div className="cosechas">
              {(lista.datos?.lotes ?? []).map((l) => (
                <div key={l.id} className={`cosecha ${l.transaccionId ? "vendida" : ""}`}>
                  <b>{l.codigo}</b>
                  <span>lote #{l.id}</span>
                  <span>
                    <Direccion valor={l.productor} />
                  </span>
                  <span className="tiza">{l.transaccionId ? `trato Nº ${l.transaccionId}` : "disponible"}</span>
                </div>
              ))}
              {lista.datos && !lista.datos.lotes.length && <p className="vacio">Ningún productor ha traído cosecha todavía.</p>}
            </div>
          </section>

          <div className="dos-columnas">
            <section className="lista">
              <h2>Tratos</h2>
              {lista.datos && !lista.datos.tratos.length && <p className="vacio">Aún no hay tratos.</p>}
              {(lista.datos?.tratos ?? []).map((t) => (
                <button key={t.id} className={`ficha estado-${Number(t.estado)} ${t.id === elegido ? "sel" : ""}`} onClick={() => setSel(t.id)}>
                  <span className="ficha-id">Nº {t.id}</span>
                  <span className="ficha-titulo">{eth(t.precio)}</span>
                  <span className="ficha-estado">{ESTADOS[Number(t.estado)]}</span>
                </button>
              ))}
            </section>

            <section className="detalle">
              {detalle.cargando && !D && <Cargando />}
              <ErrorCaja error={detalle.error} />
              {D && (
                <>
                  <div className="trato">
                    <div>
                      <h2>
                        Trato Nº {elegido} <small>· {D.lote.codigo}</small>
                      </h2>
                      <dl>
                        <dt>Precio</dt><dd className="precio">{eth(D.t.precio)}</dd>
                        <dt>Comprador</dt><dd><Direccion valor={D.t.comprador} /></dd>
                        <dt>Productor</dt><dd><Direccion valor={D.t.productor} /></dd>
                        <dt>Evaluador</dt><dd><Direccion valor={D.t.evaluador} etiqueta="aún sin evaluar" /></dd>
                        <dt>Creado</dt><dd>{fecha(D.t.creadaEn)}</dd>
                      </dl>
                    </div>
                    <Bolsa wei={D.t.depositado} />
                  </div>
                  {est === 4 || est === 7 ? (
                    <Flujo estados={["Creado", "Evaluado", "Rechazado", "Reembolsado"]} actual={est === 7 ? 3 : 2} />
                  ) : (
                    <Flujo estados={["Creado", "Evaluado", "Aprobado", "Confirmado", "Pagado"]} actual={paso} />
                  )}
                  {D.ev.resultadosEn > 0n && (
                    <div className="evaluacion">
                      <div><b>{escala(D.ev.temperatura)} °C</b><small>temperatura</small></div>
                      <div><b>pH {escala(D.ev.acidez)}</b><small>acidez</small></div>
                      <div><Ref valor={D.ev.referenciaInforme} /><small>informe</small></div>
                      {D.ev.dictamenEmitido && (
                        <div className={D.ev.aprobado ? "ok" : "mal"}>
                          <b>{D.ev.aprobado ? "APROBADO" : "RECHAZADO"}</b>
                          <small>
                            <Ref valor={D.ev.motivoDictamen} />
                          </small>
                        </div>
                      )}
                    </div>
                  )}
                  {D.pagos.length > 0 && (
                    <table className="tabla">
                      <thead><tr><th>Movimiento</th><th>De</th><th>A</th><th>Monto</th><th>Fecha</th></tr></thead>
                      <tbody>
                        {D.pagos.map((p, i) => (
                          <tr key={i}><td>{TIPOS[Number(p.tipo)]}</td><td><Direccion valor={p.desde} /></td><td><Direccion valor={p.hacia} /></td><td>{eth(p.monto)}</td><td>{fecha(p.fecha)}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {est >= 6 ? <Final texto={`Estado final (${ESTADOS[est]}): la bolsa de este trato ya está vacía para siempre.`} /> : <>
                  <h3 className="titulo-acciones">Acciones sobre este trato</h3>
                  <div className="acciones-grid">
                    <Accion titulo="Depositar en la bolsa" contrato={C} metodo="depositarFondos" boton={`Depositar ${eth(D.t.precio)}`}
                      descripcion="Exactamente el precio pactado. Queda en custodia del contrato."
                      bloqueo={!esComprador ? "Solo el comprador." : D.t.depositado > 0n ? "Ya depositado." : [4, 6, 7].includes(est) ? "El trato ya no admite depósitos." : null}
                      construir={() => [[elegido], { value: D.t.precio }]} />
                    <Accion titulo="Enviar evaluación" contrato={C} metodo="enviarResultados"
                      descripcion="Quien envía los datos queda como evaluador del trato."
                      bloqueo={!roles?.EVALUADOR_ROLE ? "Requiere EVALUADOR_ROLE (lo otorga el auditor)." : esComprador || esProductor ? "El comprador o el productor no pueden evaluar su propio trato." : est !== 1 ? "Solo para tratos sin evaluar." : null}
                      campos={[
                        { nombre: "t", etiqueta: "Temperatura (°C)", tipo: "number", paso: "0.01", ayuda: "18.5" },
                        { nombre: "a", etiqueta: "Acidez (pH)", tipo: "number", paso: "0.01", ayuda: "6.35" },
                        { nombre: "r", etiqueta: "Informe", tipo: "ref" },
                      ]}
                      construir={(v) => [[elegido, aEscala(v.t), aEscala(v.a), ref(v.r)]]} />
                    <Accion titulo="Emitir dictamen" contrato={C} metodo="emitirDictamen"
                      descripcion="El contrato no fija umbrales: el oráculo decide y su decisión es final."
                      bloqueo={!esEvaluador ? "Solo el evaluador de este trato." : est !== 2 ? "Solo tras enviar la evaluación." : null}
                      campos={[
                        { nombre: "a", etiqueta: "Decisión", tipo: "select", inicial: "si", opciones: [{ valor: "si", texto: "Aprobar" }, { valor: "no", texto: "Rechazar" }] },
                        { nombre: "m", etiqueta: "Motivo", tipo: "ref" },
                      ]}
                      construir={(v) => [[elegido, v.a === "si", ref(v.m)]]} />
                    <Accion titulo="Confirmar el trato" contrato={C} metodo="aprobarTransaccion"
                      descripcion={venceConfirmacion !== null ? `Si no confirmas antes del ${fecha(venceConfirmacion)}, la aprobación del oráculo cuenta como aceptación y el productor podrá cobrar.` : undefined}
                      bloqueo={!esComprador ? "Solo el comprador." : est !== 3 ? "Solo después de que el oráculo apruebe." : null}
                      construir={() => [[elegido]]} />
                    <Accion titulo="Cobrar" contrato={C} metodo="liberarPago" boton="Abrir la bolsa y cobrar"
                      descripcion={venceConfirmacion !== null && !plazoVencido ? `Sin confirmación del comprador podrás cobrar después del ${fecha(venceConfirmacion)}` : undefined}
                      bloqueo={!esProductor ? "Solo el productor." : est === 5 || plazoVencido ? null : venceConfirmacion !== null ? `Espera la confirmación del comprador o el fin de su plazo (${fecha(venceConfirmacion)}).` : "Solo con el trato confirmado por el comprador."}
                      construir={() => [[elegido]]} />
                    <Accion titulo="Recuperar depósito" peligro contrato={C} metodo="reembolsarComprador"
                      bloqueo={!esComprador ? "Solo el comprador." : est !== 4 ? "Solo si el oráculo rechazó." : D.t.depositado === 0n ? "No hay depósito." : null}
                      construir={() => [[elegido]]} />
                  </div></>}
                </>
              )}
            </section>
          </div>

          {lista.datos?.movimientos.length > 0 && (
            <section className="libro">
              <h2>Libro de caja</h2>
              <table className="tabla">
                <thead><tr><th>Trato</th><th>Movimiento</th><th>De</th><th>A</th><th>Monto</th><th>Fecha</th></tr></thead>
                <tbody>
                  {lista.datos.movimientos.map((p, i) => (
                    <tr key={i}><td>Nº {String(p.transaccionId)}</td><td>{TIPOS[Number(p.tipo)]}</td><td><Direccion valor={p.desde} /></td><td><Direccion valor={p.hacia} /></td><td>{eth(p.monto)}</td><td>{fecha(p.fecha)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="nuevo">
            <Accion titulo="Traer cosecha" contrato={C} metodo="registrarLote" boton="Registrar lote"
              descripcion="Cualquier cuenta puede registrar un lote: quedas como su productor."
              campos={[{ nombre: "codigo", etiqueta: "Código del lote", ayuda: "CAFE-HUILA-12" }]}
              construir={(v) => [[v.codigo.trim()]]} />
            <Accion titulo="Proponer un trato" contrato={C} metodo="crearTransaccion" boton="Crear trato"
              descripcion="Tú serás el comprador. Un lote solo admite un trato."
              campos={[
                { nombre: "l", etiqueta: "Lote", tipo: "select", inicial: String(lotesLibres[0]?.id ?? ""), opciones: lotesLibres.length ? lotesLibres.map((l) => ({ valor: String(l.id), texto: `#${l.id} · ${l.codigo}` })) : [{ valor: "", texto: "No hay lotes disponibles" }] },
                { nombre: "p", etiqueta: "Precio (ETH de prueba)", tipo: "number", paso: "0.0001", ayuda: "0.01" },
              ]}
              construir={(v) => {
                const lote = v.l || lotesLibres[0]?.id;
                if (!lote) throw new Error("Elige un lote disponible.");
                return [[Number(lote), aWei(v.p)]];
              }} />
            <PanelRoles nombre={C} gestionables={["AUDITOR_ROLE", "DEFAULT_ADMIN_ROLE"]}
              extra={
                <>
                  <Accion titulo="Autorizar evaluador" contrato={C} metodo="autorizarEvaluador"
                    bloqueo={roles?.AUDITOR_ROLE ? null : "Requiere AUDITOR_ROLE."}
                    campos={[{ nombre: "e", etiqueta: "Cuenta del oráculo", ayuda: "0x…" }]}
                    construir={(v) => [[validarDir(v.e)]]} />
                  <Accion titulo="Revocar evaluador" peligro contrato={C} metodo="revocarEvaluador"
                    bloqueo={roles?.AUDITOR_ROLE ? null : "Requiere AUDITOR_ROLE."}
                    campos={[{ nombre: "e", etiqueta: "Cuenta del oráculo", ayuda: "0x…" }]}
                    construir={(v) => [[validarDir(v.e)]]} />
                </>
              } />
          </section>
        </>
      )}
    </>
  );
}
