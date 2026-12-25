# Arquitectura

[English](ARCHITECTURE.md) · **Español**

## 1. Visión general

Cinco contratos de Solidity independientes; cada uno resuelve un caso de negocio del ejercicio. No se
llaman entre sí; cada uno puede desplegarse, probarse y usarse por separado. Un sitio web estático (`web/`, §9) los
lee desde Sepolia y permite a los usuarios de MetaMask enviar transacciones.

| Contrato | Caso de negocio | ¿Guarda ETH? | Componentes de OpenZeppelin |
|---|---|---|---|
| `CadenaDeFrio` | Control de temperatura de un lote en transporte | No | `AccessControl` |
| `Miel` | Certificación de calidad de lotes de miel | No | `AccessControl` |
| `Votacion` | Votación de un voto por identidad para un grupo autorizado | No | `AccessControl`, `MerkleProof` |
| `AgroPay` | Pago en custodia condicionado al dictamen de un oráculo | Sí | `AccessControl`, `ReentrancyGuard` |
| `GovTrust` | Custodia de garantía y pagos por hitos | Sí | `AccessControl`, `ReentrancyGuard` |

## 2. Tecnologías

| Capa | Herramienta | Versión | Por qué |
|---|---|---|---|
| Lenguaje | Solidity | 0.8.28 (fijada) | Control de desbordamiento incorporado, errores personalizados; compatible con OpenZeppelin 5 |
| Framework | Hardhat | 3.25.0 | Compilación, cadena local simulada (EDR), nodo local, scripts, cobertura, estadísticas de gas |
| Biblioteca | OpenZeppelin Contracts | 5.6.1 | Implementaciones auditadas y muy usadas de roles, protección contra reentrada y pruebas de Merkle |
| Cliente | ethers.js | 6.17.0 | Interacción con los contratos en pruebas y scripts |
| Pruebas | Mocha + Chai (+ matchers de Hardhat para Chai) | 12 / 5 | Pedidas por el ejercicio; comprueban reversiones, eventos y saldos |
| Utilidades | @openzeppelin/merkle-tree | 1.0.8 (pruebas, demo, sitio web) | Construye fuera de la cadena el árbol de votantes con el mismo formato de hoja que verifica el contrato |
| Sitio web | React / Vite | 19.3 / 8.4 | Sitio estático, sin backend; servido por nginx en un contenedor |
| Entorno | Node.js / npm | ≥ 22.10 (probado en 22.24 y 24.16) | Requerido por Hardhat 3 |

Configuración del compilador: optimizador activado (200 runs), EVM `cancun`. En Hardhat solo hay redes locales
configuradas (la cadena en proceso `default` y el nodo `localhost`, chainId 31337).

Herramienta de desarrollo adicional: `solc` 0.8.28 (solc-js, el compilador que usa Remix), solo para demostrar que los
archivos aplanados para Remix compilan al bytecode probado.

## 3. Estructura del proyecto

```
contracts/
  CadenaDeFrio.sol  Miel.sol  Votacion.sol  AgroPay.sol  GovTrust.sol
  mocks/                    SOLO PRUEBAS - receptores maliciosos usados por las pruebas de reentrada
    AgroPayAtacante.sol
    GovTrustAtacante.sol
test/                       una suite de Mocha independiente por contrato
scripts/
  deploy.js                 despliega los cinco contratos en una cadena local (rechaza otras cadenas)
  demo.js                   escenario de extremo a extremo en un nodo local en ejecución
  prepare-remix.js          aplanado + exportación de ABI + comprobación de bytecode/ABI (sin red)
  check-sepolia.js          verificación de solo lectura del despliegue en Sepolia (solo Sepolia)
remix/                      fuentes aplanadas en un solo archivo, generadas para Remix / Etherscan
abi/                        ABI generados + index.json (roles, unidades, configuración del compilador)
config/sepolia.json         chain id, RPC públicos, explorador, direcciones desplegadas
web/                        sitio web público (ver §9)
  src/comun/                acceso a la cadena (cadena.js), estado (contexto.jsx), interfaz compartida (ui.jsx)
  src/mundos/               una página por contrato
  src/estilos/              estilos
  Dockerfile  nginx.conf    imagen del contenedor: construir con Node, servir con nginx
docs/                       esta documentación
reports/                    salidas sin editar de compilación, pruebas, cobertura, gas y npm audit
hardhat.config.js  package.json  .gitignore  README.md  README.es.md
```

