# Seguridad

[English](SECURITY.md) · **Español**

> **Estos contratos son un ejercicio académico. No han tenido una auditoría profesional.** El despliegue
> público está autorizado **solo en la red de pruebas Ethereum Sepolia** (ETH de prueba, sin valor real), hecho
> manualmente con Remix + MetaMask. **Nunca despliegues en Ethereum Mainnet ni uses fondos reales.** Que un contrato
> compile y pase las pruebas no lo hace seguro.

## 1. Medidas implementadas

| Requisito del ejercicio | Cómo se implementa | Dónde se verifica |
|---|---|---|
| Control de acceso por roles | `AccessControl` de OpenZeppelin; los gestores deben tener el rol *y* ser dueños del registro; los actores por registro se comprueban con `msg.sender` | Pruebas de permisos en cada suite (externos, otros laboratorios/organizadores/entidades, roles revocados) |
| Validación de parámetros | Direcciones nulas, códigos/títulos vacíos, precios/montos en cero, periodos inválidos, entradas fuera de escala (humedad > 100 %, pH > 14), roles distintos | Pruebas de rechazo |
| Protección contra operaciones duplicadas | Códigos únicos, máquinas de estado con estados finales, mapa `_yaVoto`, una transacción por lote, un depósito por transacción | Pruebas de duplicados |
| Protección contra reentrada | `ReentrancyGuard` en cada función que recibe o envía ETH, **y** checks-effects-interactions (el estado se actualiza antes de transferir) | Contratos atacantes en `contracts/mocks/` + pruebas de mutación |
| Gestión correcta del estado | Estados `enum`; cada función comprueba el estado de origen permitido; cuarentena, rechazo, certificación, pago, reembolso y cierre son definitivos | Pruebas de transición de estado |
| Validación de saldos | Depósito exacto (AgroPay), saldo por contrato y `SaldoInsuficiente` (GovTrust), invariante de custodia `totalEnCustodia == balance` | Pruebas de transferencias y de la invariante |
| Eventos | Cada cambio de estado emite un evento; los cambios de rol emiten `RoleGranted` / `RoleRevoked` de OpenZeppelin | Comprobaciones de eventos |
| Sin transferencias no autorizadas | Solo dos salidas de ETH, cada una a un beneficiario fijado en el registro (productor, comprador, contratista); sin `receive`/`fallback`; sin retiro del administrador | "solo el productor/contratista puede liberar", la transferencia directa de ETH se revierte |
| Sin datos sensibles | Solo hashes de documentos y una raíz de Merkle de direcciones de billetera | Diseño (ver §3) |
| Los resultados no se pueden modificar arbitrariamente | El contrato calcula el dictamen de Miel; dictámenes, revisiones y cierres son definitivos; el grupo de votantes se congela al abrir; Votacion solo se cierra después de `fin` | Pruebas "es definitivo", "no se puede reanalizar", "congelado al abrir" |

Otras propiedades:

* Solidity 0.8.28: los desbordamientos aritméticos se revierten automáticamente; no hay bloques `unchecked`.
* Sin `tx.origin`, `delegatecall`, `selfdestruct`, ensamblador en línea, `.transfer` ni `.send`.
* El ETH se envía con `call` y se comprueba el resultado (`TransferenciaFallida`); si el receptor rechaza
  ETH, toda la operación se revierte sin perder el estado (probado).
* Los contratos no son actualizables y no tienen función de pausa ni de retiro del dueño: una vez desplegados, nadie
  puede cambiar las reglas ni tomar los fondos en custodia.

## 2. Por qué se usa cada dependencia de OpenZeppelin

| Componente | Usado en | Beneficio |
|---|---|---|
| `AccessControl` | los cinco | Gestión de roles auditada, administradores de roles (cooperativa → laboratorios, auditor → oráculos), eventos estándar |
| `ReentrancyGuard` | AgroPay, GovTrust | Segunda barrera, independiente, contra la reentrada en las únicas funciones que mueven ETH |
| `MerkleProof` | Votacion | Verificación de pruebas auditada, compatible con el formato de hoja de `@openzeppelin/merkle-tree` |

No se agregó nada más (ni ERC-20, ni Ownable, ni proxies) porque el ejercicio no lo necesitaba.

## 3. Privacidad

* **Sin datos personales en la cadena.** Las identidades, los informes de laboratorio, los registros de sensores, los contratos
  legales y la evidencia se representan solo con referencias `bytes32` (p. ej. el keccak256 del documento). Una referencia
  demuestra que un documento existía sin cambios; no lo revela. No calcules el hash de datos personales de baja entropía (p. ej. solo un
  número de identificación): se podría adivinar por fuerza bruta.
* **Votacion no es secreta.** Cada voto es una transacción pública que vincula una billetera con una opción, y
  los conteos parciales se pueden reconstruir con los eventos `VotoEmitido` antes del cierre. Las direcciones de billetera son
  seudónimas, no anónimas. Para lograr el secreto haría falta otro mecanismo (p. ej.
  commit-reveal, o pruebas de conocimiento cero como Semaphore), que **no** está implementado.

## 4. Supuestos de confianza y riesgos residuales

