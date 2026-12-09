// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/**
 * @title CadenaDeFrio (Cold Chain)
 * @notice Records the temperature of a batch while it is transported from a laboratory
 *         to a hospital, and quarantines the batch when a reading leaves the 2 °C - 8 °C range.
 *
 * Actors
 *  - Laboratory  (LABORATORIO_ROLE): registers batches, authorizes the transporter of each batch,
 *                                    and can activate quarantine manually.
 *  - Transporter (per batch):        starts the transport and records temperature readings.
 *  - Hospital    (per batch):        registers the reception of the batch.
 *  - Administrator (DEFAULT_ADMIN_ROLE, the deployer): grants / revokes LABORATORIO_ROLE.
 *
 * Units
 *  Temperatures are signed integers in HUNDREDTHS of a degree Celsius (°C x 100):
 *      2.00 °C -> 200     8.00 °C -> 800     -1.50 °C -> -150     4.37 °C -> 437
 *  The permitted range is inclusive: 200 <= t <= 800.
 *
 * Lifecycle
 *  Registrado --iniciarTransporte--> EnTransito --registrarRecepcion--> Recibido
 *       |                                 |
 *       +--------- activarCuarentena / out-of-range reading ---------> Cuarentena (final)
 *
 * Limitations
 *  The contract trusts the readings sent by the authorized transporter account. It does not
 *  replace health surveillance, and it cannot prove that a probe was correctly positioned or
 *  calibrated. Detailed sensor logs stay off-chain; only a bytes32 reference (e.g. a hash) is stored.
 */
