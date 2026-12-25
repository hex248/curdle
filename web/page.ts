import { Engine, SAMPLE_RATE } from "./engine";
import { fillPool } from "./crypt";
import { Music } from "./music";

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
const musicButton = find<HTMLButtonElement>("music");
const status = find<HTMLParagraphElement>("status");

let context: AudioContext | undefined;
let stop: (() => void) | undefined;

function speakers(): AudioContext {
  context ??= new AudioContext();
  void context.resume();
  return context;
}
const music = new Music(speakers);

function play(engine: Engine): void {
  const audio = speakers();
  music.duck(true);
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
    music.duck(false);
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
      node.connect(audio.destination);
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

function setMusic(on: boolean): void {
  if (on) music.play();
  else music.stop();
  musicButton.textContent = on ? "Stop music" : "Play music";
}
musicButton.addEventListener("click", () => {
  setMusic(!music.playing);
  localStorage.setItem("music", music.playing ? "on" : "off");
});
// browsers keep pages silent until someone clicks or types, so the music starts then, unless it was turned off before.
if (localStorage.getItem("music") !== "off") {
  const begin = (event: Event) => {
    if (event instanceof KeyboardEvent && ["Tab", "Escape", "Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
    removeEventListener("pointerup", begin);
    removeEventListener("keydown", begin);
    if (event.target !== musicButton && !music.playing) setMusic(true);
  };
  addEventListener("pointerup", begin);
  addEventListener("keydown", begin);
}

// the crypt is only decoration, so the page carries on without it.
fillPool(find<HTMLCanvasElement>("pool"), form).catch((error: unknown) => console.error(error));

start().catch((error: unknown) => {
  console.error(error);
  status.textContent = "The speech engine didn't load. Reload the page to try again.";
});
