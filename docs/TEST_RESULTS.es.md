# Informe de resultados de pruebas (Fase 4 – Validación)

[English](TEST_RESULTS.md) · **Español**

Todos los resultados de abajo provienen de comandos ejecutados realmente el 2026-12-09 en este entorno de trabajo; el número de pruebas, la cobertura y el gas se volvieron a medir el 2026-12-16 tras los arreglos de AgroPay/Votacion. El 2026-12-25 se ejecutaron de nuevo la compilación, las pruebas, la cobertura, el despliegue local, la demo, la comprobación de Remix, la de Sepolia y la auditoría, con los resultados de abajo. Las pruebas de mutación (sección 5) son del 2026-12-09, antes de esos arreglos.
Las salidas originales, sin editar, están en [`reports/`](../reports):

| Archivo | Contenido |
|---|---|
| `reports/compile-output.txt` | Compilación limpia (`npx hardhat clean` + `npx hardhat compile`) |
| `reports/test-output.txt` | Ejecución completa de Mocha, con el nombre y resultado de cada prueba |
| `reports/coverage-summary.txt` | Resumen de `npx hardhat test mocha --coverage` |
| `reports/gas-stats.txt` | `npx hardhat test mocha --gas-stats`: gas por función y tamaño del bytecode |
| `reports/npm-audit.txt` | `npm audit` con y sin dependencias de desarrollo |

El informe HTML de cobertura se genera en `coverage/html/index.html` (ignorado por git; se regenera con el comando de arriba).

## 1. Entorno

| Elemento | Versión |
|---|---|
| Sistema operativo | Windows 11 Pro (2026-12-09); Linux (2026-12-16 y 2026-12-25) |
| Node.js / npm | 24.16.0 / 12.2.2 en Windows; 22.24.0 / 10.9.9 en Linux (2026-12-25) |
| Hardhat | 3.25.0 (cadena simulada EDR, chainId 31337) |
| Solidity | 0.8.28, optimizador 200 runs, EVM `cancun` |
| OpenZeppelin Contracts | 5.6.1 |
| Herramientas de prueba | Mocha 12.0.3, Chai 5.3.3, ethers 6.17.0, hardhat-toolbox-mocha-ethers 4.0.0 |

## 2. Compilación

`Compiled 7 Solidity files with solc 0.8.28 (evm target: cancun)` – **0 errores, 0 advertencias**
(5 contratos + 2 mocks atacantes solo para pruebas).

## 3. Pruebas automáticas

**220 pasan, 0 fallan, 0 pendientes** (`npx hardhat test mocha`, ~1 s).

| Contrato | Pruebas | Éxito | Rechazo | Límites | Permisos | Duplicados | Transición de estado | Transferencias / reentrada |
|---|---:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| CadenaDeFrio | 53 | ✓ | ✓ | ✓ 1.99 / 2.00 / 8.00 / 8.01 °C, 9 °C, 1 °C, −1.5 °C | ✓ | ✓ | ✓ | n/a (sin fondos) |
| Miel | 43 | ✓ | ✓ | ✓ 20.00/20.01 %, 40.00/40.01 mg/kg, −24.50/−24.49 ‰ | ✓ | ✓ | ✓ | n/a (sin fondos) |
| Votacion | 36 | ✓ | ✓ | ✓ voto en `inicio`, en `fin`, en `fin+1`; cierre en `fin` / después | ✓ | ✓ | ✓ | n/a (sin fondos) |
| AgroPay | 51 | ✓ | ✓ | ✓ precio exacto ±1 wei, pH 14.00/14.01 | ✓ | ✓ | ✓ | ✓ saldos, reentrada, receptor que rechaza |
| GovTrust | 37 | ✓ | ✓ | ✓ pago = saldo exacto, saldo − 1 ETH | ✓ | ✓ | ✓ | ✓ saldos, reentrada, receptor que rechaza |
| **Total** | **220** | | | | | | | |

### Escenarios exigidos por el ejercicio

