# Despliegue en Ethereum Sepolia con Remix IDE + MetaMask

[English](DEPLOY_SEPOLIA_REMIX.md) · **Español**

Esta guía es para el despliegue público **manual**. Hardhat se usa solo para compilar y probar
localmente; no tiene ninguna red pública configurada y nunca guarda una clave privada.

> **Solo la red de pruebas Sepolia (chainId 11155111). Nunca Ethereum Mainnet (chainId 1).**
> Nunca compartas tu frase semilla ni tu clave privada con nadie (ni con ninguna herramienta, chat o sitio web).
> Usa una cuenta de MetaMask creada solo para este proyecto y sin fondos reales.

**Estado actual (2026-12-25).** Los cinco contratos están desplegados y registrados en `config/sepolia.json`. AgroPay y
Votacion cambiaron después y están pendientes de volver a desplegarse: ve al [§9](#9-volver-a-desplegar-un-contrato). Las demás
secciones describen un despliegue desde cero.

| Contrato | Dirección en Sepolia | Mismo bytecode que este repositorio |
|---|---|---|
| CadenaDeFrio | [`0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4`](https://sepolia.etherscan.io/address/0x560e8Dc024a36Ea4029320f0Ab74aD0BbCE827B4) | ✓ |
| Miel | [`0x6509A9Ce9788164763A95a89fB9374CCe216B1De`](https://sepolia.etherscan.io/address/0x6509A9Ce9788164763A95a89fB9374CCe216B1De) | ✓ |
| Votacion | [`0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2`](https://sepolia.etherscan.io/address/0xE7Da2Bead2b0d0cBA56d7049137e06869Bd57Ed2) | ✗ versión anterior |
| AgroPay | [`0xE94E31Cae3e11458558bE72030A217FedfFaD7a4`](https://sepolia.etherscan.io/address/0xE94E31Cae3e11458558bE72030A217FedfFaD7a4) | ✗ versión anterior |
| GovTrust | [`0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad`](https://sepolia.etherscan.io/address/0xfb2418Fd2CCBCf7d0b8553860B8Bf8A942d225ad) | ✓ |

## 0. El flujo de un vistazo

```
local (Hardhat)                               público (tú, manualmente)
───────────────                               ─────────────────────────
contracts/*.sol ──npm test (220 pruebas)─┐
                                         ├─npm run remix:prepare──► remix/*.sol  ──Remix + MetaMask──► Sepolia
artefactos (bytecode probado) ───────────┘    (aplanar + exportar ABI  abi/*.json                         │
                                               + comprobar bytecode)                                      │
config/sepolia.json ◄── pegas las 5 direcciones ──────────────────────────────────────────────────────────┘
        │
        └──npm run sepolia:check──► solo lectura: cadena correcta, hay código, bytecode = probado, roles
```

## 1. Antes de empezar

1. Ejecuta las pruebas y regenera los archivos para Remix (debe terminar sin errores):
   ```bash
   npm test
   npm run remix:prepare
   ```
   El segundo comando imprime `bytecode identical, ABI identical` para cada contrato. Si alguna línea dice
   `DIFFERENT`, no despliegues.
2. MetaMask: crea (o selecciona) una cuenta dedicada y cambia la red a **Sepolia**
   (MetaMask → selector de red → activar "Show test networks" → *Sepolia*).
3. Consigue ETH de prueba de Sepolia en un faucet (busca "Sepolia faucet"; algunos piden un pequeño saldo en Mainnet o
   iniciar sesión). **0.05 SepoliaETH es suficiente**: los cinco despliegues usan unos 9.65 millones de gas en total
   (ver la tabla del §3) y el precio del gas en Sepolia suele ser de unos pocos gwei o menos.

## 2. Cargar los archivos en Remix

1. Abre <https://remix.ethereum.org>.
2. En el *File explorer*, crea un workspace (p. ej. `contratos-sepolia`) y sube los cinco archivos de
   la carpeta `remix/`: `CadenaDeFrio.sol`, `Miel.sol`, `Votacion.sol`, `AgroPay.sol`, `GovTrust.sol`.
   Son autocontenidos (incluyen OpenZeppelin 5.6.1), así que Remix no necesita descargar imports.
   **No** subas `contracts/*.sol` en su lugar: esos usan imports de npm que Remix podría resolver con otra
   versión de OpenZeppelin.
3. Abre la pestaña *Solidity compiler* y configura **exactamente** (el encabezado de cada archivo lo repite):

   | Opción | Valor |
   |---|---|
   | Compiler | `0.8.28+commit.7893614a` |
   | Advanced configurations → Optimization | **activada**, runs **200** |
   | Advanced configurations → EVM version | **cancun** |

   Con esta configuración Remix produce el mismo bytecode de ejecución que los artefactos probados. Una configuración
   distinta da un bytecode distinto, y `npm run sepolia:check` lo indicará.
4. Compila cada archivo (`Ctrl+S` o *Compile*). No debe haber errores ni advertencias.

## 3. Desplegar cada contrato

1. Abre la pestaña *Deploy & run transactions*.
2. **Environment:** *Injected Provider - MetaMask*. Aprueba la conexión en MetaMask.
3. Comprueba que Remix muestre **`Custom (11155111) network`** o **`Sepolia (11155111)`** debajo del
   entorno. Si ves `(1)` estás en Mainnet: **detente** y cambia MetaMask a Sepolia.
4. **Account:** tu cuenta dedicada de despliegue (recibirá los roles de administración).
5. En cada archivo, selecciona el contrato del mismo nombre en el desplegable **Contract** (no los de
   OpenZeppelin, como `AccessControl`) y haz clic en **Deploy**. Ningún constructor recibe
   argumentos. Confirma la transacción en MetaMask y espera a que se mine.

| Contrato | Argumentos del constructor | Gas aprox. de despliegue | Roles que recibe el desplegador |
|---|---|---:|---|
| CadenaDeFrio | ninguno | 1 556 888 | `DEFAULT_ADMIN_ROLE`, `LABORATORIO_ROLE` |
| Miel | ninguno | 1 931 571 | `DEFAULT_ADMIN_ROLE`, `COOPERATIVA_ROLE` |
| Votacion | ninguno | 1 804 156 | `DEFAULT_ADMIN_ROLE`, `ORGANIZADOR_ROLE` |
| AgroPay | ninguno | 2 467 825 | `DEFAULT_ADMIN_ROLE`, `AUDITOR_ROLE` |
| GovTrust | ninguno | 1 888 661 | `DEFAULT_ADMIN_ROLE`, `ENTIDAD_ROLE` |

6. Después de cada despliegue, copia de *Deployed Contracts* (o de la terminal de Remix) la **dirección del
   contrato** y el **hash de la transacción**.

## 4. Registrar y verificar las direcciones

1. Completa `config/sepolia.json` (o envía las cinco direcciones y la del desplegador para que
   las completen por ti):
   ```json
   "deployer": "0xTuCuentaDeDespliegue",
   "contracts": {
     "CadenaDeFrio": { "address": "0x…", "deploymentTx": "0x…" },
     …
   }
   ```
   Las direcciones son información pública; se pueden subir al repositorio sin riesgo.
2. Ejecuta la comprobación de solo lectura (no necesita clave; solo lee de un RPC público de Sepolia):
   ```bash
   npm run sepolia:check
   ```
   Lo esperado en la línea de cada contrato: `bytecode matches tested artifact  deployer roles OK`.
   El script se detiene si el RPC no es Sepolia, así que nunca puede actuar sobre Mainnet.

## 5. Opcional: verificar el código en Etherscan

La verificación permite que cualquiera (p. ej. tu profesor) lea el código en
<https://sepolia.etherscan.io>. Puedes usar:

* **Plugin de Remix:** *Plugin manager* → activa **Contract Verification** → elige *Etherscan* (necesita una
  clave de API gratuita de Etherscan, que se escribe en el plugin, nunca en este repositorio), o
* **Sitio de Etherscan:** abre la dirección del contrato → *Contract* → *Verify and Publish* →
  tipo de compilador **Solidity (Single file)**, versión **v0.8.28+commit.7893614a**, licencia **MIT** →
  pega todo el archivo `remix/<Contrato>.sol` → Optimization **Yes**, runs **200**, EVM version **cancun**.

## 6. Dar roles a otras personas (opcional)

Tu cuenta de despliegue tiene los roles de administración. Para que otras cuentas actúen (p. ej. un compañero como
laboratorio), llama a estas funciones desde Remix (*Deployed Contracts* → despliega el contrato en la lista) con tu
cuenta de despliegue. Cada llamada es una transacción de Sepolia.

| Contrato | Para autorizar | Llamada |
|---|---|---|
| CadenaDeFrio | un laboratorio | `grantRole(LABORATORIO_ROLE, address)` |
| Miel | un laboratorio | `autorizarLaboratorio(address)` |
| Miel | una cooperativa | `grantRole(COOPERATIVA_ROLE, address)` |
| Votacion | un organizador | `grantRole(ORGANIZADOR_ROLE, address)` |
| AgroPay | un oráculo evaluador | `autorizarEvaluador(address)` |
| GovTrust | una entidad contratante | `grantRole(ENTIDAD_ROLE, address)` |

Los transportistas, hospitales, compradores, productores, contratistas, supervisores y votantes **no necesitan rol**: se
asignan por registro (lote, transacción, contrato) o se demuestran con una prueba de Merkle.

Identificadores de los roles (también en `abi/index.json`; puedes leerlos en Remix haciendo clic en la constante):

| Rol | Valor bytes32 |
|---|---|
| `DEFAULT_ADMIN_ROLE` | `0x0000000000000000000000000000000000000000000000000000000000000000` |
| `LABORATORIO_ROLE` | `0x5c57bb64063879199c0533fd028c4cbdf3ad00d95de437135297e51e923000e8` |
| `COOPERATIVA_ROLE` | `0x0cd8845b4b956d27e001c46ea17d2f1776f316e775498d97bb07febb1f183c3a` |
| `ORGANIZADOR_ROLE` | `0xb5a8500bfe367dcb5097d7702e43b3d33235d251d19bd314285641aa4a4af0a2` |
| `AUDITOR_ROLE` | `0x59a1c48e5837ad7a7f3dcedcbe129bf3249ec4fbf651fd4f5e2600ead39fe2f5` |
| `EVALUADOR_ROLE` | `0x884bb259f7d9a6db955745b14379ecf16f0e920e0e48cfff5d982b05bbfad830` |
| `ENTIDAD_ROLE` | `0xb390a29e13677cb353b6480b2a0671fcef8e408f6aaf25ff1c13b0b76122b817` |

## 7. Archivos para el despliegue y para el sitio web

| Ruta | Contenido |
|---|---|
| `remix/<Contrato>.sol` | Fuente aplanada y autocontenida, con la configuración exacta de Remix en el encabezado |
| `abi/<Contrato>.json` | ABI de cada contrato (*At Address* de Remix, sitio web, Etherscan) |
| `abi/index.json` | Configuración del compilador, red, unidades, argumentos del constructor, hashes de roles, roles del desplegador |
| `config/sepolia.json` | Chain id, RPC públicos, explorador y las direcciones desplegadas |

El sitio web público (<https://contratos.ttr.lat>, código en `web/`) incluye `abi/` y `config/sepolia.json`: cualquiera
puede recorrer los cinco contratos en modo de solo lectura a través del RPC público, y los usuarios de MetaMask en Sepolia pueden enviar las
transacciones que permitan sus roles.

## 8. Si algo sale mal

| Problema | Qué hacer |
|---|---|
| MetaMask muestra una comisión muy alta o "Ethereum Mainnet" | Rechaza; cambia a Sepolia |
| `insufficient funds` | Consigue más SepoliaETH en un faucet |
| Remix compila un contrato distinto del esperado | Selecciona en el desplegable *Contract* el contrato con el nombre del archivo |
| `sepolia:check` dice `DOES NOT MATCH` | La configuración del compilador era distinta (ver §2.3) o se pegó una dirección equivocada; vuelve a desplegar con la configuración correcta. En AgroPay y Votacion es lo esperado hasta completar el §9 |
| `sepolia:check` dice `no contract code` | Dirección equivocada, o la transacción aún no se ha minado |
| Un contrato se desplegó dos veces | Usa la dirección más reciente en `config/sepolia.json`; la anterior simplemente queda sin uso |

## 9. Volver a desplegar un contrato

Los contratos no son actualizables: un cambio en `contracts/` llega a Sepolia solo como un contrato nuevo en una dirección nueva.
Pendientes al 2026-12-25: **AgroPay** y **Votacion**.

1. Ejecuta `npm test` y `npm run remix:prepare` (§1).
2. Sube a Remix los nuevos `remix/AgroPay.sol` y `remix/Votacion.sol`, reemplazando las copias anteriores, y compílalos
   con la configuración del §2.
3. Despliega ambos con la misma cuenta dedicada (§3).
4. Reemplaza su `address` y su `deploymentTx` en `config/sepolia.json`.
5. Ejecuta `npm run sepolia:check`. Debe terminar con `No problems found.`
6. Vuelve a otorgar los roles (§6): un contrato nuevo empieza solo con los roles del desplegador. AgroPay necesita
   `autorizarEvaluador` para cada oráculo.
7. Sube las direcciones nuevas al repositorio y luego reconstruye y vuelve a desplegar el sitio, porque las direcciones se incluyen al construirlo.
   No uses `[skip ci]` / `[skip cd]` en ese commit si el sitio se despliega automáticamente.
8. Actualiza las tablas de direcciones en `README.md`, `README.es.md` y en las dos versiones de esta guía.

Los contratos nuevos empiezan vacíos. Los lotes y procesos de votación existentes se pueden seguir leyendo en las direcciones anteriores, pero el
sitio dejará de mostrarlos. Antes de reemplazar AgroPay, comprueba que `totalEnCustodia` sea 0 en la dirección anterior para
no dejar atrás ningún depósito (era 0 el 2026-12-25).
