import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Relative base so the export works at an IPFS gateway subpath or an ENS name; output to the repo-root dist/.
export default defineConfig({ base: "./", plugins: [react()], build: { outDir: "../dist", emptyOutDir: true, sourcemap: false } });
