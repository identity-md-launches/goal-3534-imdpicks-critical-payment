// Regenerates src/engine/abi.ts from the Foundry ABI (contracts/abi/ImdPicksEscrow.json, written by contracts/test.sh).
import fs from "node:fs";
const here = new URL(".", import.meta.url);
const abi = JSON.parse(fs.readFileSync(new URL("../../contracts/abi/ImdPicksEscrow.json", here), "utf8"));
fs.writeFileSync(new URL("../src/engine/abi.ts", here), `// Generated from contracts/abi/ImdPicksEscrow.json by \`node scripts/gen-abi.mjs\`. Do not edit by hand.\nexport const escrowAbi = ${JSON.stringify(abi, null, 1)} as const;\n`);
console.log(`abi.ts: ${abi.length} entries`);
