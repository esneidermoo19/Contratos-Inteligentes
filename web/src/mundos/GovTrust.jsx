import { useState } from "react";
import { formatEther, parseEther } from "ethers";
import { useApp, useDatos, useRoles } from "../comun/contexto.jsx";
import { ROLES, desplegado, fecha, leer } from "../comun/cadena.js";
import { Accion, CabeceraMundo, Cargando, Contador, Direccion, ErrorCaja, Final, NoDesplegado, PanelRoles, Ref, TusRoles, ref, validarDir } from "../comun/ui.jsx";
import { ultimosIds } from "./util.js";

const C = "GovTrust";
const ESTADOS = ["—", "Pendiente", "Reportado", "Aprobado", "Rechazado", "Pagado"];
const eth = (w) => `${Number(formatEther(w)).toLocaleString("es-CO", { maximumFractionDigits: 6 })} ETH`;
const aWei = (t) => {
  const s = String(t).replace(",", ".").trim();
  if (!s || Number(s) <= 0) throw new Error("El monto debe ser mayor que cero.");
  return parseEther(s);
};

/** The building: one floor per milestone, drawn from the ground up. */
function Edificio({ hitos, sel, elegir }) {
  return (
    <div className="edificio">
      <div className="grua" aria-hidden />
      {[...hitos].reverse().map((h) => (
        <button key={h.id} className={`piso estado-${h.estado} ${h.id === sel ? "sel" : ""}`} onClick={() => elegir(h.id)}>
          <span className="piso-n">P{h.id}</span>
          <span className="piso-desc">{h.descripcion}</span>
          <span className="piso-monto">{eth(h.monto)}</span>
          <span className="piso-est">{ESTADOS[h.estado]}</span>
        </button>
      ))}
      <div className="cimientos">cimientos · garantía en custodia</div>
    </div>
  );
}