| Contrato | Supuesto / riesgo |
|---|---|
| Todos | El administrador (desplegador) puede otorgar y revocar los roles de gestión. Una clave de administrador comprometida puede autorizar laboratorios, organizadores, oráculos o entidades maliciosos. En un sistema real el administrador debería ser una multisig. |
| CadenaDeFrio | Las lecturas son tan confiables como la cuenta del transportista y su sensor. El contrato no puede detectar una lectura falsificada ni una sonda mal ubicada. |
| Miel | El laboratorio aporta las mediciones; el contrato solo garantiza que los límites se apliquen correctamente. Un laboratorio revocado deja sin dictamen su lote pendiente. |
| Votacion | La elegibilidad depende de la calidad de la verificación que haga el organizador fuera de la cadena (una persona podría recibir varias direcciones). Los validadores pueden desplazar unos segundos las marcas de tiempo de los bloques. Sin voto secreto ni resistencia a la coacción. Los resultados se pueden leer cuando termina el periodo aunque el organizador nunca cierre el proceso. |
| AgroPay | El oráculo decide la aprobación; uno deshonesto o comprometido puede aprobar o rechazar cualquier cosa. Si se revoca el oráculo antes de dictaminar, el depósito del comprador queda bloqueado. El comprador y el productor de una transacción nunca pueden actuar como su oráculo (`EvaluadorConConflicto`). Un comprador que nunca confirma no puede bloquear el pago: después de `PLAZO_CONFIRMACION` (7 días) la aprobación cuenta como aceptación tácita. |
| GovTrust | El supervisor decide la aprobación. Los fondos de garantía sin usar quedan bloqueados para siempre (el ejercicio no define un retiro). El contratista y el supervisor no se pueden reemplazar. |
| AgroPay, GovTrust | No se puede pagar a un contrato beneficiario que rechaza ETH hasta que lo acepte (los fondos siguen seguros en custodia). |

## 5. Verificación realizada

Consulta [TEST_RESULTS.es.md](TEST_RESULTS.es.md) para ver todos los detalles.

* 220 pruebas automáticas, 100 % de cobertura de líneas y sentencias.
* Ataques de reentrada con contratos receptores maliciosos (mismo hito y otro distinto, pago y reembolso).
* 16 pruebas de mutación (reglas rotas a propósito), 15 detectadas; la que sobrevivió es una protección redundante.
* Búsqueda estática de construcciones peligrosas (no se encontró ninguna).
* Las fuentes aplanadas para Remix compilan (solc-js 0.8.28, optimizador 200, cancun) al mismo bytecode de
  ejecución y ABI que los artefactos probados (`npm run remix:prepare`); cambiar los runs del optimizador, la
  versión de la EVM o una constante se detecta como diferente.
* `npm audit`: 0 vulnerabilidades en la dependencia de ejecución; 22 en herramientas solo de desarrollo (2026-12-25),
  que no forman parte del bytecode desplegado.

**No realizado:** auditoría profesional, Slither u otros analizadores estáticos, herramientas de fuzzing / pruebas de
invariantes, verificación formal.

**Estado en Sepolia (comprobado el 2026-12-25 con `npm run sepolia:check`):** CadenaDeFrio, Miel y GovTrust coinciden con el
bytecode probado y el desplegador tiene sus roles. **AgroPay y Votacion no coinciden:** las instancias en vivo
son anteriores a los arreglos del 2026-12-16. En ellas, un comprador que nunca confirma puede bloquear un pago aprobado, el comprador o
el productor pueden ser el evaluador, y los resultados quedan ocultos si el organizador nunca cierra el proceso. La tabla del
§4 describe el código fuente; valdrá en Sepolia cuando ambos contratos se vuelvan a desplegar
(ver [DEPLOY_SEPOLIA_REMIX.es.md §9](DEPLOY_SEPOLIA_REMIX.es.md#9-volver-a-desplegar-un-contrato)).

## 6. Claves y redes

* **Hardhat es solo local.** `hardhat.config.js` define solo redes locales; `scripts/deploy.js` y
  `scripts/demo.js` rechazan cualquier chainId distinto de 31337. No hay keystore de Hardhat ni configuración de claves.
* **El despliegue público es manual:** Remix IDE + MetaMask en **Sepolia** (ver
  [DEPLOY_SEPOLIA_REMIX.es.md](DEPLOY_SEPOLIA_REMIX.es.md)). La clave privada se queda dentro de MetaMask; nunca se
  pide, se escribe en una terminal, se guarda en este repositorio ni se envía a ningún asistente o servicio.
* Usa una **cuenta dedicada de MetaMask** sin fondos reales para el despliegue. Nunca compartas la frase semilla.
* **Mainnet nunca es un destino:** `scripts/check-sepolia.js` solo lee, y se detiene si el chainId del RPC no
  es 11155111 (probado contra un RPC de Mainnet: lo rechaza). Antes de confirmar cualquier transacción de Remix,
  comprueba que Remix muestre la cadena `11155111` y MetaMask muestre *Sepolia*.
* `config/sepolia.json` contiene solo datos públicos (chain id, URL de RPC públicos, direcciones de contratos).
* Las cuentas de `npx hardhat node` usan claves privadas de prueba **conocidas públicamente**. Nunca les envíes fondos
  reales ni las reutilices en una red real.
* El proyecto no contiene claves privadas, frases semilla ni claves de API. Los archivos `.env*` y `*.key` están
  ignorados por git. La clave de API de Etherscan, si se usa para verificar, va en el plugin de Remix, no aquí.
* **Integridad de lo desplegado:** `npm run remix:prepare` demuestra que cada `remix/*.sol` compila al
  bytecode de ejecución probado, y `npm run sepolia:check` informa si el código en cada dirección de Sepolia
  es ese mismo bytecode (ver el resultado actual en §5).

## 7. Sitio web

* El sitio no tiene backend, no guarda claves y nunca las pide; la firma ocurre dentro de MetaMask.
* Solo acepta el chainId 11155111 y lo vuelve a comprobar antes de cada transacción.
* Ocultar o mostrar botones es una comodidad. Los permisos los hacen cumplir los contratos.
* nginx envía `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` y
  `X-Frame-Options: SAMEORIGIN`. No hay encabezado Content-Security-Policy.
