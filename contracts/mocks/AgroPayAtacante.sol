// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {AgroPay} from "../AgroPay.sol";

/**
 * @title AgroPayAtacante (TEST ONLY - never deploy outside the test suite)
 * @notice Malicious producer/buyer used to prove that AgroPay resists reentrancy and failed transfers.
 *         When it receives ETH it either tries to re-enter AgroPay or rejects the transfer.
 */
contract AgroPayAtacante {
    enum Modo {
        Ninguno,            // accept ETH normally
        ReentrarPago,       // re-enter liberarPago from receive()
        ReentrarReembolso,  // re-enter reembolsarComprador from receive()
        RechazarEth         // revert in receive()
    }

    AgroPay public immutable agroPay;
    Modo public modo;
    uint256 public transaccionObjetivo;
    bool public yaReentro; // re-enter only once, so a vulnerable contract would really pay twice

    constructor(AgroPay _agroPay) {
        agroPay = _agroPay;
    }

    function configurar(Modo _modo, uint256 _transaccionId) external {
        modo = _modo;
        transaccionObjetivo = _transaccionId;
        yaReentro = false;
    }

    // --- act as producer
    function registrarLote(string calldata codigo) external returns (uint256) {
        return agroPay.registrarLote(codigo);
    }

    function liberarPago(uint256 transaccionId) external {
        agroPay.liberarPago(transaccionId);
    }

    // --- act as buyer
    function crearTransaccion(uint256 loteId, uint256 precio) external returns (uint256) {
        return agroPay.crearTransaccion(loteId, precio);
    }

    function depositar(uint256 transaccionId) external payable {
        agroPay.depositarFondos{value: msg.value}(transaccionId);
    }

    function reembolsar(uint256 transaccionId) external {
        agroPay.reembolsarComprador(transaccionId);
    }

    receive() external payable {
        if (modo == Modo.ReentrarPago && !yaReentro) {
            yaReentro = true;
            agroPay.liberarPago(transaccionObjetivo);
        } else if (modo == Modo.ReentrarReembolso && !yaReentro) {
            yaReentro = true;
            agroPay.reembolsarComprador(transaccionObjetivo);
        } else if (modo == Modo.RechazarEth) {
            revert("ETH rechazado");
        }
    }
}