| Contrato | Escenario exigido | Resultado de la prueba |
|---|---|---|
| CadenaDeFrio | 2 °C aceptado | ✓ sigue `EnTransito` |
| | 8 °C aceptado | ✓ sigue `EnTransito` |
| | 9 °C | ✓ lectura guardada, lote → `Cuarentena`, se emite `CuarentenaActivada` |
| | 1 °C | ✓ lote → `Cuarentena` |
| | Entregar un lote en cuarentena | ✓ revierte `LoteEnCuarentena` |
| Miel | Todos los parámetros dentro de los límites | ✓ `Aprobado` → `Certificado` |
| | Humedad > 20 % | ✓ `Rechazado` |
| | HMF > 40 mg/kg | ✓ `Rechazado` |
| | δ13C > −24.5 ‰ | ✓ `Rechazado` |
| | Certificar un lote rechazado | ✓ revierte `LoteRechazado` |
| Votacion | Votante autorizado | ✓ voto contado |
| | Votante no autorizado | ✓ revierte `VotanteNoAutorizado` (también con una prueba robada) |
| | Segundo voto, misma identidad | ✓ revierte `VotoDuplicado` |
| | Proceso cerrado | ✓ revierte `EstadoInvalido(…, Cerrado)` |
| | Consulta de resultados | ✓ conteos, ganadora, indicador de empate; no disponibles hasta que se cierra el proceso o termina su periodo |
| AgroPay | Dictamen aprobado | ✓ el productor recibe exactamente el precio |
| | Dictamen rechazado | ✓ la liberación revierte `TransaccionRechazada`; se reembolsa al comprador |
| | Pago sin dictamen | ✓ revierte `EstadoInvalido` |
| | Pago duplicado | ✓ revierte `EstadoInvalido(…, Pagada)` |
| | Saldo insuficiente | ✓ revierte `FondosInsuficientes` |
| GovTrust | Creación del contrato | ✓ |
| | Depósito de garantía | ✓ (y ampliación) |
| | Hito aprobado | ✓ pagado al contratista |
| | Hito rechazado | ✓ no puede pagarse; puede reportarse de nuevo |
| | Pago sin autorización del supervisor | ✓ revierte `HitoNoAprobado` |
| | El mismo hito pagado dos veces | ✓ revierte `HitoYaPagado` |
| | Saldo insuficiente | ✓ revierte `SaldoInsuficiente` |

## 4. Cobertura de código

`npx hardhat test mocha --coverage`

| Archivo | Líneas % | Sentencias % |
|---|---:|---:|
| AgroPay.sol | 100.00 | 100.00 |
| CadenaDeFrio.sol | 100.00 | 100.00 |
| GovTrust.sol | 100.00 | 100.00 |
| Miel.sol | 100.00 | 100.00 |
| Votacion.sol | 100.00 | 100.00 |
| **Total** | **100.00** | **100.00** |

La cobertura solo demuestra que cada línea se ejecutó; no demuestra que las comprobaciones sean fuertes. Para eso
están las pruebas de mutación de abajo.

## 5. Pruebas de mutación (verificación de la fuerza de las pruebas)

Se rompió a propósito una regla en el código, se volvieron a ejecutar las pruebas y después se restauró el archivo
original y se verificó que era idéntico byte a byte (`cmp`). Un mutante se considera "detectado" cuando falla al menos una prueba.

| Contrato | Mutación | Resultado |
|---|---|---|
| CadenaDeFrio | Límite inferior exclusivo (`>` en lugar de `>=`) | Detectado (fallaron 2 pruebas) |
| CadenaDeFrio | Se puede recibir un lote en cuarentena | Detectado (3) |
| Miel | Límite de δ13C exclusivo | Detectado (3) |
| Miel | Se puede certificar un lote rechazado | Detectado (1) |
| Votacion | Sin comprobación de voto duplicado | Detectado (2) |
| Votacion | Se omite la prueba de pertenencia de Merkle | Detectado (3) |
| Votacion | Se permite cerrar antes de tiempo | Detectado (1) |
| AgroPay | M1 liberación vulnerable: sin `nonReentrant`, transferencia antes del cambio de estado | Detectado (3) |
| AgroPay | M2 solo se quita `nonReentrant` (se mantiene CEI) | **Sobrevivió – esperado**: CEI por sí solo ya bloquea el doble pago; el guard es defensa en profundidad |
| AgroPay | M3 liberación permitida sin dictamen / confirmación | Detectado (3) |
| AgroPay | M4 sin comprobación del depósito | Detectado (2) |
| AgroPay | M5 sin protección contra un nuevo depósito tras Pagada/Reembolsada | Detectado (1) – prueba agregada en la Fase 4 |
| GovTrust | M1 liberación vulnerable (sin guard, interacción primero) | Detectado (2) |
| GovTrust | M2 solo se quita `nonReentrant` | Detectado (1) – el pago anidado de otro hito solo lo bloquea el guard |
| GovTrust | M3 no se exige la aprobación del supervisor | Detectado (1) |
| GovTrust | M4 sin comprobación del saldo | Detectado (2) |

