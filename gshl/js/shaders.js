// Projection, spherical harmonics and blending follow the 3DGS reference implementation; the CPU
// renderer in crates/gshl-eval does the same.

export const GL_VERTEX = `#version 300 es
precision highp float;
precision highp int;
in vec2 a_quad;
in uint a_idx;

uniform highp sampler2D u_tex_pos_op;
uniform highp sampler2D u_tex_sc_r;
uniform highp sampler2D u_tex_rot;
uniform highp sampler2D u_tex_dc_gb;
uniform highp sampler2DArray u_tex_sh;
uniform int u_tex_w;
uniform int u_sh_deg;
uniform mat4 u_view;
uniform vec3 u_cam_pos;
uniform vec2 u_focal;
uniform vec2 u_viewport;

const float MAX_RADIUS = 1024.0;

out vec2 v_quad;
out vec4 v_color;

ivec2 texCoord(uint idx) {
  int i = int(idx);
  return ivec2(i % u_tex_w, i / u_tex_w);
}

mat3 quatToMat3(vec4 q) {
  float r = q.x, x = q.y, y = q.z, z = q.w;
  return mat3(
    1.0 - 2.0*(y*y + z*z), 2.0*(x*y + r*z),       2.0*(x*z - r*y),
    2.0*(x*y - r*z),       1.0 - 2.0*(x*x + z*z), 2.0*(y*z + r*x),
    2.0*(x*z + r*y),       2.0*(y*z - r*x),       1.0 - 2.0*(x*x + y*y)
  );
}

vec3 evalSh(ivec2 tc, vec3 dc, float range, vec3 dir) {
  const float C0 = 0.28209479177;
  vec3 rgb = C0 * dc;
  if (u_sh_deg > 0) {
    float x = dir.x, y = dir.y, z = dir.z;
    float xx = x * x, yy = y * y, zz = z * z;
    float xy = x * y, yz = y * z, xz = x * z;

    const float C1 = 0.48860251190;
    const float C2_0 =  1.09254843059;
    const float C2_1 = -1.09254843059;
    const float C2_2 =  0.31539156525;
    const float C2_3 = -1.09254843059;
    const float C2_4 =  0.54627421530;

    vec4 b0 = vec4(-C1 * y, C1 * z, -C1 * x, (u_sh_deg >= 2) ? (C2_0 * xy) : 0.0);
    vec3 sh_add = vec3(
      dot(b0, texelFetch(u_tex_sh, ivec3(tc, 0), 0)),
      dot(b0, texelFetch(u_tex_sh, ivec3(tc, 4), 0)),
      dot(b0, texelFetch(u_tex_sh, ivec3(tc, 8), 0))
    );

    if (u_sh_deg >= 2) {
      vec4 b1 = vec4(C2_1 * yz, C2_2 * (2.0*zz - xx - yy), C2_3 * xz, C2_4 * (xx - yy));
      sh_add += vec3(
        dot(b1, texelFetch(u_tex_sh, ivec3(tc, 1), 0)),
        dot(b1, texelFetch(u_tex_sh, ivec3(tc, 5), 0)),
        dot(b1, texelFetch(u_tex_sh, ivec3(tc, 9), 0))
      );
    }

    if (u_sh_deg >= 3) {
      const float C3_0 = -0.59004358993;
      const float C3_1 =  2.89061144264;
      const float C3_2 = -0.45704579946;
      const float C3_3 =  0.37317633259;
      const float C3_4 = -0.45704579946;
      const float C3_5 =  1.44530572132;
      const float C3_6 = -0.59004358993;

      vec4 b2 = vec4(
        C3_0 * y * (3.0*xx - yy),
        C3_1 * xy * z,
        C3_2 * y * (4.0*zz - xx - yy),
        C3_3 * z * (2.0*zz - 3.0*xx - 3.0*yy)
      );
      vec4 b3 = vec4(
        C3_4 * x * (4.0*zz - xx - yy),
        C3_5 * z * (xx - yy),
        C3_6 * x * (xx - 3.0*yy),
        0.0
      );
      sh_add += vec3(
        dot(b2, texelFetch(u_tex_sh, ivec3(tc, 2), 0)) + dot(b3, texelFetch(u_tex_sh, ivec3(tc, 3), 0)),
        dot(b2, texelFetch(u_tex_sh, ivec3(tc, 6), 0)) + dot(b3, texelFetch(u_tex_sh, ivec3(tc, 7), 0)),
        dot(b2, texelFetch(u_tex_sh, ivec3(tc, 10), 0)) + dot(b3, texelFetch(u_tex_sh, ivec3(tc, 11), 0))
      );
    }
    rgb += range * sh_add;
  }
  return max(rgb + 0.5, 0.0);
}

void main() {
  ivec2 tc = texCoord(a_idx);
  vec4 pos_op = texelFetch(u_tex_pos_op, tc, 0);
  vec4 sc_r = texelFetch(u_tex_sc_r, tc, 0);
  vec4 rot = texelFetch(u_tex_rot, tc, 0);
  vec4 dc_gb = texelFetch(u_tex_dc_gb, tc, 0);

  vec4 cam = u_view * vec4(pos_op.xyz, 1.0);
  if (cam.z <= 0.2) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float alpha = 1.0 / (1.0 + exp(-pos_op.w));
  if (alpha < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  vec3 s = exp(clamp(sc_r.xyz, -14.0, 8.0));
  mat3 R = quatToMat3(normalize(rot));
  mat3 M = mat3(R[0]*s.x, R[1]*s.y, R[2]*s.z);
  mat3 Sigma = M * transpose(M);

  mat3 W = mat3(u_view);
  float invz = 1.0 / cam.z;
  float tx = cam.x * invz;
  float ty = cam.y * invz;
  float limx = 1.3 * (u_viewport.x * 0.5) / u_focal.x;
  float limy = 1.3 * (u_viewport.y * 0.5) / u_focal.y;
  tx = clamp(tx, -limx, limx) * cam.z;
  ty = clamp(ty, -limy, limy) * cam.z;

  mat3 J = mat3(
    u_focal.x * invz, 0.0, 0.0,
    0.0, u_focal.y * invz, 0.0,
    -u_focal.x * tx * invz * invz, -u_focal.y * ty * invz * invz, 0.0
  );
  mat3 T = J * W;
  mat3 cov2d = T * Sigma * transpose(T);
  float a = cov2d[0][0] + 0.3;
  float b = cov2d[0][1];
  float c = cov2d[1][1] + 0.3;
  float det = a * c - b * b;
  if (det <= 1e-8) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }

  float mid = 0.5 * (a + c);
  float disc = sqrt(max(0.1, mid * mid - det));
  float l1 = mid + disc;
  float l2 = max(0.1, mid - disc);
  vec2 eig1 = normalize(vec2(b, l1 - a + 1e-7));
  if (abs(b) < 1e-6 && a >= c) eig1 = vec2(1.0, 0.0);
  vec2 eig2 = vec2(-eig1.y, eig1.x);

  vec2 center_px = vec2(u_focal.x * cam.x * invz, u_focal.y * cam.y * invz);
  vec2 offset_px = a_quad.x * eig1 * min(sqrt(l1) * 3.0, MAX_RADIUS)
                 + a_quad.y * eig2 * min(sqrt(l2) * 3.0, MAX_RADIUS);
  vec2 ndc = (center_px + offset_px) / (u_viewport * 0.5);
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_quad = a_quad * 3.0;

  vec3 view_dir = normalize(pos_op.xyz - u_cam_pos);
  vec3 rgb = evalSh(tc, vec3(sc_r.w, dc_gb.x, dc_gb.y), dc_gb.z, view_dir);
  v_color = vec4(rgb, alpha);
}
`;

