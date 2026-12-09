// Hardhat 3 configuration (ESM).
// Only local networks are configured on purpose: this project must never be
// deployed to a public network or use real funds without explicit authorization.
import hardhatToolboxMochaEthers from "@nomicfoundation/hardhat-toolbox-mocha-ethers";
import { defineConfig } from "hardhat/config";

export default defineConfig({
  plugins: [hardhatToolboxMochaEthers],

  solidity: {
    version: "0.8.28",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },

  paths: {
    sources: "./contracts",
    tests: { mocha: "./test" },
  },

  networks: {
    // In-process simulated chain used by `npx hardhat test` and `npx hardhat run`.
    default: {
      type: "edr-simulated",
      chainType: "l1",
    },
    // Standalone local node started with `npx hardhat node` (http://127.0.0.1:8545).
    localhost: {
      type: "http",
      chainType: "l1",
      url: "http://127.0.0.1:8545",
    },
  },

  test: {
    mocha: { timeout: 60000 },
  },
});
