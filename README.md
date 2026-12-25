# curdle

macOS's `say`, rebuilt for Linux, macOS and the browser. It has 50 English voices, chosen to sound clearly different from each other, and is written in [Blood](https://github.com/anomalyco/blood).

```sh
curdle "Good evening."
curdle -v Vlad "I never drink wine."
curdle -v '?'                        # list the voices
curdle -r 250 -f chapter.txt         # words a minute
echo "piped text" | curdle -o out.wav
```

Like the first `say`, it's a formant synthesiser. Each voice is a small set of numbers describing a throat, and nothing is recorded. The program is about 600 KB with everything in it.

## Build

You need Blood 0.0.22 and Clang 16 or later. The browser page also needs [bun](https://bun.sh).

```sh
./build.sh                                    # build/curdle and build/web
blood test
```

To try the page, serve `build/web` with any static file server.

The page sits in a gothic crypt flooded with blood, which drips from the vault while quiet music plays. The music starts on the first click or key press, and a button in the corner stops it. [`web/crypt.ts`](web/crypt.ts) draws the crypt with [three.js](https://threejs.org), and browsers without a graphics card to draw it get a dark red background instead. If the card can't keep up, the crypt becomes a still picture. Scrolling down explains how the engine works.

| Platform | Sound | Status |
|---|---|---|
| Linux x86-64 | PulseAudio or PipeWire, else ALSA | Tested |
| Linux arm64 | The same | WAV output tested under emulation |
| Browser | Web Audio | Tested in Chromium |
| macOS arm64 | AudioQueue | Never run: build it on a Mac |

## Voices

- **People:** Arthur, Clyde, Gus, Hank, Roz, Loretta, Dolores, Maud, Winston, Hamish, Shane, Bruce, Kylie, Kabir, Meera, Priya, Kavya
- **Gothic:** Vlad, Carmilla, Orlok, Renfield, Banshee, Siren, Reaper, Ghoul, Gargoyle, Wraith, Phantom, Marrow, Legion, Coven, Hex, Jekyll, Catacomb, Sepulchre, Seance, Goblin, Gremlin, Imp, Dirge
- **Novelty:** Whisper, Hush, Lullaby, Chapel, Belfry, Gramophone, Automaton, Static, Locust, Pipsqueak

They're all in [`engine/voices.blood`](engine/voices.blood), and [`Timbre`](engine/voice.blood) lists everything that can differ between two voices. To add one, add a line.

## Commands inside the text

These work as they do in `say`:

| Command | What it does |
|---|---|
| `[[slnc 500]]` | Waits 500 ms |
| `[[rate 220]]` | Sets the speed. `+20` and `-20` change it |
| `[[volm 0.5]]` | Sets the volume, from 0 to 1 |
| `[[pbas 50]]`, `[[pmod 80]]` | Sets the pitch, and how much it moves |
| `[[emph +]]`, `[[emph -]]` | Stresses the next word, or plays it down |
| `[[char LTRL]]`, `[[nmbr LTRL]]` | Spells out letters or digits. `NORM` stops |
| `[[inpt PHON]]` | Reads Apple's phoneme symbols. `[[inpt TEXT]]` stops |
| `[[rset 0]]` | Puts everything back |

It doesn't have `say`'s network audio, AIFF output, device selection or `--interactive`.

## How it works

1. **`reader`** turns text into clauses of words. It handles numbers, dates, money, short forms and words like "read" that have two pronunciations.
2. **`lexicon`** turns words into sounds. Decision trees guess from the spelling, and corrections are stored only for the words they get wrong. Together they take 290 KB and match the first pronunciation of all but 47 of the CMU dictionary's 124,926 usable words.
3. **`timing`** and **`melody`** give each sound a length and each clause a tune.
4. **`score`** works out how the mouth moves from each sound to the next.
5. **`tract`** makes the sound. Eight resonators run in series, but each works on the previous one's last output, so one vector instruction advances them all.

To rebuild the pronunciation tables from [cmudict.dict](https://github.com/cmusphinx/cmudict):

```sh
blood build curdle.lexicon.main -o build/lexicon
build/lexicon cmudict.dict engine/lexicon_data.blood
```

## Rebuilding the crypt

Everything in [`web/model`](web/model) is already built, so you only need this to change it. The stone is modelled in code, and Blender works out how the windows and candles light it, through Baku's `ba` command.

```sh
mkdir -p build/crypt && cp web/model/bake.js build/crypt/
bun web/model/crypt.js build/crypt                      # models the stone
cp build/crypt/crypt.bin web/model/
(cd build/crypt && ba script bake.js --root "$PWD" --timeout_ms 3000000 --params '{"size":4096,"samples":400}')
bun web/model/pack.js build/crypt 4096 build/crypt/light.ppm build/crypt/light-small.ppm
for name in light light-small; do
  magick build/crypt/$name.ppm build/crypt/$name.png
  avifenc -y 444 -q 55 -s 6 --cicp 1/13/0 build/crypt/$name.png web/model/$name.avif
done
```

The music's score is [`web/model/music.blood.txt`](web/model/music.blood.txt), which explains how to render it.

## Credits

Pronunciations come from the CMU Pronouncing Dictionary, under the licence in [`LICENSE-CMUDICT`](LICENSE-CMUDICT). The sound targets and timing rules started from Dennis Klatt's published work. The page is set in [Cormorant](https://github.com/CatharsisFonts/Cormorant), under the licence in [`web/fonts/LICENSE-CORMORANT`](web/fonts/LICENSE-CORMORANT). The music was composed with [earworm](https://github.com/hex248/earworm), and played by [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE), which is CC0.
