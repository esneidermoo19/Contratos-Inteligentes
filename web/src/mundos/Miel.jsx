import { useState } from "react";
import { useApp, useDatos, useRoles } from "../comun/contexto.jsx";
import { ROLES, desplegado, escala, aEscala, fecha, leer } from "../comun/cadena.js";
import { Accion, CabeceraMundo, Cargando, Contador, Direccion, ErrorCaja, Final, Flujo, NoDesplegado, PanelRoles, Ref, TusRoles, ref, validarDir } from "../comun/ui.jsx";
import { ultimosIds } from "./util.js";

const C = "Miel";
const ESTADOS = ["—", "Registrado", "En análisis", "Aprobado", "Rechazado", "Certificado"];
// Limits fixed in Miel.sol (x100): moisture <= 20 %, HMF <= 40 mg/kg, δ13C <= -24.5 ‰
const LIM = { humedad: 2000, hmf: 4000, delta: -2450 };

function Medidor({ nombre, valor, limite, unidad, cumple, invertido, max }) {
  // Fills the honeycomb cell proportionally; the limit is a notch.
  const frac = Math.max(0, Math.min(1, invertido ? (valor + 3500) / 2500 : valor / max));
  const fracLim = invertido ? (limite + 3500) / 2500 : limite / max;
  return (
    <div className={`medidor ${cumple ? "ok" : "mal"}`}>
      <div className="medidor-barra">
        <div className="relleno" style={{ height: `${frac * 100}%` }} />
        <div className="limite" style={{ bottom: `${fracLim * 100}%` }} />
      </div>
      <div className="medidor-txt">
        <b>{nombre}</b>
        <span className="valor">
          {escala(valor)} {unidad}
        </span>
        <small>
          límite {invertido ? "≤" : "≤"} {escala(limite)} {unidad} · {cumple ? "cumple" : "NO cumple"}
        </small>
      </div>
    </div>
  );
}

