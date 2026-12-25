# Contratos Inteligentes – cinco contratos inteligentes académicos

[English](README.md) · **Español**

Cinco contratos inteligentes de Ethereum independientes, escritos en Solidity, compilados y probados localmente con Hardhat 3,
desplegados en la red de pruebas Ethereum Sepolia y visibles en <https://contratos.ttr.lat>.

| Contrato | Qué hace |
|---|---|
| ❅ **CadenaDeFrio** | Registra la temperatura de un lote en transporte; una lectura fuera de 2–8 °C lo pone en cuarentena, y un lote en cuarentena nunca puede despacharse ni entregarse. |
| ⬢ **Miel** | Los laboratorios envían resultados de humedad, HMF y δ13C; el contrato aprueba o rechaza el lote con los límites 20 %, 40 mg/kg y −24.5 ‰, y certifica solo los lotes aprobados. |
| ✎ **Votacion** | Solo los miembros de un grupo autorizado (demostrado con una prueba de Merkle, sin datos personales en la cadena) pueden votar, una vez por proceso y dentro de un periodo de votación. |
| ⇄ **AgroPay** | Custodia para una compra: el depósito del comprador llega al productor solo después de que un oráculo autorizado aprueba el lote y el comprador confirma (o deja pasar 7 días sin confirmar); rechazado → reembolso. |
| ⌂ **GovTrust** | Custodia de la garantía de un contrato público: cada hito se paga solo tras la aprobación del supervisor, una vez, y nunca por encima del saldo disponible. |

> **Proyecto académico.** Sin auditoría. El despliegue público se limita a la **red de pruebas Ethereum Sepolia**,
> hecho manualmente con Remix + MetaMask; nunca en Ethereum Mainnet, nunca con fondos reales.
> Votacion no ofrece voto secreto. Consulta [docs/SECURITY.es.md](docs/SECURITY.es.md).

## ◆ Estado

| Comprobación | Resultado (2026-12-25) |
|---|---|
| Compilación | 5 contratos + 2 mocks de prueba, solc 0.8.28, 0 advertencias |
| Pruebas | **220 pasan, 0 fallan** |
| Cobertura | 100 % de líneas y sentencias |
| Despliegue local + demo | todos los flujos válidos funcionan, las 13 operaciones prohibidas se rechazan |
| Archivos para Remix | los 5 archivos aplanados compilan al bytecode y ABI probados |
| Despliegue en Sepolia | 5 contratos en vivo; 3 coinciden con este repositorio, **AgroPay y Votacion están pendientes de volver a desplegarse** |

Detalles: [docs/TEST_RESULTS.es.md](docs/TEST_RESULTS.es.md) · salidas sin editar en [`reports/`](reports).

## ◆ Despliegue en vivo (Sepolia)

