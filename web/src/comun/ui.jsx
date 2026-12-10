import { useState } from "react";
import { isAddress } from "ethers";
import { useApp, useRoles } from "./contexto.jsx";
import { CON_ACCIONES, RED, ROLES, aBytes32, corta, direccionDe, enlace, huellaArchivo, leerBytes32 } from "./cadena.js";

export function Direccion({ valor, etiqueta }) {
  const { cuenta } = useApp();
  if (!valor || /^0x0+$/.test(valor)) return <span className="dir vacia">{etiqueta ?? "—"}</span>;
  const tuya = cuenta && valor.toLowerCase() === cuenta;
  const url = enlace("address", valor);
  const texto = (
    <>
      {corta(valor)}
      {tuya && <b className="tu"> (tú)</b>}
    </>
  );
  return url ? (
    <a className="dir" href={url} target="_blank" rel="noreferrer" title={valor}>
      {texto}
    </a>
  ) : (
    <span className="dir" title={valor}>
      {texto}
    </span>
  );
}

export function Ref({ valor }) {
  const r = leerBytes32(valor);
  return (
    <span className={r.esTexto ? "ref texto" : "ref"} title={r.completo ?? valor}>
      {r.esTexto ? `“${r.texto}”` : r.texto}
    </span>
  );
}

export function Cargando({ texto = "Leyendo la cadena…" }) {
  return <div className="cargando">{texto}</div>;
}

export function ErrorCaja({ error }) {
  if (!error) return null;
  return <div className="error-caja">{error.shortMessage ?? error.message ?? String(error)}</div>;
}

export function Avisos() {
  const { avisos, cerrarAviso } = useApp();
  return (
    <div className="avisos" aria-live="polite">
      {avisos.map((a) => (
        <div key={a.id} className={`aviso ${a.tipo}`}>
          <div className="aviso-cab">
            <strong>{a.titulo}</strong>
            <button onClick={() => cerrarAviso(a.id)} aria-label="Cerrar">
              ×
            </button>
          </div>
          <div>{a.texto}</div>
          {a.hash &&
            (a.url ? (
              <a href={a.url} target="_blank" rel="noreferrer">
                Ver transacción {corta(a.hash)}
              </a>
            ) : (
              <code>{corta(a.hash)}</code>
            ))}
        </div>
      ))}
    </div>
  );
}

/**
 * A small form that sends one transaction. `campos` describe the inputs; `construir(valores)` returns
 * [args, opciones]. When `bloqueo` is a string, the form is shown disabled with that reason.
 */
export function Accion(props) {
  return CON_ACCIONES ? <AccionForm {...props} /> : null;
}

function AccionForm({ titulo, descripcion, contrato, metodo, campos = [], construir, bloqueo, boton, peligro, alTerminar }) {
  const { enviar, cuenta } = useApp();
  const inicial = Object.fromEntries(campos.map((c) => [c.nombre, c.inicial ?? ""]));
  const [valores, setValores] = useState(inicial);
  const [ocupado, setOcupado] = useState(false);
  const [errorLocal, setErrorLocal] = useState(null);
  const razon = !cuenta ? "Conecta tu billetera para actuar." : bloqueo;

  async function enviarForm(ev) {
    ev.preventDefault();
    setErrorLocal(null);
    let args, opciones;
    try {
      [args, opciones] = construir ? await construir(valores) : [[], {}];
    } catch (e) {
      setErrorLocal(e.message);
      return;
    }
    setOcupado(true);
    const r = await enviar(contrato, metodo, args, opciones ?? {}, titulo);
    setOcupado(false);
    if (r) {
      setValores(inicial);
      alTerminar?.(r);
    }
  }

  return (
    <form className={`accion ${razon ? "bloqueada" : ""} ${peligro ? "peligro" : ""}`} onSubmit={enviarForm}>
      <div className="accion-cab">
        <h4>{titulo}</h4>
        {descripcion && <p>{descripcion}</p>}
      </div>
      {campos.map((c) => (
        <Campo key={c.nombre} c={c} valor={valores[c.nombre]} cambiar={(v) => setValores((s) => ({ ...s, [c.nombre]: v }))} deshabilitado={!!razon} />
      ))}
      {errorLocal && <div className="error-caja">{errorLocal}</div>}
      <button type="submit" disabled={!!razon || ocupado}>
        {ocupado ? "Enviando…" : boton ?? titulo}
      </button>
      {razon && <small className="razon">{razon}</small>}
    </form>
  );
}