export const GL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_quad;
in vec4 v_color;
out vec4 fragColor;
void main() {
  float r2 = dot(v_quad, v_quad);
  if (r2 > 9.0) discard;
  float alpha = min(0.99, v_color.a * exp(-0.5 * r2));
  if (alpha < 0.004) discard;
  fragColor = vec4(v_color.rgb * alpha, alpha);
}
`;

export const WGSL_SORT = `
struct DepthUniforms {
  view: mat4x4<f32>,
  count: u32,
  baseOffset: u32,
  _pad0: u32,
  _pad1: u32,
};

struct PassUniforms {
  count: u32,
  numBlocks: u32,
  shift: u32,
  totalBins: u32,
  numScanBlocks: u32,
  _pad0: u32,
  _pad1: u32,
  _pad2: u32,
};

// Depth keys: a 16-bit float, inverted so that far splats come first.
@group(0) @binding(0) var<uniform> uDepth: DepthUniforms;
@group(0) @binding(1) var<storage, read> posOp: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> keysOut0: array<u32>;
@group(0) @binding(3) var<storage, read_write> valsOut0: array<u32>;

@compute @workgroup_size(128)
fn cs_depth(@builtin(global_invocation_id) gid3: vec3<u32>) {
  let gid = gid3.x;
  if (gid >= uDepth.count) { return; }
  let idx = uDepth.baseOffset + gid;
  let p = posOp[idx].xyz;
  let z = (uDepth.view * vec4<f32>(p, 1.0)).z;
  // 4 exponent and 12 mantissa bits cover depths from 1/16 to 4096.
  let bits = bitcast<u32>(clamp(z, 0.0625, 4095.0)) - 0x3d800000u;
  keysOut0[gid] = 0xffffu - (bits >> 11u);
  valsOut0[gid] = idx;
}

