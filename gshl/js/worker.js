// Decodes chunks of a .gsh3 file; see decoder.js.
let ex = null;

function withInput(bytes, call) {
  const ptr = ex.buffer_alloc(bytes.byteLength);
  if (!ptr) throw new Error("out of memory");
  new Uint8Array(ex.memory.buffer, ptr, bytes.byteLength).set(bytes);
  const rc = call(ptr, bytes.byteLength);
  ex.buffer_free(ptr, bytes.byteLength);
  if (rc < 0) throw new Error(`invalid file (decoder status ${rc})`);
  return rc;
}

function decodeChunk({ index, bytes, width }) {
  const splats = withInput(bytes, (ptr, len) => ex.decode_chunk_textures(ptr, len, index, width));
  const texels = ex.tex_texels();
  const floats = (ptr, n) => new Float32Array(ex.memory.buffer, ptr, n).slice();
  return {
    index,
    splats,
    texels,
    positions: floats(ex.tex_positions(), splats * 3),
    posOpacity: floats(ex.tex_pos_opacity(), texels * 4),
    scaleRed: floats(ex.tex_scale_red(), texels * 4),
    rotation: floats(ex.tex_rotation(), texels * 4),
    greenBlue: floats(ex.tex_green_blue(), texels * 4),
    sh: new Int8Array(ex.memory.buffer, ex.tex_sh(), ex.tex_sh_len()).slice(),
  };
}

self.onmessage = async ({ data }) => {
  try {
    if (data.module) {
      ex = (await WebAssembly.instantiate(data.module, {})).exports;
      self.postMessage({ ready: true });
    } else if (data.header) {
      withInput(data.header, ex.open_file);
      self.postMessage({ ready: true });
    } else {
      const chunk = decodeChunk(data);
      const buffers = Object.values(chunk).filter(ArrayBuffer.isView).map((a) => a.buffer);
      self.postMessage({ chunk }, buffers);
    }
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
