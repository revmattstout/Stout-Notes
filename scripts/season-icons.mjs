// Makes the app icon in each liturgical color: app/public/season/icon-<color>.svg
// (only the in-app logo uses these; the home-screen icon stays teal). Run: node scripts/season-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";

const base = readFileSync(new URL("../app/public/icon.svg", import.meta.url), "utf8");
const THEMES = {
  purple: { top: "#7d43b0", bottom: "#3f1c5a", cross: "#4a2268", shadow: "#2a1040" },
  white: { top: "#fbf8f0", bottom: "#ddd0ac", page: "#b89a5a", cross: "#8a6512", shadow: "#8c7d55" },
  green: { top: "#2f8d4e", bottom: "#14502a", cross: "#185c31", shadow: "#0b3a1c" },
  red: { top: "#d23a30", bottom: "#7a1410", cross: "#8a1a16", shadow: "#4f0a08" },
  black: { top: "#3d3d3d", bottom: "#0e0e0e", cross: "#1c1c1c", shadow: "#000000" },
};

const out = new URL("../app/public/season/", import.meta.url);
for (const [color, t] of Object.entries(THEMES)) {
  const svg = base
    .replace('stop-color="#14767a"', `stop-color="${t.top}"`)
    .replace('stop-color="#0a4a4f"', `stop-color="${t.bottom}"`)
    .replaceAll('fill="#0d5a5f"', `fill="${t.cross}"`)
    .replace('fill="#06363a"', `fill="${t.shadow}"`)
    .replaceAll('fill="url(#page)"/>', t.page ? `fill="url(#page)" stroke="${t.page}" stroke-width="4" stroke-linejoin="round"/>` : 'fill="url(#page)"/>');
  writeFileSync(new URL(`icon-${color}.svg`, out), svg);
}
