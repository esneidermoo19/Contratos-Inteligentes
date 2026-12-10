import { createContext, useCallback, useContext, useEffect, useState } from "react";
import {
  ES_LOCAL,
  RED,
  chainIdBilletera,
  cambiarARed,
  cuentasLocales,
  enlace,
  explicarError,
  firmante,
  hayMetaMask,
  leer,
  pedirCuentas,
  ABIS,
  direccionDe,
} from "./cadena.js";
import { Contract } from "ethers";

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

/** Re-runs `cargar` whenever the blockchain data changes (after every confirmed transaction). */
export function useDatos(cargar, deps = []) {
  const { version } = useApp();
  const [estado, setEstado] = useState({ cargando: true, datos: null, error: null });
  useEffect(() => {
    // One flag per request: a slower, older response can never overwrite a newer one.
    let vigente = true;
    setEstado((e) => ({ ...e, cargando: true }));
    cargar()
      .then((datos) => vigente && setEstado({ cargando: false, datos, error: null }))
      .catch((error) => vigente && setEstado({ cargando: false, datos: null, error }));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return estado;
}

export function ProveedorApp({ children }) {
  const [cuenta, setCuenta] = useState(null);
  const [redOk, setRedOk] = useState(true);
  const [version, setVersion] = useState(0);
  const [avisos, setAvisos] = useState([]);
  const [locales, setLocales] = useState([]);
  const refrescar = useCallback(() => setVersion((v) => v + 1), []);

  // MetaMask events
  useEffect(() => {
    if (ES_LOCAL) {
      cuentasLocales()
        .then(setLocales)
        .catch(() => setLocales([]));
      return;
    }
    if (!hayMetaMask()) return;
    const eth = window.ethereum;
    const alCambiarCuentas = (c) => setCuenta(c?.[0] ? c[0].toLowerCase() : null);
    const alCambiarRed = (id) => setRedOk(BigInt(id) === RED.chainId);
    eth.request({ method: "eth_accounts" }).then(alCambiarCuentas).catch(() => {});
    chainIdBilletera().then((id) => setRedOk(id === RED.chainId)).catch(() => {});
    eth.on?.("accountsChanged", alCambiarCuentas);
    eth.on?.("chainChanged", alCambiarRed);
    return () => {
      eth.removeListener?.("accountsChanged", alCambiarCuentas);
      eth.removeListener?.("chainChanged", alCambiarRed);
    };
  }, []);

  const avisar = useCallback((a) => {
    const id = Math.random().toString(36).slice(2);
    setAvisos((l) => [...l.slice(-3), { id, ...a }]);
    return id;
  }, []);
  const actualizarAviso = useCallback((id, cambios) => {
    setAvisos((l) => l.map((a) => (a.id === id ? { ...a, ...cambios } : a)));
  }, []);
  const cerrarAviso = useCallback((id) => setAvisos((l) => l.filter((a) => a.id !== id)), []);

  const conectar = useCallback(async () => {
    try {
      const [c] = await pedirCuentas();
      setCuenta(c.toLowerCase());
      if ((await chainIdBilletera()) !== RED.chainId) await cambiarARed();
      setRedOk((await chainIdBilletera()) === RED.chainId);
    } catch (e) {
      avisar({ tipo: "error", titulo: "No se pudo conectar", texto: explicarError(e) });
    }
  }, [avisar]);

  /**
   * Sends one transaction: nombre = contract, metodo, args, opciones {value}.
   * Simulates first (so a revert is explained before MetaMask asks for a signature),
   * then sends, waits for 1 confirmation and refreshes every view.
   */
  const enviar = useCallback(
    async (nombre, metodo, args = [], opciones = {}, titulo = metodo) => {
      const id = avisar({ tipo: "pendiente", titulo, texto: "Preparando…" });
      try {
        const signer = await firmante(ES_LOCAL ? cuenta : undefined);
        const c = new Contract(direccionDe(nombre), ABIS[nombre], signer);
        await c[metodo].staticCall(...args, opciones); // explains reverts without spending gas
        actualizarAviso(id, { texto: ES_LOCAL ? "Enviando…" : "Confirma la transacción en MetaMask…" });
        const tx = await c[metodo](...args, opciones);
        actualizarAviso(id, { texto: "Enviada. Esperando a que se mine el bloque…", hash: tx.hash, url: enlace("tx", tx.hash) });
        const recibo = await tx.wait();
        actualizarAviso(id, { tipo: "ok", texto: `Confirmada en el bloque ${recibo.blockNumber}.` });
        refrescar();
        return recibo;
      } catch (e) {
        actualizarAviso(id, { tipo: "error", texto: explicarError(e) });
        return null;
      }
    },
    [avisar, actualizarAviso, refrescar, cuenta],
  );

  const valor = {
    cuenta,
    setCuenta,
    redOk,
    conectar,
    desconectar: () => setCuenta(null),
    enviar,
    version,
    refrescar,
    avisos,
    cerrarAviso,
    avisar,
    locales,
    leer,
  };
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

/** Which of the given roles (name -> bytes32) the connected account holds in a contract. */
export function useRoles(nombre, roles) {
  const { cuenta } = useApp();
  return useDatos(async () => {
    if (!cuenta || !direccionDe(nombre)) return {};
    const c = await leer(nombre);
    const res = {};
    for (const [r, h] of Object.entries(roles)) res[r] = await c.hasRole(h, cuenta);
    return res;
  }, [cuenta, nombre]);
}
