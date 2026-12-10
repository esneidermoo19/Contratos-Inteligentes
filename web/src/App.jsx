import { useEffect, useState } from "react";
import { useApp } from "./comun/contexto.jsx";
import { Avisos } from "./comun/ui.jsx";
import { CON_ACCIONES, ES_LOCAL, RED, corta, desplegado, hayMetaMask, cambiarARed } from "./comun/cadena.js";
import Frio from "./mundos/Frio.jsx";
import Miel from "./mundos/Miel.jsx";
import Votacion from "./mundos/Votacion.jsx";
import AgroPay from "./mundos/AgroPay.jsx";
import GovTrust from "./mundos/GovTrust.jsx";

export const MUNDOS = [
  { ruta: "frio", contrato: "CadenaDeFrio", nombre: "Criolab", sub: "Cadena de frío de vacunas", icono: "❄", Comp: Frio,
    texto: "Lotes de vacunas que viajan entre 2 °C y 8 °C. Una sola lectura fuera de rango y el lote queda en cuarentena para siempre." },
  { ruta: "miel", contrato: "Miel", nombre: "La Colmena", sub: "Certificación de miel", icono: "⬢", Comp: Miel,
    texto: "El laboratorio mide humedad, HMF y δ¹³C. El contrato, y no una persona, dicta si la miel es auténtica." },
  { ruta: "votacion", contrato: "Votacion", nombre: "La Asamblea", sub: "Votación con padrón Merkle", icono: "✉", Comp: Votacion,
    texto: "Un voto por cuenta del padrón, probado con un árbol Merkle. Resultados solo al cerrar." },
  { ruta: "agropay", contrato: "AgroPay", nombre: "El Mercado", sub: "Pagos agrícolas en custodia", icono: "⚖", Comp: AgroPay,
    texto: "El comprador deposita, un oráculo evalúa la cosecha y solo entonces el productor cobra." },
  { ruta: "govtrust", contrato: "GovTrust", nombre: "La Obra", sub: "Contratación pública por hitos", icono: "⌂", Comp: GovTrust,
    texto: "La entidad deja la garantía en custodia; cada hito se paga solo cuando el supervisor lo aprueba." },
];

