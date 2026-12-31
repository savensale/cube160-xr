import { OrbitCamera, frameSplats } from "./camera.js";
import { Decoder } from "./decoder.js";
import { sceneName, translate } from "./i18n.js";
import { WebGLRenderer } from "./webgl.js";
import { WebGPURenderer } from "./webgpu.js";

const t = translate({
  en: {
    open: "Open file", splats: "Splats", size: "File size", ratio: "vs. PLY", preview: "Preview after",
    complete: "Complete after", previewOnly: "Preview only", reset: "Reset view", bench: "Measure decoding",
    help: "Drag to orbit, right-drag or Shift-drag to pan, scroll to zoom.",
    loading: "Loading…",
    missing: "{file} is not available (HTTP {status}).",
    failed: "Cannot show this file: {reason}",
    noGpu: "This browser supports neither WebGPU nor WebGL2.",
    setup: "The viewer could not start: {reason}\nServe the site over HTTP, for example with\npython3 -m http.server -d site",
    measuring: "Measuring…",
    measured: "Decoding from memory, median of {runs} runs: {pool} ms with {n} workers, {one} ms with one. Preview after {first} ms.",
  },
  zh: {
    open: "打开文件", splats: "高斯数", size: "文件大小", ratio: "相对 PLY", preview: "预览用时",
    complete: "完整用时", previewOnly: "仅看预览层", reset: "重置视角", bench: "测量解码速度",
    help: "拖动旋转，右键或 Shift 拖动平移，滚轮缩放。",
    loading: "加载中…",
    missing: "找不到 {file}（HTTP {status}）。",
    failed: "无法显示该文件：{reason}",
    noGpu: "当前浏览器既不支持 WebGPU，也不支持 WebGL2。",
    setup: "查看器无法启动：{reason}\n请通过 HTTP 访问本站，例如\npython3 -m http.server -d site",
    measuring: "测量中…",
    measured: "从内存解码，{runs} 次取中位数：{n} 个 worker 用时 {pool} ms，单个 worker 用时 {one} ms；预览层 {first} ms。",
  },
});

const $ = (id) => document.getElementById(id);
const stage = $("stage");
const params = new URLSearchParams(location.search);

const state = {
  decoder: null,
  renderer: null,
  camera: null,
  header: null,
  bytes: null,
  scene: null,
  preview: null, // range of the preview chunk: [first, count]
  shDegree: 3,
  previewOnly: false,
  moved: true, // the order of splats must be updated
  dirty: true, // the image must be updated
  load: null,
};

function show(message) {
  $("message").hidden = !message;
  $("message").textContent = message || "";
}

function invalidate(moved = true) {
  state.dirty = true;
  state.moved ||= moved;
}

// ---- Rendering ----

const RENDERERS = [WebGPURenderer, WebGLRenderer];

async function useRenderer(Renderer) {
  const canvas = document.createElement("canvas");
  let renderer = null;
  try {
    renderer = await Renderer.create(canvas);
  } catch (e) {
    console.warn(`${Renderer.name}:`, e);
  }
  if (!renderer) return false;
  stage.replaceChildren(canvas);
  state.renderer = renderer;
  for (const b of $("backend").children) b.setAttribute("aria-pressed", b.textContent === Renderer.name);
  return true;
}

function frame() {
  const { renderer, camera } = state;
  if (renderer && camera) {
    const { canvas } = renderer;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(stage.clientWidth * ratio));
    const h = Math.max(1, Math.round(stage.clientHeight * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      state.dirty = true;
    }
    if (state.dirty) {
      const [first, count] = state.previewOnly && state.preview ? state.preview : [0, renderer.count];
      const { view, eye } = camera.matrices();
      const focal = 0.9 * Math.max(w, h);
      renderer.render({ view, eye, focal, shDegree: state.shDegree, first, count, moved: state.moved });
      state.dirty = state.moved = false;
    }
  }
  requestAnimationFrame(frame);
}

// ---- Loading ----

async function load(source, scene, { keepCamera = false } = {}) {
  state.load?.abort();
  const { signal } = (state.load = new AbortController());
  const started = performance.now();
  const elapsed = () => `${Math.round(performance.now() - started)} ms`;
  state.scene = scene;
  if (!keepCamera) state.camera = scene.camera ? new OrbitCamera(scene.camera) : null;
  document.body.style.background = scene.background || "#000";
  for (const id of ["splats", "size", "ratio", "preview", "complete"]) $(id).textContent = "–";
  $("bench").disabled = true;
  show(t("loading"));
  try {
    const input = typeof source === "string" ? await fetch(source, { signal }) : source;
    if (input instanceof Response && !input.ok) {
      show(t("missing", { file: source, status: input.status }));
      return;
    }
    const bytes = await state.decoder.decode(input, {
      signal,
      header(h) {
        state.renderer.allocate(h);
        state.header = h;
        state.preview = null;
        updateShButtons();
        $("splats").textContent = h.splats.toLocaleString();
        $("lod").disabled = h.chunks[0].lod !== 0 || h.chunks.length === 1;
      },
      chunk(chunk, info) {
        if (info.index === 0) {
          state.preview = [state.renderer.count, chunk.splats];
          $("preview").textContent = elapsed();
        }
        state.camera ??= new OrbitCamera(frameSplats(chunk.positions));
        state.renderer.upload(chunk, info);
        show("");
        invalidate();
      },
    });
    state.bytes = bytes;
    const h = state.header;
    $("complete").textContent = elapsed();
    $("size").textContent = `${(bytes.length / 1e6).toFixed(2)} MB`;
    // A PLY in the usual layout has 62 floats per splat (17 without view-dependent colour).
    const ply = scene.plyBytes ?? h.splats * 4 * (h.shDegree ? 62 : 17);
    $("ratio").textContent = `${(ply / bytes.length).toFixed(1)}×`;
    $("bench").disabled = false;
  } catch (e) {
    if (!signal.aborted) {
      console.error(e);
      show(t("failed", { reason: e.message }));
    }
  }
}

