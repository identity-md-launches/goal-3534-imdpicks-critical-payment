// Bundles the Worker into one ES module (dist/worker.js) that can be pasted into the Cloudflare dashboard editor.
// Uses the esbuild that Vite already installs; run from web/: node worker/build.mjs
import { build } from "esbuild";
import { fileURLToPath } from "node:url";
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const r = await build({ entryPoints: [here("./src/index.ts")], outfile: here("./dist/worker.js"), bundle: true, format: "esm", platform: "browser", target: "es2022", conditions: ["worker", "browser"], minify: true, legalComments: "eof", metafile: true, logLevel: "warning" });
console.log(`dist/worker.js ${Object.values(r.metafile.outputs)[0].bytes} bytes`);
