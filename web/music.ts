import recording from "./model/music.m4a" with { type: "file" };

/** Seconds the music lasts, 24 bars at 58 beats a minute, and seconds of itself added before and after to hide the join. */
const LENGTH = (24 * 4 * 60) / 58;
const SPARE = 1;
/** How loud the music is on its own, and under a voice. */
const ALONE = 0.34;
const UNDER = 0.2;

async function load(audio: AudioContext): Promise<AudioBuffer> {
  const response = await fetch(new URL(recording, document.baseURI));
  if (!response.ok) throw new Error(`The music answered ${response.status}.`);
  return audio.decodeAudioData(await response.arrayBuffer());
}

/** The crypt's music, which loops quietly until it's stopped. */
export class Music {
  playing = false;
  #speaking = false;
  #volume: GainNode | undefined;

  constructor(readonly audio: () => AudioContext) {
    document.addEventListener("visibilitychange", () => this.#settle(0.4));
  }

  /** Browsers only allow this once someone has clicked or typed. */
  play(): void {
    this.playing = true;
    if (!this.#volume) {
      const audio = this.audio();
      const volume = new GainNode(audio, { gain: 0 });
      volume.connect(audio.destination);
      this.#volume = volume;
      load(audio)
        .then((buffer) => {
          const source = new AudioBufferSourceNode(audio, { buffer, loop: true, loopStart: SPARE, loopEnd: SPARE + LENGTH });
          source.connect(volume);
          source.start(0, SPARE);
          this.#settle(2);
        })
        .catch((error: unknown) => console.error(error));
      return;
    }
    this.#settle(1);
  }

  stop(): void {
    this.playing = false;
    this.#settle(0.3);
  }

  /** Steps back while someone's speaking. */
  duck(speaking: boolean): void {
    this.#speaking = speaking;
    this.#settle(speaking ? 0.3 : 1.2);
  }

  #settle(seconds: number): void {
    const level = !this.playing || document.hidden ? 0 : this.#speaking ? UNDER : ALONE;
    this.#volume?.gain.setTargetAtTime(level, this.audio().currentTime, seconds);
  }
}
