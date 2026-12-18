// Renders every raster brand asset from the single source in packages/brand.
// Requires Python Playwright + Chromium (used for local development only;
// the committed PNGs are what ships).
//
//   node scripts/render-brand.mjs
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
execFileSync("python3", [path.join(root, "scripts", "render_brand.py")], {
  cwd: root,
  stdio: "inherit",
});
