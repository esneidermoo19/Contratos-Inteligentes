// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {GovTrust} from "../GovTrust.sol";

/**
 * @title GovTrustAtacante (TEST ONLY - never deploy outside the test suite)
 * @notice Malicious contractor used to prove that GovTrust resists reentrancy and failed transfers.
 *         On receiving ETH it re-enters liberarPago once (same or another milestone) or rejects the ETH.
 */
contract GovTrustAtacante {
    enum Modo {
        Ninguno,     // accept ETH normally
        Reentrar,    // re-enter liberarPago(contratoObjetivo, hitoObjetivo) once
        RechazarEth  // revert in receive()
    }

    GovTrust public immutable govTrust;
    Modo public modo;
    uint256 public contratoObjetivo;
    uint256 public hitoObjetivo;
    bool public yaReentro;

    constructor(GovTrust _govTrust) {
        govTrust = _govTrust;
    }

    function configurar(Modo _modo, uint256 _contratoId, uint256 _hitoId) external {
        modo = _modo;
        contratoObjetivo = _contratoId;
        hitoObjetivo = _hitoId;
        yaReentro = false;
    }

    function reportarAvance(uint256 contratoId, uint256 hitoId, bytes32 evidencia) external {
        govTrust.reportarAvance(contratoId, hitoId, evidencia);
    }

    function liberarPago(uint256 contratoId, uint256 hitoId) external {
        govTrust.liberarPago(contratoId, hitoId);
    }

    receive() external payable {
        if (modo == Modo.Reentrar && !yaReentro) {
            yaReentro = true;
            govTrust.liberarPago(contratoObjetivo, hitoObjetivo);
        } else if (modo == Modo.RechazarEth) {
            revert("ETH rechazado");
        }
    }
}
