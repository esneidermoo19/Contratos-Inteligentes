// Deploys the five contracts to a LOCAL network and records their addresses.
//
//   In-process (throw-away) chain:  npx hardhat run scripts/deploy.js
//   Standalone local node:          npx hardhat node                      (terminal 1)
//                                   npx hardhat run scripts/deploy.js --network localhost  (terminal 2)
//
// The deployer (account #0 of the local node) receives every administrative role:
//   CadenaDeFrio: DEFAULT_ADMIN_ROLE + LABORATORIO_ROLE
//   Miel:         DEFAULT_ADMIN_ROLE + COOPERATIVA_ROLE
//   Votacion:     DEFAULT_ADMIN_ROLE + ORGANIZADOR_ROLE
//   AgroPay:      DEFAULT_ADMIN_ROLE + AUDITOR_ROLE
//   GovTrust:     DEFAULT_ADMIN_ROLE + ENTIDAD_ROLE
//
// Safety: the script refuses to run on any chain other than the local Hardhat chain (31337).
import { network } from "hardhat";
import { mkdir, writeFile } from "node:fs/promises";

const CONTRATOS = ["CadenaDeFrio", "Miel", "Votacion", "AgroPay", "GovTrust"];
const CHAIN_ID_LOCAL = 31337n;

const conexion = await network.create();
const { ethers } = conexion;

const { chainId } = await ethers.provider.getNetwork();
if (chainId !== CHAIN_ID_LOCAL) {
  throw new Error(`Refusing to deploy: chainId ${chainId} is not the local Hardhat chain (${CHAIN_ID_LOCAL}).`);
}

const [deployer] = await ethers.getSigners();
console.log(`Network: ${conexion.networkName} (chainId ${chainId})`);
console.log(`Deployer: ${deployer.address}`);
console.log(`Balance:  ${ethers.formatEther(await ethers.provider.getBalance(deployer.address))} ETH\n`);

const direcciones = {};
for (const nombre of CONTRATOS) {
  const contrato = await ethers.deployContract(nombre);
  await contrato.waitForDeployment();
  const recibo = await contrato.deploymentTransaction().wait();
  direcciones[nombre] = await contrato.getAddress();
  console.log(`${nombre.padEnd(13)} ${direcciones[nombre]}  (block ${recibo.blockNumber}, gas ${recibo.gasUsed})`);
}

const salida = {
  network: conexion.networkName,
  chainId: Number(chainId),
  deployer: deployer.address,
  deployedAt: new Date().toISOString(),
  contracts: direcciones,
};
await mkdir("deployments", { recursive: true });
const archivo = `deployments/${conexion.networkName}.json`;
await writeFile(archivo, JSON.stringify(salida, null, 2) + "\n");
console.log(`\nAddresses saved to ${archivo}`);
