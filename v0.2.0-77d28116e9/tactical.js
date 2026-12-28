// One projection for the chapter preview, battlefield radar and its viewport.
// The map's own coordinates include buildings, terrain and every road junction.
export function missionTargets(map, ids) {
  if (!ids) return new Set();
  return new Set(ids.length ? ids : [map.bases.find((b) => b.team === 2).sector]);
}

const palettes = {
  grove: ['#305344', '#132d2c', '#688566'],
  frost: ['#3a5d75', '#18324b', '#90c5d4'],
  caldera: ['#594343', '#241e29', '#ad6446'],
};
const sides = ['#e1e6dd', '#ff7164', '#58d1ff'];

export function drawPlan(canvas, map, targets, state) {
  const [width, height] = map.size;
  canvas.height = Math.round(canvas.width * height / width);
  const c = canvas.getContext('2d');
  // Use the same marker sizes relative to the board at both resolutions.
  const scale = canvas.width / 480;
  c.scale(scale, scale);
  const px = 480 / width;
  const [ground, rock, rim] = palettes[map.id] ?? ['#544b43', '#302827', '#937355'];
  const sectors = new Map((state?.sectors ?? map.sectors).map((s) => [s.id, s]));
  const polygon = (points) => {
    c.beginPath();
    for (const [x, y] of points) c.lineTo(x * px, y * px);
    c.closePath();
  };
  c.fillStyle = ground;
  c.fillRect(0, 0, 480, canvas.height / scale);
  c.lineJoin = 'round';
  for (const sector of map.sectors) {
    polygon(sector.boundary);
    const owner = sectors.get(sector.id).owner;
    c.fillStyle = ['#0000', '#c62425a6', '#037dcc96'][owner];
    c.fill();
    c.strokeStyle = '#cde3ec52';
    c.lineWidth = 1.2;
    c.stroke();
  }
  for (const road of map.roads) {
    c.beginPath();
    for (const id of road) {
      const [x, y] = sectors.get(id).point;
      c.lineTo(x * px, y * px);
    }
    c.strokeStyle = '#08172175';
    c.lineWidth = 7;
    c.stroke();
    c.strokeStyle = '#ecdeb478';
    c.lineWidth = 3;
    c.stroke();
  }
  for (const [l, t, r, b] of map.rocks) {
    const d = Math.min(1.8, (r - l) / 3, (b - t) / 3);
    polygon([[l, t + d], [l + d, t], [r, t], [r, b - d], [r - d, b], [l, b]]);
    c.fillStyle = rock;
    c.fill();
    c.lineWidth = 1.2;
    c.strokeStyle = rim;
    c.stroke();
  }
  for (const [i, [l, t, r, b]] of map.walls.entries()) {
    if (state && !state.walls[i]) continue;
    c.fillStyle = '#412919';
    c.fillRect(l * px, t * px, (r - l) * px, (b - t) * px);
    c.save();
    c.beginPath();
    c.rect(l * px, t * px, (r - l) * px, (b - t) * px);
    c.clip();
    c.beginPath();
    for (let x = l * px; x < (r + b - t) * px; x += 7) {
      c.moveTo(x, t * px);
      c.lineTo(x - (b - t) * px, b * px);
    }
    c.strokeStyle = '#f6a855';
    c.lineWidth = 3;
    c.stroke();
    c.restore();
  }
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (const [i, [id, [x, y]]] of map.workshops.entries()) {
    c.font = 'bold 20px Arial';
    c.fillStyle = sides[sectors.get(id).owner];
    c.fillText(state?.workshops[i].hp === 0 ? '×' : '+', x * px, y * px);
  }
  for (const { id, point, exit } of map.sectors) {
    const hq = map.bases.some((b) => b.sector === id);
    const owner = sectors.get(id).owner;
    const ruins = state?.factories.some((f) => f.sector === id && !f.hp);
    const target = targets.has(id);
    c.save();
    c.translate(point[0] * px, point[1] * px);
    if (target) {
      c.beginPath();
      c.arc(0, 0, 22, 0, Math.PI * 2);
      c.strokeStyle = '#ffca37';
      c.lineWidth = 4;
      c.stroke();
    }
    c.beginPath();
    if (hq) {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI * (i / 3 - 0.5);
        c.lineTo(17 * Math.cos(a), 17 * Math.sin(a));
      }
      c.closePath();
    } else if (exit) c.roundRect(-13, -13, 26, 26, 3);
    else c.arc(0, 0, 14, 0, Math.PI * 2);
    c.fillStyle = hq ? sides[owner] : '#0a1927';
    c.fill();
    c.strokeStyle = hq ? '#fff' : sides[owner];
    c.lineWidth = 2.5;
    c.stroke();
    c.fillStyle = hq ? '#0a1927' : ruins ? '#ffbd81' : '#fff';
    c.font = (id > 9 ? '15' : '18') + 'px Russo';
    c.fillText(ruins ? '×' : id, 0, 1.5);
    c.restore();
  }
}
