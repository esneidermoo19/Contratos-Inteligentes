// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title Miel (Honey)
 * @notice Verifies the quality parameters of honey batches and issues a certificate when all
 *         three exercise thresholds are met.
 *
 * Actors
 *  - Cooperative (COOPERATIVA_ROLE): registers batches and authorizes / revokes laboratories.
 *  - Laboratory  (LABORATORIO_ROLE): submits test results, issues the assessment and the
 *                                    certificate (only the laboratory that submitted the results).
 *  - Buyer       (no role):          reads status, results, certificate and history.
 *  - Administrator (DEFAULT_ADMIN_ROLE, the deployer): grants / revokes COOPERATIVA_ROLE.
 *
 * Thresholds (all inclusive)                        Scale (scaled integers, x100)
 *  - Moisture          <= 20 %          -> HUMEDAD_MAXIMA      = 2000   (% x 100,     uint16)
 *  - HMF               <= 40 mg/kg      -> HMF_MAXIMO          = 4000   (mg/kg x 100, uint32)
 *  - Carbon isotope δ13C <= -24.5 ‰     -> DELTA_C13_MAXIMO    = -2450  (‰ x 100,     int32)
 *  Examples: 18.75 % -> 1875 | 32.4 mg/kg -> 3240 | -25.10 ‰ -> -2510
 *
 * Lifecycle
 *  Registrado --enviarResultados--> ResultadosEnviados --emitirDictamen--> Aprobado --certificarLote--> Certificado
 *                                                                     \-> Rechazado (final)
 *  Results and assessments are immutable once written: a batch cannot be re-tested.
 *
 * Limitations
 *  The exercise thresholds alone do not certify overall quality or food safety. The full
 *  laboratory report stays off-chain; only a bytes32 reference (e.g. its hash) is stored.
 */