function useRuta() {
  const leerHash = () => window.location.hash.replace(/^#\/?/, "").split("?")[0];
  const [ruta, setRuta] = useState(leerHash);
  useEffect(() => {
    const f = () => {
      setRuta(leerHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return ruta;
}

function Billetera() {
  if (!CON_ACCIONES) return null;
  return <BilleteraInterna />;
}

function BilleteraInterna() {
  const { cuenta, redOk, conectar, desconectar, locales, setCuenta } = useApp();
  if (ES_LOCAL) {
    return (
      <label className="billetera local">
        <span>Cuenta local</span>
        <select value={cuenta ?? ""} onChange={(e) => setCuenta(e.target.value ? e.target.value.toLowerCase() : null)}>
          <option value="">— solo lectura —</option>
          {locales.map((c, i) => (
            <option key={c} value={c.toLowerCase()}>
              #{i} {corta(c)}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (!cuenta) {
    return (
      <button className="billetera" onClick={conectar} title={hayMetaMask() ? "" : "Instala MetaMask para firmar transacciones"}>
        {hayMetaMask() ? "Conectar MetaMask" : "Sin MetaMask · solo lectura"}
      </button>
    );
  }
  if (!redOk) {
    return (
      <button className="billetera alerta" onClick={() => cambiarARed().catch(() => {})}>
        Cambiar a {RED.nombre}
      </button>
    );
  }
  return (
    <button className="billetera conectada" onClick={desconectar} title="Desconectar de este sitio">
      <span className="punto" /> {corta(cuenta)}
    </button>
  );
}

function Barra({ ruta }) {
  return (
    <nav className="barra">
      <a href="#/" className="marca">
        <span className="marca-logo">5</span> Contratos
      </a>
      <div className="enlaces">
        {MUNDOS.map((m) => (
          <a key={m.ruta} href={`#/${m.ruta}`} className={`enl-${m.ruta} ${ruta === m.ruta ? "activo" : ""}`}>
            <span aria-hidden>{m.icono}</span> {m.nombre}
          </a>
        ))}
      </div>
      <div className="red">
        <span className={`insignia-red ${ES_LOCAL ? "local" : ""}`}>{RED.nombre}</span>
        <Billetera />
      </div>
    </nav>
  );
}

function Portal() {
  const pendientes = MUNDOS.filter((m) => !desplegado(m.contrato)).length;
  return (
    <main className="portal">
      <section className="portal-hero">
        <p className="kicker">Proyecto académico · Ethereum {RED.nombre}</p>
        <h1>
          Cinco contratos.
          <br />
          <em>Cinco mundos.</em>
        </h1>
        <p className="portal-intro">
          Vacunas que no se pueden calentar, miel que no se puede falsificar, votos que no se pueden duplicar, pagos que no se liberan sin
          evaluación y obras públicas que no se pagan sin supervisor. Las reglas no están en este sitio: están escritas en Solidity y las hace
          cumplir la red.
        </p>
        <div className="portal-modos">
          <div>
            <b>👁 Sin billetera</b> cualquiera puede recorrer los cinco contratos y leer sus datos reales, sin instalar nada.
          </div>
          {CON_ACCIONES && <div>
            <b>🦊 Con MetaMask</b> en {RED.nombre}, puedes ejecutar las acciones que tu cuenta tenga permitidas, pagando el gas con ETH de prueba.
          </div>}
        </div>
        {pendientes > 0 && (
          <p className="portal-aviso">
            {pendientes === 5 ? "Los contratos aún no están desplegados" : `${pendientes} contrato(s) aún sin desplegar`} en {RED.nombre}: puedes
            recorrer las salas y ver cómo funcionan.
          </p>
        )}
      </section>
      <section className="puertas">
        {MUNDOS.map((m, i) => (
          <a key={m.ruta} href={`#/${m.ruta}`} className={`puerta puerta-${m.ruta}`} style={{ "--i": i }}>
            <span className="puerta-icono" aria-hidden>
              {m.icono}
            </span>
            <span className="puerta-sub">{m.sub}</span>
            <span className="puerta-nombre">{m.nombre}</span>
            <span className="puerta-texto">{m.texto}</span>
            <span className="puerta-pie">
              {m.contrato}.sol · {desplegado(m.contrato) ? "en vivo" : "pendiente"} →
            </span>
          </a>
        ))}
      </section>
      <footer className="pie">
        <p>
          Solidity 0.8.28 · OpenZeppelin 5.6.1 · 213 pruebas automáticas · 100 % de cobertura de líneas. Sin auditoría profesional: es un
          ejercicio académico y solo existe en una red de pruebas, sin dinero real.
        </p>
        <p>
          <a href="https://github.com/esneidermoo19/Contratos-Inteligentes" target="_blank" rel="noreferrer">
            Código fuente y documentación ↗
          </a>
        </p>
      </footer>
    </main>
  );
}

export default function App() {
  const ruta = useRuta();
  const mundo = MUNDOS.find((m) => m.ruta === ruta);
  useEffect(() => {
    document.title = mundo ? `${mundo.nombre} · ${mundo.contrato}` : `Cinco Contratos · ${RED.nombre}`;
    document.body.dataset.mundo = mundo?.ruta ?? "portal";
    document.body.classList.toggle("solo-lectura", !CON_ACCIONES);
  }, [mundo]);
  return (
    <>
      <Barra ruta={ruta} />
      {mundo ? (
        <main className={`mundo mundo-${mundo.ruta}`}>
          <mundo.Comp />
        </main>
      ) : (
        <Portal />
      )}
      <Avisos />
    </>
  );
}
