// Car physics (arcade) + AI driver. One job: move a car one step, player or AI.
// Player input and AI both resolve to {throttle, brake, steer, drift} per frame.

import { PHYS, RUBBER } from './config.js';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function createCar(spec, color, name, isPlayer, startX, startY, startAngle) {
  return {
    spec, color, name, isPlayer,
    x: startX, y: startY, angle: startAngle,
    vx: 0, vy: 0, speed: 0,
    steerVis: 0,
    drifting: false,
    offTrack: false,
    scrape: 0,
    // Race bookkeeping, owned by race.js but stored here for locality.
    lap: 1, gate: 0, progress: 0, distAlong: 0, nearestIdx: 0,
    raceDist: 0, prevDistAlong: 0, distInit: false,
    lapStartMs: 0, lastLapMs: 0, bestLapMs: 0, totalMs: 0,
    finished: false, finishMs: 0, wrongWay: false,
    skill: 1,
  };
}

export function stepCar(car, ctrl, track, dt, gripScale) {
  const s = car.spec;
  const fwdX = Math.cos(car.angle);
  const fwdY = Math.sin(car.angle);
  const fwdSpeed = car.vx * fwdX + car.vy * fwdY;
  const latX = -fwdY;
  const latY = fwdX;
  const latSpeed = car.vx * latX + car.vy * latY;

  // Steering: sharper at low speed, gentler flat-out; drift turns harder.
  const spd01 = clamp(Math.abs(fwdSpeed) / s.topSpeed, 0, 1);
  const steerAuthority = s.turn * (1.15 - 0.65 * spd01) * (ctrl.drift ? PHYS.driftTurn : 1);
  car.angle += ctrl.steer * steerAuthority * dt * (fwdSpeed >= 0 ? 1 : -1);
  car.steerVis += (ctrl.steer - car.steerVis) * Math.min(1, dt * 10);

  const nFwdX = Math.cos(car.angle);
  const nFwdY = Math.sin(car.angle);

  // Engine / brake along the (new) heading.
  let acc = 0;
  if (ctrl.throttle > 0) acc += s.accel * ctrl.throttle;
  if (ctrl.brake > 0) {
    acc -= fwdSpeed > 20 ? PHYS.brake * ctrl.brake : s.accel * 0.6 * ctrl.brake;
  }
  // Drag + rolling resistance.
  acc -= fwdSpeed * PHYS.drag;
  if (car.offTrack) acc -= fwdSpeed * PHYS.offTrackDrag;

  let newFwd = fwdSpeed + acc * dt;
  const top = s.topSpeed * (car.offTrack ? 0.55 : 1);
  newFwd = clamp(newFwd, -PHYS.reverseTop, top);

  // Lateral grip: drift and off-track let the car slide.
  const grip = s.grip * gripScale * (ctrl.drift ? PHYS.driftGrip : 1) * (car.offTrack ? PHYS.offTrackGrip : 1);
  const newLat = latSpeed * Math.max(0, 1 - grip * dt);

  car.vx = nFwdX * newFwd + -nFwdY * newLat;
  car.vy = nFwdY * newFwd + nFwdX * newLat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.speed = Math.hypot(car.vx, car.vy);
  car.drifting = ctrl.drift && Math.abs(newLat) > 60 && car.speed > 150;

  // Track edge: push back inside, bleed speed, flag a scrape for sparks.
  const near = track.nearest(car.x, car.y, car.nearestIdx);
  car.nearestIdx = near.index;
  car.distAlong = track.distAt(near.index);
  const limit = track.halfWidth - 4;
  car.scrape = 0;
  if (near.dist > limit) {
    const px = track.points[near.index][0];
    const py = track.points[near.index][1];
    const dx = car.x - px;
    const dy = car.y - py;
    const len = Math.hypot(dx, dy) || 1;
    const over = near.dist - limit;
    car.x = px + (dx / len) * limit;
    car.y = py + (dy / len) * limit;
    // Kill the outward velocity component.
    const out = (car.vx * dx + car.vy * dy) / len;
    if (out > 0) {
      car.vx -= (dx / len) * out * (1 + PHYS.wallBounce);
      car.vy -= (dy / len) * out * (1 + PHYS.wallBounce);
    }
    car.speed = Math.hypot(car.vx, car.vy);
    if (over > 2 && car.speed > 120) car.scrape = Math.min(1, over / 14);
  }
  car.offTrack = near.dist > track.halfWidth * 0.82;
  return near;
}

// AI: chase a lookahead point on the racing line, brake for sharp bends,
// rubber-band target speed so the field stays close.
export function aiControl(car, track, player, rngJitter) {
  const s = car.spec;
  const lookAhead = 90 + car.speed * 0.32;
  const target = track.pointAt(car.distAlong + lookAhead);
  const dx = target[0] - car.x;
  const dy = target[1] - car.y;
  const wantAngle = Math.atan2(dy, dx);
  const diff = angleDiff(wantAngle, car.angle);
  const steer = clamp(diff * 2.2, -1, 1);

  // Slow down for bends: the sharper the turn ahead, the earlier the brake.
  const bend = Math.abs(track.curvatureAhead(car.distAlong, 220));
  let targetSpeed = s.topSpeed;
  if (bend > 0.35) targetSpeed = s.topSpeed * 0.62;
  else if (bend > 0.2) targetSpeed = s.topSpeed * 0.8;
  else if (bend > 0.1) targetSpeed = s.topSpeed * 0.92;

  // Rubber-banding vs the player: behind cars gain, leaders ease off.
  if (player && !player.finished) {
    const gap = player.distAlong + (player.lap - 1) * track.totalLen
      - (car.distAlong + (car.lap - 1) * track.totalLen);
    if (gap > 60 && gap < RUBBER.range) targetSpeed *= 1 + RUBBER.behindBoost * car.skill;
    else if (gap < -60 && gap > -RUBBER.range) targetSpeed *= 1 - RUBBER.aheadCut;
  }
  targetSpeed *= 0.97 + rngJitter * 0.06;

  return {
    throttle: car.speed < targetSpeed ? 1 : 0,
    brake: car.speed > targetSpeed + 40 ? 1 : 0,
    steer,
    drift: false,
  };
}

export { angleDiff };
