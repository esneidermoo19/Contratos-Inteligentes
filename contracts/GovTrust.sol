// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title GovTrust
 * @notice Escrow of public-contract guarantees with milestone-based payments. A milestone is paid
 *         to the contractor only after the contract's supervisor approves it, never twice, and
 *         never beyond the guarantee balance available for that contract.
 *
 * Actors
 *  - Purchasing entity (ENTIDAD_ROLE): creates contracts, deposits the guarantee and registers milestones.
 *  - Contractor (per contract):        reports milestone progress and withdraws approved payments.
 *  - Supervisor (per contract):        approves or rejects reported milestones.
 *  - Administrator (DEFAULT_ADMIN_ROLE, the deployer): grants / revokes ENTIDAD_ROLE.
 *
 * Milestone lifecycle
 *  Pendiente --reportarAvance--> Reportado --aprobarHito--> Aprobado --liberarPago--> Pagado (final)
 *                                    |  ^
 *                       rechazarHito v  | reportarAvance (new evidence)
 *                                  Rechazado
 *
 * Funds
 *  Every contract has its own guarantee balance (`saldo`). Deposits add to it; payments subtract
 *  from it; a payment larger than the balance reverts. Funds of one contract never pay another.
 *  Amounts are in wei.
 *
 * Limitations
 *  It does not replace contractual evaluation, reports, milestone evidence or the applicable legal
 *  regulations; documents stay off-chain (bytes32 references only). The exercise defines no
 *  procedure to return unused guarantee funds, so no withdrawal for the entity is implemented:
 *  any balance not used for milestone payments remains locked in this contract.
 */
