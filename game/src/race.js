// Race state machine: menu, countdown, racing, results. One job: own the race.
// Laps are counted by ordered gates so cutting the track cannot cheat a lap.

import { LAPS, CHAMP_POINTS, MODES, TRACKS, CARS, AI_NAMES, AI_COLORS } from './config.js';
import { createCar, stepCar, aiControl } from './car.js';
import { buildTrack } from './track.js';
import { makeRng, shuffle } from './random.js';

export const PHASE = {
  MENU: 'menu',
  COUNTDOWN: 'countdown',
  RACING: 'racing',
  RESULTS: 'results',
};

function fmtMs(ms) {
  if (ms == null || !isFinite(ms)) return '--:--.---';
  if (ms <= 0) return '0:00.000';
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const mm = Math.floor(ms % 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(mm).padStart(3, '0')}`;
}

export function createRace(audio) {
  const race = {
    phase: PHASE.MENU,
    trackDef: null,
    track: null,
    carDef: null,
    mode: MODES[0],
    cars: [],
    player: null,
    champRace: 1,
    champStandings: [],
    countdownMs: 0,
    raceMs: 0,
    message: '',
    messageMs: 0,
    seed: 1,
    rng: makeRng(1),
    paused: false,
    results: null,
    bestLapEver: 0,
    // Menu selection state.
    selTrack: 0,
    selCar: 0,
    selMode: 0,

    start(trackDef, carDef, mode, seed) {
      this.trackDef = trackDef;
      this.carDef = carDef;
      this.mode = mode;
      this.seed = seed;
      this.rng = makeRng(seed);
      this.track = buildTrack(trackDef);
      const t = this.track;
      // Grid: 6 slots, two columns, behind the start line (gate 0).
      const grid = [];
      for (let i = 0; i < 6; i++) {
        const back = 55 + Math.floor(i / 2) * 62;
        const side = i % 2 === 0 ? -34 : 34;
        const d = t.totalLen - back;
        const p = t.pointAt(d);
        const tan = t.tangentAt(d);
        const nx = -tan[1];
        const ny = tan[0];
        const ang = Math.atan2(tan[1], tan[0]);
        grid.push({ x: p[0] + nx * side, y: p[1] + ny * side, angle: ang });
      }
      const order = shuffle(this.rng, [0, 1, 2, 3, 4, 5]);
      const playerSlot = order[0];
      this.cars = [];
      for (let i = 0; i < 6; i++) {
        const slot = order[i];
        const g = grid[slot];
        if (i === 0) {
          this.player = createCar(carDef, carDef.color, 'YOU', true, g.x, g.y, g.angle);
          this.player.slot = slot;
          this.cars.push(this.player);
        } else {
          const aiSpec = CARS[(this.rng() * CARS.length) | 0];
          const ai = createCar(aiSpec, AI_COLORS[i - 1], AI_NAMES[i - 1], false, g.x, g.y, g.angle);
          ai.slot = slot;
          ai.skill = 0.9 + this.rng() * 0.2;
          this.cars.push(ai);
        }
      }
      this.phase = PHASE.COUNTDOWN;
      this.countdownMs = 3000;
      this.raceMs = 0;
      this.message = '';
      this.results = null;
      // Grid order is the starting order until the cars start moving.
      this.cars.slice().sort((a, b) => a.slot - b.slot)
        .forEach((c, i) => { c.position = i + 1; });
      for (const c of this.cars) {
        c.lap = 1;
        // Grid sits just behind the line, so the gate before it is already passed.
        c.gate = this.track.gateCount - 1;
        c.lapStartMs = 0;
        c.lastLapMs = 0;
        c.bestLapMs = 0;
        c.totalMs = 0;
        c.finished = false;
        c.raceDist = 0;
        c.prevDistAlong = c.distAlong;
        c.distInit = false;
      }
    },

    step(dtMs, input, audioObj) {
      if (this.phase === PHASE.COUNTDOWN) {
        const prev = Math.ceil(this.countdownMs / 1000);
        this.countdownMs -= dtMs;
        const now = Math.ceil(this.countdownMs / 1000);
        if (now !== prev && now >= 1 && audioObj) audioObj.countdown(false);
        if (this.countdownMs <= 0) {
          this.phase = PHASE.RACING;
          this.raceMs = 0;
          for (const c of this.cars) c.lapStartMs = 0;
          if (audioObj) audioObj.countdown(true);
        }
        return;
      }
      if (this.phase !== PHASE.RACING || this.paused) return;
      this.raceMs += dtMs;
      const dt = Math.min(0.05, dtMs / 1000);
      const gripScale = this.trackDef.grip;
      const p = this.player;
      for (const car of this.cars) {
        if (car.finished) continue;
        const ctrl = car.isPlayer
          ? {
              throttle: input.up ? 1 : 0,
              brake: input.down ? 1 : 0,
              steer: (input.left ? -1 : 0) + (input.right ? 1 : 0),
              drift: input.drift,
            }
          : aiControl(car, this.track, p, this.rng());
        stepCar(car, ctrl, this.track, dt, gripScale);
        this.updateGates(car, dtMs, audioObj);
      }
      this.updatePositions();
      if (p && !p.finished && this.messageMs > 0) {
        this.messageMs -= dtMs;
        if (this.messageMs <= 0) this.message = '';
      }
      // Player finished: results once every car is done or 12 s pass.
      if (p && p.finished && !this.results) {
        const done = this.cars.every((c) => c.finished);
        if (done || this.raceMs - p.finishMs > 12000) this.finishRace();
      }
    },

    updateGates(car, dtMs, audioObj) {
      const t = this.track;
      // Unwrapped race distance: continuous across the start-line wrap, so the
      // position sort never flips when a car crosses the line.
      if (!car.distInit) {
        car.prevDistAlong = car.distAlong;
        car.distInit = true;
      } else {
        let delta = car.distAlong - car.prevDistAlong;
        if (delta > t.totalLen / 2) delta -= t.totalLen;
        else if (delta < -t.totalLen / 2) delta += t.totalLen;
        car.raceDist += delta;
        car.prevDistAlong = car.distAlong;
      }
      // Which gate is the car nearest now (by index along the loop)?
      const idx = car.nearestIdx;
      const frac = idx / t.points.length;
      const gateNow = Math.floor(frac * t.gateCount) % t.gateCount;
      const expected = (car.gate + 1) % t.gateCount;
      if (gateNow === expected) {
        car.gate = gateNow;
        if (gateNow === 0) {
          // Crossed the line with the full lap behind: lap counts.
          const lapMs = this.raceMs - car.lapStartMs;
          // 4 s floor only filters gate jitter at the line; ordered gates
          // already stop double-counting, and short tracks lap in ~12 s.
          if (car.lapStartMs > 0 && lapMs > 4000) {
            car.lastLapMs = lapMs;
            if (!car.bestLapMs || lapMs < car.bestLapMs) car.bestLapMs = lapMs;
            car.lap += 1;
            car.lapStartMs = this.raceMs;
            if (car.isPlayer) {
              if (audioObj) audioObj.lap();
              if (car.lap > LAPS) {
                car.finished = true;
                car.finishMs = this.raceMs;
                car.totalMs = this.raceMs;
                if (audioObj) audioObj.finish();
              } else if (car.lap === LAPS) {
                this.message = 'FINAL LAP';
                this.messageMs = 2500;
              } else {
                this.message = `LAP ${car.lap}`;
                this.messageMs = 1500;
              }
            } else if (car.lap > LAPS) {
              car.finished = true;
              car.finishMs = this.raceMs;
              car.totalMs = this.raceMs;
            }
          } else if (car.lapStartMs === 0) {
            car.lapStartMs = this.raceMs;
          }
        } else if (car.isPlayer && gateNow % 6 === 0 && audioObj) {
          audioObj.checkpoint();
        }
      }
      // Wrong way: car moving opposite the track direction near the line.
      const tan = t.tangentAt(car.distAlong);
      const along = car.vx * tan[0] + car.vy * tan[1];
      car.wrongWay = car.speed > 120 && along < -car.speed * 0.6;
      car.progress = car.raceDist;
    },

    updatePositions() {
      const order = this.cars.slice().sort((a, b) => {
        if (a.finished && b.finished) return a.finishMs - b.finishMs;
        if (a.finished) return -1;
        if (b.finished) return 1;
        return b.progress - a.progress;
      });
      order.forEach((c, i) => { c.position = i + 1; });
    },

    finishRace() {
      this.updatePositions();
      const standings = this.cars.slice().sort((a, b) => a.position - b.position);
      const playerPos = this.player.position;
      const pts = this.mode.id === 'champ' ? CHAMP_POINTS[playerPos - 1] || 0 : 0;
      if (this.mode.id === 'champ') {
        // Accumulate by driver name across the championship's races.
        for (const c of standings) {
          const earned = CHAMP_POINTS[c.position - 1] || 0;
          const row = this.champStandings.find((r) => r.name === c.name);
          if (row) row.points += earned;
          else this.champStandings.push({ name: c.name, points: earned, color: c.color });
        }
        this.champStandings.sort((a, b) => b.points - a.points);
      }
      this.results = {
        standings: standings.map((c) => ({
          name: c.name,
          color: c.color,
          isPlayer: c.isPlayer,
          position: c.position,
          totalMs: c.finished ? c.finishMs : 0,
          bestLapMs: c.bestLapMs,
        })),
        playerPos,
        playerTime: this.player.totalMs,
        playerBest: this.player.bestLapMs,
        points: pts,
        mode: this.mode.id,
      };
      if (this.player.bestLapMs && (!this.bestLapEver || this.player.bestLapMs < this.bestLapEver)) {
        this.bestLapEver = this.player.bestLapMs;
      }
      this.phase = PHASE.RESULTS;
    },

    resetToMenu() {
      this.phase = PHASE.MENU;
      this.results = null;
      this.cars = [];
      this.player = null;
      this.champStandings = [];
      this.champRace = 1;
      this.paused = false;
    },

    // Championship: next race on the next track, same car, standings kept.
    nextChampRace() {
      if (this.mode.id !== 'champ' || this.champRace >= 3) return false;
      this.champRace += 1;
      const nextTrack = TRACKS[(this.selTrack + this.champRace - 1) % TRACKS.length];
      this.start(nextTrack, this.carDef, this.mode, this.seed + this.champRace);
      return true;
    },
  };
  return race;
}

export { fmtMs };