export default function Miel() {
  const { cuenta } = useApp();
  const [sel, setSel] = useState(null);
  const vivo = desplegado(C);
  const { datos: roles } = useRoles(C, ROLES[C]);

  const lista = useDatos(async () => {
    if (!vivo) return null;
    const c = await leer(C);
    const [total, certs] = (await Promise.all([c.totalLotes(), c.totalCertificados()])).map(Number);
    const lotes = await Promise.all(ultimosIds(total, 48).map(async (id) => ({ id, ...(await c.obtenerLote(id)).toObject() })));
    return { total, certs, lotes };
  }, []);

  const elegido = sel ?? lista.datos?.lotes[0]?.id ?? null;
  const detalle = useDatos(async () => {
    if (!vivo || !elegido) return null;
    const c = await leer(C);
    const lote = (await c.obtenerLote(elegido)).toObject();
    const est = Number(lote.estado);
    const historial = (await c.obtenerHistorial(elegido)).map((h) => ({ estado: Number(h.estado), actor: h.actor, fecha: h.fecha }));
    const resultados = est >= 2 ? (await c.obtenerResultados(elegido)).toObject() : null;
    const dictamen = est >= 3 ? (await c.obtenerDictamen(elegido)).toObject() : null;
    const certificado = est === 5 ? (await c.obtenerCertificado(elegido)).toObject() : null;
    return { lote, historial, resultados, dictamen, certificado };
  }, [elegido]);

  const lotes = lista.datos?.lotes ?? [];
  const D = detalle.datos;
  const est = D ? Number(D.lote.estado) : 0;
  const yo = (d) => cuenta && d && d.toLowerCase() === cuenta;
  const esLab = !!roles?.LABORATORIO_ROLE;
  const labDelLote = D && yo(D.lote.laboratorio);
  const R = D?.resultados;

  return (
    <>
      <div className="panal-fondo" aria-hidden />
      <CabeceraMundo nombre={C} titulo="La Colmena" lema="La miel no se certifica por confianza: el laboratorio mide, el contrato juzga y el sello queda grabado para siempre.">
        <Contador etiqueta="lotes" valor={lista.datos?.total} />
        <Contador etiqueta="certificados" valor={lista.datos?.certs} />
        <Contador etiqueta="parámetros" valor="3" />
      </CabeceraMundo>
      <TusRoles nombre={C} extra={labDelLote ? ["laboratorio del lote"] : []} />
      {!vivo && <NoDesplegado nombre={C} />}
      <ErrorCaja error={lista.error} />

      <section className="reglas-miel">
        <div><b>Humedad</b> ≤ 20 %</div>
        <div><b>HMF</b> ≤ 40 mg/kg</div>
        <div><b>δ¹³C</b> ≤ −24,5 ‰ <small>(sin azúcar de caña o maíz)</small></div>
      </section>

      {vivo && (
        <>
          <section className="panal">
            {lista.cargando && !lista.datos && <Cargando />}
            {lista.datos && !lotes.length && <p className="vacio">La colmena está vacía: aún no hay lotes.</p>}
            {lotes.map((l) => (
              <button key={l.id} className={`celda estado-${Number(l.estado)} ${l.id === elegido ? "sel" : ""}`} onClick={() => setSel(l.id)} title={ESTADOS[Number(l.estado)]}>
                <span className="celda-id">#{l.id}</span>
                <span className="celda-cod">{l.codigo}</span>
                <span className="celda-est">{ESTADOS[Number(l.estado)]}</span>
              </button>
            ))}
          </section>

          {detalle.cargando && !D && <Cargando />}
          <ErrorCaja error={detalle.error} />
          {D && (
            <section className="detalle-miel">
              <div className="ficha-miel">
                <h2>
                  {D.lote.codigo} <small>lote #{elegido}</small>
                </h2>
                <Flujo estados={["Registrado", "En análisis", est === 4 ? "Rechazado" : "Aprobado", "Certificado"]} actual={est === 1 ? 0 : est === 2 ? 1 : est === 3 || est === 4 ? 2 : 3} />
                <dl>
                  <dt>Cooperativa</dt><dd><Direccion valor={D.lote.cooperativa} /></dd>
                  <dt>Laboratorio</dt><dd><Direccion valor={D.lote.laboratorio} etiqueta="aún sin análisis" /></dd>
                  <dt>Registrado</dt><dd>{fecha(D.lote.registradoEn)}</dd>
                  {R && (<><dt>Informe</dt><dd><Ref valor={R.referenciaInforme} /> · {fecha(R.enviadoEn)}</dd></>)}
                </dl>
                {R && (
                  <div className="medidores">
                    <Medidor nombre="Humedad" valor={Number(R.humedad)} limite={LIM.humedad} unidad="%" max={3000} cumple={Number(R.humedad) <= LIM.humedad} />
                    <Medidor nombre="HMF" valor={Number(R.hmf)} limite={LIM.hmf} unidad="mg/kg" max={8000} cumple={Number(R.hmf) <= LIM.hmf} />
                    <Medidor nombre="δ¹³C" valor={Number(R.deltaC13)} limite={LIM.delta} unidad="‰" invertido cumple={Number(R.deltaC13) <= LIM.delta} />
                  </div>
                )}
                {est === 2 && <p className="nota">Resultados recibidos. Falta que el laboratorio pida el dictamen: lo calcula el contrato, no una persona.</p>}
                {est === 4 && <div className="veredicto mal">Rechazado · el lote no puede certificarse (decisión final)</div>}
                {est === 3 && <div className="veredicto ok">Aprobado · pendiente de certificado</div>}
              </div>

              {D.certificado && (
                <div className="certificado">
                  <div className="sello-cera">
                    <span>Nº {String(D.certificado.numero)}</span>
                  </div>
                  <h3>Certificado de autenticidad</h3>
                  <p>Miel pura · lote {D.lote.codigo}</p>
                  <p className="huella" title={D.certificado.huella}>
                    huella {D.certificado.huella.slice(0, 18)}…
                  </p>
                  <p>
                    Emitido {fecha(D.certificado.emitidoEn)} por <Direccion valor={D.certificado.laboratorio} />
                  </p>
                </div>
              )}

              <div className="historia">
                <h3>Bitácora</h3>
                <ol>
                  {D.historial.map((h, i) => (
                    <li key={i}>
                      <b>{ESTADOS[h.estado]}</b> · {fecha(h.fecha)} · <Direccion valor={h.actor} />
                    </li>
                  ))}
                </ol>
              </div>

              {est >= 4 ? <div className="acciones-grid ancho"><Final texto={`Estado final (${ESTADOS[est]}): nadie puede modificar este lote.`} /></div> : <div className="acciones-grid ancho">
                <Accion titulo="Enviar resultados de laboratorio" contrato={C} metodo="enviarResultados"
                  descripcion="Quien envía los resultados queda como laboratorio del lote."
                  bloqueo={!esLab ? "Requiere LABORATORIO_ROLE (lo otorga la cooperativa)." : est !== 1 ? "Solo para lotes recién registrados." : null}
                  campos={[
                    { nombre: "h", etiqueta: "Humedad (%)", tipo: "number", paso: "0.01", ayuda: "17.80" },
                    { nombre: "m", etiqueta: "HMF (mg/kg)", tipo: "number", paso: "0.01", ayuda: "12.40" },
                    { nombre: "d", etiqueta: "δ¹³C (‰)", tipo: "number", paso: "0.01", ayuda: "-25.60" },
                    { nombre: "r", etiqueta: "Informe del laboratorio", tipo: "ref" },
                  ]}
                  construir={(v) => [[elegido, aEscala(v.h), aEscala(v.m), aEscala(v.d), ref(v.r)]]} />
                <Accion titulo="Emitir dictamen" contrato={C} metodo="emitirDictamen"
                  descripcion="El contrato compara los tres parámetros con sus límites. Es definitivo."
                  bloqueo={!labDelLote ? "Solo el laboratorio que analizó el lote." : est !== 2 ? "Solo con resultados enviados." : null}
                  construir={() => [[elegido]]} />
                <Accion titulo="Certificar lote" contrato={C} metodo="certificarLote"
                  bloqueo={!labDelLote ? "Solo el laboratorio del lote." : est !== 3 ? "Solo lotes aprobados." : null}
                  construir={() => [[elegido]]} />
              </div>}
            </section>
          )}

          <section className="nuevo">
            <Accion titulo="Registrar lote de miel" contrato={C} metodo="registrarLote" boton="Registrar lote"
              bloqueo={roles?.COOPERATIVA_ROLE ? null : "Requiere COOPERATIVA_ROLE."}
              campos={[{ nombre: "codigo", etiqueta: "Código del lote", ayuda: "MIEL-ABR-07" }]}
              construir={(v) => [[v.codigo.trim()]]} />
            <PanelRoles nombre={C} gestionables={["COOPERATIVA_ROLE", "DEFAULT_ADMIN_ROLE"]}
              extra={
                <>
                  <Accion titulo="Autorizar laboratorio" contrato={C} metodo="autorizarLaboratorio"
                    bloqueo={roles?.COOPERATIVA_ROLE ? null : "Requiere COOPERATIVA_ROLE."}
                    campos={[{ nombre: "l", etiqueta: "Cuenta del laboratorio", ayuda: "0x…" }]}
                    construir={(v) => [[validarDir(v.l)]]} />
                  <Accion titulo="Revocar laboratorio" peligro contrato={C} metodo="revocarLaboratorio"
                    bloqueo={roles?.COOPERATIVA_ROLE ? null : "Requiere COOPERATIVA_ROLE."}
                    campos={[{ nombre: "l", etiqueta: "Cuenta del laboratorio", ayuda: "0x…" }]}
                    construir={(v) => [[validarDir(v.l)]]} />
                </>
              } />
          </section>
        </>
      )}
    </>
  );
}