contract GovTrust is AccessControl, ReentrancyGuard {
    // ------------------------------------------------------------------ Roles
    bytes32 public constant ENTIDAD_ROLE = keccak256("ENTIDAD_ROLE");

    // ------------------------------------------------------------------ Types
    enum EstadoHito {
        NoExiste,   // 0
        Pendiente,  // 1 - registered, waiting for progress report
        Reportado,  // 2 - progress reported, waiting for supervisor review
        Aprobado,   // 3 - approved by the supervisor, payment can be released
        Rechazado,  // 4 - rejected by the supervisor, can be reported again
        Pagado      // 5 - paid to the contractor (final)
    }

    struct Contrato {
        address entidad;
        address contratista;
        address supervisor;
        bytes32 referenciaDocumento; // reference to the legal contract (off-chain)
        uint256 saldo;               // guarantee balance available, wei
        uint256 totalDepositado;     // cumulative deposits, wei
        uint256 totalPagado;         // cumulative payments, wei
        uint256 totalHitos;
        uint64 creadoEn;
    }

    struct Hito {
        string descripcion;
        uint256 monto;               // wei
        EstadoHito estado;
        bytes32 evidencia;           // reference to the latest progress evidence (off-chain)
        uint32 reportes;             // number of progress reports submitted
        uint64 reportadoEn;
        uint64 resueltoEn;
        uint64 pagadoEn;
    }

    struct Revision {
        uint256 hitoId;
        bool aprobado;
        address supervisor;
        bytes32 evidenciaRevisada;   // evidence that was reviewed
        bytes32 observacion;         // reference to the supervisor's report / reasons
        uint64 fecha;
    }

    // ------------------------------------------------------------------ State
    uint256 public totalContratos;
    /// @notice Sum of all contract balances (must always equal the ETH balance of this contract).
    uint256 public totalEnCustodia;

    mapping(uint256 => Contrato) private _contratos;
    mapping(uint256 => mapping(uint256 => Hito)) private _hitos; // contratoId => hitoId (1-based) => Hito
    mapping(uint256 => Revision[]) private _revisiones;          // approval / rejection history

    // ----------------------------------------------------------------- Events
    event ContratoCreado(uint256 indexed contratoId, address indexed entidad, address indexed contratista, address supervisor, bytes32 referenciaDocumento);
    event GarantiaRegistrada(uint256 indexed contratoId, address indexed entidad, uint256 monto, uint256 saldo);
    event HitoRegistrado(uint256 indexed contratoId, uint256 indexed hitoId, string descripcion, uint256 monto);
    event AvanceReportado(uint256 indexed contratoId, uint256 indexed hitoId, bytes32 evidencia, uint32 reporte);
    event HitoAprobado(uint256 indexed contratoId, uint256 indexed hitoId, address indexed supervisor, bytes32 observacion);
    event HitoRechazado(uint256 indexed contratoId, uint256 indexed hitoId, address indexed supervisor, bytes32 observacion);
    event PagoLiberado(uint256 indexed contratoId, uint256 indexed hitoId, address indexed contratista, uint256 monto, uint256 saldoRestante);

    // ----------------------------------------------------------------- Errors
    error DireccionInvalida();
    error RolesNoDistintos();
    error MontoInvalido();
    error DescripcionInvalida();
    error ContratoInexistente(uint256 contratoId);
    error HitoInexistente(uint256 contratoId, uint256 hitoId);
    error NoEsEntidadDelContrato(uint256 contratoId, address cuenta);
    error NoEsContratista(uint256 contratoId, address cuenta);
    error NoEsSupervisor(uint256 contratoId, address cuenta);
    error EstadoInvalido(uint256 contratoId, uint256 hitoId, EstadoHito actual);
    error HitoNoAprobado(uint256 contratoId, uint256 hitoId, EstadoHito actual);
    error HitoYaPagado(uint256 contratoId, uint256 hitoId);
    error SaldoInsuficiente(uint256 contratoId, uint256 requerido, uint256 disponible);
    error TransferenciaFallida(address destino, uint256 monto);

    // ------------------------------------------------------------ Constructor
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ENTIDAD_ROLE, msg.sender);
    }

    // -------------------------------------------------------------- Modifiers
    modifier contratoExiste(uint256 contratoId) {
        if (_contratos[contratoId].entidad == address(0)) revert ContratoInexistente(contratoId);
        _;
    }

    modifier hitoExiste(uint256 contratoId, uint256 hitoId) {
        if (_hitos[contratoId][hitoId].estado == EstadoHito.NoExiste) revert HitoInexistente(contratoId, hitoId);
        _;
    }

    /// @dev Caller must still hold ENTIDAD_ROLE and be the entity that created the contract.
    modifier soloEntidadDelContrato(uint256 contratoId) {
        if (!hasRole(ENTIDAD_ROLE, msg.sender) || _contratos[contratoId].entidad != msg.sender) {
            revert NoEsEntidadDelContrato(contratoId, msg.sender);
        }
        _;
    }

    modifier soloContratista(uint256 contratoId) {
        if (msg.sender != _contratos[contratoId].contratista) revert NoEsContratista(contratoId, msg.sender);
        _;
    }

    modifier soloSupervisor(uint256 contratoId) {
        if (msg.sender != _contratos[contratoId].supervisor) revert NoEsSupervisor(contratoId, msg.sender);
        _;
    }

    // ===================================================== Purchasing entity

    /**
     * @notice Creates a contract, registering its contractor and authorized supervisor.
     *         Entity, contractor and supervisor must be three distinct accounts.
     * @param referenciaDocumento Reference (e.g. hash) of the legal contract kept off-chain.
     */
    function crearContrato(address contratista, address supervisor, bytes32 referenciaDocumento)
        external
        onlyRole(ENTIDAD_ROLE)
        returns (uint256 contratoId)
    {
        if (contratista == address(0) || supervisor == address(0)) revert DireccionInvalida();
        if (contratista == supervisor || contratista == msg.sender || supervisor == msg.sender) {
            revert RolesNoDistintos();
        }

        contratoId = ++totalContratos;
        Contrato storage c = _contratos[contratoId];
        c.entidad = msg.sender;
        c.contratista = contratista;
        c.supervisor = supervisor;
        c.referenciaDocumento = referenciaDocumento;
        c.creadoEn = uint64(block.timestamp);

        emit ContratoCreado(contratoId, msg.sender, contratista, supervisor, referenciaDocumento);
    }

    /// @notice Deposits guarantee funds (msg.value) into the contract's balance. Can be topped up.
    function registrarGarantia(uint256 contratoId)
        external
        payable
        nonReentrant
        contratoExiste(contratoId)
        soloEntidadDelContrato(contratoId)
    {
        if (msg.value == 0) revert MontoInvalido();
        Contrato storage c = _contratos[contratoId];
        c.saldo += msg.value;
        c.totalDepositado += msg.value;
        totalEnCustodia += msg.value;
        emit GarantiaRegistrada(contratoId, msg.sender, msg.value, c.saldo);
    }

    /**
     * @notice Registers a milestone with the amount to pay when it is approved.
     * @return hitoId 1-based milestone id within the contract.
     */
    function registrarHito(uint256 contratoId, string calldata descripcion, uint256 monto)
        external
        contratoExiste(contratoId)
        soloEntidadDelContrato(contratoId)
        returns (uint256 hitoId)
    {
        if (bytes(descripcion).length == 0) revert DescripcionInvalida();
        if (monto == 0) revert MontoInvalido();

        Contrato storage c = _contratos[contratoId];
        hitoId = ++c.totalHitos;
        Hito storage h = _hitos[contratoId][hitoId];
        h.descripcion = descripcion;
        h.monto = monto;
        h.estado = EstadoHito.Pendiente;

        emit HitoRegistrado(contratoId, hitoId, descripcion, monto);
    }

    // ============================================================ Contractor

    /**
     * @notice Reports the progress of a pending (or previously rejected) milestone.
     * @param evidencia Reference to the off-chain evidence of the progress.
     */
    function reportarAvance(uint256 contratoId, uint256 hitoId, bytes32 evidencia)
        external
        contratoExiste(contratoId)
        hitoExiste(contratoId, hitoId)
        soloContratista(contratoId)
    {
        Hito storage h = _hitos[contratoId][hitoId];
        if (h.estado != EstadoHito.Pendiente && h.estado != EstadoHito.Rechazado) {
            revert EstadoInvalido(contratoId, hitoId, h.estado);
        }
        h.estado = EstadoHito.Reportado;
        h.evidencia = evidencia;
        h.reportes += 1;
        h.reportadoEn = uint64(block.timestamp);
        emit AvanceReportado(contratoId, hitoId, evidencia, h.reportes);
    }

    /**
     * @notice Withdraws the payment of an approved milestone (pull payment). Reverts if the milestone
     *         is not approved, was already paid, or the contract's balance is insufficient.
     */
    function liberarPago(uint256 contratoId, uint256 hitoId)
        external
        nonReentrant
        contratoExiste(contratoId)
        hitoExiste(contratoId, hitoId)
        soloContratista(contratoId)
    {
        Contrato storage c = _contratos[contratoId];
        Hito storage h = _hitos[contratoId][hitoId];
        if (h.estado == EstadoHito.Pagado) revert HitoYaPagado(contratoId, hitoId);
        if (h.estado != EstadoHito.Aprobado) revert HitoNoAprobado(contratoId, hitoId, h.estado);
        if (c.saldo < h.monto) revert SaldoInsuficiente(contratoId, h.monto, c.saldo);

        uint256 monto = h.monto;
        // Effects before interaction (checks-effects-interactions)
        h.estado = EstadoHito.Pagado;
        h.pagadoEn = uint64(block.timestamp);
        c.saldo -= monto;
        c.totalPagado += monto;
        totalEnCustodia -= monto;
        emit PagoLiberado(contratoId, hitoId, c.contratista, monto, c.saldo);

        (bool ok, ) = payable(c.contratista).call{value: monto}("");
        if (!ok) revert TransferenciaFallida(c.contratista, monto);
    }

    // ============================================================ Supervisor

    /// @notice Approves a reported milestone, enabling its payment.
    function aprobarHito(uint256 contratoId, uint256 hitoId, bytes32 observacion)
        external
        contratoExiste(contratoId)
        hitoExiste(contratoId, hitoId)
        soloSupervisor(contratoId)
    {
        _resolver(contratoId, hitoId, true, observacion);
        emit HitoAprobado(contratoId, hitoId, msg.sender, observacion);
    }

    /// @notice Rejects a reported milestone. The contractor may report it again with new evidence.
    function rechazarHito(uint256 contratoId, uint256 hitoId, bytes32 observacion)
        external
        contratoExiste(contratoId)
        hitoExiste(contratoId, hitoId)
        soloSupervisor(contratoId)
    {
        _resolver(contratoId, hitoId, false, observacion);
        emit HitoRechazado(contratoId, hitoId, msg.sender, observacion);
    }

    // =============================================================== Queries

    /// @notice Guarantee balance currently available for the contract.
    function consultarSaldo(uint256 contratoId) external view contratoExiste(contratoId) returns (uint256) {
        return _contratos[contratoId].saldo;
    }

    /// @notice Sum of the amounts of all milestones not yet paid (to compare with the balance).
    function montoPendiente(uint256 contratoId) external view contratoExiste(contratoId) returns (uint256 total) {
        uint256 n = _contratos[contratoId].totalHitos;
        for (uint256 i = 1; i <= n; i++) {
            Hito storage h = _hitos[contratoId][i];
            if (h.estado != EstadoHito.Pagado) total += h.monto;
        }
    }

    function obtenerContrato(uint256 contratoId) external view contratoExiste(contratoId) returns (Contrato memory) {
        return _contratos[contratoId];
    }

    function obtenerHito(uint256 contratoId, uint256 hitoId)
        external
        view
        contratoExiste(contratoId)
        hitoExiste(contratoId, hitoId)
        returns (Hito memory)
    {
        return _hitos[contratoId][hitoId];
    }

    /// @notice Every approval and rejection of the contract's milestones, in chronological order.
    function obtenerHistorialAprobaciones(uint256 contratoId)
        external
        view
        contratoExiste(contratoId)
        returns (Revision[] memory)
    {
        return _revisiones[contratoId];
    }

    // ============================================================= Internals

    function _resolver(uint256 contratoId, uint256 hitoId, bool aprobado, bytes32 observacion) private {
        Hito storage h = _hitos[contratoId][hitoId];
        if (h.estado != EstadoHito.Reportado) revert EstadoInvalido(contratoId, hitoId, h.estado);
        h.estado = aprobado ? EstadoHito.Aprobado : EstadoHito.Rechazado;
        h.resueltoEn = uint64(block.timestamp);
        _revisiones[contratoId].push(
            Revision({
                hitoId: hitoId,
                aprobado: aprobado,
                supervisor: msg.sender,
                evidenciaRevisada: h.evidencia,
                observacion: observacion,
                fecha: uint64(block.timestamp)
            })
        );
    }

    // No receive()/fallback(): ETH can only enter through registrarGarantia.
}
