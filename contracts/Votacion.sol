// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

/**
 * @title Votacion (Voting)
 * @notice Voting processes where only members of an authorized voter group can vote, and each
 *         identity can vote only once per process.
 *
 * Actors
 *  - Organizer (ORGANIZADOR_ROLE): creates a process, authorizes its voter group, opens and
 *                                  closes it. Each process is managed only by its creator.
 *  - Voter     (no role):          casts one vote by presenting a Merkle proof of membership.
 *  - Observer  (no role):          reads processes, participation and results.
 *  - Administrator (DEFAULT_ADMIN_ROLE, the deployer): grants / revokes ORGANIZADOR_ROLE.
 *
 * Eligibility (no personal data on-chain)
 *  The organizer verifies voters OFF-CHAIN and builds a Merkle tree whose leaves are the voters'
 *  wallet addresses (pseudonymous identifiers). Only the 32-byte root is stored on-chain.
 *  Leaf format (OpenZeppelin StandardMerkleTree, type ["address"]):
 *      leaf = keccak256(bytes.concat(keccak256(abi.encode(voter))))
 *  A voter proves membership with the Merkle proof for its own address (msg.sender), so a proof
 *  cannot be reused by another account. The identity used for "one vote per process" is the
 *  voter address; the root is frozen once the process opens.
 *
 * Period
 *  Votes are accepted only while the process is Abierto and inicio <= block.timestamp <= fin.
 *  The organizer can close the process only after `fin`, so it cannot be closed early to
 *  protect a partial result.
 *
 * Privacy disclaimer
 *  This contract does NOT provide vote secrecy: every vote is a public transaction that links the
 *  voter address to the chosen option. Running tallies can be reconstructed from events at any
 *  time; `obtenerResultados` only returns the official result after closing.
 *
 * Limitations
 *  It does not address all legal, privacy and security requirements of a public election
 *  (identity verification, coercion resistance, secrecy, accessibility, audits, etc.).
 */
