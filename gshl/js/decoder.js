// Streaming .gsh3 decoder: one WebAssembly instance per worker, one chunk per task.

/** Splats per texture row. Chunks start at a new row. */
export const ROW = 2048;

const TRUNCATED = -3;

class Task {
  constructor(worker) {
    this.worker = worker;
    this.pending = null;
    worker.onmessage = ({ data }) => {
      const { resolve, reject } = this.pending;
      this.pending = null;
      data.error ? reject(new Error(data.error)) : resolve(data);
    };
    worker.onerror = (e) => {
      this.pending?.reject(new Error(e.message || "worker failed to load"));
      this.pending = null;
    };
  }

  run(message, transfer = []) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.worker.postMessage(message, transfer);
    });
  }
}

export class Decoder {
  static async create({ workers = Math.min(navigator.hardwareConcurrency || 4, 8) } = {}) {
    const response = await fetch(new URL("../gshl.wasm", import.meta.url));
    if (!response.ok) throw new Error(`gshl.wasm: HTTP ${response.status}`);
    const bytes = await response.arrayBuffer();
    const d = new Decoder();
    d.wasmBytes = bytes.byteLength;
    d.module = await WebAssembly.compile(bytes);
    d.ex = (await WebAssembly.instantiate(d.module, {})).exports;
    d.pool = await Promise.all(
      Array.from({ length: workers }, async () => {
        const task = new Task(new Worker(new URL("worker.js", import.meta.url)));
        await task.run({ module: d.module });
        return task;
      }),
    );
    d.queue = Promise.resolve();
    return d;
  }

  /** Parses the header. Returns null if `bytes` does not contain all of it yet. */
  parseHeader(bytes) {
    const ex = this.ex;
    const ptr = ex.buffer_alloc(bytes.byteLength);
    new Uint8Array(ex.memory.buffer, ptr, bytes.byteLength).set(bytes);
    const count = ex.open_file(ptr, bytes.byteLength);
    ex.buffer_free(ptr, bytes.byteLength);
    if (count === TRUNCATED) return null;
    if (count < 0) throw new Error("not a .gsh3 file, or an unsupported version");
    let rows = 0;
    const chunks = Array.from({ length: count }, (_, index) => {
      const splats = ex.chunk_splats(index);
      const chunk = { index, splats, offset: ex.chunk_offset(index), length: ex.chunk_len(index),
        lod: ex.chunk_lod(index), row: rows };
      rows += Math.ceil(splats / ROW);
      return chunk;
    });
    return { splats: ex.total_splats(), shDegree: ex.sh_degree(), dataOffset: ex.data_offset(), rows, chunks };
  }

  /**
   * Decodes a file while it arrives.
   *
   * @param {Uint8Array | Response} source
   * @param {object} on
   * @param {(header) => void} on.header called once, before any chunk
   * @param {(chunk, info) => void} on.chunk called for each chunk in order of completion; the
   *   preview, if there is one, is dispatched first
   * @param {number} [on.workers] use fewer workers than the pool has
   * @param {AbortSignal} [on.signal]
   * @returns {Promise<Uint8Array>} the complete file
   */
  decode(source, on) {
    const run = this.queue.then(() => this.#decode(source, on));
    this.queue = run.catch(() => {});
    return run;
  }

  async #decode(source, { header: onHeader, chunk: onChunk, workers, signal }) {
    const pool = this.pool.slice(0, workers ?? this.pool.length);
    const input = await openSource(source);
    let header = null;
    let next = 0;
    let wake = () => {};
    let arrived = new Promise((r) => (wake = r));
    let failure = null;

    const consume = async (task) => {
      while (header === null && !failure) await arrived;
      if (failure) return;
      if (pool.indexOf(task) >= header.chunks.length) return;
      await task.run({ header: input.bytes.slice(0, header.dataOffset) });
      while (!failure) {
        signal?.throwIfAborted();
        const c = header.chunks[next];
        if (!c) return;
        if (input.length < c.offset + c.length) {
          await arrived;
          continue;
        }
        next++;
        const bytes = input.bytes.slice(c.offset, c.offset + c.length);
        const { chunk } = await task.run({ index: c.index, bytes, width: ROW }, [bytes.buffer]);
        signal?.throwIfAborted();
        onChunk(chunk, c);
      }
    };
    const receive = async () => {
      try {
        while (true) {
          const more = await input.read();
          signal?.throwIfAborted();
          if (!header) {
            header = this.parseHeader(input.bytes.subarray(0, input.length));
            if (header) onHeader(header);
          }
          const last = header?.chunks.at(-1);
          if (!more && (!last || input.length < last.offset + last.length)) throw new Error("the file is incomplete");
          const notify = wake;
          arrived = new Promise((r) => (wake = r));
          notify();
          if (!more) return;
        }
      } catch (e) {
        failure ??= e;
        input.cancel();
        wake();
        throw e;
      }
    };
    const guarded = (task) =>
      consume(task).catch((e) => {
        failure ??= e;
        input.cancel();
        wake();
        throw e;
      });
    const results = await Promise.allSettled([receive(), ...pool.map(guarded)]);
    if (results.some((r) => r.status === "rejected")) throw failure;
    return input.bytes.subarray(0, input.length);
  }
}

async function openSource(source) {
  if (source instanceof Uint8Array) {
    return { bytes: source, length: source.length, read: async () => false, cancel() {} };
  }
  const reader = source.body.getReader();
  const input = {
    bytes: new Uint8Array(Number(source.headers.get("content-length")) || 1 << 20),
    length: 0,
    async read() {
      const { done, value } = await reader.read();
      if (done) return false;
      if (this.length + value.length > this.bytes.length) {
        const grown = new Uint8Array(Math.max(this.bytes.length * 2, this.length + value.length));
        grown.set(this.bytes);
        this.bytes = grown;
      }
      this.bytes.set(value, this.length);
      this.length += value.length;
      return true;
    },
    cancel: () => reader.cancel().catch(() => {}),
  };
  return input;
}
