// Orbit camera. World coordinates follow 3DGS/COLMAP scenes: y usually points down.

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, s) => a.map((v) => v * s);
const add = (a, b) => a.map((v, i) => v + b[i]);
const unit = (a) => scale(a, 1 / (Math.hypot(...a) || 1));

export class OrbitCamera {
  /** `eye` and `target` are points, `down` is the direction of gravity. */
  constructor({ eye, target, down = [0, 1, 0] }) {
    this.home = { eye, target, down };
    this.reset();
  }

  reset() {
    const { eye, target, down } = this.home;
    this.target = [...target];
    this.down = unit(down);
    const back = add(eye, scale(target, -1));
    this.distance = Math.hypot(...back);
    const b = unit(back);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, -dot(b, this.down))));
    // Horizontal axes; yaw 0 looks from the home position.
    this.axisZ = unit(add(b, scale(this.down, -dot(b, this.down))));
    this.axisX = cross(this.axisZ, this.down);
    this.yaw = 0;
  }

  orbit(dx, dy) {
    this.yaw += dx;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy));
  }

  zoom(factor) {
    this.distance = Math.max(0.05, Math.min(500, this.distance * factor));
  }

  /** Moves the target in the image plane by a fraction of the distance. */
  pan(dx, dy) {
    const { right, down } = this.matrices();
    this.target = add(this.target, add(scale(right, -dx * this.distance), scale(down, -dy * this.distance)));
  }

  matrices() {
    const h = Math.cos(this.pitch);
    const out = add(
      add(scale(this.axisZ, h * Math.cos(this.yaw)), scale(this.axisX, h * Math.sin(this.yaw))),
      scale(this.down, -Math.sin(this.pitch)),
    );
    const eye = add(this.target, scale(out, this.distance));
    const forward = scale(out, -1);
    const right = unit(cross(this.down, forward));
    const down = cross(forward, right);
    const view = new Float32Array(16);
    [right, down, forward].forEach((axis, r) => {
      for (let c = 0; c < 3; c++) view[c * 4 + r] = axis[c];
      view[12 + r] = -dot(axis, eye);
    });
    view[15] = 1;
    return { view, eye, right, down };
  }
}

/** A reasonable starting point for an unknown scene, from the positions of its first splats. */
export function frameSplats(positions) {
  const n = positions.length / 3;
  const step = Math.max(1, Math.floor(n / 5000));
  const axis = (k) => {
    const v = [];
    for (let i = 0; i < n; i += step) v.push(positions[i * 3 + k]);
    v.sort((a, b) => a - b);
    const at = (q) => v[Math.floor(q * (v.length - 1))];
    return { mid: at(0.5), size: at(0.8) - at(0.2) };
  };
  const [x, y, z] = [axis(0), axis(1), axis(2)];
  const target = [x.mid, y.mid, z.mid];
  const r = Math.max(x.size, y.size, z.size, 0.1) * 1.4;
  return { target, eye: [target[0], target[1] - 0.35 * r, target[2] - r] };
}
