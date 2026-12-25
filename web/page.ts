import { Engine, SAMPLE_RATE } from "./engine";
import { fillPool } from "./pool";

/** Seconds of sound to keep ready while playing. */
const AHEAD = 3;
const LOCALES: Record<string, string> = {
  en_US: "American",
  en_GB: "British",
  en_IE: "Irish",
  en_AU: "Australian",
  en_ZA: "South African",
  en_IN: "Indian",
  en_RO: "Transylvanian",
};

function find<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`The page has no #${id}.`);
  return element as T;
}

const form = find<HTMLFormElement>("form");
const text = find<HTMLTextAreaElement>("text");
const voice = find<HTMLSelectElement>("voice");
const rate = find<HTMLInputElement>("rate");
const rateValue = find<HTMLOutputElement>("rate-value");
const button = find<HTMLButtonElement>("speak");
const status = find<HTMLParagraphElement>("status");

let context: AudioContext | undefined;
let analyser: AnalyserNode | undefined;
let stop: (() => void) | undefined;

function play(engine: Engine): void {
  context ??= new AudioContext();
  const audio = context;
  if (!analyser) {
    analyser = new AnalyserNode(audio, { fftSize: 1024 });
    analyser.connect(audio.destination);
  }
  const output = analyser;
  void audio.resume();
  const chunks = engine.speak(text.value, Number(voice.value), Number(rate.value));
  const playing = new Set<AudioBufferSourceNode>();
  let next = audio.currentTime + 0.03;
  let finished = false;

  const end = () => {
    clearInterval(timer);
    chunks.return(undefined);
    for (const node of playing) node.stop();
    playing.clear();
    stop = undefined;
    button.textContent = "Speak";
  };

  const fill = () => {
    while (!finished && next < audio.currentTime + AHEAD) {
      const chunk = chunks.next();
      if (chunk.done) {
        finished = true;
        break;
      }
      const buffer = audio.createBuffer(1, chunk.value.length, SAMPLE_RATE);
      buffer.copyToChannel(chunk.value, 0);
      const node = new AudioBufferSourceNode(audio, { buffer });
      node.connect(output);
      node.onended = () => {
        playing.delete(node);
        if (finished && playing.size === 0 && stop === end) end();
      };
      playing.add(node);
      next = Math.max(next, audio.currentTime);
      node.start(next);
      next += buffer.duration;
    }
    if (finished && playing.size === 0) end();
  };

  const timer = setInterval(fill, 500);
  stop = end;
  button.textContent = "Stop";
  fill();
}

async function start(): Promise<void> {
  const response = await fetch(new URL("curdle.wasm", document.baseURI));
  if (!response.ok) throw new Error(`curdle.wasm answered ${response.status}.`);
  const engine = await Engine.load(await response.arrayBuffer());

  const groups = new Map<string, HTMLOptGroupElement>();
  engine.voices().forEach(({ name, locale }, index) => {
    let group = groups.get(locale);
    if (!group) {
      group = document.createElement("optgroup");
      group.label = LOCALES[locale] ?? locale;
      groups.set(locale, group);
      voice.append(group);
    }
    group.append(new Option(name, String(index)));
  });
  voice.value = "0";

  rate.addEventListener("input", () => {
    rateValue.value = rate.value;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (stop) stop();
    else play(engine);
  });
  button.disabled = false;
}

try {
  fillPool(find<HTMLCanvasElement>("pool"), form, () => analyser);
} catch (error) {
  // the pool is only decoration, so the page carries on without it.
  console.error(error);
}

start().catch((error: unknown) => {
  console.error(error);
  status.textContent = "The speech engine didn't load. Reload the page to try again.";
});
