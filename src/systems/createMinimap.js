/**
 * 随玩家移动旋转的半透明灰色小地图（未探索房间不绘制，支持 M 键放大至屏幕中央 / ESC 退出）
 */
const ROOM_RECTS = [
  // B1 初始大厅与北气闸
  { id: 'room1', floor: 'B1', x0: -9.0, x1: 9.0, z0: -9.0, z1: 9.0 },
  { id: 'airlock1', floor: 'B1', x0: -3.0, x1: 3.0, z0: -13.58, z1: -9.0 },
  // B1 吊桥解谜房与出口气闸
  { id: 'room2', floor: 'B1', x0: -12.5, x1: 12.5, z0: -33.58, z1: -13.58 },
  { id: 'exitAirlock', floor: 'B1', x0: -3.0, x1: 3.0, z0: -38.22, z1: -33.58 },
  // 电梯 A（B1 & F1 均可显示）
  { id: 'liftA', floor: 'BOTH', x0: -4.2, x1: 4.2, z0: -46.22, z1: -38.22 },
  // F1 南气闸、大厅、北气闸
  { id: 'f1SouthAirlock', floor: 'F1', x0: -3.0, x1: 3.0, z0: -50.82, z1: -46.22 },
  { id: 'f1Hall', floor: 'F1', x0: -15.0, x1: 15.0, z0: -78.82, z1: -50.82 },
  { id: 'f1NorthAirlock', floor: 'F1', x0: -3.0, x1: 3.0, z0: -83.42, z1: -78.82 },
  // 电梯 B（F1 & B1 均可显示）
  { id: 'liftB', floor: 'BOTH', x0: -4.2, x1: 4.2, z0: -91.42, z1: -83.42 },
  // B1 北气闸与机械深渊大厅
  { id: 'b1NorthAirlock', floor: 'B1', x0: -3.0, x1: 3.0, z0: -96.0, z1: -91.42 },
  { id: 'machineryHall', floor: 'B1', x0: -17.0, x1: 17.0, z0: -127.0, z1: -96.0 },
];

export function createMinimap({ canvas, floorLabelEl, wrapEl }) {
  const ctx = canvas.getContext('2d');
  const discovered = new Set();

  function containsRoom(r, x, y, z, margin = 0.8) {
    if (r.floor === 'B1' && y > 7.5) return false;
    if (r.floor === 'F1' && y < 6.5) return false;
    return x >= r.x0 - margin && x <= r.x1 + margin && z >= r.z0 - margin && z <= r.z1 + margin;
  }

  function updateDiscovery(pos) {
    for (const r of ROOM_RECTS) {
      if (!discovered.has(r.id) && containsRoom(r, pos.x, pos.y, pos.z)) {
        discovered.add(r.id);
      }
    }
  }

  function drawMachineryHallDetails() {
    // 梯形入口平台 + 吊桥浅灰轮廓
    ctx.beginPath();
    ctx.moveTo(-4.5, -96.0);
    ctx.lineTo(4.5, -96.0);
    ctx.lineTo(1.05, -101.0);
    ctx.lineTo(1.05, -127.0);
    ctx.lineTo(-1.05, -127.0);
    ctx.lineTo(-1.05, -101.0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(206, 214, 222, 0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(218, 226, 234, 0.55)';
    ctx.stroke();
  }

  function update(playerPos, heading, expanded = false) {
    if (!ctx || !playerPos || !wrapEl) return;
    updateDiscovery(playerPos);

    const w = Math.max(1, wrapEl.clientWidth);
    const h = Math.max(1, wrapEl.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.round(w * dpr);
    const targetH = Math.round(h * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const curFloor = playerPos.y >= 7.0 ? 'F1' : 'B1';
    if (floorLabelEl && floorLabelEl.textContent !== curFloor) {
      floorLabelEl.textContent = curFloor;
    }

    const cx = w * 0.5;
    const cy = h * 0.5;
    const pxPerMeter = expanded ? 6.8 : 4.4;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(heading);
    ctx.scale(pxPerMeter, pxPerMeter);
    ctx.translate(-playerPos.x, -playerPos.z);

    // 仅绘制当前楼层且已经探索过的房间（未到达的房间绝不绘制）
    const lineW = (expanded ? 1.8 : 1.5) / pxPerMeter;
    ctx.lineWidth = lineW;
    for (const r of ROOM_RECTS) {
      if (!discovered.has(r.id)) continue;
      if (r.floor !== 'BOTH' && r.floor !== curFloor) continue;
      const rw = r.x1 - r.x0;
      const rh = r.z1 - r.z0;
      ctx.fillStyle = r.id === 'liftA' || r.id === 'liftB'
        ? 'rgba(190, 200, 210, 0.20)'
        : 'rgba(175, 184, 194, 0.14)';
      ctx.strokeStyle = 'rgba(222, 230, 238, 0.78)';
      ctx.fillRect(r.x0, r.z0, rw, rh);
      ctx.strokeRect(r.x0, r.z0, rw, rh);

      if (r.id === 'machineryHall') {
        drawMachineryHallDetails();
      }
    }
    ctx.restore();

    // 居中蓝色小箭头（始终朝正上方表示机器人前进方向）
    const arrowScale = expanded ? 1.25 : 1.0;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(arrowScale, arrowScale);
    ctx.beginPath();
    ctx.moveTo(0, -8.5);
    ctx.lineTo(6.2, 7.0);
    ctx.lineTo(0, 3.6);
    ctx.lineTo(-6.2, 7.0);
    ctx.closePath();
    ctx.shadowColor = 'rgba(61, 182, 255, 0.75)';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#3db6ff';
    ctx.fill();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = '#dff5ff';
    ctx.stroke();
    ctx.restore();
  }

  function reset() {
    discovered.clear();
  }

  return { update, reset };
}
