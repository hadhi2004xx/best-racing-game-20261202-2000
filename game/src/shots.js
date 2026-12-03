// Deterministic shot scenes for the 3 official screenshots.
// ?shot=start|play|end&seed=1 drives the player car with the AI controller and
// freezes a fixed moment, so the screenshots reproduce exactly every run.

import { LAPS } from './config.js';
import { PHASE } from './race.js';
import { aiControl } from './car.js';

const SHOTS = {
  // Grid, countdown at "1" with two lights on, all six cars on the straight.
  start: { simMs: 2200, lap: 1 },
  // Mid-race, lap 2, field spread through the first sector, one drift in frame.
  play: { simMs: 20000, lap: 2 },
  // Race finished: results screen with standings, final time and best lap.
  end: { simMs: 0, lap: LAPS + 1 },
};

export function shotParams() {
  const q = new URLSearchParams(window.location.search);
  const shot = q.get('shot');
  if (!shot || !SHOTS[shot]) return null;
  const seed = Number(q.get('seed') || '1') || 1;
  return { name: shot, seed, ...SHOTS[shot] };
}

// Run the race forward in fixed 1/60 steps with the autopilot driving the
// player car, then leave the renderer a frozen frame to capture.
export function runShotSim(race, shot, input) {
  const stepMs = 1000 / 60;
  if (shot.name === 'end') {
    // Fast-forward: drive everyone with AI until the player finishes.
    let guard = 0;
    while (race.phase !== PHASE.RESULTS && guard < 60 * 240) {
      race.step(stepMs, autopilotInput(race), null);
      guard++;
    }
    return;
  }
  const total = shot.simMs;
  let elapsed = 0;
  while (elapsed < total) {
    race.step(stepMs, autopilotInput(race), null);
    elapsed += stepMs;
  }
}

// The autopilot is the same AI controller the opponents use; the player car
// just gets driven by it in shot mode.
function autopilotInput(race) {
  const p = race.player;
  if (!p || race.phase !== PHASE.RACING) {
    return { up: false, down: false, left: false, right: false, drift: false };
  }
  const ctrl = aiControl(p, race.track, p, 0.5);
  return {
    up: ctrl.throttle > 0,
    down: ctrl.brake > 0,
    left: ctrl.steer < -0.08,
    right: ctrl.steer > 0.08,
    drift: ctrl.drift,
  };
}