**15 de 16 mutantes detectados**; el que sobrevivió se explica arriba.

## 6. Despliegue y demo de extremo a extremo en un nodo local

```
npx hardhat node                                          # terminal 1
npx hardhat run scripts/deploy.js --network localhost     # terminal 2
npx hardhat run scripts/demo.js   --network localhost     # terminal 2
```

Resultado del despliegue (nodo nuevo, desplegador = cuenta #0):

| Contrato | Dirección (nodo nuevo) | Gas de despliegue | Tamaño del bytecode (límite 24 576 B) |
|---|---|---:|---:|
| CadenaDeFrio | `0x5FbDB2315678afecb367f032d93F642f64180aa3` | 1 556 888 | 6 711 B |
| Miel | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | 1 931 571 | 8 322 B |
| Votacion | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` | 1 804 156 | 7 852 B |
| AgroPay | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` | 2 467 825 | 10 695 B |
| GovTrust | `0xDc64a140Aa3E981100a9becA4E685f962f0cF6C9` | 1 888 661 | 8 139 B |

La demo ejecutó, por JSON-RPC contra el nodo en funcionamiento, un flujo válido por contrato y
13 operaciones que deben rechazarse. Todas se rechazaron con el error personalizado esperado:

| Contrato | Operación rechazada | Error |
|---|---|---|
| CadenaDeFrio | El hospital recibe un lote en cuarentena | `LoteEnCuarentena` |
| CadenaDeFrio | Alguien que no es el transportista registra una lectura | `NoEsTransportistaDelLote` |
| Miel | Certificar un lote rechazado (HMF 41 mg/kg) | `LoteRechazado` |
| Miel | El comprador envía resultados | `AccessControlUnauthorizedAccount` |
| Votacion | Segundo voto | `VotoDuplicado` |
| Votacion | Alguien que no es miembro usa la prueba de otro votante | `VotanteNoAutorizado` |
| Votacion | Cerrar antes de que termine el periodo | `PeriodoNoFinalizado` |
| AgroPay | Liberar antes del dictamen | `EstadoInvalido` |
| AgroPay | Liberar de nuevo el mismo pago | `EstadoInvalido` |
| AgroPay | Liberar una transacción rechazada | `TransaccionRechazada` |
| GovTrust | Liberar sin aprobación | `HitoNoAprobado` |
| GovTrust | Liberar de nuevo el mismo hito | `HitoYaPagado` |
| GovTrust | Liberar 1.5 ETH con un saldo de 1 ETH | `SaldoInsuficiente` |

La demo se ejecutó dos veces en el mismo
nodo para confirmar que se puede repetir; la segunda ejecución también terminó sin resultados inesperados.

## 7. Comprobaciones estáticas

| Comprobación | Resultado |
|---|---|
| Advertencias del compilador | ninguna |
| `tx.origin`, `selfdestruct`, `delegatecall`, `assembly` en línea, `unchecked`, `.transfer`/`.send` | ninguno en los cinco contratos |
| Llamadas externas con valor | 2 (`_enviar` de AgroPay, `liberarPago` de GovTrust) – ambas después de actualizar el estado, ambas `nonReentrant`, ambas cubiertas por pruebas con atacantes |
| Funciones `payable` | 2 (`AgroPay.depositarFondos`, `GovTrust.registrarGarantia`); sin `receive`/`fallback`, las transferencias directas de ETH se revierten (probado) |
| `block.timestamp` en decisiones | Votacion (periodo de votación) y AgroPay (plazo de confirmación de 7 días). Los validadores pueden desplazar las marcas de tiempo unos segundos; es irrelevante para periodos de minutos/días |
| Invariante de custodia | `totalEnCustodia == saldo del contrato`, comprobada después de depósitos, pagos y reembolsos (AgroPay, GovTrust) |
| Slither / verificación formal / fuzzing | **No realizado** (Slither no está instalado en este entorno) |

## 8. Auditoría de dependencias

* `npm audit --omit=dev` (dependencia de ejecución `@openzeppelin/contracts`): **0 vulnerabilidades**.
* `npm audit` con las herramientas de desarrollo (repetido el 2026-12-25): 22 (7 moderadas, 15 altas) en paquetes que solo usan
  Hardhat y la biblioteca de Merkle de las pruebas (lista completa en `reports/npm-audit.txt`). npm no ofrece
  una corrección para todas sin cambios incompatibles; ninguna forma parte del bytecode desplegado. El aviso de `tmp` (que llega a través de `solc`)
  se corrige con una entrada `overrides` de npm (`tmp` ^0.2.7), que mantiene fijado `solc` 0.8.28.

## 9. Problemas encontrados durante el desarrollo y la validación

| # | Problema | Dónde | Solución |
|---|---|---|---|
| 1 | `network.connect()` obsoleto en Hardhat 3.25 | pruebas/scripts | Usar `network.create()` |
| 2 | Una prueba de Votacion habría votado con una marca de tiempo pendiente igual a `fin` | prueba | Línea eliminada antes de ejecutarla |
| 3 | Hardhat 3 prohíbe encadenar `changeEtherBalances` después de `.emit()`; la transacción sin `await` se filtró a pruebas posteriores (6 fallos) | pruebas de AgroPay | Enviar una vez, comprobar por separado |
| 4 | La primera prueba de reentrada no podía detectar un contrato vulnerable (no había suficiente ETH en custodia) | pruebas de AgroPay | Se agregó una segunda transacción con fondos; el atacante reentra una vez; verificado con el mutante M1 |
| 5 | La protección contra un nuevo depósito (AgroPay, línea 278) no tenía prueba – cobertura 99.28 % | pruebas de AgroPay | Prueba agregada; verificada con el mutante M5; cobertura 100 % |
| 6 | Etiqueta engañosa en la salida de la demo | scripts/demo.js | Corregida |

No se encontró ningún defecto en la lógica de los contratos durante la Fase 4.

## 10. Lo que esta validación NO demuestra

* No demuestra que los contratos sean seguros: no hubo auditoría profesional, ni Slither, ni fuzzing o
  verificación formal.
* Las pruebas y la demo se ejecutaron en una cadena local simulada. En Sepolia solo se hizo una comprobación de solo lectura (sección 11).
* Las limitaciones de negocio de cada contrato (fiabilidad del sensor, confianza en el oráculo, sin voto secreto,
  garantía sin usar bloqueada en GovTrust, lote/transacción atascado cuando se revoca un laboratorio/oráculo) son
  limitaciones de diseño, no fallos de las pruebas; están documentadas en [SECURITY.es.md](SECURITY.es.md).

## 11. Comprobación en Sepolia (2026-12-25)

`npm run sepolia:check`, chainId 11155111, solo lectura:

| Contrato | Bytecode | Roles del desplegador | Contadores públicos |
|---|---|---|---|
| CadenaDeFrio | ✓ coincide | ✓ | 3 lotes |
| Miel | ✓ coincide | ✓ | 4 lotes, 2 certificados |
| Votacion | ✗ no coincide | sin comprobar | 3 procesos |
| AgroPay | ✗ no coincide | sin comprobar | 3 lotes, 0 transacciones, 0 wei en custodia |
| GovTrust | ✓ coincide | ✓ | 1 contrato, 0.0001 ETH en custodia |

El comando termina con `2 problem(s) found.` y código de salida 1. Es lo esperado: AgroPay y Votacion en Sepolia
son anteriores a los arreglos del 2026-12-16 y están pendientes de volver a desplegarse
([DEPLOY_SEPOLIA_REMIX.es.md §9](DEPLOY_SEPOLIA_REMIX.es.md#9-volver-a-desplegar-un-contrato)). El script comprueba los
roles solo cuando el bytecode coincide.
