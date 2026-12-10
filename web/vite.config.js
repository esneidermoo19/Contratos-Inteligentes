import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("..", import.meta.url));

// The frontend imports the ABIs and the Sepolia config straight from the repository root
// (abi/, config/), so the deployed site always matches what `npm run remix:prepare` generated.
// `npm run dev:local` (mode "hardhat") targets a local `npx hardhat node` instead of Sepolia.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@abi": fileURLToPath(new URL("../abi", import.meta.url)),
      "@config": fileURLToPath(new URL("../config", import.meta.url)),
    },
  },
  server: { fs: { allow: [raiz] } },
  build: { chunkSizeWarningLimit: 1200 },
});