// Histogram of one digit per block of 128 splats, stored digit by digit.
@group(0) @binding(0) var<uniform> uPass: PassUniforms;
@group(0) @binding(1) var<storage, read> keysIn: array<u32>;
@group(0) @binding(2) var<storage, read_write> blockHists: array<u32>;

var<workgroup> wgHist: array<atomic<u32>, 16>;

@compute @workgroup_size(128)
fn cs_hist(
  @builtin(workgroup_id) wg3: vec3<u32>,
  @builtin(local_invocation_id) lid3: vec3<u32>
) {
  let wg = wg3.x;
  let lid = lid3.x;
  if (lid < 16u) { atomicStore(&wgHist[lid], 0u); }
  workgroupBarrier();
  let gid = wg * 128u + lid;
  if (gid < uPass.count) {
    let d = (keysIn[gid] >> uPass.shift) & 15u;
    atomicAdd(&wgHist[d], 1u);
  }
  workgroupBarrier();
  if (lid < 16u) {
    blockHists[lid * uPass.numBlocks + wg] = atomicLoad(&wgHist[lid]);
  }
}

// Exclusive prefix sum (Blelloch) in two levels of 1024, enough for 2^20 bins or 8.3 million splats.
@group(0) @binding(0) var<uniform> uScan: PassUniforms;
@group(0) @binding(1) var<storage, read_write> scanData: array<u32>;
@group(0) @binding(2) var<storage, read_write> partSums: array<u32>;

var<workgroup> sdata: array<u32, 256>;

@compute @workgroup_size(256)
fn cs_scan_blocks(
  @builtin(workgroup_id) wg3: vec3<u32>,
  @builtin(local_invocation_id) lid3: vec3<u32>
) {
  let wg = wg3.x;
  let lid = lid3.x;
  let base = wg * 1024u + lid * 4u;
  let n = uScan.totalBins;
  let v0 = select(0u, scanData[base + 0u], base + 0u < n);
  let v1 = select(0u, scanData[base + 1u], base + 1u < n);
  let v2 = select(0u, scanData[base + 2u], base + 2u < n);
  let v3 = select(0u, scanData[base + 3u], base + 3u < n);
  let s0 = v0;
  let s1 = s0 + v1;
  let s2 = s1 + v2;
  let s3 = s2 + v3;
  sdata[lid] = s3;

  var offset = 1u;
  for (var d = 128u; d > 0u; d >>= 1u) {
    workgroupBarrier();
    if (lid < d) {
      let ai = offset * (2u * lid + 1u) - 1u;
      let bi = offset * (2u * lid + 2u) - 1u;
      sdata[bi] += sdata[ai];
    }
    offset <<= 1u;
  }
  if (lid == 0u) {
    partSums[wg] = sdata[255u];
    sdata[255u] = 0u;
  }
  for (var d = 1u; d < 256u; d <<= 1u) {
    offset >>= 1u;
    workgroupBarrier();
    if (lid < d) {
      let ai = offset * (2u * lid + 1u) - 1u;
      let bi = offset * (2u * lid + 2u) - 1u;
      let t = sdata[ai];
      sdata[ai] = sdata[bi];
      sdata[bi] += t;
    }
  }
  workgroupBarrier();
  let pref = sdata[lid];
  if (base + 0u < n) { scanData[base + 0u] = pref; }
  if (base + 1u < n) { scanData[base + 1u] = pref + s0; }
  if (base + 2u < n) { scanData[base + 2u] = pref + s1; }
  if (base + 3u < n) { scanData[base + 3u] = pref + s2; }
}

