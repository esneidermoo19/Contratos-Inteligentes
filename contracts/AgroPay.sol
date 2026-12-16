// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title AgroPay
 * @notice Escrow for agricultural purchase/sale transactions. Payment is released to the producer
 *         only when an authorized evaluating oracle approves the batch and the buyer confirms.
 *
 * Actors
 *  - Producer  (any account):        registers its batches and withdraws the payment when allowed.
 *  - Buyer     (any account):        creates the transaction, deposits the price, confirms the
 *                                    transaction after approval, and is refunded on rejection.
 *  - Evaluating oracle (EVALUADOR_ROLE): submits temperature and acidity data and issues the assessment.
 *  - Auditor   (AUDITOR_ROLE, the deployer): authorizes / revokes evaluators and audits the
 *                                    full payment history. Holds no funds and cannot move them.
 *
 * Units
 *  - temperatura: °C x 100, signed (int16)       e.g. 12.50 °C -> 1250
 *  - acidez:      pH x 100 (uint16, 0 - 1400)     e.g. pH 6.35  -> 635
 *  - amounts:     wei
 *
 * IMPORTANT: the exercise gives NO numerical thresholds for temperature or acidity, so the contract
 * does not evaluate them. The authorized oracle evaluates the data off-chain and issues the
 * assessment (approved / rejected); the contract only enforces that funds move according to it.
 *
 * Lifecycle (estado)
 *  Creada --enviarResultados--> ResultadosRecibidos --emitirDictamen--> Aprobada --aprobarTransaccion--> Confirmada --liberarPago--> Pagada
 *                                                                   \-> Rechazada --reembolsarComprador--> Reembolsada
 *  If the buyer does not confirm within PLAZO_CONFIRMACION after an approving assessment, the
 *  producer can call liberarPago directly from Aprobada (tacit acceptance).
 *  The deposit (exact price) can be made by the buyer at any point before a final state, but
 *  never after rejection. Release requires the deposit.
 *
 * Limitations
 *  The contract does not replace a laboratory. External data and the assessment depend on the
 *  evaluator and on the trust placed in it. Detailed reports stay off-chain (bytes32 reference only).
 */
