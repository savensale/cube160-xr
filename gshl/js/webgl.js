// WebGL2 renderer: attributes in textures, splats sorted on the CPU.
import { ROW } from "./decoder.js";
import { GL_FRAGMENT, GL_VERTEX } from "./shaders.js";

const TEXTURES = ["u_tex_pos_op", "u_tex_sc_r", "u_tex_rot", "u_tex_dc_gb", "u_tex_sh"];
const SH_LAYERS = 12;

export class WebGLRenderer {
  static name = "WebGL2";

  static create(canvas) {
    const gl = canvas.getContext("webgl2", { antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" });
    return gl && new WebGLRenderer(canvas, gl);
  }

  constructor(canvas, gl) {
    this.canvas = canvas;
    this.gl = gl;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, GL_VERTEX], [gl.FRAGMENT_SHADER, GL_FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    this.uniform = (name) => gl.getUniformLocation(program, name);
    TEXTURES.forEach((name, unit) => gl.uniform1i(this.uniform(name), unit));
    gl.uniform1i(this.uniform("u_tex_w"), ROW);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const quad = gl.getAttribLocation(program, "a_quad");
    gl.enableVertexAttribArray(quad);
    gl.vertexAttribPointer(quad, 2, gl.FLOAT, false, 0, 0);
    this.indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.indexBuffer);
    const index = gl.getAttribLocation(program, "a_idx");
    gl.enableVertexAttribArray(index);
    gl.vertexAttribIPointer(index, 1, gl.UNSIGNED_INT, 0, 0);
    gl.vertexAttribDivisor(index, 1);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.textures = [];
    this.buckets = new Uint32Array(65536);
    this.count = 0;
  }

  allocate(header) {
    const gl = this.gl;
    const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (header.rows > limit) throw new Error(`too many splats for WebGL2 on this device (${header.splats})`);
    this.textures.forEach((t) => gl.deleteTexture(t));
    this.hasSh = header.shDegree > 0;
    this.textures = TEXTURES.map((_, unit) => {
      const array = unit === 4;
      const target = array ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D;
      const t = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(target, t);
      if (array) gl.texStorage3D(target, 1, gl.RGBA8_SNORM, this.hasSh ? ROW : 1, this.hasSh ? header.rows : 1, SH_LAYERS);
      else gl.texStorage2D(target, 1, gl.RGBA32F, ROW, header.rows);
      gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      return t;
    });
    this.positions = new Float32Array(header.splats * 3);
    this.texel = new Uint32Array(header.splats);
    this.sorted = new Uint32Array(header.splats);
    this.keys = new Uint16Array(header.splats);
    this.count = 0;
  }

  upload(chunk, { row }) {
    const gl = this.gl;
    const rows = chunk.texels / ROW;
    [chunk.posOpacity, chunk.scaleRed, chunk.rotation, chunk.greenBlue].forEach((data, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, ROW, rows, gl.RGBA, gl.FLOAT, data);
    });
    if (chunk.sh.length) {
      gl.activeTexture(gl.TEXTURE4);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, row, 0, ROW, rows, SH_LAYERS, gl.RGBA, gl.BYTE, chunk.sh);
    }
    this.positions.set(chunk.positions, this.count * 3);
    for (let i = 0; i < chunk.splats; i++) this.texel[this.count + i] = row * ROW + i;
    this.count += chunk.splats;
  }

  /** Counting sort by quantised depth, far to near. */
  #sort(view, first, n) {
    const { positions, keys, buckets, texel, sorted, gl } = this;
    const [a, b, c] = [view[2], view[6], view[10]];
    const depth = (i) => a * positions[i * 3] + b * positions[i * 3 + 1] + c * positions[i * 3 + 2];
    let [min, max] = [Infinity, -Infinity];
    for (let i = first; i < first + n; i++) {
      const z = depth(i);
      if (z < min) min = z;
      if (z > max) max = z;
    }
    const scale = 65535 / Math.max(max - min, 1e-6);
    buckets.fill(0);
    for (let i = 0; i < n; i++) {
      const key = ((max - depth(first + i)) * scale) | 0;
      keys[i] = key;
      buckets[key]++;
    }
    for (let k = 0, sum = 0; k < 65536; k++) {
      const size = buckets[k];
      buckets[k] = sum;
      sum += size;
    }
    for (let i = 0; i < n; i++) sorted[buckets[keys[i]]++] = texel[first + i];
    gl.bufferData(gl.ARRAY_BUFFER, sorted.subarray(0, n), gl.DYNAMIC_DRAW);
  }

  render({ view, eye, focal, shDegree, first, count, moved }) {
    const { gl, canvas } = this;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!count) return;
    if (moved) this.#sort(view, first, count);
    gl.uniformMatrix4fv(this.uniform("u_view"), false, view);
    gl.uniform3f(this.uniform("u_cam_pos"), ...eye);
    gl.uniform1i(this.uniform("u_sh_deg"), this.hasSh ? shDegree : 0);
    gl.uniform2f(this.uniform("u_focal"), focal, focal);
    gl.uniform2f(this.uniform("u_viewport"), canvas.width, canvas.height);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  }
}