contract Miel is AccessControl {
    // ------------------------------------------------------------------ Roles
    bytes32 public constant COOPERATIVA_ROLE = keccak256("COOPERATIVA_ROLE");
    bytes32 public constant LABORATORIO_ROLE = keccak256("LABORATORIO_ROLE");

    // -------------------------------------------------------------- Constants
    /// @notice Maximum moisture, % x 100 (20.00 %).
    uint16 public constant HUMEDAD_MAXIMA = 2000;
    /// @notice Maximum HMF, mg/kg x 100 (40.00 mg/kg).
    uint32 public constant HMF_MAXIMO = 4000;
    /// @notice Maximum carbon isotope delta, ‰ x 100 (-24.50 ‰).
    int32 public constant DELTA_C13_MAXIMO = -2450;
    /// @notice Physical upper bound for moisture input validation (100.00 %).
    uint16 public constant HUMEDAD_FISICA_MAXIMA = 10000;

    // ------------------------------------------------------------------ Types
    enum EstadoLote {
        NoRegistrado,       // 0 - id does not exist
        Registrado,         // 1 - waiting for laboratory results
        ResultadosEnviados, // 2 - results submitted, assessment pending
        Aprobado,           // 3 - all parameters within limits, certificate pending
        Rechazado,          // 4 - at least one parameter out of limits (final)
        Certificado         // 5 - certificate issued (final)
    }

    struct Lote {
        string codigo;
        address cooperativa;
        address laboratorio;   // laboratory that submitted the results (zero until then)
        EstadoLote estado;
        uint64 registradoEn;
    }

    struct Resultados {
        uint16 humedad;        // % x 100
        uint32 hmf;            // mg/kg x 100
        int32 deltaC13;        // ‰ x 100
        bytes32 referenciaInforme; // reference to the full off-chain report
        uint64 enviadoEn;
    }

    struct Dictamen {
        bool cumpleHumedad;
        bool cumpleHmf;
        bool cumpleDeltaC13;
        bool aprobado;
        uint64 emitidoEn;
    }

    struct Certificado {
        uint256 numero;        // sequential certificate number (starts at 1)
        uint256 loteId;
        address laboratorio;
        bytes32 huella;        // keccak256 fingerprint of the certified data
        uint64 emitidoEn;
    }

    struct EntradaHistorial {
        EstadoLote estado;     // state reached
        address actor;         // account that caused the transition
        uint64 fecha;
    }

    // ------------------------------------------------------------------ State
    uint256 public totalLotes;
    uint256 public totalCertificados;
    mapping(uint256 => Lote) private _lotes;
    mapping(uint256 => Resultados) private _resultados;
    mapping(uint256 => Dictamen) private _dictamenes;
    mapping(uint256 => Certificado) private _certificados;
    mapping(uint256 => EntradaHistorial[]) private _historial;
    mapping(bytes32 => bool) private _codigoUsado;

    // ----------------------------------------------------------------- Events
    event LaboratorioAutorizado(address indexed laboratorio, address indexed porCooperativa);
    event LaboratorioRevocado(address indexed laboratorio, address indexed porCooperativa);
    event LoteRegistrado(uint256 indexed loteId, string codigo, address indexed cooperativa);
    event ResultadosEnviados(
        uint256 indexed loteId,
        address indexed laboratorio,
        uint16 humedad,
        uint32 hmf,
        int32 deltaC13,
        bytes32 referenciaInforme
    );
    event DictamenEmitido(
        uint256 indexed loteId,
        bool aprobado,
        bool cumpleHumedad,
        bool cumpleHmf,
        bool cumpleDeltaC13
    );
    event LoteCertificado(uint256 indexed loteId, uint256 indexed numeroCertificado, bytes32 huella);

    // ----------------------------------------------------------------- Errors
    error DireccionInvalida();
    error CodigoInvalido();
    error CodigoDuplicado(string codigo);
    error LoteInexistente(uint256 loteId);
    error EstadoInvalido(uint256 loteId, EstadoLote actual);
    error LoteRechazado(uint256 loteId);
    error NoEsLaboratorioDelLote(uint256 loteId, address cuenta);
    error HumedadFueraDeRangoFisico(uint16 humedad);
    error SinCertificado(uint256 loteId);
    error YaAutorizado(address laboratorio);
    error NoAutorizado(address laboratorio);

    // ------------------------------------------------------------ Constructor
    /// @notice The deployer becomes administrator and the first cooperative.
    ///         The cooperative role administers the laboratory role.
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(COOPERATIVA_ROLE, msg.sender);
        _setRoleAdmin(LABORATORIO_ROLE, COOPERATIVA_ROLE);
    }

    // -------------------------------------------------------------- Modifiers
    modifier loteExiste(uint256 loteId) {
        if (_lotes[loteId].estado == EstadoLote.NoRegistrado) revert LoteInexistente(loteId);
        _;
    }

    /// @dev Caller must still hold LABORATORIO_ROLE and be the lab that submitted the results.
    modifier soloLaboratorioDelLote(uint256 loteId) {
        if (!hasRole(LABORATORIO_ROLE, msg.sender) || _lotes[loteId].laboratorio != msg.sender) {
            revert NoEsLaboratorioDelLote(loteId, msg.sender);
        }
        _;
    }

    // ============================================================ Cooperative

    /// @notice Authorizes a laboratory to submit test results.
    function autorizarLaboratorio(address laboratorio) external onlyRole(COOPERATIVA_ROLE) {
        if (laboratorio == address(0)) revert DireccionInvalida();
        if (hasRole(LABORATORIO_ROLE, laboratorio)) revert YaAutorizado(laboratorio);
        _grantRole(LABORATORIO_ROLE, laboratorio);
        emit LaboratorioAutorizado(laboratorio, msg.sender);
    }

    /// @notice Revokes a laboratory. Already issued results, assessments and certificates are kept.
    function revocarLaboratorio(address laboratorio) external onlyRole(COOPERATIVA_ROLE) {
        if (!hasRole(LABORATORIO_ROLE, laboratorio)) revert NoAutorizado(laboratorio);
        _revokeRole(LABORATORIO_ROLE, laboratorio);
        emit LaboratorioRevocado(laboratorio, msg.sender);
    }

    /**
     * @notice Registers a new honey batch.
     * @param codigo Unique, non-empty batch code (e.g. "MIEL-2026-001").
     * @return loteId Sequential id of the batch (starts at 1).
     */
    function registrarLote(string calldata codigo) external onlyRole(COOPERATIVA_ROLE) returns (uint256 loteId) {
        if (bytes(codigo).length == 0) revert CodigoInvalido();
        bytes32 clave = keccak256(bytes(codigo));
        if (_codigoUsado[clave]) revert CodigoDuplicado(codigo);
        _codigoUsado[clave] = true;

        loteId = ++totalLotes;
        Lote storage lote = _lotes[loteId];
        lote.codigo = codigo;
        lote.cooperativa = msg.sender;
        lote.estado = EstadoLote.Registrado;
        lote.registradoEn = uint64(block.timestamp);

        _registrarHistorial(loteId, EstadoLote.Registrado);
        emit LoteRegistrado(loteId, codigo, msg.sender);
    }

    // ============================================================= Laboratory

    /**
     * @notice Submits the test results of a registered batch. Can only be done once per batch;
     *         the submitting laboratory becomes the only one allowed to assess and certify it.
     * @param humedad           Moisture, % x 100 (0 - 10000).
     * @param hmf               HMF, mg/kg x 100.
     * @param deltaC13          Carbon isotope delta, ‰ x 100 (signed).
     * @param referenciaInforme Reference to the full off-chain report (e.g. its hash).
     */
    function enviarResultados(
        uint256 loteId,
        uint16 humedad,
        uint32 hmf,
        int32 deltaC13,
        bytes32 referenciaInforme
    ) external onlyRole(LABORATORIO_ROLE) loteExiste(loteId) {
        Lote storage lote = _lotes[loteId];
        if (lote.estado != EstadoLote.Registrado) revert EstadoInvalido(loteId, lote.estado);
        if (humedad > HUMEDAD_FISICA_MAXIMA) revert HumedadFueraDeRangoFisico(humedad);

        _resultados[loteId] = Resultados({
            humedad: humedad,
            hmf: hmf,
            deltaC13: deltaC13,
            referenciaInforme: referenciaInforme,
            enviadoEn: uint64(block.timestamp)
        });
        lote.laboratorio = msg.sender;
        lote.estado = EstadoLote.ResultadosEnviados;

        _registrarHistorial(loteId, EstadoLote.ResultadosEnviados);
        emit ResultadosEnviados(loteId, msg.sender, humedad, hmf, deltaC13, referenciaInforme);
    }

    /**
     * @notice Issues the final assessment from the stored results: Aprobado when the three
     *         parameters are within limits, Rechazado otherwise. The outcome is computed by the
     *         contract, never supplied by the caller, and cannot be changed afterwards.
     */
    function emitirDictamen(uint256 loteId) external loteExiste(loteId) soloLaboratorioDelLote(loteId) {
        Lote storage lote = _lotes[loteId];
        if (lote.estado != EstadoLote.ResultadosEnviados) revert EstadoInvalido(loteId, lote.estado);

        Resultados storage r = _resultados[loteId];
        (bool okHumedad, bool okHmf, bool okDelta, bool aprobado) = evaluarParametros(r.humedad, r.hmf, r.deltaC13);

        _dictamenes[loteId] = Dictamen({
            cumpleHumedad: okHumedad,
            cumpleHmf: okHmf,
            cumpleDeltaC13: okDelta,
            aprobado: aprobado,
            emitidoEn: uint64(block.timestamp)
        });
        lote.estado = aprobado ? EstadoLote.Aprobado : EstadoLote.Rechazado;

        _registrarHistorial(loteId, lote.estado);
        emit DictamenEmitido(loteId, aprobado, okHumedad, okHmf, okDelta);
    }

    /// @notice Issues the certificate of an approved batch. Rejected batches can never be certified.
    function certificarLote(uint256 loteId)
        external
        loteExiste(loteId)
        soloLaboratorioDelLote(loteId)
        returns (uint256 numero)
    {
        Lote storage lote = _lotes[loteId];
        if (lote.estado == EstadoLote.Rechazado) revert LoteRechazado(loteId);
        if (lote.estado != EstadoLote.Aprobado) revert EstadoInvalido(loteId, lote.estado);

        Resultados storage r = _resultados[loteId];
        bytes32 huella = keccak256(
            abi.encode(address(this), loteId, lote.codigo, msg.sender, r.humedad, r.hmf, r.deltaC13, r.referenciaInforme)
        );
        numero = ++totalCertificados;
        _certificados[loteId] = Certificado({
            numero: numero,
            loteId: loteId,
            laboratorio: msg.sender,
            huella: huella,
            emitidoEn: uint64(block.timestamp)
        });
        lote.estado = EstadoLote.Certificado;

        _registrarHistorial(loteId, EstadoLote.Certificado);
        emit LoteCertificado(loteId, numero, huella);
    }

    // ================================================================ Queries

    /**
     * @notice Pure evaluation of the three exercise thresholds (inputs scaled x100).
     * @return cumpleHumedad   moisture <= 20.00 %
     * @return cumpleHmf       HMF <= 40.00 mg/kg
     * @return cumpleDeltaC13  δ13C <= -24.50 ‰
     * @return aprobado        all three conditions hold
     */
    function evaluarParametros(uint16 humedad, uint32 hmf, int32 deltaC13)
        public
        pure
        returns (bool cumpleHumedad, bool cumpleHmf, bool cumpleDeltaC13, bool aprobado)
    {
        cumpleHumedad = humedad <= HUMEDAD_MAXIMA;
        cumpleHmf = hmf <= HMF_MAXIMO;
        cumpleDeltaC13 = deltaC13 <= DELTA_C13_MAXIMO;
        aprobado = cumpleHumedad && cumpleHmf && cumpleDeltaC13;
    }

    /// @notice Current state of a batch (NoRegistrado if the id does not exist).
    function consultarEstado(uint256 loteId) external view returns (EstadoLote) {
        return _lotes[loteId].estado;
    }

    /// @notice True only when a certificate has been issued for the batch.
    function estaCertificado(uint256 loteId) external view returns (bool) {
        return _lotes[loteId].estado == EstadoLote.Certificado;
    }

    function obtenerLote(uint256 loteId) external view loteExiste(loteId) returns (Lote memory) {
        return _lotes[loteId];
    }

    /// @notice Submitted results (all zero if not submitted yet).
    function obtenerResultados(uint256 loteId) external view loteExiste(loteId) returns (Resultados memory) {
        return _resultados[loteId];
    }

    /// @notice Issued assessment (emitidoEn == 0 if not issued yet).
    function obtenerDictamen(uint256 loteId) external view loteExiste(loteId) returns (Dictamen memory) {
        return _dictamenes[loteId];
    }

    /// @notice Certificate of a certified batch; reverts when the batch has no certificate.
    function obtenerCertificado(uint256 loteId) external view loteExiste(loteId) returns (Certificado memory) {
        if (_lotes[loteId].estado != EstadoLote.Certificado) revert SinCertificado(loteId);
        return _certificados[loteId];
    }

    /// @notice Every state transition of a batch, in chronological order.
    function obtenerHistorial(uint256 loteId) external view loteExiste(loteId) returns (EntradaHistorial[] memory) {
        return _historial[loteId];
    }

    // ============================================================== Internals

    function _registrarHistorial(uint256 loteId, EstadoLote estado) private {
        _historial[loteId].push(EntradaHistorial({estado: estado, actor: msg.sender, fecha: uint64(block.timestamp)}));
    }
}
