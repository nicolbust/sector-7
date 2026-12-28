const tau = Math.PI * 2;
export function ring(c, x, y, r, color, w = 1, ratio = 1, fraction = 1) {
  c.beginPath();
  c.ellipse(x, y, r, r * ratio, 0, -Math.PI / 2, tau * fraction - Math.PI / 2);
  c.strokeStyle = color;
  c.lineWidth = w;
  c.stroke();
}
export function disk(c, x, y, r, col) {
  c.fillStyle = col;
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fill();
}
export function line(c, a, b, col, w = 1) {
  c.beginPath();
  c.moveTo(...a);
  c.lineTo(...b);
  c.strokeStyle = col;
  c.lineWidth = w;
  c.stroke();
}
