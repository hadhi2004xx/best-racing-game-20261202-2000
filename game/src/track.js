// Track geometry: closed Catmull-Rom centerline, resampled evenly, with lap gates.
// One job: answer "where am I on the track?" for cars, AI and the renderer.

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

export function buildTrack(def) {
  const pts = def.points;
  const n = pts.length;
  // Dense resample: one point every ~7 px of centerline.
  const dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const segLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(4, Math.round(segLen / 7));
    for (let s = 0; s < steps; s++) {
      dense.push(catmullRom(p0, p1, p2, p3, s / steps));
    }
  }
  // Cumulative distance along the loop.
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const totalLen = cum[dense.length];

  // Gates: one checkpoint every ~1/24 of the lap, gate 0 is the start/finish line.
  const gateCount = 24;
  const gates = [];
  for (let g = 0; g < gateCount; g++) {
    const idx = Math.floor((g / gateCount) * dense.length);
    gates.push(idx);
  }

  function nearest(x, y, hint = 0) {
    // Local search around the last known index first (cars move continuously),
    // then fall back to a full scan so a teleport can never strand a car.
    let best = hint;
    let bestD = Infinity;
    const m = dense.length;
    for (let k = -40; k <= 40; k++) {
      const i = (((hint + k) % m) + m) % m;
      const dx = dense[i][0] - x;
      const dy = dense[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (bestD > 120 * 120) {
      for (let i = 0; i < m; i++) {
        const dx = dense[i][0] - x;
        const dy = dense[i][1] - y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = i; }
      }
    }
    return { index: best, dist: Math.sqrt(bestD) };
  }

  function pointAt(distAlong) {
    // A non-finite distance (NaN from a bad delta) must not poison the AI:
    // fall back to the start line instead of returning NaN coordinates.
    if (!isFinite(distAlong)) return dense[0].slice();
    const d = ((distAlong % totalLen) + totalLen) % totalLen;
    let lo = 0;
    let hi = dense.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] < d) lo = mid + 1; else hi = mid;
    }
    const i = Math.max(0, lo - 1);
    const j = (i + 1) % dense.length;
    const segLen = cum[i + 1] - cum[i] || 1;
    const t = (d - cum[i]) / segLen;
    return [
      dense[i][0] + (dense[j][0] - dense[i][0]) * t,
      dense[i][1] + (dense[j][1] - dense[i][1]) * t,
    ];
  }

  function tangentAt(distAlong) {
    const a = pointAt(distAlong - 4);
    const b = pointAt(distAlong + 4);
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    return [dx / len, dy / len];
  }

  // Curvature ahead: how sharply the track bends in the next stretch.
  function curvatureAhead(distAlong, ahead) {
    const t0 = tangentAt(distAlong);
    const t1 = tangentAt(distAlong + ahead);
    const cross = t0[0] * t1[1] - t0[1] * t1[0];
    const dot = t0[0] * t1[0] + t0[1] * t1[1];
    return Math.atan2(cross, dot);
  }

  return {
    def,
    points: dense,
    cum,
    totalLen,
    gates,
    gateCount,
    halfWidth: def.halfWidth,
    nearest,
    pointAt,
    tangentAt,
    curvatureAhead,
    distAt(index) { return cum[index]; },
    indexAt(distAlong) {
      const d = ((distAlong % totalLen) + totalLen) % totalLen;
      let lo = 0;
      let hi = dense.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] < d) lo = mid + 1; else hi = mid;
      }
      return Math.max(0, lo - 1);
    },
  };
}