Adaptación respecto a la estructura propuesta en el ejercicio: se agregaron `contracts/mocks/`, `scripts/demo.js`,
`docs/TEST_RESULTS.md`, `reports/`, `remix/`, `abi/`, `config/` y `web/`. Hardhat 3 normalmente despliega con módulos de
Ignition; se mantuvo un `scripts/deploy.js` sencillo porque el ejercicio lo pedía.

## 4. Flujo de desarrollo y despliegue

El desarrollo local y el despliegue público están separados a propósito:

```
LOCAL (Hardhat, sin claves, chainId 31337)       PÚBLICO (manual, Ethereum Sepolia 11155111)
contracts/*.sol → compilar → 220 pruebas         remix/*.sol → Remix IDE → MetaMask → Sepolia
             └── npm run remix:prepare ──────────────┘                                  │
                 (aplanar, exportar ABI, demostrar el mismo bytecode probado)           │
config/sepolia.json ◄────────── direcciones desplegadas (públicas) ─────────────────────┘
      ├── npm run sepolia:check (solo lectura: cadena correcta, mismo bytecode, roles del desplegador)
      └── web/ (lee las direcciones y abi/ al construirse) → contenedor → https://contratos.ttr.lat
```

* Hardhat nunca se conecta a una red pública ni guarda claves privadas; no hay keystore de Hardhat.
* Quien despliega usa Remix + MetaMask; su clave nunca sale de MetaMask.
* En Remix se usan archivos aplanados para que OpenZeppelin quede fijado en 5.6.1 (de lo contrario Remix
  resolvería los imports de npm por su cuenta) y para que Etherscan pueda verificarlos como un solo archivo.
* Nada apunta a Ethereum Mainnet: `check-sepolia.js` se detiene con cualquier chainId distinto de 11155111, y
  cada archivo generado y cada guía indica "solo Sepolia".

## 5. Decisiones de diseño compartidas por todos los contratos

| Decisión | Cómo se aplica | Razón |
|---|---|---|
| **Patrón de registro** | Un solo despliegue gestiona muchos lotes / procesos / transacciones / contratos, identificados con ids secuenciales desde 1 | No hace falta desplegar un contrato por caso; el id 0 siempre significa "no existe" |
| **Control de acceso por roles** | Roles de `AccessControl` para los actores de la organización (laboratorio, cooperativa, organizador, auditor, entidad) | Estándar y auditado; los roles se pueden otorgar / revocar y se observan mediante eventos |
| **Vínculo por registro** | Los actores que solo importan para un registro (transportista, hospital, contratista, supervisor, comprador, productor, el laboratorio/oráculo que envió los datos) se guardan en el registro y se comprueban con `msg.sender ==` | El transportista del lote 1 no puede actuar sobre el lote 2; un oráculo no puede dictaminar datos que no envió |
| **El rol sigue siendo necesario** | Los gestores deben tener el rol *y* ser dueños del registro (`soloLaboratorioDelLote`, `soloOrganizadorDelProceso`, `soloEntidadDelContrato`, …) | Revocar un rol quita de inmediato el poder de gestionar registros existentes |
| **Máquinas de estado explícitas** | Cada registro tiene un estado `enum`; cada función comprueba el estado de origen permitido | Evita operaciones duplicadas o fuera de orden (pagar dos veces, certificar antes del dictamen, votar cuando está cerrado) |
| **Estados finales** | La cuarentena, el rechazo, la certificación, el pago, el reembolso y el cierre no se pueden deshacer | Los resultados no se pueden modificar arbitrariamente después |
| **Errores personalizados** | p. ej. `LoteEnCuarentena(loteId)`, `SaldoInsuficiente(id, requerido, disponible)` | Más baratos que los textos y claros por sí mismos para clientes y pruebas |
| **Eventos en cada cambio de estado** | p. ej. `CuarentenaActivada`, `DictamenEmitido`, `VotoEmitido`, `PagoLiberado` | Los sistemas externos y los auditores pueden seguirlo todo |
| **Enteros escalados** | Decimales multiplicados por 100 (°C, %, mg/kg, ‰, pH) | La EVM no tiene decimales; evita errores de redondeo |
| **Documentos externos como `bytes32`** | Los registros de sensores, informes de laboratorio, contratos legales, evidencias y justificaciones se referencian con un hash | Sin datos personales ni voluminosos en la cadena; quien tenga el documento puede verificar que coincide |
| **Pagos por retiro (pull)** | El beneficiario llama a `liberarPago` / `reembolsarComprador` | El contrato nunca envía fondos a direcciones arbitrarias por la llamada de otra persona |
| **Checks-Effects-Interactions + `nonReentrant`** | El estado se actualiza y los eventos se emiten *antes* de transferir ETH; las funciones que mueven ETH son `nonReentrant` | Dos protecciones independientes contra la reentrada |
| **Sin `receive` / `fallback`** | El ETH enviado directamente a AgroPay / GovTrust se revierte | Cada wei en custodia corresponde a una transacción / contrato |
| **Contabilidad de la custodia** | `totalEnCustodia` y saldos por registro | Cualquiera puede comprobar que los saldos registrados igualan el saldo real en ETH |

