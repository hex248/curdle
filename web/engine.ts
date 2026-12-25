type Exports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, align: number): number;
  blood_free(at: number, bytes: number): void;
  curdle_open(text: number, length: number, voice: number, wordsAMinute: number): bigint;
  curdle_read(speech: bigint, out: number, length: number): number;
  curdle_close(speech: bigint): number;
  curdle_voices(out: number, length: number): number;
};

export type Voice = { name: string; locale: string };

export const SAMPLE_RATE = 22050;
const VOICE_LIST_BYTES = 16384;

export class Engine {
  private constructor(private wasm: Exports) {}

  static async load(source: BufferSource): Promise<Engine> {
    const { instance } = await WebAssembly.instantiate(source, {});
    const wasm = instance.exports as unknown as Exports;
    wasm.__wasm_call_ctors();
    return new Engine(wasm);
  }

  voices(): Voice[] {
    return this.borrow(VOICE_LIST_BYTES, (at) => {
      const length = this.wasm.curdle_voices(at, VOICE_LIST_BYTES);
      const text = new TextDecoder().decode(new Uint8Array(this.wasm.memory.buffer, at, length));
      return text
        .trimEnd()
        .split("\n")
        .map((line) => {
          const [name = "", locale = ""] = line.split("\t");
          return { name, locale };
        });
    });
  }

  /** Yields the sound of `text` in chunks of up to `size` samples. */
  *speak(text: string, voice: number, wordsAMinute: number, size = SAMPLE_RATE): Generator<Float32Array<ArrayBuffer>> {
    const bytes = new TextEncoder().encode(text);
    const speech = this.borrow(bytes.length, (at) => {
      new Uint8Array(this.wasm.memory.buffer, at, bytes.length).set(bytes);
      return this.wasm.curdle_open(at, bytes.length, voice, wordsAMinute);
    });
    if (speech === 0n) return;
    try {
      while (true) {
        const chunk = this.borrow(size * 4, (at) => {
          const count = this.wasm.curdle_read(speech, at, size);
          return new Float32Array(this.wasm.memory.buffer, at, count).slice();
        });
        if (chunk.length > 0) yield chunk;
        if (chunk.length < size) return;
      }
    } finally {
      this.wasm.curdle_close(speech);
    }
  }

  private borrow<T>(bytes: number, use: (at: number) => T): T {
    const size = Math.max(bytes, 1);
    const at = this.wasm.blood_alloc(size, 16) >>> 0;
    if (at === 0) throw new Error("The speech engine ran out of memory.");
    try {
      return use(at);
    } finally {
      this.wasm.blood_free(at, size);
    }
  }
}
