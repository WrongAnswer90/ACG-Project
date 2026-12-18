/**
 * Procedural branching fractal lightning Canvas 2D overlay for the battery bay.
 */
export function createBatteryArcFx(canvas, { getEndpoints } = {}) {
  const ctx = canvas.getContext('2d');
  let activeTime = 0;
  let duration = 0.65;
  let frameTimer = 0;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  function buildBoltPoints(x1, y1, x2, y2, displace, minSeg = 6) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < minSeg || displace < 1.2) {
      return [[x1, y1], [x2, y2]];
    }
    const nx = -dy / len;
    const ny = dx / len;
    const offset = (Math.random() - 0.5) * displace;
    const mx = (x1 + x2) * 0.5 + nx * offset;
    const my = (y1 + y2) * 0.5 + ny * offset;
    const left = buildBoltPoints(x1, y1, mx, my, displace * 0.55, minSeg);
    const right = buildBoltPoints(mx, my, x2, y2, displace * 0.55, minSeg);
    return left.slice(0, -1).concat(right);
  }

  function strokeBolt(points, width, alpha, isBranch = false) {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i][0], points[i][1]);
    }

    // 外层青色电晕辉光
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = `rgba(55, 235, 255, ${0.95 * alpha})`;
    ctx.shadowBlur = isBranch ? 8 : 16;
    ctx.strokeStyle = `rgba(70, 238, 255, ${0.55 * alpha})`;
    ctx.lineWidth = width * 2.6;
    ctx.stroke();

    // 内部白炽核心
    ctx.shadowBlur = 4;
    ctx.strokeStyle = `rgba(235, 252, 255, ${0.95 * alpha})`;
    ctx.lineWidth = width;
    ctx.stroke();
    ctx.restore();
  }

  function drawFrame(alpha) {
    resize();
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (alpha <= 0.01) return;

    const boltCount = getEndpoints ? 1 : 3;
    for (let b = 0; b < boltCount; b++) {
      let x1;
      let y1;
      let x2;
      let y2;
      let displace;
      if (getEndpoints) {
        const [start, end] = getEndpoints(w, h);
        x1 = start[0] + (Math.random() - 0.5) * 8;
        y1 = start[1] + (Math.random() - 0.5) * 8;
        x2 = end[0] + (Math.random() - 0.5) * 8;
        y2 = end[1] + (Math.random() - 0.5) * 8;
        displace = Math.hypot(x2 - x1, y2 - y1) * 0.045;
      } else {
        y1 = h * (0.28 + Math.random() * 0.58);
        y2 = h * (0.25 + Math.random() * 0.62);
        x1 = w * (0.04 + Math.random() * 0.14);
        x2 = w * (0.82 + Math.random() * 0.14);
        displace = h * 0.28;
      }
      const pts = buildBoltPoints(x1, y1, x2, y2, displace, 7);
      strokeBolt(pts, getEndpoints ? 1.5 : 1.4, alpha, false);

      // 分叉细电弧
      const branchCount = getEndpoints ? 2 : 2 + Math.floor(Math.random() * 2);
      for (let f = 0; f < branchCount; f++) {
        const idx = Math.floor(pts.length * (0.2 + Math.random() * 0.6));
        const [bx, by] = pts[idx];
        const angle = (Math.random() - 0.5) * Math.PI * 0.85;
        const dist = getEndpoints ? (100 + Math.random() * 26) : (w * (0.12 + Math.random() * 0.16));
        const ex = bx + Math.cos(angle) * dist * (Math.random() < 0.5 ? 1 : -1);
        const ey = by + Math.sin(angle) * dist;
        const branchPts = buildBoltPoints(bx, by, ex, ey, getEndpoints ? 12 : h * 0.12, 5);
        strokeBolt(branchPts, 0.75, alpha * 0.78, true);
      }
    }
  }

  function trigger(len = 0.65) {
    duration = len;
    activeTime = len;
    frameTimer = 0;
    drawFrame(1);
  }

  function update(deltaTime) {
    if (activeTime <= 0) return;
    activeTime = Math.max(0, activeTime - deltaTime);
    if (activeTime === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    frameTimer += deltaTime;
    // 以 ~24fps 重绘随机分形电弧，体现真实高频电火花跳动
    if (frameTimer >= 0.04) {
      frameTimer = 0;
      const alpha = Math.pow(activeTime / duration, 0.75);
      drawFrame(alpha);
    }
  }

  return { trigger, update };
}