## 6. Roles por contrato

| Contrato | Roles globales (AccessControl) | Actores por registro |
|---|---|---|
| CadenaDeFrio | `DEFAULT_ADMIN_ROLE`, `LABORATORIO_ROLE` (el desplegador tiene ambos) | laboratorio que registró el lote, transportista, hospital de destino |
| Miel | `DEFAULT_ADMIN_ROLE`, `COOPERATIVA_ROLE` (desplegador), `LABORATORIO_ROLE` (administrado por el rol de cooperativa) | cooperativa que registró, laboratorio que envió los resultados |
| Votacion | `DEFAULT_ADMIN_ROLE`, `ORGANIZADOR_ROLE` (desplegador) | organizador que creó el proceso; votantes demostrados con prueba de Merkle |
| AgroPay | `DEFAULT_ADMIN_ROLE`, `AUDITOR_ROLE` (desplegador), `EVALUADOR_ROLE` (administrado por el rol de auditor) | productor del lote, comprador, oráculo que envió los datos |
| GovTrust | `DEFAULT_ADMIN_ROLE`, `ENTIDAD_ROLE` (desplegador) | entidad que creó el contrato, contratista, supervisor |

Los observadores, los compradores (Miel) y los votantes no necesitan rol: las consultas son públicas y el voto se autoriza con la prueba.

## 7. Máquinas de estado

### CadenaDeFrio – lote
```mermaid
stateDiagram-v2
  [*] --> Registrado: registrarLote
  Registrado --> EnTransito: iniciarTransporte
  Registrado --> Cuarentena: activarCuarentena
  EnTransito --> Cuarentena: lectura fuera de 2-8 °C / activarCuarentena
  EnTransito --> Recibido: registrarRecepcion
  Cuarentena --> [*]
  Recibido --> [*]
```

### Miel – lote
```mermaid
stateDiagram-v2
  [*] --> Registrado: registrarLote
  Registrado --> ResultadosEnviados: enviarResultados
  ResultadosEnviados --> Aprobado: emitirDictamen (3 parámetros correctos)
  ResultadosEnviados --> Rechazado: emitirDictamen (falla algún parámetro)
  Aprobado --> Certificado: certificarLote
  Rechazado --> [*]
  Certificado --> [*]
```

### Votacion – proceso
```mermaid
stateDiagram-v2
  [*] --> Creado: crearProceso
  Creado --> Creado: autorizarVotantes (reemplaza la raíz)
  Creado --> Abierto: abrirVotacion (antes de fin)
  Abierto --> Abierto: emitirVoto (inicio <= ahora <= fin)
  Abierto --> Cerrado: cerrarVotacion (ahora > fin)
  Cerrado --> [*]
  note right of Abierto: resultados legibles cuando ahora > fin, cerrado o no
```