@compute @workgroup_size(256)
fn cs_scan_part(@builtin(local_invocation_id) lid3: vec3<u32>) {
  let lid = lid3.x;
  let base = lid * 4u;
  let n = uScan.numScanBlocks;
  let v0 = select(0u, partSums[base + 0u], base + 0u < n);
  let v1 = select(0u, partSums[base + 1u], base + 1u < n);
  let v2 = select(0u, partSums[base + 2u], base + 2u < n);
  let v3 = select(0u, partSums[base + 3u], base + 3u < n);
  let s0 = v0;
  let s1 = s0 + v1;
  let s2 = s1 + v2;
  let s3 = s2 + v3;
  sdata[lid] = s3;

  var offset = 1u;
  for (var d = 128u; d > 0u; d >>= 1u) {
    workgroupBarrier();
    if (lid < d) {
      let ai = offset * (2u * lid + 1u) - 1u;
      let bi = offset * (2u * lid + 2u) - 1u;
      sdata[bi] += sdata[ai];
    }
    offset <<= 1u;
  }
  if (lid == 0u) { sdata[255u] = 0u; }
  for (var d = 1u; d < 256u; d <<= 1u) {
    offset >>= 1u;
    workgroupBarrier();
    if (lid < d) {
      let ai = offset * (2u * lid + 1u) - 1u;
      let bi = offset * (2u * lid + 2u) - 1u;
      let t = sdata[ai];
      sdata[ai] = sdata[bi];
      sdata[bi] += t;
    }
  }
  workgroupBarrier();
  let pref = sdata[lid];
  if (base + 0u < n) { partSums[base + 0u] = pref; }
  if (base + 1u < n) { partSums[base + 1u] = pref + s0; }
  if (base + 2u < n) { partSums[base + 2u] = pref + s1; }
  if (base + 3u < n) { partSums[base + 3u] = pref + s2; }
}

@compute @workgroup_size(256)
fn cs_add_part(
  @builtin(workgroup_id) wg3: vec3<u32>,
  @builtin(local_invocation_id) lid3: vec3<u32>
) {
  let wg = wg3.x;
  let addv = partSums[wg];
  if (addv == 0u) { return; }
  let base = wg * 1024u + lid3.x * 4u;
  let n = uScan.totalBins;
  if (base + 0u < n) { scanData[base + 0u] += addv; }
  if (base + 1u < n) { scanData[base + 1u] += addv; }
  if (base + 2u < n) { scanData[base + 2u] += addv; }
  if (base + 3u < n) { scanData[base + 3u] += addv; }
}

// Stable scatter; ranks within a block come from a 128-bit ballot per digit.
@group(0) @binding(0) var<uniform> uScat: PassUniforms;
@group(0) @binding(1) var<storage, read> sKeysIn: array<u32>;
@group(0) @binding(2) var<storage, read> sValsIn: array<u32>;
@group(0) @binding(3) var<storage, read> sBlockOffs: array<u32>;
@group(0) @binding(4) var<storage, read_write> sKeysOut: array<u32>;
@group(0) @binding(5) var<storage, read_write> sValsOut: array<u32>;

var<workgroup> ballot: array<atomic<u32>, 64>;
var<workgroup> wgBase: array<u32, 16>;

@compute @workgroup_size(128)
fn cs_scatter(
  @builtin(workgroup_id) wg3: vec3<u32>,
  @builtin(local_invocation_id) lid3: vec3<u32>
) {
  let wg = wg3.x;
  let lid = lid3.x;
  if (lid < 64u) { atomicStore(&ballot[lid], 0u); }
  if (lid < 16u) { wgBase[lid] = sBlockOffs[lid * uScat.numBlocks + wg]; }
  workgroupBarrier();

  let gid = wg * 128u + lid;
  let valid = gid < uScat.count;
  var k = 0u;
  var v = 0u;
  var d = 0u;
  if (valid) {
    k = sKeysIn[gid];
    v = sValsIn[gid];
    d = (k >> uScat.shift) & 15u;
    atomicOr(&ballot[d * 4u + (lid >> 5u)], 1u << (lid & 31u));
  }
  workgroupBarrier();

  if (valid) {
    let wIdx = lid >> 5u;
    let bitMask = (1u << (lid & 31u)) - 1u;
    var rank = 0u;
    if (wIdx > 0u) { rank += countOneBits(atomicLoad(&ballot[d * 4u + 0u])); }
    if (wIdx > 1u) { rank += countOneBits(atomicLoad(&ballot[d * 4u + 1u])); }
    if (wIdx > 2u) { rank += countOneBits(atomicLoad(&ballot[d * 4u + 2u])); }
    rank += countOneBits(atomicLoad(&ballot[d * 4u + wIdx]) & bitMask);
    let dst = wgBase[d] + rank;
    sKeysOut[dst] = k;
    sValsOut[dst] = v;
  }
}
`;

export const WGSL_RENDER = `
const MAX_RADIUS = 1024.0;