export default function GovTrust() {
  const { cuenta } = useApp();
  const [sel, setSel] = useState(null);
  const [hitoSel, setHitoSel] = useState(null);
  const vivo = desplegado(C);
  const { datos: roles } = useRoles(C, ROLES[C]);

  const lista = useDatos(async () => {
    if (!vivo) return null;
    const c = await leer(C);
    const [total, custodia] = await Promise.all([c.totalContratos(), c.totalEnCustodia()]);
    const contratos = await Promise.all(ultimosIds(Number(total)).map(async (id) => ({ id, ...(await c.obtenerContrato(id)).toObject() })));
    return { total: Number(total), custodia, contratos };
  }, []);

  const elegido = sel ?? lista.datos?.contratos[0]?.id ?? null;
  const detalle = useDatos(async () => {
    if (!vivo || !elegido) return null;
    const c = await leer(C);
    const k = (await c.obtenerContrato(elegido)).toObject();
    const ids = Array.from({ length: Number(k.totalHitos) }, (_, i) => i + 1);
    const [hitos, historial, pendiente] = await Promise.all([
      Promise.all(ids.map(async (id) => {
        const h = (await c.obtenerHito(elegido, id)).toObject();
        return { id, ...h, estado: Number(h.estado) };
      })),
      c.obtenerHistorialAprobaciones(elegido),
      c.montoPendiente(elegido),
    ]);
    return { k, hitos, historial: historial.map((h) => h.toObject()), pendiente };
  }, [elegido]);

  const D = detalle.datos;
  const yo = (d) => cuenta && d && d.toLowerCase() === cuenta;
  const esEntidad = D && yo(D.k.entidad);
  const esContratista = D && yo(D.k.contratista);
  const esSupervisor = D && yo(D.k.supervisor);
  const H = D?.hitos.find((h) => h.id === hitoSel) ?? D?.hitos.at(-1);
  const pct = D && D.k.totalDepositado > 0n ? Number((D.k.totalPagado * 1000n) / D.k.totalDepositado) / 10 : 0;

  return (
    <>
      <div className="plano-fondo" aria-hidden />
      <CabeceraMundo nombre={C} titulo="La Obra" lema="El dinero público espera en la custodia. Cada piso se paga cuando el supervisor firma el avance, ni un wei antes.">
        <Contador etiqueta="contratos" valor={lista.datos?.total} />
        <Contador etiqueta="en custodia" valor={lista.datos ? eth(lista.datos.custodia) : null} />
        <Contador etiqueta="firmas por pago" valor="1" />
      </CabeceraMundo>
      <TusRoles nombre={C} extra={[esEntidad && "entidad del contrato", esContratista && "contratista", esSupervisor && "supervisor"].filter(Boolean)} />
      {!vivo && <NoDesplegado nombre={C} />}
      <ErrorCaja error={lista.error} />

      {vivo && (
        <div className="dos-columnas">
          <section className="lista">
            <h2>Expedientes</h2>
            {lista.cargando && !lista.datos && <Cargando />}
            {lista.datos && !lista.datos.contratos.length && <p className="vacio">Aún no hay contratos.</p>}
            {(lista.datos?.contratos ?? []).map((k) => (
              <button key={k.id} className={`ficha ${k.id === elegido ? "sel" : ""}`} onClick={() => { setSel(k.id); setHitoSel(null); }}>
                <span className="ficha-id">C-{String(k.id).padStart(3, "0")}</span>
                <span className="ficha-titulo">{String(k.totalHitos)} hitos</span>
                <span className="ficha-estado">{eth(k.saldo)}</span>
              </button>
            ))}
          </section>

          <section className="detalle">
            {detalle.cargando && !D && <Cargando />}
            <ErrorCaja error={detalle.error} />
            {D && (
              <>
                <div className="cartel-obra">
                  <h2>Contrato C-{String(elegido).padStart(3, "0")}</h2>
                  <dl>
                    <dt>Entidad</dt><dd><Direccion valor={D.k.entidad} /></dd>
                    <dt>Contratista</dt><dd><Direccion valor={D.k.contratista} /></dd>
                    <dt>Supervisor</dt><dd><Direccion valor={D.k.supervisor} /></dd>
                    <dt>Documento</dt><dd><Ref valor={D.k.referenciaDocumento} /></dd>
                    <dt>Firmado</dt><dd>{fecha(D.k.creadoEn)}</dd>
                  </dl>
                  <div className="avance">
                    <div className="avance-barra"><span style={{ width: `${pct}%` }} /></div>
                    <p>
                      Pagado {eth(D.k.totalPagado)} de {eth(D.k.totalDepositado)} depositados · saldo <b>{eth(D.k.saldo)}</b> · comprometido sin pagar {eth(D.pendiente)}
                    </p>
                  </div>
                </div>

                {D.hitos.length ? <Edificio hitos={D.hitos} sel={H?.id} elegir={setHitoSel} /> : <p className="vacio">La entidad aún no ha definido hitos: el terreno está vacío.</p>}

                {H && (
                  <div className="hito-detalle">
                    <h3>Piso {H.id}: {H.descripcion}</h3>
                    <dl>
                      <dt>Monto</dt><dd>{eth(H.monto)}</dd>
                      <dt>Estado</dt><dd>{ESTADOS[H.estado]}</dd>
                      <dt>Evidencia</dt><dd><Ref valor={H.evidencia} /> {H.reportes > 0 && `(reporte nº ${H.reportes})`}</dd>
                      <dt>Reportado</dt><dd>{fecha(H.reportadoEn)}</dd>
                      <dt>Resuelto</dt><dd>{fecha(H.resueltoEn)}</dd>
                      <dt>Pagado</dt><dd>{fecha(H.pagadoEn)}</dd>
                    </dl>
                    {H.estado === 5 ? <Final texto="Piso pagado: estado final." /> : <div className="acciones-grid">
                      <Accion titulo="Reportar avance" contrato={C} metodo="reportarAvance"
                        bloqueo={!esContratista ? "Solo el contratista." : H.estado !== 1 && H.estado !== 4 ? "Solo hitos pendientes o rechazados." : null}
                        campos={[{ nombre: "e", etiqueta: "Evidencia", tipo: "ref", requerido: true }]}
                        construir={(v) => [[elegido, H.id, ref(v.e)]]} />
                      <Accion titulo="Aprobar avance" contrato={C} metodo="aprobarHito" boton="Firmar aprobación"
                        bloqueo={!esSupervisor ? "Solo el supervisor." : H.estado !== 2 ? "Solo avances reportados." : null}
                        campos={[{ nombre: "o", etiqueta: "Observación", tipo: "ref" }]}
                        construir={(v) => [[elegido, H.id, ref(v.o)]]} />
                      <Accion titulo="Rechazar avance" peligro contrato={C} metodo="rechazarHito"
                        descripcion="El contratista podrá corregir y reportar de nuevo."
                        bloqueo={!esSupervisor ? "Solo el supervisor." : H.estado !== 2 ? "Solo avances reportados." : null}
                        campos={[{ nombre: "o", etiqueta: "Observación", tipo: "ref", requerido: true }]}
                        construir={(v) => [[elegido, H.id, ref(v.o)]]} />
                      <Accion titulo="Cobrar el piso" contrato={C} metodo="liberarPago" boton={`Cobrar ${eth(H.monto)}`}
                        bloqueo={!esContratista ? "Solo el contratista." : H.estado !== 3 ? "Solo hitos aprobados por el supervisor." : D.k.saldo < H.monto ? "Saldo insuficiente en la garantía." : null}
                        construir={() => [[elegido, H.id]]} />
                    </div>}
                  </div>
                )}

                {D.historial.length > 0 && (
                  <table className="tabla">
                    <thead><tr><th>Piso</th><th>Decisión</th><th>Supervisor</th><th>Evidencia</th><th>Observación</th><th>Fecha</th></tr></thead>
                    <tbody>
                      {D.historial.map((r, i) => (
                        <tr key={i} className={r.aprobado ? "" : "fila-mala"}>
                          <td>P{String(r.hitoId)}</td><td>{r.aprobado ? "Aprobado" : "Rechazado"}</td><td><Direccion valor={r.supervisor} /></td><td><Ref valor={r.evidenciaRevisada} /></td><td><Ref valor={r.observacion} /></td><td>{fecha(r.fecha)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <h3 className="titulo-acciones">Acciones de la entidad</h3>
                <div className="acciones-grid">
                  <Accion titulo="Depositar garantía" contrato={C} metodo="registrarGarantia"
                    bloqueo={!esEntidad ? "Solo la entidad del contrato." : null}
                    campos={[{ nombre: "m", etiqueta: "Monto (ETH de prueba)", tipo: "number", paso: "0.0001", ayuda: "0.05" }]}
                    construir={(v) => [[elegido], { value: aWei(v.m) }]} />
                  <Accion titulo="Añadir piso (hito)" contrato={C} metodo="registrarHito"
                    bloqueo={!esEntidad ? "Solo la entidad del contrato." : null}
                    campos={[{ nombre: "d", etiqueta: "Descripción", ayuda: "Cimentación y estructura" }, { nombre: "m", etiqueta: "Monto (ETH de prueba)", tipo: "number", paso: "0.0001", ayuda: "0.01" }]}
                    construir={(v) => [[elegido, v.d.trim(), aWei(v.m)]]} />
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {vivo && (
        <section className="nuevo">
          <Accion titulo="Firmar un contrato de obra" contrato={C} metodo="crearContrato" boton="Crear contrato"
            descripcion="Tu cuenta será la entidad. Entidad, contratista y supervisor deben ser cuentas distintas."
            bloqueo={roles?.ENTIDAD_ROLE ? null : "Requiere ENTIDAD_ROLE."}
            campos={[
              { nombre: "c", etiqueta: "Contratista", ayuda: "0x…" },
              { nombre: "s", etiqueta: "Supervisor", ayuda: "0x…" },
              { nombre: "r", etiqueta: "Documento del contrato", tipo: "ref" },
            ]}
            construir={(v) => [[validarDir(v.c, "El contratista"), validarDir(v.s, "El supervisor"), ref(v.r)]]} />
          <PanelRoles nombre={C} gestionables={["ENTIDAD_ROLE", "DEFAULT_ADMIN_ROLE"]} />
        </section>
      )}
    </>
  );
}
