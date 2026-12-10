import { useState } from "react";
import { useApp, useDatos, useRoles } from "../comun/contexto.jsx";
import { ROLES, desplegado, escala, aEscala, fecha, leer } from "../comun/cadena.js";
import { Accion, CabeceraMundo, Cargando, Contador, Direccion, ErrorCaja, Final, Flujo, NoDesplegado, PanelRoles, Ref, TusRoles, ref, validarDir } from "../comun/ui.jsx";
import { ultimosIds } from "./util.js";

const C = "CadenaDeFrio";
const ESTADOS = ["—", "Registrado", "En tránsito", "Cuarentena", "Recibido"];
const CAUSAS = ["—", "Temperatura fuera de rango", "Manual (laboratorio)"];
const MIN = 200;
const MAX = 800;

/** Thermometer: scale from -2 °C to 14 °C, safe band 2–8 °C. */
function Termometro({ temp }) {
  const lo = -200,
    hi = 1400;
  const y = (t) => 190 - ((Math.min(Math.max(t, lo), hi) - lo) / (hi - lo)) * 170;
  const fuera = temp !== null && (temp < MIN || temp > MAX);
  return (
    <svg className={`termometro ${fuera ? "fuera" : ""}`} viewBox="0 0 90 230" role="img" aria-label={temp === null ? "Sin lecturas" : `${escala(temp)} °C`}>
      <rect x="32" y="14" width="26" height="182" rx="13" className="tubo" />
      <rect x="34" y={y(MAX)} width="22" height={y(MIN) - y(MAX)} className="banda" />
      {[-200, 200, 800, 1400].map((t) => (
        <g key={t}>
          <line x1="58" x2="66" y1={y(t)} y2={y(t)} className="marca" />
          <text x="70" y={y(t) + 4} className="marca-txt">
            {t / 100}°
          </text>
        </g>
      ))}
      {temp !== null && <rect x="39" y={y(temp)} width="12" height={200 - y(temp)} rx="6" className="mercurio" />}
      <circle cx="45" cy="207" r="19" className="bulbo" />
    </svg>
  );
}

