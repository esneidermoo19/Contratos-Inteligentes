# Guía de pruebas

[English](TESTING_GUIDE.md) · **Español**

## 1. Requisitos previos

* Node.js ≥ 22.10 (probado con 22.24 y 24.16) y npm.
* Desde la carpeta del proyecto, instala las dependencias una vez:

```bash
npm install
```

> **Windows PowerShell:** si `npm`/`npx` fallan con "running scripts is disabled on this system", usa
> `npm.cmd` / `npx.cmd` (p. ej. `npx.cmd hardhat test`), o ejecuta los comandos desde Git Bash o CMD.

## 2. Comandos

| Objetivo | Comando |
|---|---|
| Compilar | `npm run compile` (= `npx hardhat compile`) |
| Ejecutar todas las pruebas | `npm test` (= `npx hardhat test mocha`) |
| Ejecutar las pruebas de un contrato | `npx hardhat test mocha test/Miel.test.js` |
| Ejecutar las pruebas que coincidan con un nombre | `npx hardhat test mocha --grep "quarantine"` |
| Cobertura | `npm run coverage` → resumen en la terminal, HTML en `coverage/html/index.html` |
| Uso de gas por función | `npm run gas` |
| Iniciar un nodo local | `npm run node` (= `npx hardhat node`, http://127.0.0.1:8545, chainId 31337) |
| Desplegar en el nodo local | `npm run deploy:local` (segunda terminal) |
| Demo de extremo a extremo en el nodo local | `npm run demo:local` (después de desplegar) |
| Desplegar en una cadena desechable en proceso | `npm run deploy:inprocess` |
| Generar los archivos para Remix + ABI y demostrar que coinciden con el bytecode probado | `npm run remix:prepare` |
| Comprobación de solo lectura del despliegue en Sepolia | `npm run sepolia:check` |
| Sitio web contra Sepolia / el nodo local | `cd web && npm install`, luego `npm run dev` / `npm run dev:local` |
| Construir el sitio web para producción | `cd web && npm run build` |

Resultado esperado de `npm test`: `220 passing`. El sitio web no tiene pruebas automáticas.

`npm run sepolia:check` necesita los artefactos compilados (`npm run compile`). Actualmente informa `DOES NOT MATCH` para
AgroPay y Votacion y termina con código 1, porque ambos están pendientes de volver a desplegarse (ver
[DEPLOY_SEPOLIA_REMIX.es.md §9](DEPLOY_SEPOLIA_REMIX.es.md#9-volver-a-desplegar-un-contrato)).

## 3. Cómo están organizadas las pruebas

Un archivo independiente por contrato en `test/`. Cada archivo:

1. Crea su propia red simulada con `network.create()` (Hardhat 3).
2. Define **fixtures**: funciones que llevan el contrato a un estado conocido (p. ej. `loteEnTransito`,
   `transaccionConfirmada`, `hitoAprobado`). `loadFixture` ejecuta cada fixture una vez y restaura una
   instantánea de la blockchain antes de cada prueba, así que las pruebas son rápidas y nunca se afectan entre sí.
3. Agrupa las pruebas con `describe` por función o tema.
4. Usa los matchers de Hardhat para Chai:
   * `.to.be.revertedWithCustomError(contract, "Name").withArgs(...)` – la regla exacta que falló;
   * `.to.emit(contract, "Event").withArgs(...)` – eventos;
   * `.to.changeEtherBalances(ethers, [accounts], [deltas])` – movimientos de ETH.

> Hardhat 3 no permite encadenar `changeEtherBalances` después de `.emit`. Envía la transacción una vez y
> comprueba dos veces:
> ```js
> const tx = agro.connect(productor).liberarPago(1);
> await expect(tx).to.emit(agro, "PagoLiberado");
> await expect(tx).to.changeEtherBalances(ethers, [agro, productor], [-PRECIO, PRECIO]);
> ```

### Categorías de pruebas exigidas por el ejercicio

| Categoría | Ejemplos |
|---|---|
| Ejecución correcta | ciclo de vida completo de cada contrato |
| Rechazo | códigos inválidos, montos equivocados, ids desconocidos |
| Condiciones límite | 2.00/8.00 frente a 1.99/8.01 °C; 20.00/20.01 %; 40.00/40.01 mg/kg; −24.50/−24.49 ‰; voto en `inicio`, en `fin`, en `fin+1`; depósito exacto ±1 wei; pago igual a todo el saldo |
| Permisos | externos, otros laboratorios/organizadores/entidades, roles revocados, transportista/hospital/supervisor/oráculo equivocado |
| Operaciones duplicadas | código repetido, segundo voto, segundo depósito, segundo pago, segunda certificación, segunda recepción |
| Transiciones de estado | operaciones antes / después del estado permitido, estados finales |
| Transferencias | cambios de saldo, invariante de custodia, atacantes de reentrada, receptores que rechazan ETH |

### Pruebas que dependen del tiempo (Votacion, AgroPay)

`networkHelpers.time` controla el reloj de la cadena simulada:

```js
await time.increaseTo(inicio);              // mina un bloque en `inicio`
await time.setNextBlockTimestamp(fin);      // la SIGUIENTE transacción se ejecuta exactamente en `fin`
```

Una transacción revertida se rechaza durante la estimación de gas y no mina ningún bloque, así que una marca de tiempo fijada con
`setNextBlockTimestamp` sigue pendiente después.

### Pruebas de Merkle (Votacion)

```js
import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
const arbol = StandardMerkleTree.of(addresses.map((a) => [a]), ["address"]);
await votacion.crearProceso("Title", ["A", "B"], arbol.root, addresses.length, inicio, fin);
await votacion.connect(voter).emitirVoto(1, 0, arbol.getProof([voter.address]));
```

### Pruebas de reentrada (AgroPay, GovTrust)

`contracts/mocks/AgroPayAtacante.sol` y `GovTrustAtacante.sol` actúan como productor / comprador /
contratista malicioso. Cuando reciben ETH, vuelven a llamar al contrato una vez (`Reentrar…`) o revierten
(`RechazarEth`). Los fixtures ponen en el contrato **ETH adicional de otra transacción honesta**, de modo que una
implementación vulnerable realmente pagaría dos veces; las pruebas comprueban que toda la operación se revierte
y que los saldos y estados no cambian. Los mocks son solo para pruebas y los scripts nunca los
despliegan.

## 4. Comprobar que las pruebas son fuertes (pruebas de mutación)

La cobertura muestra que cada línea se ejecutó, no que las comprobaciones detectarían un error. Para revisar una regla:

1. Haz una copia del contrato y cambia una regla (p. ej. `>=` → `>` en `temperaturaPermitida`).
2. Ejecuta las pruebas de ese contrato: al menos una debe fallar.
3. Restaura la copia y confirma que es idéntica (`cmp` / `fc /b`).

Los resultados de las 16 mutaciones realizadas están en [TEST_RESULTS.es.md §5](TEST_RESULTS.es.md).

## 5. Ejecución manual de extremo a extremo en un nodo local

```bash
# terminal 1
npx hardhat node
# terminal 2
npx hardhat run scripts/deploy.js --network localhost
npx hardhat run scripts/demo.js   --network localhost
```

`deploy.js` escribe las direcciones en `deployments/localhost.json`; `demo.js` las lee y, para cada
contrato, ejecuta un flujo válido y varias operaciones prohibidas, e imprime los eventos de las válidas y
`rejected with: <Error>` para cada una prohibida. Termina con
`Demo finished: every expected rejection was rejected, every valid operation succeeded.` y lanza
`UNEXPECTED` si alguna vez se acepta una operación prohibida. La demo se puede ejecutar varias veces en el mismo nodo.

Para interactuar manualmente, abre una consola conectada al nodo:

```bash
npx hardhat console --network localhost
```

## 6. Ensayar localmente el despliegue con Remix

`npm run remix:prepare` ya recompila cada `remix/*.sol` con solc-js 0.8.28 y lo compara con
los artefactos probados. Para ensayar todo el flujo público sin Sepolia:

1. `npx hardhat node`.
2. Compila `remix/*.sol` con solc-js (configuración del encabezado del archivo) y despliega ese bytecode en
   `http://127.0.0.1:8545` sin argumentos de constructor (exactamente lo que hace Remix).
3. Escribe una configuración como `config/sepolia.json` con `"rpcUrls": ["http://127.0.0.1:8545"]` y las direcciones,
   y ejecuta `node scripts/check-sepolia.js <esa-config> --local-test`. La opción `--local-test` se
   acepta solo para URL de RPC en localhost y chainId 31337.

Este ensayo se hizo el 2026-12-09: los cinco contratos compilados con Remix coincidieron con el bytecode probado,
el desplegador tenía sus roles, las direcciones equivocadas o intercambiadas se detectaron, y `npm run demo:local` contra
ellos terminó con sus 13 rechazos esperados.

## 7. Agregar una prueba

1. Reutiliza o crea un fixture que llegue al estado necesario.
2. Escribe un `it` por comportamiento, con el nombre del error esperado *y* sus argumentos.
3. Para una regla nueva, verifícala también con una prueba de mutación (§4).
4. Ejecuta `npm test` y `npm run coverage`; la cobertura debe seguir en 100 %.

## 8. Solución de problemas

| Síntoma | Causa / solución |
|---|---|
| `WARNING: hre.network.connect() is deprecated` | usa `network.create()` |
| `cannot be chained after "emit"` | comprueba los saldos en un `expect` aparte (ver §3) |
| Tras un fallo, otras pruebas fallan con "already deposited" o un estado inesperado | una transacción sin `await` de la prueba que falló se minó más tarde; corrige el primer fallo |
| `deployments/localhost.json not found` | ejecuta primero `scripts/deploy.js --network localhost` |
| `HHE905` o falla la descarga del compilador | la red bloquea `binaries.soliditylang.org`; permítelo, o apunta `solidity.path` a un binario de solc 0.8.28 en una copia local de la configuración, sin subirla al repositorio |
| `ECONNREFUSED 127.0.0.1:8545` | el nodo local no está en ejecución |
| Las direcciones difieren de las de la documentación | normal después de hacer transacciones en el nodo; un nodo nuevo siempre da las mismas primeras direcciones |