contract Votacion is AccessControl {
    // ------------------------------------------------------------------ Roles
    bytes32 public constant ORGANIZADOR_ROLE = keccak256("ORGANIZADOR_ROLE");

    // -------------------------------------------------------------- Constants
    uint256 public constant MIN_OPCIONES = 2;
    /// @notice Upper bound on options to keep loops over options gas-bounded.
    uint256 public constant MAX_OPCIONES = 20;

    // ------------------------------------------------------------------ Types
    enum EstadoProceso {
        NoExiste, // 0
        Creado,   // 1 - configured, voter group can still be changed
        Abierto,  // 2 - accepting votes inside [inicio, fin]; voter group frozen
        Cerrado   // 3 - final; official results available
    }

    struct Proceso {
        string titulo;
        address organizador;
        bytes32 raizVotantes;     // Merkle root of eligible voter addresses
        uint256 totalElegibles;   // number of leaves declared by the organizer (informational)
        uint64 inicio;            // first second in which votes are accepted
        uint64 fin;               // last second in which votes are accepted
        EstadoProceso estado;
        uint256 totalVotos;
    }

    // ------------------------------------------------------------------ State
    uint256 public totalProcesos;
    mapping(uint256 => Proceso) private _procesos;
    mapping(uint256 => string[]) private _opciones;
    mapping(uint256 => mapping(uint256 => uint256)) private _votosPorOpcion;
    mapping(uint256 => mapping(address => bool)) private _yaVoto;

    // ----------------------------------------------------------------- Events
    event ProcesoCreado(uint256 indexed procesoId, address indexed organizador, string titulo, uint64 inicio, uint64 fin);
    event VotantesAutorizados(uint256 indexed procesoId, bytes32 raizVotantes, uint256 totalElegibles);
    event VotacionAbierta(uint256 indexed procesoId);
    event VotoEmitido(uint256 indexed procesoId, address indexed votante, uint256 opcion);
    event VotacionCerrada(uint256 indexed procesoId, uint256 totalVotos);

    // ----------------------------------------------------------------- Errors
    error TituloInvalido();
    error NumeroDeOpcionesInvalido(uint256 cantidad);
    error OpcionVacia(uint256 indice);
    error PeriodoInvalido(uint64 inicio, uint64 fin);
    error RaizInvalida();
    error ProcesoInexistente(uint256 procesoId);
    error NoEsOrganizador(uint256 procesoId, address cuenta);
    error EstadoInvalido(uint256 procesoId, EstadoProceso actual);
    error FueraDelPeriodo(uint256 procesoId, uint64 ahora);
    error PeriodoNoFinalizado(uint256 procesoId, uint64 fin);
    error PeriodoFinalizado(uint256 procesoId, uint64 fin);
    error OpcionInexistente(uint256 procesoId, uint256 opcion);
    error VotanteNoAutorizado(uint256 procesoId, address votante);
    error VotoDuplicado(uint256 procesoId, address votante);
    error ResultadosNoDisponibles(uint256 procesoId);

    // ------------------------------------------------------------ Constructor
    constructor() {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(ORGANIZADOR_ROLE, msg.sender);
    }

    // -------------------------------------------------------------- Modifiers
    modifier procesoExiste(uint256 procesoId) {
        if (_procesos[procesoId].estado == EstadoProceso.NoExiste) revert ProcesoInexistente(procesoId);
        _;
    }

    /// @dev Caller must still hold ORGANIZADOR_ROLE and be the creator of the process.
    modifier soloOrganizadorDelProceso(uint256 procesoId) {
        if (!hasRole(ORGANIZADOR_ROLE, msg.sender) || _procesos[procesoId].organizador != msg.sender) {
            revert NoEsOrganizador(procesoId, msg.sender);
        }
        _;
    }

    // ============================================================= Organizer

    /**
     * @notice Creates a voting process with its options, voter group and voting period.
     * @param titulo         Non-empty title.
     * @param opciones       Between MIN_OPCIONES and MAX_OPCIONES non-empty options.
     * @param raizVotantes   Merkle root of eligible voter addresses (non-zero).
     * @param totalElegibles Number of eligible voters in the tree (informational, for observers).
     * @param inicio         Unix time from which votes are accepted.
     * @param fin            Unix time until which votes are accepted (inclusive); must be > inicio and in the future.
     */
    function crearProceso(
        string calldata titulo,
        string[] calldata opciones,
        bytes32 raizVotantes,
        uint256 totalElegibles,
        uint64 inicio,
        uint64 fin
    ) external onlyRole(ORGANIZADOR_ROLE) returns (uint256 procesoId) {
        if (bytes(titulo).length == 0) revert TituloInvalido();
        if (opciones.length < MIN_OPCIONES || opciones.length > MAX_OPCIONES) {
            revert NumeroDeOpcionesInvalido(opciones.length);
        }
        if (fin <= inicio || fin <= block.timestamp) revert PeriodoInvalido(inicio, fin);
        if (raizVotantes == bytes32(0)) revert RaizInvalida();

        procesoId = ++totalProcesos;
        for (uint256 i = 0; i < opciones.length; i++) {
            if (bytes(opciones[i]).length == 0) revert OpcionVacia(i);
            _opciones[procesoId].push(opciones[i]);
        }

        Proceso storage p = _procesos[procesoId];
        p.titulo = titulo;
        p.organizador = msg.sender;
        p.raizVotantes = raizVotantes;
        p.totalElegibles = totalElegibles;
        p.inicio = inicio;
        p.fin = fin;
        p.estado = EstadoProceso.Creado;

        emit ProcesoCreado(procesoId, msg.sender, titulo, inicio, fin);
        emit VotantesAutorizados(procesoId, raizVotantes, totalElegibles);
    }

    /**
     * @notice Registers / replaces the authorized voter group (Merkle root) before opening.
     *         Once the process is open the voter group is frozen.
     */
    function autorizarVotantes(uint256 procesoId, bytes32 raizVotantes, uint256 totalElegibles)
        external
        procesoExiste(procesoId)
        soloOrganizadorDelProceso(procesoId)
    {
        Proceso storage p = _procesos[procesoId];
        if (p.estado != EstadoProceso.Creado) revert EstadoInvalido(procesoId, p.estado);
        if (raizVotantes == bytes32(0)) revert RaizInvalida();
        p.raizVotantes = raizVotantes;
        p.totalElegibles = totalElegibles;
        emit VotantesAutorizados(procesoId, raizVotantes, totalElegibles);
    }

    /// @notice Opens the process. Allowed only before the period ends.
    function abrirVotacion(uint256 procesoId) external procesoExiste(procesoId) soloOrganizadorDelProceso(procesoId) {
        Proceso storage p = _procesos[procesoId];
        if (p.estado != EstadoProceso.Creado) revert EstadoInvalido(procesoId, p.estado);
        if (block.timestamp > p.fin) revert PeriodoFinalizado(procesoId, p.fin);
        p.estado = EstadoProceso.Abierto;
        emit VotacionAbierta(procesoId);
    }

    /// @notice Closes the process. Allowed only after the voting period has ended.
    function cerrarVotacion(uint256 procesoId) external procesoExiste(procesoId) soloOrganizadorDelProceso(procesoId) {
        Proceso storage p = _procesos[procesoId];
        if (p.estado != EstadoProceso.Abierto) revert EstadoInvalido(procesoId, p.estado);
        if (block.timestamp <= p.fin) revert PeriodoNoFinalizado(procesoId, p.fin);
        p.estado = EstadoProceso.Cerrado;
        emit VotacionCerrada(procesoId, p.totalVotos);
    }

    // ================================================================= Voter

    /**
     * @notice Casts a vote. The caller must prove membership of the authorized group with the
     *         Merkle proof of its own address, and may vote only once per process.
     * @param opcion Zero-based index of the chosen option.
     * @param prueba Merkle proof for leaf(msg.sender).
     */
    function emitirVoto(uint256 procesoId, uint256 opcion, bytes32[] calldata prueba)
        external
        procesoExiste(procesoId)
    {
        Proceso storage p = _procesos[procesoId];
        if (p.estado != EstadoProceso.Abierto) revert EstadoInvalido(procesoId, p.estado);
        if (block.timestamp < p.inicio || block.timestamp > p.fin) {
            revert FueraDelPeriodo(procesoId, uint64(block.timestamp));
        }
        if (opcion >= _opciones[procesoId].length) revert OpcionInexistente(procesoId, opcion);
        if (_yaVoto[procesoId][msg.sender]) revert VotoDuplicado(procesoId, msg.sender);
        if (!MerkleProof.verifyCalldata(prueba, p.raizVotantes, _hojaVotante(msg.sender))) {
            revert VotanteNoAutorizado(procesoId, msg.sender);
        }

        _yaVoto[procesoId][msg.sender] = true;
        _votosPorOpcion[procesoId][opcion] += 1;
        p.totalVotos += 1;

        emit VotoEmitido(procesoId, msg.sender, opcion);
    }

    // =============================================================== Queries

    /// @notice Whether `votante` has already voted in the process (previous participation).
    function haVotado(uint256 procesoId, address votante) external view procesoExiste(procesoId) returns (bool) {
        return _yaVoto[procesoId][votante];
    }

    /// @notice Checks, without voting, whether `votante` belongs to the authorized group.
    function esVotanteElegible(uint256 procesoId, address votante, bytes32[] calldata prueba)
        external
        view
        procesoExiste(procesoId)
        returns (bool)
    {
        return MerkleProof.verifyCalldata(prueba, _procesos[procesoId].raizVotantes, _hojaVotante(votante));
    }

    /// @notice Merkle leaf used for a voter address (helper for off-chain tooling and tests).
    function hojaVotante(address votante) external pure returns (bytes32) {
        return _hojaVotante(votante);
    }

    function obtenerProceso(uint256 procesoId) external view procesoExiste(procesoId) returns (Proceso memory) {
        return _procesos[procesoId];
    }

    function obtenerOpciones(uint256 procesoId) external view procesoExiste(procesoId) returns (string[] memory) {
        return _opciones[procesoId];
    }

    /// @notice Current state of a process (NoExiste if the id is unknown).
    function consultarEstado(uint256 procesoId) external view returns (EstadoProceso) {
        return _procesos[procesoId].estado;
    }

    /// @notice Number of votes cast so far (participation), available at any time.
    function totalVotos(uint256 procesoId) external view procesoExiste(procesoId) returns (uint256) {
        return _procesos[procesoId].totalVotos;
    }

    /**
     * @notice Official results, available once the process is closed or, if the organizer never
     *         closes it, as soon as the voting period has ended (no vote can be cast after `fin`,
     *         so the counts are already final). This way a missing or revoked organizer can never
     *         keep the results hidden.
     * @return opciones      Option labels.
     * @return votos         Votes per option (same order as `opciones`).
     * @return total         Total votes cast.
     * @return opcionGanadora Index of the option with most votes (lowest index on ties).
     * @return empate        True when two or more options share the highest count (or no votes were cast).
     */
    function obtenerResultados(uint256 procesoId)
        external
        view
        procesoExiste(procesoId)
        returns (string[] memory opciones, uint256[] memory votos, uint256 total, uint256 opcionGanadora, bool empate)
    {
        Proceso storage p = _procesos[procesoId];
        bool periodoTerminado = p.estado == EstadoProceso.Abierto && block.timestamp > p.fin;
        if (p.estado != EstadoProceso.Cerrado && !periodoTerminado) revert ResultadosNoDisponibles(procesoId);

        opciones = _opciones[procesoId];
        votos = new uint256[](opciones.length);
        uint256 maximo;
        for (uint256 i = 0; i < opciones.length; i++) {
            votos[i] = _votosPorOpcion[procesoId][i];
            if (votos[i] > maximo) {
                maximo = votos[i];
                opcionGanadora = i;
                empate = false;
            } else if (votos[i] == maximo) {
                empate = true;
            }
        }
        total = p.totalVotos;
    }

    // ============================================================= Internals

    /// @dev OpenZeppelin StandardMerkleTree leaf for a single `address` value (double-hashed
    ///      to rule out second-preimage attacks with inner nodes).
    function _hojaVotante(address votante) private pure returns (bytes32) {
        return keccak256(bytes.concat(keccak256(abi.encode(votante))));
    }
}
