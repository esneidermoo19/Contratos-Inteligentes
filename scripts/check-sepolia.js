// READ-ONLY verification of the contracts deployed manually with Remix + MetaMask.
//
//   npm run sepolia:check                (= node scripts/check-sepolia.js config/sepolia.json)
//
// Reads config/sepolia.json and, for every contract that has an address:
//   * confirms the RPC is Ethereum Sepolia (chainId 11155111) - any other chain, including
//     Mainnet (1), aborts the script;
//   * checks there is code at the address and that its runtime bytecode (ignoring the metadata hash)
//     is identical to the artifact that passed the test suite;
//   * if "deployer" is set, checks the deployer holds the roles the constructor grants;
//   * prints a few public counters so you can see the contract answering.
// It never signs or sends transactions and needs no private key.
//
// Local rehearsal (against `npx hardhat node`): node scripts/check-sepolia.js <config> --local-test
// is accepted only when every RPC URL is 127.0.0.1/localhost and the chainId is 31337.
import { readFile } from "node:fs/promises";
import { Contract, JsonRpcProvider, getAddress, isAddress } from "ethers";

const SEPOLIA = 11155111n;
const LOCAL = 31337n;
const [, , rutaConfig = "config/sepolia.json", ...flags] = process.argv;
const pruebaLocal = flags.includes("--local-test");

const config = JSON.parse(await readFile(rutaConfig, "utf8"));
const indice = JSON.parse(await readFile("abi/index.json", "utf8"));

if (pruebaLocal && !config.rpcUrls.every((u) => /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(u))) {
  throw new Error("--local-test is only allowed with localhost RPC URLs.");
}
const cadenaEsperada = pruebaLocal ? LOCAL : SEPOLIA;

/** Removes the CBOR metadata appended by solc (its length is in the last 2 bytes). */
function sinMetadatos(hex) {
  const h = hex.startsWith("0x") ? hex.slice(2) : hex;
  const largo = parseInt(h.slice(-4), 16);
  return h.slice(0, h.length - (largo + 2) * 2).toLowerCase();
}

async function conectar() {
  for (const url of config.rpcUrls) {
    try {
      const proveedor = new JsonRpcProvider(url, undefined, { staticNetwork: true, batchMaxCount: 1 });
      const chainId = BigInt(await proveedor.send("eth_chainId", []));
      if (chainId !== cadenaEsperada) {
        throw new Error(`RPC ${url} is on chainId ${chainId}, expected ${cadenaEsperada}. Aborting (never Mainnet).`);
      }
      return { proveedor, url };
    } catch (e) {
      if (String(e.message).includes("Aborting")) throw e;
      console.log(`  RPC ${url} not available (${e.shortMessage ?? e.message}), trying the next one...`);
    }
  }
  throw new Error("No RPC endpoint available.");
}

const CONSULTAS = {
  CadenaDeFrio: ["totalLotes"],
  Miel: ["totalLotes", "totalCertificados"],
  Votacion: ["totalProcesos"],
  AgroPay: ["totalLotes", "totalTransacciones", "totalEnCustodia"],
  GovTrust: ["totalContratos", "totalEnCustodia"],
};

const { proveedor, url } = await conectar();
console.log(`Network: chainId ${cadenaEsperada} via ${url}\n`);

let errores = 0;
let pendientes = 0;
const desplegador = config.deployer && isAddress(config.deployer) ? getAddress(config.deployer) : null;

for (const [nombre, datos] of Object.entries(config.contracts)) {
  if (!datos.address) {
    console.log(`… ${nombre.padEnd(13)} pending (no address in ${rutaConfig})`);
    pendientes++;
    continue;
  }
  if (!isAddress(datos.address)) {
    console.log(`✘ ${nombre.padEnd(13)} invalid address "${datos.address}"`);
    errores++;
    continue;
  }
  const direccion = getAddress(datos.address);
  const codigo = await proveedor.getCode(direccion);
  if (codigo === "0x") {
    console.log(`✘ ${nombre.padEnd(13)} ${direccion}: no contract code at this address`);
    errores++;
    continue;
  }
  const artefacto = JSON.parse(await readFile(`artifacts/contracts/${nombre}.sol/${nombre}.json`, "utf8"));
  const identico = sinMetadatos(codigo) === sinMetadatos(artefacto.deployedBytecode);
  if (!identico) errores++;

  const abi = JSON.parse(await readFile(`abi/${nombre}.json`, "utf8"));
  const contrato = new Contract(direccion, abi, proveedor);
  const detalles = [];
  for (const fn of CONSULTAS[nombre]) detalles.push(`${fn}=${await contrato[fn]()}`);

  let roles = "";
  if (desplegador && identico) {
    const faltan = [];
    for (const rol of indice.contracts[nombre].rolesGrantedToDeployer) {
      if (!(await contrato.hasRole(indice.contracts[nombre].roles[rol], desplegador))) faltan.push(rol);
    }
    roles = faltan.length ? `  deployer MISSING ${faltan.join(", ")}` : "  deployer roles OK";
    if (faltan.length) errores++;
  }

  console.log(
    `${identico ? "✔" : "✘"} ${nombre.padEnd(13)} ${direccion}  bytecode ${identico ? "matches tested artifact" : "DOES NOT MATCH"}${roles}\n` +
      `                 ${detalles.join("  ")}`,
  );
}

console.log(`\n${errores ? `${errores} problem(s) found.` : "No problems found."}${pendientes ? ` ${pendientes} contract(s) pending.` : ""}`);
process.exit(errores ? 1 : 0);
