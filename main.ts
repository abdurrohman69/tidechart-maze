// TIDECHART — hand-in program for best-maze-game-20261212-1200 (Node 22,
// standard library only). The game itself is the static site under game/
// (index.html + game.js, Canvas 2D, no network, no assets). This program
// copies game/ and screenshots/ beside it into /output — or into
// MAKEFUN_OUTPUT_DIR outside the grader — and writes dossier.json with the
// vendored make.fun library, so the judge reads the same summary the
// starter would have produced for any entry in this competition.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';
import type { DossierCaps } from './vendor/makefun-game.ts';

const repoRoot = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this competition: at most 4 screenshots of 256 KiB,
// a bounded game/ tree, and a dossier text budget the outline must fit.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(repoRoot, name);
  const to = join(outputDir, name);
  mkdirSync(to, { recursive: true });
  if (existsSync(from)) cpSync(from, to, { recursive: true });
}

mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`tidechart: handed in game/ + screenshots/ + dossier.json (${dossier.length} bytes)`);
} catch (err) {
  if (err instanceof DossierError) {
    // Name the cap that refused us: locally this is the only place the
    // refusal is visible, since the grader keeps a run's output private.
    console.error(`tidechart: dossier refused (${err.limit ?? 'input'}) — ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
