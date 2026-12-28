import init, { add_tuning, BrowserDetector, InstrumentPreset } from '../no_fuzz_tuner/pkg/nofuzz_tuner_lib.js';
import type { TuningPreset, InstrumentPresetType } from './tunings';

const presets: Record<InstrumentPresetType, InstrumentPreset> = {
    acoustic: InstrumentPreset.Acoustic,
    'electric-clean': InstrumentPreset.ElectricClean,
    'electric-distorted': InstrumentPreset.ElectricDistorted,
    classical: InstrumentPreset.Classical,
    bass: InstrumentPreset.Bass,
    'extended-range': InstrumentPreset.ExtendedRange
};

let detector: BrowserDetector;
let rate: number;
let revision: number;
let tuning: TuningPreset;
let noise = 0.0005;
let quietSamples = 0;
let lastSignal = 0;
const ready = init();

function analyze({ data }: MessageEvent<Float32Array>) {
    const start = performance.now();
    const pitch = detector.push(data, tuning.id);
    // Learn the room floor from unpitched blocks only. Fall quickly after noise stops.
    if (!pitch) {
        const rms = Math.sqrt(data.reduce((sum, x) => sum + x*x, 0) / data.length);
        if (start - lastSignal > 400) {
            noise += (rms - noise) * (rms < noise ? 0.1 : 0.005);
        }
        quietSamples += data.length;
        if (quietSamples > rate / 4) {
            postMessage({ revision, weak: rms > 0.001 && rms < 0.012 });
            quietSamples = 0;
        }
        return;
    }
    const { freq, rms, confidence } = pitch;
    pitch.free();
    if (!Number.isFinite(freq) || rms < Math.min(0.008, noise * 1.6)) return;
    lastSignal = performance.now();
    quietSamples = 0;
    postMessage({ revision, freq, rms, confidence, elapsed: lastSignal - start });
}

self.onmessage = async ({ data }) => {
    try {
        await ready;
        const { port, preset } = data as { port?: MessagePort; preset: InstrumentPresetType };
        rate = data.rate;
        revision = data.revision;
        tuning = data.tuning;
        detector?.free();
        add_tuning(tuning.id, tuning.label, tuning.note_names, new Float64Array(tuning.freqs));
        detector = new BrowserDetector(presets[preset], rate, Math.min(...tuning.freqs), Math.max(...tuning.freqs));
        if (port) port.onmessage = analyze;
        postMessage({ revision, ready: true });
    } catch {
        postMessage({ error: true });
    }
};
