// Canvas renderer: track, cars, particles, HUD, menus. One job: draw the race state.
// Archetype: Diegetic Tactile HUD + Precision Technical — tabular-nums, one accent.

import { VIEW_W, VIEW_H, LAPS, MODES } from './config.js';
import { PHASE, fmtMs } from './race.js';

const ACCENT = '#ff4f00';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  const particles = [];
  const tireMarks = [];
  let groundCache = null;
  let groundKey = '';

  function groundPattern(track) {
    const key = track.def.id;
    if (groundCache && groundKey === key) return groundCache;
    groundKey = key;
    const off = document.createElement('canvas');
    off.width = 480;
    off.height = 480;
    const g = off.getContext('2d');
    g.fillStyle = track.def.ground;
    g.fillRect(0, 0, 480, 480);
    const rng = mulberry(track.def.id.length * 7919 + 13);
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = rng() < 0.5 ? track.def.groundAlt : track.def.grass;
      g.globalAlpha = 0.25 + rng() * 0.3;
      const s = 1 + rng() * 3;
      g.fillRect(rng() * 480, rng() * 480, s, s);
    }
    g.globalAlpha = 1;
    groundCache = ctx.createPattern(off, 'repeat');
    return groundCache;
  }

  function mulberry(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drawTrack(track, cam) {
    const pts = track.points;
    const path = new Path2D();
    path.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i][0], pts[i][1]);
    path.closePath();

    // Asphalt: white under-stroke first, so the road carries clean edge lines.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = track.halfWidth * 2 + 6;
    ctx.stroke(path);
    ctx.strokeStyle = '#26292f';
    ctx.lineWidth = track.halfWidth * 2;
    ctx.stroke(path);
    // Inner asphalt tone.
    ctx.strokeStyle = '#2e323a';
    ctx.lineWidth = track.halfWidth * 2 - 14;
    ctx.stroke(path);
    // Center dashes.
    ctx.strokeStyle = 'rgba(232,228,218,0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([26, 34]);
    ctx.stroke(path);
    ctx.setLineDash([]);

    // Kerb blocks straddling the edge line at every 4th gate, rotated to the
    // road direction so they hug the edge instead of floating as squares.
    ctx.save();
    for (let g = 0; g < track.gateCount; g += 4) {
      const idx = track.gates[g];
      const p = pts[idx];
      const tan = track.tangentAt(track.distAt(idx));
      const nx = -tan[1];
      const ny = tan[0];
      const ang = Math.atan2(tan[1], tan[0]);
      for (const side of [1, -1]) {
        ctx.save();
        ctx.translate(p[0] + nx * track.halfWidth * side, p[1] + ny * track.halfWidth * side);
        ctx.rotate(ang);
        ctx.fillStyle = (g / 4) % 2 === 0 ? track.def.kerb : '#c22a1e';
        ctx.fillRect(-8, -3, 16, 6);
        ctx.restore();
      }
    }
    ctx.restore();

    // Start / finish checker band across the line (gate 0).
    const p0 = pts[0];
    const tan = track.tangentAt(0);
    const nx = -tan[1];
    const ny = tan[0];
    for (let i = -6; i < 6; i++) {
      for (let j = -1; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? '#f5f2ea' : '#14161a';
        const cx = p0[0] + nx * (i * 13) + tan[0] * (j * 13);
        const cy = p0[1] + ny * (i * 13) + tan[1] * (j * 13);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(Math.atan2(tan[1], tan[0]));
        ctx.fillRect(-6.5, -6.5, 13, 13);
        ctx.restore();
      }
    }
    void cam;
  }

  function drawCar(car) {
    ctx.save();
    ctx.translate(car.x, car.y);
    // Shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(3, 5, car.spec.len * 0.55, car.spec.wid * 0.62, car.angle, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(car.angle);
    const L = car.spec.len;
    const W = car.spec.wid;
    // Body.
    ctx.fillStyle = car.color;
    rr(ctx, -L / 2, -W / 2, L, W, 7);
    ctx.fill();
    ctx.fillStyle = car.spec.dark || 'rgba(0,0,0,0.35)';
    rr(ctx, -L / 2, -W / 2, L * 0.32, W, 7);
    ctx.fill();
    // Cockpit.
    ctx.fillStyle = '#10141a';
    rr(ctx, -L * 0.12, -W * 0.32, L * 0.34, W * 0.64, 4);
    ctx.fill();
    // Nose stripe + spoiler.
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillRect(L * 0.32, -2, L * 0.14, 4);
    ctx.fillStyle = car.spec.dark || '#000';
    ctx.fillRect(-L / 2 - 3, -W / 2 - 1, 5, W + 2);
    // Wheels.
    ctx.fillStyle = '#0c0d0f';
    const wy = W / 2 - 1;
    ctx.fillRect(-L * 0.32, -wy - 3, 12, 5);
    ctx.fillRect(L * 0.28, -wy - 3, 12, 5);
    ctx.fillRect(-L * 0.32, wy - 2, 12, 5);
    ctx.fillRect(L * 0.28, wy - 2, 12, 5);
    ctx.restore();
    // Name tag above the car (small, never over the road center).
    ctx.save();
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = car.isPlayer ? '#ffffff' : 'rgba(255,255,255,0.75)';
    ctx.fillText(car.name, car.x, car.y - car.spec.wid - 8);
    ctx.restore();
  }

  function drawParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.r += p.grow * dt;
      ctx.globalAlpha = Math.max(0, p.life / p.max) * p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawTireMarks() {
    for (let i = tireMarks.length - 1; i >= 0; i--) {
      const m = tireMarks[i];
      m.life -= 1 / 60;
      if (m.life <= 0) { tireMarks.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(0.5, m.life * 0.2);
      ctx.strokeStyle = '#0a0a0c';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(m.x1, m.y1);
      ctx.lineTo(m.x2, m.y2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function spawnEffects(race, dt) {
    if (race.phase !== PHASE.RACING && race.phase !== PHASE.COUNTDOWN) return;
    for (const car of race.cars) {
      if (car.drifting) {
        const bx = car.x - Math.cos(car.angle) * car.spec.len * 0.45;
        const by = car.y - Math.sin(car.angle) * car.spec.len * 0.45;
        particles.push({
          x: bx, y: by, vx: (Math.random() - 0.5) * 30, vy: (Math.random() - 0.5) * 30,
          r: 5, grow: 22, life: 0.7, max: 0.7, alpha: 0.5, color: '#cfd2d6',
        });
        tireMarks.push({
          x1: bx, y1: by,
          x2: bx + (Math.random() - 0.5) * 8, y2: by + (Math.random() - 0.5) * 8,
          life: 2.5,
        });
      }
      if (car.scrape > 0) {
        for (let i = 0; i < 3; i++) {
          particles.push({
            x: car.x, y: car.y,
            vx: (Math.random() - 0.5) * 260, vy: (Math.random() - 0.5) * 260,
            r: 2, grow: 0, life: 0.35, max: 0.35, alpha: 1, color: '#ffb400',
          });
        }
      }
    }
    void dt;
  }

  function drawMinimap(track, cars, x, y, w, h) {
    const pts = track.points;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]);
      maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]);
    }
    const sx = w / (maxX - minX);
    const sy = h / (maxY - minY);
    const s = Math.min(sx, sy) * 0.92;
    const ox = x + (w - (maxX - minX) * s) / 2 - minX * s;
    const oy = y + (h - (maxY - minY) * s) / 2 - minY * s;
    ctx.save();
    ctx.fillStyle = 'rgba(8,10,12,0.82)';
    rr(ctx, x - 6, y - 6, w + 12, h + 12, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(ox + pts[0][0] * s, oy + pts[0][1] * s);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(ox + pts[i][0] * s, oy + pts[i][1] * s);
    ctx.closePath();
    ctx.strokeStyle = '#e8e4da';
    ctx.lineWidth = 5;
    ctx.stroke();
    for (const car of cars) {
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(ox + car.x * s, oy + car.y * s, car.isPlayer ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function hudText(str, x, y, size, color, align = 'left', weight = 700) {
    ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  }

  function drawHUD(race) {
    const p = race.player;
    if (!p) return;
    // Top bar.
    ctx.fillStyle = 'rgba(8,10,12,0.88)';
    ctx.fillRect(0, 0, VIEW_W, 64);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(0, 64, VIEW_W, 3);
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'left';
    ctx.fillText('LAP', 24, 22);
    ctx.fillText('POSITION', 170, 22);
    ctx.fillText('TIME', 330, 22);
    ctx.fillText('BEST LAP', 520, 22);
    ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
    ctx.fontVariantNumeric = 'tabular-nums';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${Math.min(p.lap, LAPS)}/${LAPS}`, 24, 54);
    ctx.fillStyle = p.position === 1 ? '#ffd400' : '#fff';
    ctx.fillText(`${p.position}/6`, 170, 54);
    ctx.fillStyle = '#fff';
    ctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(fmtMs(race.raceMs), 330, 52);
    ctx.fillText(fmtMs(p.bestLapMs), 520, 52);
    // Speed, big, right side.
    const kmh = Math.round(p.speed * 0.42);
    ctx.textAlign = 'right';
    ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
    ctx.fontVariantNumeric = 'tabular-nums';
    ctx.fillStyle = '#fff';
    ctx.fillText(String(kmh), VIEW_W - 96, 50);
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('km/h', VIEW_W - 24, 50);
    // Position tower, left edge under the bar.
    ctx.textAlign = 'left';
    const order = race.cars.slice().sort((a, b) => a.position - b.position);
    ctx.fillStyle = 'rgba(8,10,12,0.72)';
    rr(ctx, 16, 84, 150, order.length * 26 + 14, 8);
    ctx.fill();
    order.forEach((c, i) => {
      const y = 84 + 22 + i * 26;
      ctx.fillStyle = c.color;
      ctx.fillRect(28, y - 9, 12, 12);
      ctx.font = '700 14px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = c.isPlayer ? '#fff' : 'rgba(255,255,255,0.85)';
      ctx.fillText(`${i + 1}  ${c.name}`, 48, y + 2);
    });
    // Minimap bottom-right.
    drawMinimap(race.track, race.cars, VIEW_W - 240, VIEW_H - 170, 210, 140);
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'left';
    ctx.fillText(race.trackDef.name, VIEW_W - 240, VIEW_H - 176);
    // Center message.
    if (race.message) {
      ctx.textAlign = 'center';
      ctx.font = '800 44px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 6;
      ctx.strokeText(race.message, VIEW_W / 2, 190);
      ctx.fillText(race.message, VIEW_W / 2, 190);
    }
    if (p.wrongWay && race.phase === PHASE.RACING) {
      ctx.textAlign = 'center';
      ctx.font = '800 30px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#ffcf00';
      ctx.fillText('WRONG WAY — TURN AROUND', VIEW_W / 2, 240);
    }
    if (race.paused) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, VIEW_W, VIEW_H);
      ctx.textAlign = 'center';
      ctx.font = '800 54px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
      ctx.font = '400 18px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText('Press P to resume · R to restart', VIEW_W / 2, VIEW_H / 2 + 30);
    }
    // Countdown lights.
    if (race.phase === PHASE.COUNTDOWN) {
      const n = Math.ceil(race.countdownMs / 1000);
      ctx.textAlign = 'center';
      for (let i = 0; i < 3; i++) {
        const lit = 3 - n >= i;
        ctx.fillStyle = lit ? '#ff2e1f' : 'rgba(255,255,255,0.18)';
        ctx.beginPath();
        ctx.arc(VIEW_W / 2 - 70 + i * 70, 300, 30, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.font = '800 64px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#fff';
      ctx.fillText(n > 0 ? String(n) : 'GO', VIEW_W / 2, 420);
    }
    void hudText;
  }

  function button(x, y, w, h, label, active, hover) {
    ctx.fillStyle = active ? ACCENT : hover ? '#2a2e35' : '#17191d';
    rr(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.strokeStyle = active ? ACCENT : 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.font = '700 17px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#fff' : 'rgba(255,255,255,0.9)';
    ctx.fillText(label, x + w / 2, y + h / 2 + 6);
    return { x, y, w, h };
  }

  function drawMenu(race, mouse) {
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    // Decorative track ribbon behind the title.
    ctx.save();
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = '#26292f';
    ctx.lineWidth = 46;
    ctx.beginPath();
    ctx.moveTo(-20, 620);
    ctx.bezierCurveTo(300, 520, 500, 700, 800, 600);
    ctx.bezierCurveTo(1050, 520, 1150, 680, 1320, 600);
    ctx.stroke();
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.font = '800 72px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText('EMBER RIDGE GP', VIEW_W / 2, 130);
    ctx.font = '400 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = ACCENT;
    ctx.fillText('Six cars. Three tracks. One finish line that means something.', VIEW_W / 2, 168);
    // Track select.
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('TRACK', VIEW_W / 2, 218);
    const trackBtns = [];
    race.trackList.forEach((t, i) => {
      const b = button(240 + i * 280, 232, 260, 52, t.name, race.selTrack === i,
        mouse.x >= 240 + i * 280 && mouse.x <= 500 + i * 280 && mouse.y >= 232 && mouse.y <= 284);
      trackBtns.push(b);
    });
    // Car select.
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('CAR', VIEW_W / 2, 318);
    const carBtns = [];
    race.carList.forEach((c, i) => {
      const b = button(240 + i * 280, 332, 260, 52, c.name, race.selCar === i,
        mouse.x >= 240 + i * 280 && mouse.x <= 500 + i * 280 && mouse.y >= 332 && mouse.y <= 384);
      carBtns.push(b);
    });
    // Mode select.
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.fillText('MODE', VIEW_W / 2, 418);
    const modeBtns = [];
    MODES.forEach((m, i) => {
      const b = button(240 + i * 280, 432, 260, 52, m.name, race.selMode === i,
        mouse.x >= 240 + i * 280 && mouse.x <= 500 + i * 280 && mouse.y >= 432 && mouse.y <= 484);
      modeBtns.push(b);
    });
    // Selected car blurb + start.
    const car = race.carList[race.selCar];
    ctx.font = '400 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`${car.name} — ${car.blurb}`, VIEW_W / 2, 522);
    const startBtn = button(VIEW_W / 2 - 130, 548, 260, 58, 'START RACE  [ENTER]', true,
      mouse.x >= VIEW_W / 2 - 130 && mouse.x <= VIEW_W / 2 + 130 && mouse.y >= 548 && mouse.y <= 606);
    ctx.font = '400 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('Arrows / WASD drive · Space drift · P pause · R restart · M mute', VIEW_W / 2, 648);
    return { trackBtns, carBtns, modeBtns, startBtn };
  }

  function drawResults(race, mouse) {
    const r = race.results;
    ctx.fillStyle = 'rgba(8,10,12,0.94)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.font = '800 58px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = r.playerPos === 1 ? '#ffd400' : '#fff';
    ctx.fillText(r.playerPos === 1 ? 'VICTORY' : 'RACE COMPLETE', VIEW_W / 2, 110);
    ctx.font = '400 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`${race.trackDef.name}  ·  ${race.mode.name}`, VIEW_W / 2, 148);
    // Standings table.
    const x0 = VIEW_W / 2 - 300;
    ctx.textAlign = 'left';
    ctx.font = '700 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('POS', x0, 196);
    ctx.fillText('DRIVER', x0 + 70, 196);
    ctx.fillText('BEST LAP', x0 + 300, 196);
    ctx.fillText('TIME', x0 + 440, 196);
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fillRect(x0, 206, 600, 1);
    r.standings.forEach((s, i) => {
      const y = 240 + i * 40;
      ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
      ctx.fontVariantNumeric = 'tabular-nums';
      ctx.fillStyle = s.isPlayer ? '#fff' : 'rgba(255,255,255,0.85)';
      ctx.fillText(`${s.position}`, x0, y);
      ctx.fillStyle = s.color;
      ctx.fillRect(x0 + 52, y - 14, 14, 14);
      ctx.fillStyle = s.isPlayer ? '#fff' : 'rgba(255,255,255,0.85)';
      ctx.fillText(s.name, x0 + 78, y);
      ctx.fillText(fmtMs(s.bestLapMs), x0 + 300, y);
      ctx.fillText(s.totalMs ? fmtMs(s.totalMs) : 'DNF', x0 + 440, y);
    });
    ctx.textAlign = 'center';
    ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText(`FINAL TIME  ${fmtMs(r.playerTime)}    BEST LAP  ${fmtMs(r.playerBest)}` +
      (r.points ? `    POINTS  +${r.points}` : ''), VIEW_W / 2, 500);
    const againBtn = button(VIEW_W / 2 - 280, 540, 260, 56, 'RACE AGAIN  [R]', false,
      mouse.x >= VIEW_W / 2 - 280 && mouse.x <= VIEW_W / 2 - 20 && mouse.y >= 540 && mouse.y <= 596);
    const menuBtn = button(VIEW_W / 2 + 20, 540, 260, 56, 'CHANGE SETUP  [M]', false,
      mouse.x >= VIEW_W / 2 + 20 && mouse.x <= VIEW_W / 2 + 280 && mouse.y >= 540 && mouse.y <= 596);
    ctx.font = '400 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('Enter starts the next race · M returns to the menu', VIEW_W / 2, 648);
    return { againBtn, menuBtn };
  }

  return {
    render(race, cam, mouse, dt) {
      ctx.clearRect(0, 0, VIEW_W, VIEW_H);
      if (race.phase === PHASE.MENU) {
        return { kind: 'menu', hits: drawMenu(race, mouse) };
      }
      const track = race.track;
      // Camera follows the player, clamped to the world.
      const p = race.player;
      const scale = 0.92;
      const cw = VIEW_W / scale;
      const ch = VIEW_H / scale;
      let cx = p ? p.x - cw / 2 : 1200 - cw / 2;
      let cy = p ? p.y - ch / 2 : 800 - ch / 2;
      cx = Math.max(0, Math.min(2400 - cw, cx));
      cy = Math.max(0, Math.min(1600 - ch, cy));
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-cx, -cy);
      ctx.fillStyle = groundPattern(track);
      ctx.fillRect(cx - 40, cy - 40, cw + 80, ch + 80);
      drawTireMarks();
      drawTrack(track, cam);
      spawnEffects(race, dt);
      drawParticles(dt);
      for (const car of race.cars) drawCar(car);
      ctx.restore();
      // Speed lines at high speed (screen space).
      if (p && p.speed > 480 && race.phase === PHASE.RACING) {
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 8; i++) {
          const y = ((i * 97 + Math.floor(performance.now() / 16)) % 720);
          const len = 30 + (p.speed - 480) * 0.25;
          ctx.beginPath();
          ctx.moveTo(60 + (i % 3) * 500, y);
          ctx.lineTo(60 + (i % 3) * 500 + len, y);
          ctx.stroke();
        }
      }
      drawHUD(race);
      if (race.phase === PHASE.RESULTS && race.results) {
        return { kind: 'results', hits: drawResults(race, mouse) };
      }
      return { kind: 'race' };
    },
  };
}