function Grafica({ lecturas }) {
  if (lecturas.length < 2) return null;
  const w = 520,
    h = 150,
    lo = Math.min(-200, ...lecturas.map((l) => l.t)) - 50,
    hi = Math.max(1200, ...lecturas.map((l) => l.t)) + 50;
  const x = (i) => 20 + (i / (lecturas.length - 1)) * (w - 40);
  const y = (t) => h - 10 - ((t - lo) / (hi - lo)) * (h - 20);
  const d = lecturas.map((l, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(l.t).toFixed(1)}`).join(" ");
  return (
    <svg className="grafica-frio" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Historial de temperatura">
      <rect x="0" y={y(MAX)} width={w} height={y(MIN) - y(MAX)} className="banda" />
      <text x="4" y={y(MAX) - 3} className="eje">8 °C</text>
      <text x="4" y={y(MIN) + 11} className="eje">2 °C</text>
      <path d={d} className="linea" />
      {lecturas.map((l, i) => (
        <circle key={i} cx={x(i)} cy={y(l.t)} r="4" className={l.t < MIN || l.t > MAX ? "p fuera" : "p"}>
          <title>{`${escala(l.t)} °C · ${fecha(l.fecha)}`}</title>
        </circle>
      ))}
    </svg>
  );
}

export default function Frio() {
  const { cuenta } = useApp();
  const [sel, setSel] = useState(null);
  const vivo = desplegado(C);
  const { datos: roles } = useRoles(C, ROLES[C]);
  const esLab = !!roles?.LABORATORIO_ROLE;

  const lista = useDatos(async () => {
    if (!vivo) return null;
    const c = await leer(C);
    const total = Number(await c.totalLotes());
    const lotes = await Promise.all(ultimosIds(total).map(async (id) => ({ id, ...(await c.obtenerLote(id)).toObject() })));
    return { total, lotes };
  }, []);

  const elegido = sel ?? lista.datos?.lotes[0]?.id ?? null;
  const detalle = useDatos(async () => {
    if (!vivo || !elegido) return null;
    const c = await leer(C);
    const [lote, hist] = await Promise.all([c.obtenerLote(elegido), c.obtenerHistorialLecturas(elegido)]);
    return {
      lote: lote.toObject(),
      lecturas: hist.map((l) => ({ t: Number(l.temperatura), fecha: l.fecha, por: l.registradaPor, ref: l.referenciaDatos })),
    };
  }, [elegido]);

  const lotes = lista.datos?.lotes ?? [];
  const enCuarentena = lotes.filter((l) => Number(l.estado) === 3).length;
  const L = detalle.datos?.lote;
  const est = L ? Number(L.estado) : 0;
  const yo = (d) => cuenta && d && d.toLowerCase() === cuenta;
  const ultima = detalle.datos?.lecturas.at(-1)?.t ?? null;
  const papeles = L ? [yo(L.laboratorio) && "laboratorio del lote", yo(L.transportista) && "transportista", yo(L.hospital) && "hospital destino"].filter(Boolean) : [];

  return (
    <>
      <div className="escarcha" aria-hidden />
      <CabeceraMundo nombre={C} titulo="Criolab" lema="Cada vacuna lleva su propio termómetro inmutable. Entre 2 °C y 8 °C viaja; fuera de ahí, se congela su destino.">
        <Contador etiqueta="lotes" valor={lista.datos?.total} />
        <Contador etiqueta="en cuarentena" valor={lista.datos ? enCuarentena : null} />
        <Contador etiqueta="rango seguro" valor="2–8 °C" />
      </CabeceraMundo>
      <TusRoles nombre={C} extra={papeles} />
      {!vivo && <NoDesplegado nombre={C} />}
      <ErrorCaja error={lista.error} />

      {vivo && (
        <div className="dos-columnas">
          <section className="lista">
            <h2>Lotes</h2>
            {lista.cargando && !lista.datos && <Cargando />}
            {lista.datos && !lotes.length && <p className="vacio">Aún no hay lotes registrados.</p>}
            {lotes.map((l) => (
              <button key={l.id} className={`ficha estado-${Number(l.estado)} ${l.id === elegido ? "sel" : ""}`} onClick={() => setSel(l.id)}>
                <span className="ficha-id">#{l.id}</span>
                <span className="ficha-titulo">{l.codigo}</span>
                <span className="ficha-estado">{ESTADOS[Number(l.estado)]}</span>
              </button>
            ))}
          </section>

          <section className="detalle">
            {detalle.cargando && !detalle.datos && <Cargando />}
            <ErrorCaja error={detalle.error} />
            {L && (
              <>
                <div className={`panel-lote ${est === 3 ? "en-cuarentena" : ""}`}>
                  <Termometro temp={ultima} />
                  <div className="datos-lote">
                    <h2>
                      {L.codigo} <small>lote #{elegido}</small>
                    </h2>
                    <div className="lectura-grande">{ultima === null ? "— °C" : `${escala(ultima)} °C`}</div>
                    <dl>
                      <dt>Laboratorio</dt><dd><Direccion valor={L.laboratorio} /></dd>
                      <dt>Transportista</dt><dd><Direccion valor={L.transportista} etiqueta="sin asignar" /></dd>
                      <dt>Hospital destino</dt><dd><Direccion valor={L.hospital} /></dd>
                      <dt>Registrado</dt><dd>{fecha(L.registradoEn)}</dd>
                      <dt>Salida</dt><dd>{fecha(L.inicioTransporteEn)}</dd>
                      <dt>Recibido</dt><dd>{fecha(L.recibidoEn)}</dd>
                      {est === 3 && (<><dt>Cuarentena</dt><dd>{CAUSAS[Number(L.causaCuarentena)]} · {fecha(L.cuarentenaEn)}</dd></>)}
                    </dl>
                  </div>
                  {est === 3 && <div className="sello-cuarentena">CUARENTENA</div>}
                </div>
                <Flujo estados={["Registrado", "En tránsito", est === 3 ? "Cuarentena" : "Recibido"]} actual={est === 1 ? 0 : est === 2 ? 1 : 2} />
                <Grafica lecturas={detalle.datos.lecturas} />
                <table className="tabla">
                  <thead><tr><th>#</th><th>Temp.</th><th>Fecha</th><th>Registró</th><th>Datos</th></tr></thead>
                  <tbody>
                    {detalle.datos.lecturas.map((l, i) => (
                      <tr key={i} className={l.t < MIN || l.t > MAX ? "fila-mala" : ""}>
                        <td>{i + 1}</td><td>{escala(l.t)} °C</td><td>{fecha(l.fecha)}</td><td><Direccion valor={l.por} /></td><td><Ref valor={l.ref} /></td>
                      </tr>
                    ))}
                    {!detalle.datos.lecturas.length && <tr><td colSpan="5" className="vacio">Sin lecturas todavía.</td></tr>}
                  </tbody>
                </table>

                {est >= 3 ? <Final texto={`Estado final (${ESTADOS[est]}): el contrato ya no admite cambios sobre este lote.`} /> : <>
                <h3 className="titulo-acciones">Acciones sobre este lote</h3>
                <div className="acciones-grid">
                  <Accion titulo="Autorizar transportista" contrato={C} metodo="autorizarTransportista"
                    bloqueo={!yo(L.laboratorio) ? "Solo el laboratorio que registró el lote." : est !== 1 ? "Solo mientras el lote está Registrado." : null}
                    campos={[{ nombre: "t", etiqueta: "Cuenta del transportista", ayuda: "0x…" }]}
                    construir={(v) => [[elegido, validarDir(v.t)]]} />
                  <Accion titulo="Iniciar transporte" contrato={C} metodo="iniciarTransporte"
                    bloqueo={!yo(L.transportista) ? "Solo el transportista autorizado." : est !== 1 ? "Solo desde Registrado." : null}
                    construir={() => [[elegido]]} />
                  <Accion titulo="Registrar temperatura" contrato={C} metodo="registrarTemperatura"
                    descripcion="Si está fuera de 2–8 °C se guarda la lectura y el lote entra en cuarentena automáticamente."
                    bloqueo={!yo(L.transportista) ? "Solo el transportista del lote." : est !== 2 ? "Solo con el lote en tránsito." : null}
                    campos={[{ nombre: "t", etiqueta: "Temperatura (°C)", tipo: "number", paso: "0.01", ayuda: "4.37" }, { nombre: "r", etiqueta: "Referencia del sensor (opcional)", tipo: "ref" }]}
                    construir={(v) => [[elegido, aEscala(v.t), ref(v.r)]]} />
                  <Accion titulo="Registrar recepción" contrato={C} metodo="registrarRecepcion"
                    bloqueo={!yo(L.hospital) ? "Solo el hospital destino." : est !== 2 ? "Solo con el lote en tránsito." : null}
                    construir={() => [[elegido]]} />
                  <Accion titulo="Cuarentena manual" peligro contrato={C} metodo="activarCuarentena"
                    descripcion="Irreversible: el lote nunca podrá despacharse ni entregarse."
                    bloqueo={!yo(L.laboratorio) ? "Solo el laboratorio del lote." : est !== 1 && est !== 2 ? "Solo en Registrado o En tránsito." : null}
                    campos={[{ nombre: "m", etiqueta: "Motivo", tipo: "ref", requerido: true }]}
                    construir={(v) => [[elegido, ref(v.m)]]} />
                </div></>}
              </>
            )}
            {lista.datos && !lotes.length && <p className="vacio grande">Registra el primer lote para ver su termómetro.</p>}
          </section>
        </div>
      )}

      {vivo && (
        <section className="nuevo">
          <Accion titulo="Registrar lote de vacunas" contrato={C} metodo="registrarLote" boton="Registrar lote"
            bloqueo={esLab ? null : "Requiere LABORATORIO_ROLE."}
            campos={[{ nombre: "codigo", etiqueta: "Código del lote", ayuda: "VAC-2026-001" }, { nombre: "h", etiqueta: "Hospital destino", ayuda: "0x…" }]}
            construir={(v) => [[v.codigo.trim(), validarDir(v.h, "El hospital")]]} />
          <PanelRoles nombre={C} gestionables={["LABORATORIO_ROLE", "DEFAULT_ADMIN_ROLE"]} />
        </section>
      )}
    </>
  );
}
