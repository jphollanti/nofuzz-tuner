# Browser tuner architecture

## Signal path

```mermaid
flowchart TD
    Mic[Microphone] --> Worklet[AudioWorklet]
    Worklet -->|512 mono samples over MessageChannel| Worker[Web Worker]
    Worker --> Filter
    subgraph DSP[Rust and WebAssembly]
        Filter[Anti-alias filter and decimation] --> Preset[Instrument filters and gain]
        Preset --> Window[Overlapping sample windows]
        Window --> YIN[Period estimation]
        YIN -->|Periodic| FFT[Hann FFT peak refinement]
        YIN -->|No reliable period| Harmonics[Check harmonic support near tuning targets]
        FFT --> Result[Frequency, level and confidence]
        Harmonics --> Result
    end
    Result --> Gate[Worker noise gate]
    Gate --> UI[Choose nearest or locked string]
    UI --> Display[Median cents, gauge and progress]
```

## Microphone lifecycle

The prerendered page shows the guide and string controls before microphone access.
Start tuner requests mono audio with speech processing disabled where supported.
The worklet copies input to a reusable buffer. Its output is silent. The worker
owns one detector for the active tuning. A preset or tuning change replaces the
detector and increments the configuration revision so stale replies are ignored.
Stop, page exit and startup failures release the stream, context and worker.

## Estimation

The browser path uses BrowserDetector in nofuzz_tuner_lib/src/browser.rs.
A sixth-order low-pass precedes integer decimation to 11,025 or 12,000 Hz
for common device rates. The window spans at least eight periods of the
lowest string, rounded to an efficient FFT length. The detector waits for the
first full window and then processes overlapping windows at block boundaries.

The peak estimate uses the Hann three-bin formula. In noisy windows without
a YIN candidate, the detector evaluates nearby tuning candidates using energy
at harmonic multiples. This fallback assumes a single plucked string. Rumble,
chords and overlapping decays can still cause ambiguous readings.

The UI compares frequencies in cents and uses the median of three consistent
readings. Switching away from a displayed string requires five readings.
An offset within two cents shows green. A check mark requires 350 ms of stable,
confident tuning. It records progress during the session, not a simultaneous
measurement of every string.

## Regression tests

Run `cargo test -p nofuzz_tuner_lib --release` for the native suite. The
microphone path test checks the majority note in eight recorded clips.
The recordings contain noise and have no precise cents reference.

After building the WebAssembly package, run `npm run test:pitch` in
nofuzz-tuner-frontend. The production build runs it automatically along with
the static page checks. The benchmark uses known decaying tones and measures
the first accurate raw estimate in samples of input. It excludes device and
display latency. Separate cases exercise hum, silence and strong overtones.
