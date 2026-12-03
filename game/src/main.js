// Ember Ridge GP — entrypoint: game loop, screen wiring, menu clicks.
// One job: connect input, race state, renderer and audio into a running game.

import { VIEW_W, VIEW_H, TRACKS, CARS, MODES } from './config.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRace, PHASE } from './race.js';
import { createRenderer } from './render.js';
import { shotParams, runShotSim } from './shots.js';

const canvas = document.getElementById('game');
const input = createInput(canvas);
const audio = createAudio();
const race = createRace(audio);
const renderer = createRenderer(canvas);

race.trackList = TRACKS;
race.carList = CARS;

let lastTs = performance.now();
let hits = null;
let shotDone = false;

function inRect(m, r) {
  return r && m.x >= r.x && m.x <= r.x + r.w && m.y >= r.y && m.y <= r.y + r.h;
}

function startSelected() {
  audio.unlock();
  race.start(TRACKS[race.selTrack], CARS[race.selCar], MODES[race.selMode], (Math.random() * 1e9) | 0);
}

function frame(ts) {
  const dtMs = Math.min(100, ts - lastTs);
  lastTs = ts;
  const mouse = input.mouse;

  if (race.phase === PHASE.MENU) {
    if (input.wasPressed('Enter')) startSelected();
    if (input.wasPressed('ArrowLeft')) race.selTrack = (race.selTrack + TRACKS.length - 1) % TRACKS.length;
    if (input.wasPressed('ArrowRight')) race.selTrack = (race.selTrack + 1) % TRACKS.length;
    if (input.wasPressed('Digit1')) race.selCar = 0;
    if (input.wasPressed('Digit2')) race.selCar = 1;
    if (input.wasPressed('Digit3')) race.selCar = 2;
    if (mouse.clicked && hits && hits.hits) {
      const ui = hits.hits;
      ui.trackBtns.forEach((b, i) => { if (inRect(mouse, b)) race.selTrack = i; });
      ui.carBtns.forEach((b, i) => { if (inRect(mouse, b)) race.selCar = i; });
      ui.modeBtns.forEach((b, i) => { if (inRect(mouse, b)) race.selMode = i; });
      if (inRect(mouse, ui.startBtn)) startSelected();
    }
  } else if (race.phase === PHASE.COUNTDOWN || race.phase === PHASE.RACING) {
    if (input.wasPressed('KeyP')) race.paused = !race.paused;
    if (input.wasPressed('KeyR')) startSelected();
    if (input.wasPressed('KeyM')) audio.toggleMute();
    if (!race.paused) {
      race.step(dtMs, input, audio);
      const p = race.player;
      if (p) audio.drive(Math.min(1, p.speed / p.spec.topSpeed), p.drifting, race.phase === PHASE.RACING);
    }
  } else if (race.phase === PHASE.RESULTS) {
    audio.drive(0, false, false);
    if (input.wasPressed('Enter') || input.wasPressed('KeyR')) {
      // Championship: Enter advances to the next race; otherwise re-race.
      if (!race.nextChampRace()) startSelected();
    }
    if (input.wasPressed('KeyM')) race.resetToMenu();
    if (mouse.clicked && hits && hits.hits) {
      const ui = hits.hits;
      if (inRect(mouse, ui.againBtn)) startSelected();
      if (inRect(mouse, ui.menuBtn)) race.resetToMenu();
    }
  }

  hits = renderer.render(race, null, mouse, dtMs / 1000);
  input.endFrame();
  requestAnimationFrame(frame);
}

// Shot mode: build one frozen frame and stop the loop (screenshots only).
const shot = shotParams();
if (shot) {
  race.start(TRACKS[0], CARS[0], MODES[0], shot.seed);
  runShotSim(race, shot, input);
  renderer.render(race, null, input.mouse, 0);
  shotDone = true;
} else {
  requestAnimationFrame(frame);
}

export { shotDone };
