# Funcionalidad – cada contrato explicado en lenguaje sencillo

[English](FUNCTIONALITY.md) · **Español**

Cada contrato se describe con los mismos siete puntos:
**problema · actores · datos que recibe · reglas · funciones · qué pasa cuando se incumple una regla · qué queda fuera de la cadena.**

Una nota que vale para todos: cuando se incumple una regla, la transacción se **revierte**. Nada
cambia en la blockchain, quien la envió solo paga el gas usado y el cliente recibe un error con nombre
(por ejemplo `LoteEnCuarentena(2)`) que dice exactamente qué regla falló.

Unidades en todo el proyecto: los decimales se guardan multiplicados por 100 (p. ej. 4.37 °C → `437`), el dinero en
wei (1 ETH = 10¹⁸ wei).

> Estos documentos describen el código fuente de este repositorio. Las instancias de AgroPay y Votacion que hay ahora en
> Sepolia son la versión anterior; las diferencias están en el [README](../README.es.md#-despliegue-en-vivo-sepolia).

---

## 1. CadenaDeFrio

**Problema.** Los medicamentos y las vacunas deben mantenerse entre 2 °C y 8 °C mientras viajan. Si se rompe la
cadena de frío, el lote no debe llegar a los pacientes como si nada hubiera pasado. El contrato guarda un
registro a prueba de manipulaciones de cada lectura y bloquea automáticamente un lote que salió del rango.

**Actores.**
* *Laboratorio* – registra lotes, elige al transportista, puede poner un lote en cuarentena.
* *Transportista* – inicia el viaje y envía las lecturas de temperatura.
* *Hospital* – confirma que recibió el lote.
* *Administrador* – la cuenta que desplegó el contrato; puede agregar o quitar laboratorios.

**Datos que recibe.**
| Dato | Formato | Ejemplo |
|---|---|---|
| Código del lote | texto, único | `VAC-2026-001` |
| Hospital de destino, transportista | direcciones | `0x3C44…` |
| Temperatura | °C x 100, entero con signo | 4.37 °C → `437`; −1.5 °C → `-150` |
| Referencia del registro del sensor | hash de 32 bytes | hash del archivo de registro de la sonda |
| Motivo de la cuarentena | hash de 32 bytes | hash de un informe de incidente |

**Reglas.**
1. Una temperatura de 2.00 °C a 8.00 °C (ambos incluidos) es válida.
2. Una lectura fuera de ese rango igual se guarda, y el lote pasa de inmediato a cuarentena.
3. Un lote en cuarentena nunca puede despacharse, recibir más lecturas ni ser recibido por el hospital.
4. El laboratorio también puede poner un lote en cuarentena a mano antes o durante el viaje.
5. Solo el transportista elegido para ese lote puede iniciar el viaje y enviar lecturas.
6. Solo el hospital elegido para ese lote puede registrar su recepción, y solo mientras está en tránsito.

**Funciones.**
| Función | Quién | Qué hace |
|---|---|---|
| `registrarLote(codigo, hospital)` | laboratorio | Crea un lote y devuelve su id |
| `autorizarTransportista(loteId, transportista)` | laboratorio del lote | Asigna (o cambia, antes de salir) el transportista |
| `iniciarTransporte(loteId)` | transportista | El lote pasa a *en tránsito* |
| `registrarTemperatura(loteId, temperatura, referencia)` | transportista | Guarda una lectura; pone en cuarentena si está fuera de rango |
| `activarCuarentena(loteId, motivo)` | laboratorio del lote | Cuarentena manual |
| `registrarRecepcion(loteId)` | hospital de destino | El lote pasa a *recibido* |
| `consultarEstado(loteId)` | cualquiera | 0 NoRegistrado, 1 Registrado, 2 EnTransito, 3 Cuarentena, 4 Recibido |
| `obtenerLote`, `obtenerHistorialLecturas`, `totalLecturas`, `temperaturaPermitida` | cualquiera | Detalles del lote, historial completo de lecturas, número de lecturas, comprobación del rango |

**Cuando se incumple una regla.** El hospital recibe un lote en cuarentena → `LoteEnCuarentena`. Otra persona
envía una lectura → `NoEsTransportistaDelLote`. Lectura antes de salir o después de la recepción →
`EstadoInvalido`. Código repetido → `CodigoDuplicado`. Otro laboratorio toca el lote →
`NoEsLaboratorioDelLote`.

**Fuera de la cadena.** Los registros detallados del sensor, las alarmas y los informes (solo se guarda su hash); la
calibración y ubicación física de la sonda; la decisión de la autoridad sanitaria sobre qué hacer con un
lote en cuarentena.

---

## 2. Miel

**Problema.** Un comprador quiere saber que un lote de miel pasó tres análisis de laboratorio (humedad, HMF
y relación isotópica del carbono, que detecta azúcar de caña o maíz añadida). El contrato aplica los límites
por sí mismo, así que el laboratorio no puede simplemente declarar "aprobado" un lote.

**Actores.**
* *Cooperativa* – registra lotes y decide qué laboratorios están autorizados.
* *Laboratorio* – envía los resultados, emite el dictamen y el certificado.
* *Comprador* – consulta el estado, los resultados y el certificado (sin permisos).
* *Administrador* – desplegador; puede agregar cooperativas.

**Datos que recibe (todos x100).**
| Parámetro | Unidad guardada | Límite | Ejemplo |
|---|---|---|---|
| Humedad | % x 100 | ≤ 2000 (20.00 %) | 18.75 % → `1875` |
| HMF (hidroximetilfurfural) | mg/kg x 100 | ≤ 4000 (40.00 mg/kg) | 32.4 mg/kg → `3240` |
| δ13C (delta isotópico de carbono) | ‰ x 100, con signo | ≤ −2450 (−24.50 ‰) | −25.10 ‰ → `-2510` |
| Referencia del informe de laboratorio | hash de 32 bytes | — | hash del informe en PDF |

**Reglas.**
1. El lote se aprueba solo si los tres parámetros están dentro de sus límites (límites incluidos).
2. Los resultados se envían una vez por lote; el dictamen es definitivo, no hay reanálisis.
3. El contrato calcula el dictamen con los resultados guardados.
4. Solo se puede certificar un lote aprobado; uno rechazado, nunca.
5. Solo el laboratorio que envió los resultados puede dictaminar y certificar ese lote.

**Funciones.**
| Función | Quién | Qué hace |
|---|---|---|
| `autorizarLaboratorio(lab)` / `revocarLaboratorio(lab)` | cooperativa | Gestiona los laboratorios autorizados |
| `registrarLote(codigo)` | cooperativa | Crea un lote |
| `enviarResultados(loteId, humedad, hmf, deltaC13, referencia)` | laboratorio autorizado | Guarda los resultados de los análisis |
| `evaluarParametros(humedad, hmf, deltaC13)` | cualquiera (gratis, solo lectura) | Dice qué parámetros pasan y si el lote se aprobaría |
| `emitirDictamen(loteId)` | laboratorio del lote | Aprobado o Rechazado, definitivo |
| `certificarLote(loteId)` | laboratorio del lote | Emite número de certificado + huella |
| `consultarEstado`, `estaCertificado`, `obtenerResultados`, `obtenerDictamen`, `obtenerCertificado`, `obtenerHistorial`, `obtenerLote` | cualquiera (comprador) | Estado 0–5 (NoRegistrado, Registrado, ResultadosEnviados, Aprobado, Rechazado, Certificado), datos e historial completo |

**Cuando se incumple una regla.** Certificar un lote rechazado → `LoteRechazado`. Alguien que no es laboratorio envía
resultados → `AccessControlUnauthorizedAccount`. Otro laboratorio dictamina → `NoEsLaboratorioDelLote`.
Segundo envío o dictamen → `EstadoInvalido`. Humedad superior al 100 % → `HumedadFueraDeRangoFisico`.
Pedir el certificado de un lote sin certificar → `SinCertificado`.

**Fuera de la cadena.** El informe completo del laboratorio (métodos, otros parámetros, firmas): en la cadena solo está
su hash. Estos tres límites no certifican la calidad general ni la inocuidad del alimento.

---

## 3. Votacion

**Problema.** Realizar una votación en la que solo participe un grupo autorizado, cada miembro vote como máximo una vez
y no se publiquen los datos personales de nadie.

**Actores.**
* *Organizador* – crea el proceso, define el grupo de votantes, lo abre y lo cierra.
* *Votante* – miembro del grupo; vota con una prueba de pertenencia.
* *Observador* – cualquiera; lee la participación y los resultados.
* *Administrador* – desplegador; puede agregar organizadores.

**Cómo funciona la elegibilidad (sin datos personales).**
1. Fuera de la cadena, el organizador comprueba la identidad de cada persona y recoge su dirección de billetera.
2. El organizador construye un árbol de Merkle con esas direcciones (herramienta: `@openzeppelin/merkle-tree`) y
   publica en la cadena solo la raíz de 32 bytes.
3. Cada votante recibe la prueba de su dirección. Al votar, el contrato comprueba que la prueba de la
   *dirección del propio remitente* coincide con la raíz. Una prueba copiada no sirve para otra billetera.
4. El contrato recuerda qué direcciones ya votaron en cada proceso.

**Datos que recibe.** Título, de 2 a 20 opciones, raíz de Merkle, número de votantes elegibles (informativo), horas de
inicio y fin (segundos Unix); para cada voto: índice de la opción y prueba.

**Reglas.**
1. Solo se aceptan votos mientras el proceso está abierto y entre el inicio y el fin (ambos incluidos).
2. Solo pueden votar los miembros del grupo, una vez por proceso. La misma billetera puede votar en otros procesos.
3. El grupo de votantes solo se puede cambiar antes de abrir.
4. El organizador solo puede cerrar el proceso después de la hora de fin.
5. Los resultados oficiales están disponibles tras el cierre, o en cuanto termina el periodo si el organizador nunca lo cierra.

**Funciones.**
| Función | Quién | Qué hace |
|---|---|---|
| `crearProceso(titulo, opciones, raiz, totalElegibles, inicio, fin)` | organizador | Crea el proceso con su grupo de votantes y su periodo |
| `autorizarVotantes(procesoId, raiz, totalElegibles)` | su organizador | Reemplaza el grupo de votantes antes de abrir |
| `abrirVotacion(procesoId)` | su organizador | Lo abre |
| `emitirVoto(procesoId, opcion, prueba)` | votante elegible | Emite el voto |
| `haVotado(procesoId, direccion)` | cualquiera | Consulta si ya participó |
| `esVotanteElegible(procesoId, direccion, prueba)` | cualquiera | Comprueba la pertenencia sin votar |
| `cerrarVotacion(procesoId)` | su organizador | Lo cierra después de la hora de fin |
| `obtenerResultados(procesoId)` | cualquiera | Opciones, votos por opción, total, ganadora, indicador de empate |
| `obtenerProceso`, `obtenerOpciones`, `consultarEstado`, `totalVotos`, `hojaVotante` | cualquiera | Detalles y utilidades |

**Cuando se incumple una regla.** No está en el grupo → `VotanteNoAutorizado`. Segundo voto → `VotoDuplicado`.
Fuera del periodo → `FueraDelPeriodo`. Cerrado o aún sin abrir → `EstadoInvalido`. Cerrar antes de tiempo →
`PeriodoNoFinalizado`. Resultados antes del cierre y antes de que termine el periodo → `ResultadosNoDisponibles`. Opción equivocada →
`OpcionInexistente`.

**Fuera de la cadena.** La verificación de identidad de cada persona y la lista de direcciones elegibles (en la cadena solo
está la raíz); la entrega de las pruebas a los votantes.

**Importante.** Los votos **no son secretos**: cada voto es una transacción pública que vincula una billetera con una
opción. El contrato no cumple los requisitos legales, de privacidad y de seguridad de una elección pública.

---

## 4. AgroPay

**Problema.** Un comprador y un productor acuerdan el precio de un lote. El dinero del comprador debe llegar al
productor solo si un evaluador independiente aprueba el lote, y debe volver al comprador si se
rechaza.

**Actores.**
* *Productor* – registra el lote y cobra el pago.
* *Comprador* – crea la transacción, deposita el precio, confirma tras la aprobación, recibe reembolsos.
* *Oráculo evaluador* – envía los datos de temperatura y acidez y decide aprobar / rechazar.
* *Auditor* – desplegador; autoriza oráculos y revisa el historial de pagos. No puede mover dinero.

**Datos que recibe.**
| Dato | Formato | Ejemplo |
|---|---|---|
| Código del lote | texto, único | `CAFE-001` |
| Precio | wei | 1.5 ETH → `1500000000000000000` |
| Temperatura | °C x 100, con signo | 12.50 °C → `1250` |
| Acidez | pH x 100 (0–1400) | pH 6.35 → `635` |
| Informe / justificación | hashes de 32 bytes | hash del informe del evaluador |
| Decisión | true / false | `true` = aprobado |

**Reglas.**
1. Una sola transacción por lote, para siempre: un lote no puede pagarse dos veces.
2. El comprador deposita exactamente el precio acordado, una vez.
3. El contrato no tiene límites de temperatura ni acidez: el ejercicio no da ninguno, así que decide el
   oráculo autorizado.
4. El pago requiere: aprobación del oráculo → confirmación del comprador (o 7 días sin ella: aceptación tácita) → depósito completo. Entonces solo el productor puede
   retirarlo, una vez.
5. Una transacción rechazada nunca libera el pago; el comprador puede retirar el depósito.

**Funciones.**
| Función | Quién | Qué hace |
|---|---|---|
| `autorizarEvaluador` / `revocarEvaluador` | auditor | Gestiona los oráculos |
| `registrarLote(codigo)` | productor | Registra un lote |
| `crearTransaccion(loteId, precio)` | comprador | Crea la compra |
| `depositarFondos(transaccionId)` + ETH | comprador | Pone el precio en custodia |
| `enviarResultados(transaccionId, temperatura, acidez, referencia)` | oráculo | Envía los datos del lote |
| `emitirDictamen(transaccionId, aprobado, motivo)` | el mismo oráculo | Aprobación / rechazo definitivo |
| `aprobarTransaccion(transaccionId)` | comprador | Confirma tras la aprobación |
| `liberarPago(transaccionId)` | productor | Retira el pago (tras la confirmación, o después de `PLAZO_CONFIRMACION` sin ella) |
| `reembolsarComprador(transaccionId)` | comprador | Retira el depósito tras el rechazo |
| `consultarEstado`, `obtenerTransaccion`, `obtenerEvaluacion`, `obtenerLote` | cualquiera | Estado 0–7 (Inexistente, Creada, ResultadosRecibidos, Aprobada, Rechazada, Confirmada, Pagada, Reembolsada) y detalles |
| `obtenerHistorialPagos(id)`, `obtenerMovimientos(desde, cantidad)`, `totalMovimientos`, `totalEnCustodia` | cualquiera (auditor) | Depósitos, pagos y reembolsos |

**Cuando se incumple una regla.** Pago de una transacción rechazada → `TransaccionRechazada`. Pago sin
dictamen → `EstadoInvalido`; aprobada pero sin confirmar y dentro del plazo de 7 días → `PlazoConfirmacionVigente`. Comprador o productor que envía la evaluación → `EvaluadorConConflicto`. Sin depósito → `FondosInsuficientes`. Segundo pago →
`EstadoInvalido`. Monto de depósito equivocado → `MontoIncorrecto`. Segundo depósito → `DepositoDuplicado`.
Lote ya vendido → `LoteYaComprometido`. Otra persona intenta cobrar → `NoEsProductor`.

**Fuera de la cadena.** La evaluación física del lote, los métodos de laboratorio y los límites que aplica el
oráculo; los informes completos (solo hashes). El resultado es tan confiable como lo sea el oráculo.

---

## 5. GovTrust

**Problema.** Una entidad pública contrata a un contratista y le paga por hitos. El dinero se pone en custodia al
inicio, y cada hito se paga solo después de que el supervisor aprueba el trabajo, nunca dos veces y
nunca por encima de los fondos depositados.

**Actores.**
* *Entidad contratante* – crea el contrato, deposita la garantía, define los hitos.
* *Contratista* – reporta el avance y cobra los pagos aprobados.
* *Supervisor* – aprueba o rechaza los hitos reportados.
* *Administrador* – desplegador; puede agregar entidades contratantes.

**Datos que recibe.** Direcciones del contratista y del supervisor, referencia del contrato legal (hash), depósitos de
garantía (ETH), descripción y monto del hito (wei), evidencia del avance (hash), observaciones del
supervisor (hash).

**Reglas.**
1. Entidad, contratista y supervisor son tres cuentas distintas.
2. Cada contrato tiene su propio saldo; el dinero de un contrato nunca paga los hitos de otro.
3. Un hito se paga solo después de que el supervisor lo aprueba, y solo una vez.
4. Se rechaza un pago mayor que el saldo disponible (la entidad puede ampliar la garantía).
5. Un hito rechazado puede reportarse de nuevo con nueva evidencia; cada aprobación y rechazo queda
   registrado.

**Funciones.**
| Función | Quién | Qué hace |
|---|---|---|
| `crearContrato(contratista, supervisor, referencia)` | entidad | Crea el contrato |
| `registrarGarantia(contratoId)` + ETH | su entidad | Deposita / amplía la garantía |
| `registrarHito(contratoId, descripcion, monto)` | su entidad | Agrega un hito |
| `reportarAvance(contratoId, hitoId, evidencia)` | contratista | Reporta el avance |
| `aprobarHito` / `rechazarHito(contratoId, hitoId, observacion)` | supervisor | Revisa el hito |
| `liberarPago(contratoId, hitoId)` | contratista | Retira el pago de un hito aprobado |
| `consultarSaldo(contratoId)` | cualquiera | Saldo disponible |
| `montoPendiente(contratoId)` | cualquiera | Total de los hitos sin pagar |
| `obtenerHistorialAprobaciones(contratoId)` | cualquiera | Todas las aprobaciones y rechazos |
| `obtenerContrato`, `obtenerHito` | cualquiera | Detalles; estado del hito 1–5 (Pendiente, Reportado, Aprobado, Rechazado, Pagado) |

**Cuando se incumple una regla.** Pago sin aprobación → `HitoNoAprobado`. Segundo pago →
`HitoYaPagado`. Saldo insuficiente → `SaldoInsuficiente`. Otra persona revisa → `NoEsSupervisor`.
Otra persona reporta o cobra → `NoEsContratista`. Revisión de un hito que no se reportó →
`EstadoInvalido`.

**Fuera de la cadena.** El contrato legal, los informes técnicos y la evidencia de los hitos (solo hashes), la evaluación
contractual y los procedimientos legales. Este contrato no permite retirar los fondos de garantía sin usar.