### AgroPay – transacción
```mermaid
stateDiagram-v2
  [*] --> Creada: crearTransaccion
  Creada --> ResultadosRecibidos: enviarResultados (oráculo)
  ResultadosRecibidos --> Aprobada: emitirDictamen(true)
  ResultadosRecibidos --> Rechazada: emitirDictamen(false)
  Aprobada --> Confirmada: aprobarTransaccion (comprador)
  Aprobada --> Pagada: liberarPago tras PLAZO_CONFIRMACION (aceptación tácita)
  Confirmada --> Pagada: liberarPago (requiere el depósito completo)
  Rechazada --> Reembolsada: reembolsarComprador (requiere depósito)
  Pagada --> [*]
  Reembolsada --> [*]
```
El depósito (`depositarFondos`) es independiente del estado y puede hacerse en cualquier momento antes de
`Pagada` / `Rechazada` / `Reembolsada`.

### GovTrust – hito
```mermaid
stateDiagram-v2
  [*] --> Pendiente: registrarHito
  Pendiente --> Reportado: reportarAvance
  Reportado --> Aprobado: aprobarHito
  Reportado --> Rechazado: rechazarHito
  Rechazado --> Reportado: reportarAvance (nueva evidencia)
  Aprobado --> Pagado: liberarPago (saldo >= monto)
  Pagado --> [*]
```

## 8. Relación con el proyecto de referencia

El proyecto del compañero (`Trabajos_BlockChain.zip`) solo se leyó; nunca se extrajo, copió ni
modificó. Sirvió para identificar herramientas (Solidity ^0.8.20, Remix, ethers v6, un nodo de Hardhat) e
ideas comunes en el área (errores personalizados, hashes de documentos en `bytes32`, valores escalados).

Esta implementación es independiente:

| Aspecto | Referencia | Este proyecto |
|---|---|---|
| Contratos | 3 (sin Votacion ni AgroPay) | 5 |
| Flujo de trabajo | Solo Remix + nodo de Hardhat | Compilar/probar/desplegar con Hardhat 3 desde la terminal |
| Actores | Una dirección fija por rol (`immutable`) | Registros con roles y actores por registro |
| Control de acceso | Modificadores escritos a mano | `AccessControl` de OpenZeppelin |
| Reentrada | Bloqueo escrito a mano | `ReentrancyGuard` de OpenZeppelin + CEI, verificado con contratos atacantes |
| Escala | Décimas (x10) | Centésimas (x100) |
| Pago en GovTrust | Se paga dentro de la aprobación | Aprobación separada del retiro del pago, saldo por contrato, historial de aprobaciones |
| Pruebas | Ninguna | 220 pruebas automáticas, 100 % de cobertura, pruebas de mutación |

## 9. Sitio web público (`web/`)

Un sitio React de una sola página, con rutas por hash y sin backend. La interfaz está en español.

| Ruta | Página | Contrato |
|---|---|---|
| `#/` | Portal | los cinco |
| `#/frio` | Criolab | CadenaDeFrio |
| `#/miel` | La Colmena | Miel |
| `#/votacion` | La Asamblea | Votacion |
| `#/agropay` | El Mercado | AgroPay |
| `#/govtrust` | La Obra | GovTrust |

* **La lectura** usa un RPC público de Sepolia de `config/sepolia.json`; si uno no responde, se prueba el siguiente.
  No hace falta billetera.
* **La escritura** usa el MetaMask del visitante. Cada transacción vuelve a comprobar el chainId y primero se simula
  (`staticCall`), de modo que el incumplimiento de una regla se explica antes de que MetaMask pida la firma.
* **Modos:** `VITE_ACCIONES=1` muestra los formularios de transacciones (valor por defecto del contenedor); cualquier
  otro valor construye un sitio de solo lectura. `npm run dev:local` apunta al nodo local de Hardhat con sus cuentas de prueba desbloqueadas.
* **Las direcciones y los ABI se incluyen al construir el sitio.** Después de editar `config/sepolia.json` o `abi/`, hay
  que reconstruir y volver a desplegar el sitio para ver el cambio.
* **Contenedor:** `web/Dockerfile`, contexto de build = raíz del repositorio, puerto 80, comprobación de salud en `/salud`. nginx
  envía `X-Content-Type-Options`, `Referrer-Policy` y `X-Frame-Options` en todas las páginas y archivos.
