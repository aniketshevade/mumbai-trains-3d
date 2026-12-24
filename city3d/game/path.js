/* The way left to go: drops what lies behind { x, z } and starts the line beside it, in place. Looks only 60 m ahead along
   the way, as a way round the block comes back on the other side of the median. Gives how far off the way it is, in metres. */
export function follow(path, x, z) {
  let off = 1e9, at = 0, px = 0, pz = 0, run = 0;
  for (let i = 0; i + 1 < path.length && run < 60; i++) {
    const [ax, az] = path[i], dx = path[i + 1][0] - ax, dz = path[i + 1][1] - az, l2 = dx * dx + dz * dz || 1;
    const L = Math.sqrt(l2), t = Math.max(0, Math.min(1, (60 - run) / L, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z); if (d < off) { off = d; at = i; px = ax + dx * t; pz = az + dz * t; }
    run += L;
  }
  if (off < 1e9) path.splice(0, at + 1, [px, pz]);
  return off;
}