function Campo({ c, valor, cambiar, deshabilitado }) {
  if (c.tipo === "ref") return <CampoRef c={c} valor={valor} cambiar={cambiar} deshabilitado={deshabilitado} />;
  if (c.tipo === "select") {
    return (
      <label className="campo">
        <span>{c.etiqueta}</span>
        <select value={valor} onChange={(e) => cambiar(e.target.value)} disabled={deshabilitado}>
          {c.opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.texto}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (c.tipo === "textarea") {
    return (
      <label className="campo">
        <span>{c.etiqueta}</span>
        <textarea value={valor} onChange={(e) => cambiar(e.target.value)} placeholder={c.ayuda} rows={c.filas ?? 4} disabled={deshabilitado} />
      </label>
    );
  }
  return (
    <label className="campo">
      <span>{c.etiqueta}</span>
      <input
        type={c.tipo ?? "text"}
        value={valor}
        step={c.paso}
        onChange={(e) => cambiar(e.target.value)}
        placeholder={c.ayuda}
        disabled={deshabilitado}
        required={c.requerido !== false}
      />
    </label>
  );
}

function CampoRef({ c, valor, cambiar, deshabilitado }) {
  const [archivo, setArchivo] = useState(null);
  async function elegir(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setArchivo(f.name);
    cambiar(await huellaArchivo(f));
  }
  return (
    <div className="campo">
      <span>{c.etiqueta}</span>
      <div className="ref-entrada">
        <input
          value={valor}
          onChange={(e) => {
            setArchivo(null);
            cambiar(e.target.value);
          }}
          placeholder={c.ayuda ?? "Nota corta (≤31 letras) o huella 0x…"}
          disabled={deshabilitado}
          required={c.requerido === true}
        />
        <label className={`archivo ${deshabilitado ? "off" : ""}`} title="Calcula la huella keccak256 del archivo en tu navegador. El archivo no se sube a ningún lado.">
          📎
          <input type="file" onChange={elegir} disabled={deshabilitado} hidden />
        </label>
      </div>
      <small className="pista">
        {archivo ? `Huella de “${archivo}” (el archivo no sale de tu equipo).` : "Solo se guarda una huella o nota corta. No escribas datos personales."}
      </small>
    </div>
  );
}

export const validarDir = (v, etiqueta = "La dirección") => {
  if (!isAddress(String(v).trim())) throw new Error(`${etiqueta} no es una dirección Ethereum válida.`);
  return String(v).trim();
};
export const ref = (v) => aBytes32(v);

export function Final({ texto }) {
  return <p className="final">🔒 {texto}</p>;
}

export function NoDesplegado({ nombre }) {
  return (
    <div className="no-desplegado">
      <strong>Contrato pendiente de despliegue en {RED.nombre}.</strong>
      <p>
        {nombre} ya está compilado y probado (213 pruebas automáticas en total). En cuanto se despliegue con Remix y se registre su dirección,
        esta sala mostrará sus datos reales.
      </p>
    </div>
  );
}

/** Panel for accounts that administer roles of a contract (grant / revoke by address). */
export function PanelRoles(props) {
  return CON_ACCIONES ? <PanelRolesInterno {...props} /> : null;
}

function PanelRolesInterno({ nombre, gestionables, extra }) {
  const roles = ROLES[nombre];
  const { datos: mios } = useRoles(nombre, roles);
  const admin = mios?.DEFAULT_ADMIN_ROLE;
  if (!direccionDe(nombre) || !mios || !Object.values(mios).some(Boolean)) return null;
  const opciones = gestionables.map((r) => ({ valor: r, texto: r }));
  return (
    <details className="panel-roles">
      <summary>🔑 Gestión de roles ({Object.entries(mios).filter(([, v]) => v).map(([k]) => k).join(", ")})</summary>
      <div className="acciones-grid">
        {extra}
        <Accion
          titulo="Otorgar rol"
          contrato={nombre}
          metodo="grantRole"
          bloqueo={admin ? null : "Requiere DEFAULT_ADMIN_ROLE."}
          campos={[
            { nombre: "rol", etiqueta: "Rol", tipo: "select", opciones, inicial: gestionables[0] },
            { nombre: "cuenta", etiqueta: "Cuenta", ayuda: "0x…" },
          ]}
          construir={(v) => [[roles[v.rol], validarDir(v.cuenta)]]}
        />
        <Accion
          titulo="Revocar rol"
          peligro
          contrato={nombre}
          metodo="revokeRole"
          bloqueo={admin ? null : "Requiere DEFAULT_ADMIN_ROLE."}
          campos={[
            { nombre: "rol", etiqueta: "Rol", tipo: "select", opciones, inicial: gestionables[0] },
            { nombre: "cuenta", etiqueta: "Cuenta", ayuda: "0x…" },
          ]}
          construir={(v) => [[roles[v.rol], validarDir(v.cuenta)]]}
        />
      </div>
    </details>
  );
}

export function TusRoles(props) {
  return CON_ACCIONES ? <TusRolesInterno {...props} /> : <div className="tus-roles">👁 Consulta pública · datos leídos directamente de la blockchain</div>;
}

function TusRolesInterno({ nombre, extra = [] }) {
  const { cuenta } = useApp();
  const { datos } = useRoles(nombre, ROLES[nombre]);
  if (!cuenta) return <div className="tus-roles">Modo consulta · sin billetera</div>;
  const r = Object.entries(datos ?? {})
    .filter(([, v]) => v)
    .map(([k]) => k.replace("_ROLE", "").replace("DEFAULT_ADMIN", "ADMIN"));
  const todos = [...r, ...extra];
  return <div className="tus-roles">Tu papel: {todos.length ? todos.map((x) => <b key={x}>{x}</b>) : <i>visitante</i>}</div>;
}

export function Contador({ etiqueta, valor }) {
  return (
    <div className="contador">
      <span className="n">{valor ?? "·"}</span>
      <span className="e">{etiqueta}</span>
    </div>
  );
}

export function CabeceraMundo({ nombre, titulo, lema, children }) {
  const dir = direccionDe(nombre);
  const url = dir && enlace("address", dir);
  return (
    <header className="cab-mundo">
      <div className="cab-textos">
        <p className="contrato-nombre">
          {nombre}.sol{" "}
          {dir &&
            (url ? (
              <a href={url} target="_blank" rel="noreferrer">
                {corta(dir)} ↗
              </a>
            ) : (
              <code>{corta(dir)}</code>
            ))}
        </p>
        <h1>{titulo}</h1>
        <p className="lema">{lema}</p>
      </div>
      <div className="contadores">{children}</div>
    </header>
  );
}

/** Horizontal state machine; `actual` is the index of the current state. */
export function Flujo({ estados, actual, finales = [] }) {
  return (
    <ol className="flujo">
      {estados.map((e, i) => (
        <li key={e} className={`${i === actual ? "actual" : ""} ${i < actual ? "hecho" : ""} ${finales.includes(i) ? "final" : ""}`}>
          {e}
        </li>
      ))}
    </ol>
  );
}
