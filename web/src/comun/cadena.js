// Everything that talks to the blockchain lives here.
//  * Reading: a JsonRpcProvider on a PUBLIC Sepolia RPC (no wallet, no key) -> read-only mode.
//  * Writing: the visitor's MetaMask (window.ethereum). The private key never leaves MetaMask.
//  * Only Sepolia (11155111) is accepted. Every transaction re-checks the wallet's chainId right
//    before it is sent, so nothing can ever be sent to Ethereum Mainnet from this site.
//  * `npm run dev:local` (mode "hardhat") switches to a local `npx hardhat node` for development.
import {
  BrowserProvider,
  Contract,
  Interface,
  JsonRpcProvider,
  Network,
  decodeBytes32String,
  encodeBytes32String,
  getAddress,
  isAddress,
  isHexString,
  keccak256,
  toUtf8Bytes,
} from "ethers";
import sepolia from "@config/sepolia.json";
import abiCadena from "@abi/CadenaDeFrio.json";
import abiMiel from "@abi/Miel.json";
import abiVotacion from "@abi/Votacion.json";
import abiAgro from "@abi/AgroPay.json";
import abiGov from "@abi/GovTrust.json";
import indice from "@abi/index.json";

export const ES_LOCAL = import.meta.env.MODE === "hardhat";
// Public site: read-only, no wallet. Transaction forms exist only in local development
// (or when built with VITE_ACCIONES=1).
export const CON_ACCIONES = ES_LOCAL || import.meta.env.VITE_ACCIONES === "1";

export const ABIS = {
  CadenaDeFrio: abiCadena,
  Miel: abiMiel,
  Votacion: abiVotacion,
  AgroPay: abiAgro,
  GovTrust: abiGov,
};
export const ROLES = Object.fromEntries(
  Object.entries(indice.contracts).map(([n, c]) => [n, c.roles]),
);

function construirRed() {
  if (ES_LOCAL) {
    // deployments/localhost.json is written by `npm run deploy:local` (git-ignored, may not exist).
    const archivos = import.meta.glob("../../../deployments/localhost.json", { eager: true, import: "default" });
    const local = Object.values(archivos)[0];
    return {
      nombre: "Hardhat local",
      chainId: 31337n,
      rpcUrls: ["http://127.0.0.1:8545"],
      explorer: "",
      direcciones: local?.contracts ?? {},
    };
  }
  return {
    nombre: "Sepolia",
    chainId: BigInt(sepolia.chainId),
    rpcUrls: sepolia.rpcUrls,
    explorer: sepolia.explorer,
    direcciones: Object.fromEntries(Object.entries(sepolia.contracts).map(([n, c]) => [n, c.address])),
  };
}
export const RED = construirRed();
export const HEX_CHAIN = "0x" + RED.chainId.toString(16);

export function direccionDe(nombre) {
  const d = RED.direcciones[nombre];
  return d && isAddress(d) ? getAddress(d) : null;
}
export const desplegado = (nombre) => direccionDe(nombre) !== null;

// ------------------------------------------------------------------ reading (no wallet)
let lectorPromesa = null;
export function lector() {
  if (!lectorPromesa) {
    lectorPromesa = (async () => {
      const red = Network.from(RED.chainId);
      for (const url of RED.rpcUrls) {
        try {
          const p = new JsonRpcProvider(url, red, { staticNetwork: red, batchMaxCount: 1 });
          const id = BigInt(await p.send("eth_chainId", []));
          if (id !== RED.chainId) continue; // never read from a different chain
          return p;
        } catch {
          /* try the next public endpoint */
        }
      }
      lectorPromesa = null;
      throw new Error(`Ningún nodo público de ${RED.nombre} respondió. Intenta de nuevo en unos segundos.`);
    })();
  }
  return lectorPromesa;
}

export async function leer(nombre) {
  const dir = direccionDe(nombre);
  if (!dir) throw new Error(`${nombre} aún no está desplegado en ${RED.nombre}.`);
  return new Contract(dir, ABIS[nombre], await lector());
}

// ------------------------------------------------------------------ wallet
export const hayMetaMask = () => typeof window !== "undefined" && !!window.ethereum;

export async function chainIdBilletera() {
  return BigInt(await window.ethereum.request({ method: "eth_chainId" }));
}

export async function cambiarARed() {
  try {
    await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HEX_CHAIN }] });
  } catch (e) {
    if (e?.code === 4902 && !ES_LOCAL) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: HEX_CHAIN,
            chainName: "Sepolia",
            nativeCurrency: { name: "Sepolia Ether", symbol: "SepoliaETH", decimals: 18 },
            rpcUrls: RED.rpcUrls,
            blockExplorerUrls: [RED.explorer],
          },
        ],
      });
    } else throw e;
  }
}