struct RenderUniforms {
  view: mat4x4<f32>,
  eye: vec4<f32>,
  focalVp: vec4<f32>,       // xy = focal, zw = viewport
  params: vec4<u32>,        // x = sh_deg, y = has_sh
};

@group(0) @binding(0) var<uniform> u: RenderUniforms;
@group(0) @binding(1) var<storage, read> sortedVals: array<u32>;
@group(0) @binding(2) var<storage, read> bufPosOp: array<vec4<f32>>;
@group(0) @binding(3) var<storage, read> bufScR: array<vec4<f32>>;
@group(0) @binding(4) var<storage, read> bufRot: array<vec4<f32>>;
@group(0) @binding(5) var<storage, read> bufDcGB: array<vec4<f32>>;
@group(0) @binding(6) var<storage, read> bufSh: array<u32>;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) quad: vec2<f32>,
  @location(1) color: vec4<f32>,
};

fn quatToMat3(q: vec4<f32>) -> mat3x3<f32> {
  let r = q.x; let x = q.y; let y = q.z; let z = q.w;
  return mat3x3<f32>(
    vec3<f32>(1.0 - 2.0*(y*y + z*z), 2.0*(x*y + r*z),       2.0*(x*z - r*y)),
    vec3<f32>(2.0*(x*y - r*z),       1.0 - 2.0*(x*x + z*z), 2.0*(y*z + r*x)),
    vec3<f32>(2.0*(x*z + r*y),       2.0*(y*z - r*x),       1.0 - 2.0*(x*x + y*y))
  );
}

fn evalSh(idx: u32, dc: vec3<f32>, range: f32, dir: vec3<f32>) -> vec3<f32> {
  let C0 = 0.28209479177;
  var rgb = C0 * dc;
  let shDeg = u.params.x;
  if (shDeg > 0u && u.params.y > 0u) {
    let base = idx * 12u;
    let x = dir.x; let y = dir.y; let z = dir.z;
    let xx = x * x; let yy = y * y; let zz = z * z;
    let xy = x * y; let yz = y * z; let xz = x * z;

    let C1 = 0.48860251190;
    let C2_0 =  1.09254843059;
    let C2_1 = -1.09254843059;
    let C2_2 =  0.31539156525;
    let C2_3 = -1.09254843059;
    let C2_4 =  0.54627421530;

    let b0 = vec4<f32>(-C1 * y, C1 * z, -C1 * x, select(0.0, C2_0 * xy, shDeg >= 2u));
    var sh_add = vec3<f32>(
      dot(b0, unpack4x8snorm(bufSh[base + 0u])),
      dot(b0, unpack4x8snorm(bufSh[base + 4u])),
      dot(b0, unpack4x8snorm(bufSh[base + 8u]))
    );

    if (shDeg >= 2u) {
      let b1 = vec4<f32>(C2_1 * yz, C2_2 * (2.0*zz - xx - yy), C2_3 * xz, C2_4 * (xx - yy));
      sh_add += vec3<f32>(
        dot(b1, unpack4x8snorm(bufSh[base + 1u])),
        dot(b1, unpack4x8snorm(bufSh[base + 5u])),
        dot(b1, unpack4x8snorm(bufSh[base + 9u]))
      );
    }

    if (shDeg >= 3u) {
      let C3_0 = -0.59004358993;
      let C3_1 =  2.89061144264;
      let C3_2 = -0.45704579946;
      let C3_3 =  0.37317633259;
      let C3_4 = -0.45704579946;
      let C3_5 =  1.44530572132;
      let C3_6 = -0.59004358993;

      let b2 = vec4<f32>(
        C3_0 * y * (3.0*xx - yy),
        C3_1 * xy * z,
        C3_2 * y * (4.0*zz - xx - yy),
        C3_3 * z * (2.0*zz - 3.0*xx - 3.0*yy)
      );
      let b3 = vec4<f32>(
        C3_4 * x * (4.0*zz - xx - yy),
        C3_5 * z * (xx - yy),
        C3_6 * x * (xx - 3.0*yy),
        0.0
      );
      sh_add += vec3<f32>(
        dot(b2, unpack4x8snorm(bufSh[base + 2u])) + dot(b3, unpack4x8snorm(bufSh[base + 3u])),
        dot(b2, unpack4x8snorm(bufSh[base + 6u])) + dot(b3, unpack4x8snorm(bufSh[base + 7u])),
        dot(b2, unpack4x8snorm(bufSh[base + 10u])) + dot(b3, unpack4x8snorm(bufSh[base + 11u]))
      );
    }
    rgb += range * sh_add;
  }
  return max(rgb + 0.5, vec3<f32>(0.0));
}