async function measure() {
  const runs = 11;
  const timed = async (workers) => {
    const times = [];
    for (let i = 0; i < runs + 2; i++) {
      const t0 = performance.now();
      let first = 0;
      await state.decoder.decode(state.bytes, {
        workers,
        header() {},
        chunk: (_, info) => info.index === 0 && (first = performance.now() - t0),
      });
      if (i >= 2) times.push([performance.now() - t0, first]);
    }
    return [0, 1].map((k) => times.map((v) => v[k]).sort((a, b) => a - b)[runs >> 1].toFixed(0));
  };
  $("bench").disabled = true;
  $("note").textContent = t("measuring");
  const n = Math.min(state.decoder.pool.length, state.header.chunks.length);
  const [pool, first] = await timed(n);
  const [one] = await timed(1);
  $("note").textContent = t("measured", { runs, pool, n, one, first });
  $("bench").disabled = false;
}

// ---- Controls ----

function updateShButtons() {
  const max = state.header?.shDegree ?? 3;
  for (const b of $("sh").children) {
    b.disabled = b.value > max;
    b.setAttribute("aria-pressed", Number(b.value) === Math.min(state.shDegree, max));
  }
}

function button(parent, label, value, onClick) {
  const b = document.createElement("button");
  b.textContent = label;
  b.value = value;
  b.onclick = onClick;
  $(parent).append(b);
}

RENDERERS.forEach((R) =>
  button("backend", R.name, R.name, async () => {
    if (state.renderer?.constructor === R) return;
    if (await useRenderer(R)) {
      if (state.bytes) await load(state.bytes, state.scene, { keepCamera: true });
    } else {
      for (const b of $("backend").children) if (b.value === R.name) b.disabled = true;
    }
  }),
);
[0, 1, 2, 3].forEach((d) =>
  button("sh", d ? String(d) : "SH 0", d, () => {
    state.shDegree = d;
    updateShButtons();
    invalidate(false);
  }),
);
$("lod").onclick = () => {
  state.previewOnly = !state.previewOnly;
  $("lod").setAttribute("aria-pressed", state.previewOnly);
  invalidate();
};
$("reset").onclick = () => {
  state.camera?.reset();
  invalidate();
};
$("bench").onclick = measure;

const openFile = async (file) => {
  if (file) await load(new Uint8Array(await file.arrayBuffer()), {});
};
$("file").onchange = (e) => openFile(e.target.files[0]);
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => {
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});

const pointers = new Map();
stage.addEventListener("pointerdown", (e) => {
  stage.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
});
for (const type of ["pointerup", "pointercancel"]) stage.addEventListener(type, (e) => pointers.delete(e.pointerId));
stage.addEventListener("pointermove", (e) => {
  const last = pointers.get(e.pointerId);
  if (!last || !state.camera) return;
  const [dx, dy] = [e.clientX - last[0], e.clientY - last[1]];
  const spread = () => {
    const [a, b] = [...pointers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  const before = pointers.size === 2 ? spread() : 0;
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  const size = 0.9 * Math.max(stage.clientWidth, stage.clientHeight);
  if (pointers.size === 2) {
    state.camera.zoom(before / Math.max(spread(), 1));
    state.camera.pan(dx / size / 2, dy / size / 2);
  } else if (e.shiftKey || e.buttons & 2) {
    state.camera.pan(dx / size, dy / size);
  } else {
    state.camera.orbit(-dx * 0.006, dy * 0.006);
  }
  invalidate();
});
stage.addEventListener("contextmenu", (e) => e.preventDefault());
stage.addEventListener("wheel", (e) => {
  e.preventDefault();
  state.camera?.zoom(Math.exp(e.deltaY * 0.0012));
  invalidate();
}, { passive: false });

// ---- Start ----

async function sceneList() {
  const scenes = await (await fetch("samples/index.json")).json();
  // Scenes prepared by scripts/make_local_samples.py; they are not part of the repository.
  if (["localhost", "127.0.0.1"].includes(location.hostname)) {
    const local = await fetch("samples/local/index.json");
    if (local.ok) scenes.push(...(await local.json()));
  }
  return scenes;
}

try {
  const [scenes, decoder] = await Promise.all([sceneList(), Decoder.create()]);
  state.decoder = decoder;
  const wanted = params.get("renderer") === "webgl2" ? [WebGLRenderer] : RENDERERS;
  let ready = false;
  for (const R of wanted) if ((ready = await useRenderer(R))) break;
  if (!ready) {
    show(t("noGpu"));
  } else {
    requestAnimationFrame(frame);
    scenes.forEach((s, i) => $("scene").add(new Option(sceneName(s.name), i)));
    $("scene").onchange = (e) => load(`samples/${scenes[e.target.value].file}`, scenes[e.target.value]);
    const start = Math.max(0, scenes.findIndex((s) => s.id === params.get("scene")));
    $("scene").value = start;
    await load(`samples/${scenes[start].file}`, scenes[start]);
  }
} catch (e) {
  console.error(e);
  show(t("setup", { reason: e.message }));
}

// For automated checks.
window.gshlViewer = state;
