import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";

/** The scan reader loads its engine from public/reader (packed, a quarter of the size); the raw copy need not be published. */
const noRawEngine = () => ({ name: "no-raw-engine", generateBundle(_: unknown, bundle: Record<string, unknown>) { for (const f of Object.keys(bundle)) if (/ort-wasm.*\.wasm$/.test(f)) delete bundle[f]; } });

// https://vitejs.dev/config/
export default defineConfig({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), noRawEngine()],
  worker: { format: "es", plugins: () => [noRawEngine()] },
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      // the scan reader needs the plain engine only, and brings its .wasm from public/reader
      { find: /^onnxruntime-web$/, replacement: "onnxruntime-web/wasm" },
    ],
  },
});
