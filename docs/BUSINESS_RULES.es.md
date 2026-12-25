# Reglas de negocio

[English](BUSINESS_RULES.md) · **Español**

Para cada contrato: las reglas que da el ejercicio, dónde se hace cumplir cada una y las decisiones
tomadas donde el ejercicio no decía nada. Todas las decisiones marcadas **[D]** se propusieron en la Fase 1 y se aprobaron
antes de implementarlas. No se inventó nada más: donde el ejercicio no da un número (los límites de
AgroPay), el contrato no contiene ninguno.

Notación: `función` → `Error` que se produce cuando se incumple la regla.

> Estos documentos describen el código fuente de este repositorio. Las instancias de AgroPay y Votacion que hay ahora en
> Sepolia son la versión anterior; las diferencias están en el [README](../README.es.md#-despliegue-en-vivo-sepolia).

---

## 1. CadenaDeFrio

### Reglas del ejercicio

| # | Regla | Cómo se hace cumplir |
|---|---|---|
| CF-1 | El rango de temperatura permitido es de 2 °C a 8 °C | `TEMPERATURA_MINIMA = 200`, `TEMPERATURA_MAXIMA = 800` (°C x 100), `temperaturaPermitida()` |
| CF-2 | Una lectura fuera del rango pone el lote en cuarentena | `registrarTemperatura` guarda la lectura, luego fija `Cuarentena` y emite `CuarentenaActivada` |
| CF-3 | Un lote en cuarentena no puede despacharse | `iniciarTransporte` → `LoteEnCuarentena` |
| CF-4 | Un lote en cuarentena no puede entregarse como válido | `registrarRecepcion` → `LoteEnCuarentena` |
| CF-5 | Las lecturas de temperatura quedan registradas | cada lectura se guarda con valor, hora, remitente y referencia de datos; `obtenerHistorialLecturas` |
| CF-6 | Los estados controlan el ciclo de vida | `Registrado → EnTransito → Recibido`, `Cuarentena` |
| CF-7 | El laboratorio gestiona los lotes y las autorizaciones | `registrarLote`, `autorizarTransportista`, `activarCuarentena` exigen `LABORATORIO_ROLE` y ser dueño del lote → `NoEsLaboratorioDelLote` |
| CF-8 | Solo el transportista autorizado registra lecturas | `registrarTemperatura` → `NoEsTransportistaDelLote` |
| CF-9 | El hospital registra la recepción | `registrarRecepcion` → `NoEsHospitalDelLote` |

### Decisiones

| # | Decisión |
|---|---|
| D-CF-1 **[D]** | El rango es inclusivo: 2.00 °C y 8.00 °C son válidos; 1.99 °C y 8.01 °C no. |
| D-CF-2 **[D]** | La cuarentena es automática (lectura fuera de rango) y también puede activarla manualmente el laboratorio (`activarCuarentena`, con una referencia al motivo guardado fuera de la cadena). |
| D-CF-3 **[D]** | La cuarentena es definitiva: el ejercicio no define ningún procedimiento para levantarla. |
| D-CF-4 **[D]** | El transportista inicia el transporte; el hospital de destino se fija por lote al registrarlo. |
| D-CF-5 | Se rechazan lecturas cuando el lote está en cuarentena o ya fue recibido (`LoteEnCuarentena`, `EstadoInvalido`). |
| D-CF-6 | El transportista debe ser distinto del laboratorio y del hospital; el hospital debe ser distinto del laboratorio (separación de funciones) → `DireccionInvalida`. |
| D-CF-7 | El transportista solo puede reemplazarse antes de que empiece el transporte. |
| D-CF-8 | Los códigos de lote son únicos y no vacíos → `CodigoDuplicado`, `CodigoInvalido`. |

---

## 2. Miel

### Reglas del ejercicio

| # | Regla | Cómo se hace cumplir |
|---|---|---|
| MI-1 | Humedad máxima 20 % | `HUMEDAD_MAXIMA = 2000` (% x 100) |
| MI-2 | HMF máximo 40 mg/kg | `HMF_MAXIMO = 4000` (mg/kg x 100) |
| MI-3 | Delta isotópico de carbono ≤ −24.5 ‰ | `DELTA_C13_MAXIMO = -2450` (‰ x 100) |
| MI-4 | Se verifican los tres parámetros | `evaluarParametros` devuelve un indicador por parámetro más el resultado global |
| MI-5 | Dictamen de aprobado / rechazado | `emitirDictamen` calcula el resultado con los datos guardados → `Aprobado` o `Rechazado` |
| MI-6 | Certificado solo cuando corresponde | `certificarLote` solo desde `Aprobado`; un lote rechazado → `LoteRechazado` |
| MI-7 | Solo los laboratorios autorizados envían resultados | `enviarResultados` exige `LABORATORIO_ROLE` → `AccessControlUnauthorizedAccount` |
| MI-8 | Los compradores pueden consultar el estado | `consultarEstado`, `estaCertificado`, `obtenerCertificado`, `obtenerHistorial`, … (sin rol) |
| MI-9 | Decimales como enteros escalados, con unidades documentadas | x100 en los tres parámetros (NatSpec, este archivo, FUNCTIONALITY.es.md) |

### Decisiones

| # | Decisión |
|---|---|
| D-MI-1 **[D]** | La cooperativa autoriza / revoca laboratorios (`COOPERATIVA_ROLE` administra `LABORATORIO_ROLE`). |
| D-MI-2 **[D]** | Solo el laboratorio que envió los resultados puede emitir el dictamen y el certificado. |
| D-MI-3 **[D]** | Los resultados y los dictámenes son definitivos; un lote no se puede volver a analizar. |
| D-MI-4 **[D]** | Los compradores solo consultan; no hay función de compra. |
| D-MI-5 | Todos los límites son inclusivos (20.00 %, 40.00 mg/kg y −24.50 ‰ pasan). |
| D-MI-6 | El resultado del dictamen lo calcula el contrato; el laboratorio no puede elegirlo. |
| D-MI-7 | Una humedad superior al 100.00 % se rechaza por ser físicamente imposible (`HumedadFueraDeRangoFisico`); no es un límite de calidad. |
| D-MI-8 | El certificado guarda un número secuencial y una huella keccak256 de los datos certificados. |

---

## 3. Votacion

### Reglas del ejercicio

| # | Regla | Cómo se hace cumplir |
|---|---|---|
| VO-1 | El organizador crea y gestiona los procesos de votación | `crearProceso` exige `ORGANIZADOR_ROLE`; la gestión exige ser su creador → `NoEsOrganizador` |
| VO-2 | Solo votan los miembros del grupo autorizado | `emitirVoto` verifica una prueba de Merkle de `msg.sender` → `VotanteNoAutorizado` |
| VO-3 | Debe existir una prueba válida de pertenencia | `MerkleProof.verifyCalldata` de OpenZeppelin contra la raíz guardada |
| VO-4 | Un voto por identidad y proceso; sin duplicados | `_yaVoto[proceso][votante]` → `VotoDuplicado` |
| VO-5 | Se establece un periodo de votación | `inicio`/`fin` al crear; solo hay votos cuando `inicio ≤ now ≤ fin` → `FueraDelPeriodo` |
| VO-6 | Resultados y conteos disponibles para consulta | `obtenerResultados` (por opción, total, ganadora, empate), `totalVotos`, `haVotado` |
| VO-7 | Sin documentos de identidad ni datos sensibles en la cadena | solo se guarda la raíz de Merkle de las direcciones de billetera |
| VO-8 | No se afirma que el voto sea secreto | indicado en NatSpec, README y SECURITY.es.md |

### Decisiones

| # | Decisión |
|---|---|
| D-VO-1 **[D]** | Identidad = dirección de billetera (seudónima). El organizador verifica a las personas fuera de la cadena y construye un árbol de Merkle con sus direcciones (hoja `keccak256(bytes.concat(keccak256(abi.encode(addr))))`). |
| D-VO-2 **[D]** | El grupo de votantes solo se puede reemplazar antes de abrir; queda congelado una vez abierto. |
| D-VO-3 **[D]** | El organizador solo puede cerrar después de `fin` → `PeriodoNoFinalizado` (evita cerrar antes para proteger un resultado parcial). |
| D-VO-4 **[D]** | Resultados oficiales solo tras el cierre, o cuando termina el periodo si el organizador nunca cierra (no se puede votar después de `fin`, así que el conteo es definitivo) → en otro caso `ResultadosNoDisponibles`. Un organizador ausente o revocado no puede ocultar los resultados. Los votos son transacciones públicas, así que los conteos parciales se pueden reconstruir con los eventos; esto está documentado. |
| D-VO-5 | De 2 a 20 opciones no vacías (el máximo mantiene acotado el gas de los bucles). |
| D-VO-6 | Empate → `empate = true`, `opcionGanadora` = el índice más bajo entre las opciones empatadas. |
| D-VO-7 | `totalElegibles` es informativo (lo declara el organizador, no se verifica). |

---

## 4. AgroPay

### Reglas del ejercicio

| # | Regla | Cómo se hace cumplir |
|---|---|---|
| AP-1 | Se registra una transacción de compraventa | `crearTransaccion` (comprador) para un lote registrado con `registrarLote` (productor) |
| AP-2 | Se reciben datos de temperatura y acidez | `enviarResultados` (oráculo autorizado) |
| AP-3 | Pago solo cuando el dictamen del evaluador aprueba | `liberarPago` solo desde `Confirmada`, o desde `Aprobada` cuando ya pasó `PLAZO_CONFIRMACION`; a ambos solo se llega tras `emitirDictamen(true)` |
| AP-4 | Un lote no puede pagarse más de una vez | una transacción por lote (`LoteYaComprometido`), `Pagada` es definitivo (`EstadoInvalido`) |
| AP-5 | Una transacción rechazada no puede liberar el pago | `liberarPago` → `TransaccionRechazada` |
| AP-6 | Sin límites inventados; decide el oráculo | el contrato guarda los datos y la decisión booleana del oráculo; no hay límite de temperatura/acidez en el código |
| AP-7 | El dictamen se verifica antes de liberar fondos | comprobaciones de estado en `aprobarTransaccion` y `liberarPago` |

### Decisiones

| # | Decisión |
|---|---|
| D-AP-1 **[D]** | El auditor (desplegador) autoriza / revoca evaluadores y audita el historial de pagos; no puede mover fondos. |
| D-AP-2 **[D]** | "Aprobar la transacción" = el comprador confirma después de que el oráculo aprueba (`aprobarTransaccion`). |
| D-AP-3 **[D]** | El comprador deposita exactamente el precio acordado, una vez (`MontoIncorrecto`, `DepositoDuplicado`). Sin el depósito, la liberación falla (`FondosInsuficientes`). |
| D-AP-4 **[D]** | Si hay rechazo, el comprador puede recuperar el depósito (`reembolsarComprador`); de lo contrario los fondos quedarían bloqueados para siempre. Es la única regla adicional aprobada en la Fase 1. |
| D-AP-5 **[D]** | Unidades: temperatura °C x 100 (con signo), acidez pH x 100. |
| D-AP-6 | La entrada de pH se limita a 0–14.00 (validación de escala, no un límite de calidad) → `AcidezFueraDeEscala`. |
| D-AP-7 | Solo el oráculo que envió los datos puede dictaminarlos, y solo mientras siga autorizado. |
| D-AP-8 | Sin depósitos después de `Pagada`, `Rechazada` o `Reembolsada` (los fondos no se podrían recuperar). |
| D-AP-9 | Un productor no puede comprar su propio lote (`CompradorEsProductor`); el precio debe ser > 0. |
| D-AP-10 **[D]** | Aceptación tácita: si el comprador no confirma dentro de `PLAZO_CONFIRMACION` (7 días) tras un dictamen de aprobación, el productor puede retirar el pago de todos modos (`PlazoConfirmacionVigente` antes de eso, evento `ConfirmacionTacita`). De lo contrario un comprador podría mantener bloqueados para siempre el depósito y la mercancía del productor. |
| D-AP-11 **[D]** | El comprador y el productor de una transacción nunca pueden ser su oráculo, aunque tengan `EVALUADOR_ROLE` (`EvaluadorConConflicto`). |

---

## 5. GovTrust

### Reglas del ejercicio

| # | Regla | Cómo se hace cumplir |
|---|---|---|
| GT-1 | La entidad contratante crea el contrato | `crearContrato` exige `ENTIDAD_ROLE` |
| GT-2 | Se registran el contratista y el supervisor autorizado | se guardan en el contrato al crearlo |
| GT-3 | Se hace un depósito de garantía | `registrarGarantia` (payable) |
| GT-4 | El contratista reporta el avance de los hitos | `reportarAvance` → `NoEsContratista` |
| GT-5 | El supervisor revisa el hito | `aprobarHito` / `rechazarHito` → `NoEsSupervisor` |
| GT-6 | Pago solo tras la aprobación del supervisor | `liberarPago` → `HitoNoAprobado` |
| GT-7 | El mismo hito no puede pagarse dos veces | `Pagado` es definitivo → `HitoYaPagado` |
| GT-8 | Ningún pago por encima del saldo disponible | `liberarPago` → `SaldoInsuficiente`; cada contrato tiene su propio saldo |
| GT-9 | Se pueden consultar el saldo y el historial de aprobaciones | `consultarSaldo`, `montoPendiente`, `obtenerHistorialAprobaciones` |

### Decisiones

| # | Decisión |
|---|---|
| D-GT-1 **[D]** | La entidad contratante deposita la garantía en custodia y de ahí salen los pagos de los hitos; se puede ampliar. |
| D-GT-2 **[D]** | Un hito rechazado puede reportarse de nuevo con nueva evidencia; cada revisión queda en el historial. |
| D-GT-3 **[D]** | No hay retiro de fondos sin usar (el ejercicio no lo define): quedan bloqueados. Limitación documentada. |
| D-GT-4 **[D]** | La liberación es un paso aparte que llama el contratista tras la aprobación (pago por retiro). |
| D-GT-5 | Entidad, contratista y supervisor deben ser tres direcciones distintas y no nulas → `RolesNoDistintos`, `DireccionInvalida`. |
| D-GT-6 | Se pueden registrar hitos aunque el saldo todavía no los cubra; solo el pago comprueba el saldo. |
| D-GT-7 | Una aprobación es definitiva (no se puede cambiar a rechazo). |
| D-GT-8 | El contratista y el supervisor de un contrato no se pueden reemplazar (no hay procedimiento definido). |

---

## 6. Puntos abiertos conocidos (podrían agregarse si el curso los exige)

| Contrato | Punto abierto |
|---|---|
| Miel | Si se revoca un laboratorio después de enviar resultados, ese lote no puede recibir dictamen (no hay procedimiento de reasignación). |
| AgroPay | Si se revoca un oráculo antes de dictaminar, esa transacción se queda en `ResultadosRecibidos` (el depósito del comprador sigue bloqueado). |
| GovTrust | Los fondos de garantía sin usar no pueden devolverse a la entidad. |
| CadenaDeFrio | No hay procedimiento para sacar un lote de la cuarentena (por diseño del ejercicio). |
| Votacion | No se puede cancelar un proceso. |