export async function pedirCuentas() {
  if (!hayMetaMask()) throw new Error("No se detectó MetaMask en este navegador.");
  const cuentas = await window.ethereum.request({ method: "eth_requestAccounts" });
  return cuentas.map((c) => getAddress(c));
}

/** Signer for a transaction. Re-checks the chain every time: only RED.chainId is accepted. */
export async function firmante(cuentaLocal) {
  if (ES_LOCAL && cuentaLocal) {
    // Development only: unlocked accounts of the local Hardhat node (public test keys).
    return (await lector()).getSigner(cuentaLocal);
  }
  if (!hayMetaMask()) throw new Error("Necesitas MetaMask para firmar transacciones.");
  if ((await chainIdBilletera()) !== RED.chainId) {
    await cambiarARed();
    if ((await chainIdBilletera()) !== RED.chainId) {
      throw new Error(`MetaMask no está en ${RED.nombre}. No se envió nada.`);
    }
  }
  return new BrowserProvider(window.ethereum).getSigner();
}

export async function cuentasLocales() {
  if (!ES_LOCAL) return [];
  const p = await lector();
  return (await p.send("eth_accounts", [])).map((c) => getAddress(c));
}

// ------------------------------------------------------------------ errors
const INTERFACES = Object.values(ABIS).map((a) => new Interface(a));

const MENSAJES = {
  AccessControlUnauthorizedAccount: "Tu cuenta no tiene el rol necesario para esta acción.",
  CodigoDuplicado: "Ese código ya existe.",
  CodigoInvalido: "El código no puede estar vacío.",
  DireccionInvalida: "Dirección inválida (no puede ser la dirección cero).",
  EstadoInvalido: "El registro no está en el estado que permite esta acción.",
  LoteEnCuarentena: "El lote está en cuarentena: no puede despacharse ni entregarse.",
  LoteInexistente: "Ese lote no existe.",
  NoEsHospitalDelLote: "Solo el hospital destino puede registrar la recepción.",
  NoEsLaboratorioDelLote: "Solo el laboratorio del lote puede hacer esto.",
  NoEsTransportistaDelLote: "Solo el transportista autorizado del lote puede hacer esto.",
  TransportistaNoAutorizado: "Primero hay que autorizar un transportista.",
  HumedadFueraDeRangoFisico: "La humedad no puede superar el 100 %.",
  LoteRechazado: "El lote fue rechazado: no puede certificarse.",
  NoAutorizado: "Esa cuenta no está autorizada.",
  SinCertificado: "Ese lote no tiene certificado.",
  YaAutorizado: "Esa cuenta ya estaba autorizada.",
  FueraDelPeriodo: "Fuera del periodo de votación.",
  NoEsOrganizador: "Solo el organizador del proceso puede hacer esto.",
  NumeroDeOpcionesInvalido: "Debe haber entre 2 y 20 opciones.",
  OpcionInexistente: "Esa opción no existe.",
  OpcionVacia: "Ninguna opción puede estar vacía.",
  PeriodoFinalizado: "El periodo de votación ya terminó.",
  PeriodoInvalido: "El fin debe ser posterior al inicio y estar en el futuro.",
  PeriodoNoFinalizado: "Solo se puede cerrar cuando termine el periodo.",
  ProcesoInexistente: "Ese proceso no existe.",
  RaizInvalida: "La raíz del padrón no puede ser cero.",
  ResultadosNoDisponibles: "Los resultados se publican cuando termina el periodo de votación.",
  TituloInvalido: "El título no puede estar vacío.",
  VotanteNoAutorizado: "Tu cuenta no está en el padrón (prueba Merkle inválida).",
  VotoDuplicado: "Esta cuenta ya votó en este proceso.",
  AcidezFueraDeEscala: "El pH debe estar entre 0 y 14.",
  CompradorEsProductor: "El comprador no puede ser el productor del lote.",
  DepositoDuplicado: "Ya se depositaron los fondos.",
  FondosInsuficientes: "No hay fondos suficientes en custodia.",
  LoteYaComprometido: "Ese lote ya tiene una transacción.",
  MontoIncorrecto: "El depósito debe ser exactamente el precio.",
  NoEsComprador: "Solo el comprador puede hacer esto.",
  EvaluadorConConflicto: "El comprador o el productor no pueden evaluar su propio trato.",
  PlazoConfirmacionVigente: "El comprador aún está dentro de su plazo para confirmar el trato.",
  NoEsEvaluadorDeLaTransaccion: "Solo el evaluador de esta transacción puede hacer esto.",
  NoEsProductor: "Solo el productor puede hacer esto.",
  PrecioInvalido: "El precio debe ser mayor que cero.",
  SinFondosParaReembolsar: "No hay depósito que reembolsar.",
  TransaccionInexistente: "Esa transacción no existe.",
  TransaccionRechazada: "La transacción fue rechazada: el pago nunca se libera.",
  TransferenciaFallida: "La transferencia de ETH falló.",
  ReentrancyGuardReentrantCall: "Llamada reentrante bloqueada.",
  ContratoInexistente: "Ese contrato no existe.",
  DescripcionInvalida: "La descripción no puede estar vacía.",
  HitoInexistente: "Ese hito no existe.",
  HitoNoAprobado: "El hito no está aprobado por el supervisor.",
  HitoYaPagado: "Ese hito ya fue pagado.",
  MontoInvalido: "El monto debe ser mayor que cero.",
  NoEsContratista: "Solo el contratista puede hacer esto.",
  NoEsEntidadDelContrato: "Solo la entidad del contrato puede hacer esto.",
  NoEsSupervisor: "Solo el supervisor puede hacer esto.",
  RolesNoDistintos: "Entidad, contratista y supervisor deben ser cuentas distintas.",
  SaldoInsuficiente: "Saldo insuficiente en la garantía del contrato.",
};

