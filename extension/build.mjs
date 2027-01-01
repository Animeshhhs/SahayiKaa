// Turns the TypeScript files into the files Chrome loads.
import { build } from "esbuild";

await build({
  entryPoints: ["src/background.ts", "src/content.ts", "src/live.ts"],
  outdir: "dist",
  bundle: true,
  target: "chrome120",
  loader: { ".css": "text" },
});
console.log("Built dist/. In chrome://extensions, press the reload button.");