| Contrato | Dirección en Sepolia | Mismo bytecode que este repositorio |
|---|---|---|
| CadenaDeFrio | [`0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4`](https://sepolia.etherscan.io/address/0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4) | ✓ |
| Miel | [`0x6509A9Ce9788164763A95a89fB9374CCe216B1De`](https://sepolia.etherscan.io/address/0x6509A9Ce9788164763A95a89fB9374CCe216B1De) | ✓ |
| Votacion | [`0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2`](https://sepolia.etherscan.io/address/0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2) | ✗ versión anterior |
| AgroPay | [`0xE94E31Cae3e11458558bE72030A217FedfFaD7a4`](https://sepolia.etherscan.io/address/0xE94E31Cae3e11458558bE72030A217FedfFaD7a4) | ✗ versión anterior |
| GovTrust | [`0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad`](https://sepolia.etherscan.io/address/0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad) | ✓ |

Los contratos no son actualizables. Las instancias de AgroPay y Votacion en Sepolia se desplegaron antes de los
arreglos del 2026-12-16, así que hasta que se vuelvan a desplegar se comportan distinto del código fuente y del
resto de esta documentación:

* **AgroPay:** no hay aceptación tácita (un comprador que nunca confirma mantiene el pago bloqueado), y el comprador
  o el productor también podían actuar como evaluador.
* **Votacion:** los resultados solo se pueden leer después de que el organizador cierra el proceso.

Pasos para reemplazarlos: [DEPLOY_SEPOLIA_REMIX.es.md §9](docs/DEPLOY_SEPOLIA_REMIX.es.md#9-volver-a-desplegar-un-contrato).

## ◆ Inicio rápido

Requisitos: Node.js ≥ 22.10 y npm (comprobado con Node 22.24 y 24.16).

```bash
npm install          # instalar dependencias
npm run compile      # compilar los contratos
npm test             # ejecutar las 220 pruebas
npm run coverage     # informe de cobertura
```

Desplegar y probar todo en una blockchain local:

```bash
npm run node         # terminal 1: nodo local en http://127.0.0.1:8545 (chainId 31337)
npm run deploy:local # terminal 2: desplegar los cinco contratos
npm run demo:local   # terminal 2: ejecutar un escenario por contrato (operaciones válidas + prohibidas)
```

En Windows PowerShell, si los scripts están bloqueados, usa `npm.cmd` / `npx.cmd`.

## ◆ Sitio web público (`web/`)

Sitio con una "sala" temática por contrato (Criolab, La Colmena, La Asamblea, El Mercado, La Obra),
publicado en <https://contratos.ttr.lat>. Sin billetera lee los contratos a través de un RPC público de Sepolia
(no hay que instalar nada). Los visitantes con MetaMask en Sepolia también pueden "Conectar MetaMask" y enviar las
transacciones que permitan los roles de su cuenta; los contratos hacen cumplir los permisos y cada transacción vuelve
a comprobar el chainId (11155111), así que nada puede enviarse a Mainnet. La construcción del contenedor lo activa con
`VITE_ACCIONES=1` (argumento de build en `web/Dockerfile`; usa `--build-arg VITE_ACCIONES=0` para una versión de solo lectura).
Las direcciones de los contratos vienen de `config/sepolia.json` y los ABI de `abi/`.

```bash
cd web && npm install
npm run dev          # Sepolia, solo lectura (VITE_ACCIONES=1 npm run dev agrega MetaMask + formularios)
npm run dev:local    # `npx hardhat node` local + `npm run deploy:local`, con formularios de transacciones para probar
npm run build        # sitio estático en web/dist
```

Contenedor: `web/Dockerfile` (contexto de build = raíz del repositorio) sirve `web/dist` con nginx en el puerto 80
(comprobación de salud en `/salud`).

## ◆ Flujo de despliegue

El desarrollo local y el despliegue público son independientes:

| Etapa | Herramienta | Comando / guía |
|---|---|---|
| Desarrollar, compilar, probar | Hardhat (solo local, sin claves) | `npm test` |
| Preparar archivos para Remix | Hardhat flatten + comprobación con solc-js | `npm run remix:prepare` → `remix/*.sol`, `abi/*.json` |
| Desplegar en Sepolia | **Tú**, con Remix IDE + MetaMask | [docs/DEPLOY_SEPOLIA_REMIX.es.md](docs/DEPLOY_SEPOLIA_REMIX.es.md) |
| Registrar direcciones | editar `config/sepolia.json` | las direcciones son públicas |
| Verificar el despliegue (solo lectura) | RPC público de Sepolia | `npm run sepolia:check` |

`remix:prepare` comprueba que cada archivo aplanado compila, con la configuración de Remix, **exactamente al
bytecode de ejecución y al ABI que pasaron las pruebas**. `sepolia:check` rechaza cualquier cadena que no sea Sepolia.

Probar un solo contrato:

```bash
npx hardhat test mocha test/CadenaDeFrio.test.js
npx hardhat test mocha test/Miel.test.js
npx hardhat test mocha test/Votacion.test.js
npx hardhat test mocha test/AgroPay.test.js
npx hardhat test mocha test/GovTrust.test.js
```

## ◆ Estructura del proyecto

```
contracts/             CadenaDeFrio.sol, Miel.sol, Votacion.sol, AgroPay.sol, GovTrust.sol
contracts/mocks/       contratos atacantes usados solo por las pruebas de reentrada
test/                  una suite de Mocha + Chai por contrato
scripts/deploy.js      despliegue en una cadena local (rechaza cualquier otra)
scripts/demo.js        demostración de extremo a extremo en el nodo local
scripts/prepare-remix.js  aplanado + exportación de ABI + comprobación de bytecode equivalente para Remix
scripts/check-sepolia.js  verificación de solo lectura del despliegue en Sepolia
remix/                 fuentes aplanadas en un solo archivo para desplegar con Remix (generadas)
abi/                   ABI de cada contrato + index.json con roles, unidades y configuración (generados)
web/                   sitio web público: React + Vite, Dockerfile y nginx.conf
config/sepolia.json    chain id de Sepolia, RPC públicos y direcciones desplegadas
docs/                  documentación (abajo)
reports/               salidas sin editar de compilación, pruebas, cobertura, gas y npm audit
hardhat.config.js      configuración de Hardhat 3 (solo redes locales)
```

## ◆ Documentación

Cada documento está en inglés (`NOMBRE.md`) y en español (`NOMBRE.es.md`), con el mismo contenido.

| Documento | Contenido |
|---|---|
| [ARCHITECTURE.es.md](docs/ARCHITECTURE.es.md) | Tecnologías, estructura, decisiones de diseño compartidas, roles, diagramas de estado, relación con el proyecto de referencia |
| [BUSINESS_RULES.es.md](docs/BUSINESS_RULES.es.md) | Cada regla del ejercicio, dónde se hace cumplir y las decisiones tomadas donde el ejercicio no decía nada |
| [FUNCTIONALITY.es.md](docs/FUNCTIONALITY.es.md) | Cada contrato en lenguaje sencillo: problema, actores, datos, reglas, funciones, incumplimientos, datos fuera de la cadena |
| [SECURITY.es.md](docs/SECURITY.es.md) | Medidas de seguridad, privacidad, supuestos de confianza, limitaciones, qué se verificó y qué no |
| [TESTING_GUIDE.es.md](docs/TESTING_GUIDE.es.md) | Cómo ejecutar, leer y ampliar las pruebas; recorrido con el nodo local |
| [TEST_RESULTS.es.md](docs/TEST_RESULTS.es.md) | Informe de resultados con cobertura, pruebas de mutación, despliegue y demo |
| [DEPLOY_SEPOLIA_REMIX.es.md](docs/DEPLOY_SEPOLIA_REMIX.es.md) | Despliegue manual paso a paso en Sepolia con Remix + MetaMask, configuración de roles, verificación |

## ◆ Unidades

Los decimales se guardan como enteros multiplicados por 100:

| Valor | Se guarda como |
|---|---|
| 4.37 °C | `437` |
| 18.75 % de humedad | `1875` |
| 32.4 mg/kg de HMF | `3240` |
| −25.10 ‰ δ13C | `-2510` |
| pH 6.35 | `635` |

El dinero está en wei (1 ETH = 10¹⁸ wei). Los documentos fuera de la cadena se referencian con un hash `bytes32`.

## ◆ Tecnología

Solidity 0.8.28 · Hardhat 3.25 · OpenZeppelin Contracts 5.6.1 (`AccessControl`, `ReentrancyGuard`,
`MerkleProof`) · ethers 6 · Mocha + Chai · @openzeppelin/merkle-tree (pruebas, demo y sitio web).
Sitio web: React 19 · Vite 8 · nginx.

## ◆ Proyecto de referencia

El proyecto de un compañero (`Trabajos_BlockChain.zip`) se consultó en modo de solo lectura para identificar
herramientas. No se copió código ni se modificaron sus archivos; esta es una implementación independiente (consulta
[ARCHITECTURE.es.md §8](docs/ARCHITECTURE.es.md#8-relación-con-el-proyecto-de-referencia)).

## ◆ Licencia

MIT (encabezados SPDX en cada contrato).