contract AgroPay is AccessControl, ReentrancyGuard {
    // ------------------------------------------------------------------ Roles
    bytes32 public constant AUDITOR_ROLE = keccak256("AUDITOR_ROLE");
    bytes32 public constant EVALUADOR_ROLE = keccak256("EVALUADOR_ROLE");

    /// @notice Time the buyer has, after an approving assessment, to confirm the transaction. Once it
    ///         passes without confirmation the oracle's approval counts as tacit acceptance and the
    ///         producer can withdraw the payment, so the buyer cannot keep the deposit locked forever.
    uint64 public constant PLAZO_CONFIRMACION = 7 days;

    /// @notice Physical upper bound of the pH scale, x100 (input validation only, not a quality threshold).
    uint16 public constant PH_MAXIMO_ESCALA = 1400;

    // ------------------------------------------------------------------ Types
    enum EstadoTransaccion {
        Inexistente,         // 0
        Creada,              // 1 - waiting for evaluation data
        ResultadosRecibidos, // 2 - temperature / acidity received
        Aprobada,            // 3 - oracle approved; waiting for buyer confirmation
        Rechazada,           // 4 - oracle rejected; payment can never be released
        Confirmada,          // 5 - buyer approved the transaction; payment can be released
        Pagada,              // 6 - funds released to the producer (final)
        Reembolsada          // 7 - rejected and deposit returned to the buyer (final)
    }

    enum TipoMovimiento {
        Deposito,  // buyer -> contract
        Pago,      // contract -> producer
        Reembolso  // contract -> buyer
    }

    struct Lote {
        string codigo;
        address productor;
        uint256 transaccionId; // 0 until a transaction is created for it (one transaction per batch)
        uint64 registradoEn;
    }

    struct Transaccion {
        uint256 loteId;
        address comprador;
        address productor;
        address evaluador;     // oracle that submitted the data (zero until then)
        uint256 precio;        // wei
        uint256 depositado;    // wei currently held for this transaction
        EstadoTransaccion estado;
        uint64 creadaEn;
    }

    struct Evaluacion {
        int16 temperatura;          // °C x 100
        uint16 acidez;              // pH x 100
        bytes32 referenciaInforme;  // reference to the off-chain report
        bool dictamenEmitido;
        bool aprobado;
        bytes32 motivoDictamen;     // reference to the oracle's justification
        uint64 resultadosEn;
        uint64 dictamenEn;
    }

    struct Movimiento {
        uint256 transaccionId;
        TipoMovimiento tipo;
        address desde;
        address hacia;
        uint256 monto;
        uint64 fecha;
    }

    // ------------------------------------------------------------------ State
    uint256 public totalLotes;
    uint256 public totalTransacciones;
    /// @notice Sum of all deposits currently held in escrow (must always equal the contract balance).
    uint256 public totalEnCustodia;

    mapping(uint256 => Lote) private _lotes;
    mapping(uint256 => Transaccion) private _transacciones;
    mapping(uint256 => Evaluacion) private _evaluaciones;
    mapping(bytes32 => bool) private _codigoUsado;

    Movimiento[] private _movimientos;                        // global payment history
    mapping(uint256 => uint256[]) private _movimientosPorTx;  // indexes into _movimientos

    // ----------------------------------------------------------------- Events
    event EvaluadorAutorizado(address indexed evaluador, address indexed porAuditor);
    event EvaluadorRevocado(address indexed evaluador, address indexed porAuditor);
    event LoteRegistrado(uint256 indexed loteId, string codigo, address indexed productor);
    event TransaccionCreada(uint256 indexed transaccionId, uint256 indexed loteId, address indexed comprador, address productor, uint256 precio);
    event ResultadosEvaluacionEnviados(uint256 indexed transaccionId, address indexed evaluador, int16 temperatura, uint16 acidez, bytes32 referenciaInforme);
    event DictamenEmitido(uint256 indexed transaccionId, address indexed evaluador, bool aprobado, bytes32 motivo);
    event TransaccionAprobada(uint256 indexed transaccionId, address indexed comprador);
    event FondosDepositados(uint256 indexed transaccionId, address indexed comprador, uint256 monto);
    event PagoLiberado(uint256 indexed transaccionId, address indexed productor, uint256 monto);
    event ConfirmacionTacita(uint256 indexed transaccionId, uint64 plazoVencidoEn);
    event CompradorReembolsado(uint256 indexed transaccionId, address indexed comprador, uint256 monto);

    // ----------------------------------------------------------------- Errors
    error DireccionInvalida();
    error CodigoInvalido();
    error CodigoDuplicado(string codigo);
    error LoteInexistente(uint256 loteId);
    error LoteYaComprometido(uint256 loteId, uint256 transaccionId);
    error CompradorEsProductor();
    error PrecioInvalido();
    error TransaccionInexistente(uint256 transaccionId);
    error EstadoInvalido(uint256 transaccionId, EstadoTransaccion actual);
    error NoEsComprador(uint256 transaccionId, address cuenta);
    error NoEsProductor(uint256 transaccionId, address cuenta);
    error NoEsEvaluadorDeLaTransaccion(uint256 transaccionId, address cuenta);
    error EvaluadorConConflicto(uint256 transaccionId, address cuenta);
    error PlazoConfirmacionVigente(uint256 transaccionId, uint64 venceEn);
    error AcidezFueraDeEscala(uint16 acidez);
    error MontoIncorrecto(uint256 esperado, uint256 recibido);
    error DepositoDuplicado(uint256 transaccionId);
    error FondosInsuficientes(uint256 transaccionId, uint256 requerido, uint256 disponible);
    error SinFondosParaReembolsar(uint256 transaccionId);
    error TransaccionRechazada(uint256 transaccionId);
    error TransferenciaFallida(address destino, uint256 monto);
    error YaAutorizado(address evaluador);
    error NoAutorizado(address evaluador);

    // ------------------------------------------------------------ Constructor
    /// @notice The deployer becomes administrator and auditor. The auditor role administers evaluators.
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(AUDITOR_ROLE, msg.sender);
        _setRoleAdmin(EVALUADOR_ROLE, AUDITOR_ROLE);
    }

    // -------------------------------------------------------------- Modifiers
    modifier transaccionExiste(uint256 transaccionId) {
        if (_transacciones[transaccionId].estado == EstadoTransaccion.Inexistente) {
            revert TransaccionInexistente(transaccionId);
        }
        _;
    }

    modifier soloComprador(uint256 transaccionId) {
        if (msg.sender != _transacciones[transaccionId].comprador) revert NoEsComprador(transaccionId, msg.sender);
        _;
    }

    /// @dev Caller must still hold EVALUADOR_ROLE and be the oracle bound to the transaction.
    modifier soloEvaluadorDeLaTransaccion(uint256 transaccionId) {
        if (!hasRole(EVALUADOR_ROLE, msg.sender) || _transacciones[transaccionId].evaluador != msg.sender) {
            revert NoEsEvaluadorDeLaTransaccion(transaccionId, msg.sender);
        }
        _;
    }

    // =============================================================== Auditor

    function autorizarEvaluador(address evaluador) external onlyRole(AUDITOR_ROLE) {
        if (evaluador == address(0)) revert DireccionInvalida();
        if (hasRole(EVALUADOR_ROLE, evaluador)) revert YaAutorizado(evaluador);
        _grantRole(EVALUADOR_ROLE, evaluador);
        emit EvaluadorAutorizado(evaluador, msg.sender);
    }

    function revocarEvaluador(address evaluador) external onlyRole(AUDITOR_ROLE) {
        if (!hasRole(EVALUADOR_ROLE, evaluador)) revert NoAutorizado(evaluador);
        _revokeRole(EVALUADOR_ROLE, evaluador);
        emit EvaluadorRevocado(evaluador, msg.sender);
    }

    // ============================================================== Producer

    /// @notice Registers a batch owned by the caller (the producer).
    function registrarLote(string calldata codigo) external returns (uint256 loteId) {
        if (bytes(codigo).length == 0) revert CodigoInvalido();
        bytes32 clave = keccak256(bytes(codigo));
        if (_codigoUsado[clave]) revert CodigoDuplicado(codigo);
        _codigoUsado[clave] = true;

        loteId = ++totalLotes;
        _lotes[loteId] = Lote({
            codigo: codigo,
            productor: msg.sender,
            transaccionId: 0,
            registradoEn: uint64(block.timestamp)
        });
        emit LoteRegistrado(loteId, codigo, msg.sender);
    }

    /**
     * @notice The producer withdraws the payment of a confirmed transaction (pull payment).
     *         Requires an approved assessment, the full deposit and either the buyer's confirmation
     *         or the end of PLAZO_CONFIRMACION without it (tacit acceptance).
     */
    function liberarPago(uint256 transaccionId) external nonReentrant transaccionExiste(transaccionId) {
        Transaccion storage t = _transacciones[transaccionId];
        if (msg.sender != t.productor) revert NoEsProductor(transaccionId, msg.sender);
        if (t.estado == EstadoTransaccion.Rechazada) revert TransaccionRechazada(transaccionId);
        bool tacita = false;
        if (t.estado == EstadoTransaccion.Aprobada) {
            uint64 venceEn = _evaluaciones[transaccionId].dictamenEn + PLAZO_CONFIRMACION;
            if (block.timestamp <= venceEn) revert PlazoConfirmacionVigente(transaccionId, venceEn);
            tacita = true;
        } else if (t.estado != EstadoTransaccion.Confirmada) {
            revert EstadoInvalido(transaccionId, t.estado);
        }
        if (t.depositado < t.precio) revert FondosInsuficientes(transaccionId, t.precio, t.depositado);

        uint256 monto = t.precio;
        // Effects before interaction (checks-effects-interactions)
        t.depositado = 0;
        t.estado = EstadoTransaccion.Pagada;
        totalEnCustodia -= monto;
        if (tacita) emit ConfirmacionTacita(transaccionId, _evaluaciones[transaccionId].dictamenEn + PLAZO_CONFIRMACION);
        _registrarMovimiento(transaccionId, TipoMovimiento.Pago, address(this), t.productor, monto);
        emit PagoLiberado(transaccionId, t.productor, monto);

        _enviar(t.productor, monto);
    }

    // ================================================================= Buyer

    /**
     * @notice Creates a purchase/sale transaction for a registered batch. The caller is the buyer.
     *         A batch can only ever be part of one transaction, so it cannot be paid twice.
     * @param precio Agreed price in wei (> 0).
     */
    function crearTransaccion(uint256 loteId, uint256 precio) external returns (uint256 transaccionId) {
        Lote storage lote = _lotes[loteId];
        if (lote.productor == address(0)) revert LoteInexistente(loteId);
        if (lote.transaccionId != 0) revert LoteYaComprometido(loteId, lote.transaccionId);
        if (msg.sender == lote.productor) revert CompradorEsProductor();
        if (precio == 0) revert PrecioInvalido();

        transaccionId = ++totalTransacciones;
        lote.transaccionId = transaccionId;
        _transacciones[transaccionId] = Transaccion({
            loteId: loteId,
            comprador: msg.sender,
            productor: lote.productor,
            evaluador: address(0),
            precio: precio,
            depositado: 0,
            estado: EstadoTransaccion.Creada,
            creadaEn: uint64(block.timestamp)
        });
        emit TransaccionCreada(transaccionId, loteId, msg.sender, lote.productor, precio);
    }

    /// @notice The buyer deposits exactly the agreed price into escrow (once).
    function depositarFondos(uint256 transaccionId)
        external
        payable
        nonReentrant
        transaccionExiste(transaccionId)
        soloComprador(transaccionId)
    {
        Transaccion storage t = _transacciones[transaccionId];
        if (t.estado == EstadoTransaccion.Rechazada) revert TransaccionRechazada(transaccionId);
        if (
            t.estado == EstadoTransaccion.Pagada || t.estado == EstadoTransaccion.Reembolsada
        ) revert EstadoInvalido(transaccionId, t.estado);
        if (t.depositado != 0) revert DepositoDuplicado(transaccionId);
        if (msg.value != t.precio) revert MontoIncorrecto(t.precio, msg.value);

        t.depositado = msg.value;
        totalEnCustodia += msg.value;
        _registrarMovimiento(transaccionId, TipoMovimiento.Deposito, msg.sender, address(this), msg.value);
        emit FondosDepositados(transaccionId, msg.sender, msg.value);
    }

    /// @notice After the oracle approves the batch, the buyer approves (confirms) the transaction.
    function aprobarTransaccion(uint256 transaccionId)
        external
        transaccionExiste(transaccionId)
        soloComprador(transaccionId)
    {
        Transaccion storage t = _transacciones[transaccionId];
        if (t.estado == EstadoTransaccion.Rechazada) revert TransaccionRechazada(transaccionId);
        if (t.estado != EstadoTransaccion.Aprobada) revert EstadoInvalido(transaccionId, t.estado);
        t.estado = EstadoTransaccion.Confirmada;
        emit TransaccionAprobada(transaccionId, msg.sender);
    }

    /// @notice Returns the deposit to the buyer when the oracle rejected the batch.
    function reembolsarComprador(uint256 transaccionId)
        external
        nonReentrant
        transaccionExiste(transaccionId)
        soloComprador(transaccionId)
    {
        Transaccion storage t = _transacciones[transaccionId];
        if (t.estado != EstadoTransaccion.Rechazada) revert EstadoInvalido(transaccionId, t.estado);
        if (t.depositado == 0) revert SinFondosParaReembolsar(transaccionId);

        uint256 monto = t.depositado;
        t.depositado = 0;
        t.estado = EstadoTransaccion.Reembolsada;
        totalEnCustodia -= monto;
        _registrarMovimiento(transaccionId, TipoMovimiento.Reembolso, address(this), t.comprador, monto);
        emit CompradorReembolsado(transaccionId, t.comprador, monto);

        _enviar(t.comprador, monto);
    }

    // ===================================================== Evaluating oracle

    /**
     * @notice An authorized oracle submits the batch's temperature and acidity data. Only once
     *         per transaction; the submitting oracle is bound to the transaction. The buyer and the
     *         producer of the transaction can never evaluate it, even if they hold EVALUADOR_ROLE.
     * @param temperatura       °C x 100.
     * @param acidez            pH x 100 (0 - 1400).
     * @param referenciaInforme Reference to the detailed off-chain report.
     */
    function enviarResultados(uint256 transaccionId, int16 temperatura, uint16 acidez, bytes32 referenciaInforme)
        external
        onlyRole(EVALUADOR_ROLE)
        transaccionExiste(transaccionId)
    {
        Transaccion storage t = _transacciones[transaccionId];
        if (t.estado != EstadoTransaccion.Creada) revert EstadoInvalido(transaccionId, t.estado);
        if (msg.sender == t.comprador || msg.sender == t.productor) revert EvaluadorConConflicto(transaccionId, msg.sender);
        if (acidez > PH_MAXIMO_ESCALA) revert AcidezFueraDeEscala(acidez);

        t.evaluador = msg.sender;
        t.estado = EstadoTransaccion.ResultadosRecibidos;
        Evaluacion storage e = _evaluaciones[transaccionId];
        e.temperatura = temperatura;
        e.acidez = acidez;
        e.referenciaInforme = referenciaInforme;
        e.resultadosEn = uint64(block.timestamp);

        emit ResultadosEvaluacionEnviados(transaccionId, msg.sender, temperatura, acidez, referenciaInforme);
    }

    /**
     * @notice The oracle bound to the transaction issues its final assessment.
     * @param aprobado True to approve the batch, false to reject it.
     * @param motivo   Reference to the off-chain justification.
     */
    function emitirDictamen(uint256 transaccionId, bool aprobado, bytes32 motivo)
        external
        transaccionExiste(transaccionId)
        soloEvaluadorDeLaTransaccion(transaccionId)
    {
        Transaccion storage t = _transacciones[transaccionId];
        if (t.estado != EstadoTransaccion.ResultadosRecibidos) revert EstadoInvalido(transaccionId, t.estado);

        Evaluacion storage e = _evaluaciones[transaccionId];
        e.dictamenEmitido = true;
        e.aprobado = aprobado;
        e.motivoDictamen = motivo;
        e.dictamenEn = uint64(block.timestamp);
        t.estado = aprobado ? EstadoTransaccion.Aprobada : EstadoTransaccion.Rechazada;

        emit DictamenEmitido(transaccionId, msg.sender, aprobado, motivo);
    }

    // =============================================================== Queries

    function consultarEstado(uint256 transaccionId) external view returns (EstadoTransaccion) {
        return _transacciones[transaccionId].estado;
    }

    function obtenerTransaccion(uint256 transaccionId)
        external
        view
        transaccionExiste(transaccionId)
        returns (Transaccion memory)
    {
        return _transacciones[transaccionId];
    }

    function obtenerEvaluacion(uint256 transaccionId)
        external
        view
        transaccionExiste(transaccionId)
        returns (Evaluacion memory)
    {
        return _evaluaciones[transaccionId];
    }

    function obtenerLote(uint256 loteId) external view returns (Lote memory) {
        if (_lotes[loteId].productor == address(0)) revert LoteInexistente(loteId);
        return _lotes[loteId];
    }

    /// @notice Payment history (deposit / payment / refund) of one transaction.
    function obtenerHistorialPagos(uint256 transaccionId)
        external
        view
        transaccionExiste(transaccionId)
        returns (Movimiento[] memory historial)
    {
        uint256[] storage indices = _movimientosPorTx[transaccionId];
        historial = new Movimiento[](indices.length);
        for (uint256 i = 0; i < indices.length; i++) {
            historial[i] = _movimientos[indices[i]];
        }
    }

    function totalMovimientos() external view returns (uint256) {
        return _movimientos.length;
    }

    /// @notice Paginated global payment history for auditing (returns fewer items at the end).
    function obtenerMovimientos(uint256 desde, uint256 cantidad) external view returns (Movimiento[] memory pagina) {
        uint256 total = _movimientos.length;
        if (desde >= total) return new Movimiento[](0);
        uint256 hasta = desde + cantidad > total ? total : desde + cantidad;
        pagina = new Movimiento[](hasta - desde);
        for (uint256 i = desde; i < hasta; i++) {
            pagina[i - desde] = _movimientos[i];
        }
    }

    // ============================================================= Internals

    function _registrarMovimiento(
        uint256 transaccionId,
        TipoMovimiento tipo,
        address desde,
        address hacia,
        uint256 monto
    ) private {
        _movimientosPorTx[transaccionId].push(_movimientos.length);
        _movimientos.push(
            Movimiento({
                transaccionId: transaccionId,
                tipo: tipo,
                desde: desde,
                hacia: hacia,
                monto: monto,
                fecha: uint64(block.timestamp)
            })
        );
    }

    function _enviar(address destino, uint256 monto) private {
        (bool ok, ) = payable(destino).call{value: monto}("");
        if (!ok) revert TransferenciaFallida(destino, monto);
    }

    // No receive()/fallback(): plain ETH transfers to the contract revert, so funds can only
    // enter through depositarFondos and are always attributed to a transaction.
}