function datosRevert(e) {
  for (const d of [e?.data, e?.error?.data, e?.info?.error?.data, e?.info?.error?.data?.data, e?.error?.data?.data]) {
    if (typeof d === "string" && d.startsWith("0x") && d.length >= 10) return d;
  }
  return null;
}

export function explicarError(e) {
  if (e?.code === "ACTION_REJECTED" || e?.code === 4001 || e?.info?.error?.code === 4001) {
    return "Rechazaste la firma en MetaMask. No se envió nada.";
  }
  let nombre = e?.revert?.name;
  if (!nombre) {
    const d = datosRevert(e);
    if (d) {
      for (const i of INTERFACES) {
        try {
          const p = i.parseError(d);
          if (p) {
            nombre = p.name;
            break;
          }
        } catch {
          /* next */
        }
      }
    }
  }
  if (nombre) return `${MENSAJES[nombre] ?? "El contrato rechazó la operación."} (${nombre})`;
  if (e?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(e?.message ?? "")) {
    return "No tienes suficiente ETH de prueba para pagar el gas.";
  }
  return e?.shortMessage ?? e?.message ?? String(e);
}

// ------------------------------------------------------------------ formatting helpers
export const enlace = (tipo, valor) => (RED.explorer ? `${RED.explorer}/${tipo}/${valor}` : null);
export const corta = (dir) => (dir ? `${dir.slice(0, 6)}…${dir.slice(-4)}` : "—");
export const CERO32 = "0x" + "00".repeat(32);
export const DIR_CERO = "0x0000000000000000000000000000000000000000";

export function fecha(seg) {
  const n = Number(seg);
  if (!n) return "—";
  return new Date(n * 1000).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" });
}

/** x100 integer -> "4.37" */
export const escala = (v, dec = 2) => (Number(v) / 100).toFixed(dec);

/** Decimal text -> x100 integer (rounded). */
export function aEscala(texto) {
  const n = Number(String(texto).replace(",", "."));
  if (!Number.isFinite(n)) throw new Error(`"${texto}" no es un número.`);
  return Math.round(n * 100);
}

/**
 * bytes32 reference for a document or a note:
 *  - 0x + 64 hex: used as is;
 *  - short text (<= 31 bytes): stored readable (encodeBytes32String);
 *  - longer text: keccak256 of the text.
 */
export function aBytes32(texto) {
  const t = String(texto ?? "").trim();
  if (!t) return CERO32;
  if (isHexString(t, 32)) return t;
  if (toUtf8Bytes(t).length <= 31) return encodeBytes32String(t);
  return keccak256(toUtf8Bytes(t));
}

/** Readable form of a bytes32: the short text if it was one, otherwise the shortened hash. */
export function leerBytes32(b) {
  if (!b || b === CERO32) return { texto: "—", esTexto: false };
  try {
    const t = decodeBytes32String(b);
    if (t && /^[\p{L}\p{N}\p{P}\p{Zs}°%$+<>=|~^`]+$/u.test(t)) return { texto: t, esTexto: true };
  } catch {
    /* not a short string */
  }
  return { texto: `${b.slice(0, 10)}…${b.slice(-6)}`, esTexto: false, completo: b };
}

export async function huellaArchivo(archivo) {
  const buf = new Uint8Array(await archivo.arrayBuffer());
  return keccak256(buf);
}