contract CadenaDeFrio is AccessControl {
    // ------------------------------------------------------------------ Roles
    bytes32 public constant LABORATORIO_ROLE = keccak256("LABORATORIO_ROLE");

    // -------------------------------------------------------------- Constants
    /// @notice Minimum permitted temperature, in °C x 100 (2.00 °C).
    int16 public constant TEMPERATURA_MINIMA = 200;
    /// @notice Maximum permitted temperature, in °C x 100 (8.00 °C).
    int16 public constant TEMPERATURA_MAXIMA = 800;

    // ------------------------------------------------------------------ Types
    enum EstadoLote {
        NoRegistrado, // 0 - default value: the batch id does not exist
        Registrado,   // 1 - created by the laboratory, not yet moving
        EnTransito,   // 2 - transport started, readings accepted
        Cuarentena,   // 3 - blocked: cannot be dispatched or delivered (final)
        Recibido      // 4 - received by the destination hospital (final)
    }

    enum CausaCuarentena {
        Ninguna,                 // 0 - not quarantined
        TemperaturaFueraDeRango, // 1 - automatic, triggered by a reading
        Manual                   // 2 - activated by the laboratory
    }

    struct Lote {
        string codigo;            // human-readable batch code (unique)
        address laboratorio;      // laboratory that registered and manages the batch
        address hospital;         // destination hospital
        address transportista;    // authorized transporter (zero until authorized)
        EstadoLote estado;
        CausaCuarentena causaCuarentena;
        uint64 registradoEn;
        uint64 inicioTransporteEn;
        uint64 recibidoEn;
        uint64 cuarentenaEn;
    }

    struct Lectura {
        int16 temperatura;        // °C x 100
        uint64 fecha;             // block timestamp
        address registradaPor;    // transporter account that sent the reading
        bytes32 referenciaDatos;  // reference to the off-chain sensor record (e.g. hash)
    }

    // ------------------------------------------------------------------ State
    uint256 public totalLotes;
    mapping(uint256 => Lote) private _lotes;
    mapping(uint256 => Lectura[]) private _lecturas;
    mapping(bytes32 => bool) private _codigoUsado;

    // ----------------------------------------------------------------- Events
    event LoteRegistrado(uint256 indexed loteId, string codigo, address indexed laboratorio, address indexed hospital);
    event TransportistaAutorizado(uint256 indexed loteId, address indexed transportista);
    event TransporteIniciado(uint256 indexed loteId, address indexed transportista, uint64 fecha);
    event TemperaturaRegistrada(uint256 indexed loteId, int16 temperatura, address indexed registradaPor, bytes32 referenciaDatos);
    event CuarentenaActivada(uint256 indexed loteId, CausaCuarentena causa, int16 temperatura, bytes32 motivo, uint64 fecha);
    event RecepcionRegistrada(uint256 indexed loteId, address indexed hospital, uint64 fecha);

    // ----------------------------------------------------------------- Errors
    error DireccionInvalida();
    error CodigoInvalido();
    error CodigoDuplicado(string codigo);
    error LoteInexistente(uint256 loteId);
    error NoEsLaboratorioDelLote(uint256 loteId, address cuenta);
    error NoEsTransportistaDelLote(uint256 loteId, address cuenta);
    error NoEsHospitalDelLote(uint256 loteId, address cuenta);
    error TransportistaNoAutorizado(uint256 loteId);
    error LoteEnCuarentena(uint256 loteId);
    error EstadoInvalido(uint256 loteId, EstadoLote actual);

    // ------------------------------------------------------------ Constructor
    /// @notice The deployer becomes administrator and the first laboratory.
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(LABORATORIO_ROLE, msg.sender);
    }

    // -------------------------------------------------------------- Modifiers
    modifier loteExiste(uint256 loteId) {
        if (_lotes[loteId].estado == EstadoLote.NoRegistrado) revert LoteInexistente(loteId);
        _;
    }

    /// @dev Caller must hold LABORATORIO_ROLE AND be the laboratory that registered the batch.
    modifier soloLaboratorioDelLote(uint256 loteId) {
        if (!hasRole(LABORATORIO_ROLE, msg.sender) || _lotes[loteId].laboratorio != msg.sender) {
            revert NoEsLaboratorioDelLote(loteId, msg.sender);
        }
        _;
    }

    // ============================================================ Laboratory

    /**
     * @notice Registers a new batch with its destination hospital.
     * @param codigo   Unique, non-empty batch code (e.g. "VAC-2026-001").
     * @param hospital Destination hospital; must differ from the laboratory.
     * @return loteId  Sequential id of the new batch (starts at 1).
     */
    function registrarLote(string calldata codigo, address hospital)
        external
        onlyRole(LABORATORIO_ROLE)
        returns (uint256 loteId)
    {
        if (bytes(codigo).length == 0) revert CodigoInvalido();
        if (hospital == address(0) || hospital == msg.sender) revert DireccionInvalida();

        bytes32 claveCodigo = keccak256(bytes(codigo));
        if (_codigoUsado[claveCodigo]) revert CodigoDuplicado(codigo);
        _codigoUsado[claveCodigo] = true;

        loteId = ++totalLotes;
        Lote storage lote = _lotes[loteId];
        lote.codigo = codigo;
        lote.laboratorio = msg.sender;
        lote.hospital = hospital;
        lote.estado = EstadoLote.Registrado;
        lote.registradoEn = uint64(block.timestamp);

        emit LoteRegistrado(loteId, codigo, msg.sender, hospital);
    }

    /**
     * @notice Authorizes (or replaces) the transporter of a batch. Only possible before
     *         the transport starts. The transporter must be different from the laboratory
     *         and from the destination hospital (separation of duties).
     */
    function autorizarTransportista(uint256 loteId, address transportista)
        external
        loteExiste(loteId)
        soloLaboratorioDelLote(loteId)
    {
        Lote storage lote = _lotes[loteId];
        if (lote.estado != EstadoLote.Registrado) revert EstadoInvalido(loteId, lote.estado);
        if (transportista == address(0) || transportista == lote.laboratorio || transportista == lote.hospital) {
            revert DireccionInvalida();
        }
        lote.transportista = transportista;
        emit TransportistaAutorizado(loteId, transportista);
    }

    /**
     * @notice Manually places a batch in quarantine (e.g. after an off-chain incident report).
     *         Allowed while the batch is Registrado or EnTransito. Quarantine is final.
     * @param motivo Reference to the off-chain reason/report (e.g. hash). Informational only.
     */
    function activarCuarentena(uint256 loteId, bytes32 motivo)
        external
        loteExiste(loteId)
        soloLaboratorioDelLote(loteId)
    {
        Lote storage lote = _lotes[loteId];
        if (lote.estado == EstadoLote.Cuarentena) revert LoteEnCuarentena(loteId);
        if (lote.estado != EstadoLote.Registrado && lote.estado != EstadoLote.EnTransito) {
            revert EstadoInvalido(loteId, lote.estado);
        }
        _ponerEnCuarentena(loteId, lote, CausaCuarentena.Manual, 0, motivo);
    }

    // =========================================================== Transporter

    /// @notice The authorized transporter starts the transport of a registered batch.
    function iniciarTransporte(uint256 loteId) external loteExiste(loteId) {
        Lote storage lote = _lotes[loteId];
        if (lote.transportista == address(0)) revert TransportistaNoAutorizado(loteId);
        if (msg.sender != lote.transportista) revert NoEsTransportistaDelLote(loteId, msg.sender);
        if (lote.estado == EstadoLote.Cuarentena) revert LoteEnCuarentena(loteId);
        if (lote.estado != EstadoLote.Registrado) revert EstadoInvalido(loteId, lote.estado);

        lote.estado = EstadoLote.EnTransito;
        lote.inicioTransporteEn = uint64(block.timestamp);
        emit TransporteIniciado(loteId, msg.sender, uint64(block.timestamp));
    }

    /**
     * @notice Records a temperature reading for a batch in transit. If the reading is outside
     *         [TEMPERATURA_MINIMA, TEMPERATURA_MAXIMA] the reading is stored AND the batch is
     *         automatically placed in quarantine.
     * @param temperatura     Temperature in °C x 100 (e.g. 437 = 4.37 °C).
     * @param referenciaDatos Reference to the detailed off-chain sensor record (may be zero).
     */
    function registrarTemperatura(uint256 loteId, int16 temperatura, bytes32 referenciaDatos)
        external
        loteExiste(loteId)
    {
        Lote storage lote = _lotes[loteId];
        if (msg.sender != lote.transportista) revert NoEsTransportistaDelLote(loteId, msg.sender);
        if (lote.estado == EstadoLote.Cuarentena) revert LoteEnCuarentena(loteId);
        if (lote.estado != EstadoLote.EnTransito) revert EstadoInvalido(loteId, lote.estado);

        _lecturas[loteId].push(
            Lectura({
                temperatura: temperatura,
                fecha: uint64(block.timestamp),
                registradaPor: msg.sender,
                referenciaDatos: referenciaDatos
            })
        );
        emit TemperaturaRegistrada(loteId, temperatura, msg.sender, referenciaDatos);

        if (!temperaturaPermitida(temperatura)) {
            _ponerEnCuarentena(loteId, lote, CausaCuarentena.TemperaturaFueraDeRango, temperatura, referenciaDatos);
        }
    }

    // ============================================================== Hospital

    /// @notice The destination hospital registers the reception of a batch in transit.
    ///         A quarantined batch can never be received as valid.
    function registrarRecepcion(uint256 loteId) external loteExiste(loteId) {
        Lote storage lote = _lotes[loteId];
        if (msg.sender != lote.hospital) revert NoEsHospitalDelLote(loteId, msg.sender);
        if (lote.estado == EstadoLote.Cuarentena) revert LoteEnCuarentena(loteId);
        if (lote.estado != EstadoLote.EnTransito) revert EstadoInvalido(loteId, lote.estado);

        lote.estado = EstadoLote.Recibido;
        lote.recibidoEn = uint64(block.timestamp);
        emit RecepcionRegistrada(loteId, msg.sender, uint64(block.timestamp));
    }

    // =============================================================== Queries

    /// @notice Returns true when the temperature (°C x 100) is inside the permitted range (inclusive).
    function temperaturaPermitida(int16 temperatura) public pure returns (bool) {
        return temperatura >= TEMPERATURA_MINIMA && temperatura <= TEMPERATURA_MAXIMA;
    }

    /// @notice Current state of a batch (NoRegistrado if the id does not exist).
    function consultarEstado(uint256 loteId) external view returns (EstadoLote) {
        return _lotes[loteId].estado;
    }

    /// @notice Full batch record.
    function obtenerLote(uint256 loteId) external view loteExiste(loteId) returns (Lote memory) {
        return _lotes[loteId];
    }

    /// @notice Full temperature reading history of a batch, in chronological order.
    function obtenerHistorialLecturas(uint256 loteId) external view loteExiste(loteId) returns (Lectura[] memory) {
        return _lecturas[loteId];
    }

    /// @notice Number of readings recorded for a batch.
    function totalLecturas(uint256 loteId) external view loteExiste(loteId) returns (uint256) {
        return _lecturas[loteId].length;
    }

    // ============================================================= Internals

    function _ponerEnCuarentena(
        uint256 loteId,
        Lote storage lote,
        CausaCuarentena causa,
        int16 temperatura,
        bytes32 motivo
    ) private {
        lote.estado = EstadoLote.Cuarentena;
        lote.causaCuarentena = causa;
        lote.cuarentenaEn = uint64(block.timestamp);
        emit CuarentenaActivada(loteId, causa, temperatura, motivo, uint64(block.timestamp));
    }
}