@vertex
fn vs_splat(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  var out: VsOut;
  let idx = sortedVals[iid];
  let pos_op = bufPosOp[idx];
  let cam = u.view * vec4<f32>(pos_op.xyz, 1.0);
  if (cam.z <= 0.2) {
    out.pos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let alpha = 1.0 / (1.0 + exp(-pos_op.w));
  if (alpha < 0.004) {
    out.pos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }

  let sc_r = bufScR[idx];
  let rot = bufRot[idx];
  let dc_gb = bufDcGB[idx];

  let s = exp(clamp(sc_r.xyz, vec3<f32>(-14.0), vec3<f32>(8.0)));
  let R = quatToMat3(normalize(rot));
  let M = mat3x3<f32>(R[0]*s.x, R[1]*s.y, R[2]*s.z);
  let Sigma = M * transpose(M);

  let W = mat3x3<f32>(u.view[0].xyz, u.view[1].xyz, u.view[2].xyz);
  let focal = u.focalVp.xy;
  let viewport = u.focalVp.zw;
  let invz = 1.0 / cam.z;
  let limx = 1.3 * (viewport.x * 0.5) / focal.x;
  let limy = 1.3 * (viewport.y * 0.5) / focal.y;
  let tx = clamp(cam.x * invz, -limx, limx) * cam.z;
  let ty = clamp(cam.y * invz, -limy, limy) * cam.z;

  let J = mat3x3<f32>(
    vec3<f32>(focal.x * invz, 0.0, 0.0),
    vec3<f32>(0.0, focal.y * invz, 0.0),
    vec3<f32>(-focal.x * tx * invz * invz, -focal.y * ty * invz * invz, 0.0)
  );
  let T = J * W;
  let cov2d = T * Sigma * transpose(T);
  let a = cov2d[0][0] + 0.3;
  let b = cov2d[0][1];
  let c = cov2d[1][1] + 0.3;
  let det = a * c - b * b;
  if (det <= 1e-8) {
    out.pos = vec4<f32>(2.0, 2.0, 2.0, 1.0);
    return out;
  }

  let mid = 0.5 * (a + c);
  let disc = sqrt(max(0.1, mid * mid - det));
  let l1 = mid + disc;
  let l2 = max(0.1, mid - disc);
  var eig1 = normalize(vec2<f32>(b, l1 - a + 1e-7));
  if (abs(b) < 1e-6 && a >= c) { eig1 = vec2<f32>(1.0, 0.0); }
  let eig2 = vec2<f32>(-eig1.y, eig1.x);

  var qArr = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0),
    vec2<f32>(-1.0,  1.0), vec2<f32>(1.0,  1.0)
  );
  let a_quad = qArr[vid];
  let center_px = vec2<f32>(focal.x * cam.x * invz, focal.y * cam.y * invz);
  let offset_px = a_quad.x * eig1 * min(sqrt(l1) * 3.0, MAX_RADIUS)
                + a_quad.y * eig2 * min(sqrt(l2) * 3.0, MAX_RADIUS);
  let ndc = (center_px + offset_px) / (viewport * 0.5);
  out.pos = vec4<f32>(ndc.x, -ndc.y, 0.0, 1.0);
  out.quad = a_quad * 3.0;

  let view_dir = normalize(pos_op.xyz - u.eye.xyz);
  let rgb = evalSh(idx, vec3<f32>(sc_r.w, dc_gb.x, dc_gb.y), dc_gb.z, view_dir);
  out.color = vec4<f32>(rgb, alpha);
  return out;
}

@fragment
fn fs_splat(in: VsOut) -> @location(0) vec4<f32> {
  let r2 = dot(in.quad, in.quad);
  if (r2 > 9.0) { discard; }
  let alpha = min(0.99, in.color.a * exp(-0.5 * r2));
  if (alpha < 0.004) { discard; }
  return vec4<f32>(in.color.rgb * alpha, alpha);
}
`;
