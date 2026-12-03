// Ember Ridge GP — handover program (Node 22, standard library only).
// Copies this repository's game/ and screenshots/ to /output and writes
// /output/dossier.json with the vendored make.fun library, so the sealed
// scorer can read the entry. Outside the grader's container,
// MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  type DossierCaps,
} from './vendor/makefun-game.ts';

// What this entry is. Used by the pre-handover checks and the handover log
// below, so the program fails loudly instead of handing in a wrong game.
const ENTRY_META = {
  title: 'Ember Ridge GP',
  blurb: 'Top-down arcade racer: 3 tracks, 3 cars, 6-car grid, 3 laps.',
  features: [
    'Three original tracks with distinct shapes and grip',
    'Three cars with different silhouettes and handling',
    'Five AI opponents with rubber-banding, countdown start, drift',
    'Live HUD: lap, position, speed, timer, best lap, minimap',
  ],
  shots: ['1-start.jpg', '2-play.jpg', '3-end.jpg'],
};

// The scorer's own caps (RULES.txt, gate section): text cap shapes the bytes;
// the rest refuse an entry the scorer would refuse.
const CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Every screenshot the dossier must carry: present and non-empty, or stop
// here with a readable error instead of handing in a broken entry.
function verifyRequiredShots(dir: string): string[] {
  const problems: string[] = [];
  for (const name of ENTRY_META.shots) {
    const path = join(dir, 'screenshots', name);
    if (!existsSync(path)) {
      problems.push(`missing screenshots/${name}`);
      continue;
    }
    if (statSync(path).size === 0) problems.push(`empty screenshots/${name}`);
  }
  return problems;
}

// Recursive file + byte count of one folder, for the handover summary.
function collectTreeStats(dir: string): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  const walk = (d: string): void => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile()) {
        files += 1;
        bytes += statSync(p).size;
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

function logHandoverSummary(gameStats: { files: number; bytes: number }): void {
  console.log(`[ember-ridge-gp] ${ENTRY_META.title} — ${ENTRY_META.blurb}`);
  console.log(`[ember-ridge-gp] features: ${ENTRY_META.features.join(' | ')}`);
  console.log(
    `[ember-ridge-gp] game/: ${gameStats.files} files, ${gameStats.bytes} bytes; ` +
      `screenshots: ${ENTRY_META.shots.join(', ')}`,
  );
}

const shotProblems = verifyRequiredShots(here);
if (shotProblems.length > 0) {
  console.error(`main.ts: refusing handover: ${shotProblems.join('; ')}`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, CAPS));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: buildDossier refuses this entry: ${err.message}`);
  process.exit(1);
}

// The dossier must exist on disk before the summary claims a handover.
const dossierBytes = statSync(join(out, 'dossier.json')).size;
console.log(`[ember-ridge-gp] dossier.json written: ${dossierBytes} bytes`);
logHandoverSummary(collectTreeStats(join(here, 'game')));
