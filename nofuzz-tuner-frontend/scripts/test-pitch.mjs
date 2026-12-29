import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformWithEsbuild } from 'vite';

// Read the same TS catalog and generated web bindings as the browser. The
// wasm-pack package may lack a Node module type on older runners.
async function load(path) {
    const source = readFileSync(path, 'utf8');
    const code = path.endsWith('.ts') ? (await transformWithEsbuild(source, path)).code : source;
    return import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
}
const { TUNINGS } = await load('src/lib/audio/tunings.ts');
const { guides } = await load('src/lib/guides.ts');
const { BrowserDetector, InstrumentPreset, add_tuning, initSync } =
    await load('src/lib/no_fuzz_tuner/pkg/nofuzz_tuner_lib.js');
initSync({module: readFileSync('src/lib/no_fuzz_tuner/pkg/nofuzz_tuner_lib_bg.wasm')});
let maxError = 0, worstLatency = 0, count = 0;
for (const {id,label,note_names,freqs} of TUNINGS) {
    add_tuning(id,label,note_names,new Float64Array(freqs));
    const preset = guides.find(g => g.id === id).preset;
    const mode = {'bass':'Bass','acoustic':'Acoustic','classical':'Classical','extended-range':'ExtendedRange'}[preset];
    for (const rate of [44100,48000]) {
        const d = new BrowserDetector(InstrumentPreset[mode],rate,Math.min(...freqs),Math.max(...freqs));
        for (const cents of [0,-19,23]) for (const [i,f] of freqs.entries()) {
            const hz = f * 2**(cents/1200);
            let error = Infinity, first = Infinity, last;
            for (let n=0;n<rate*0.49;n+=512) {
                const audio = Float32Array.from({length:512},(_,j)=>{
                    const t=(n+j)/rate, w=2*Math.PI*hz*t;
                    return .18*Math.exp(-t)*(Math.sin(w)+.45*Math.sin(2*w)+.25*Math.sin(3*w));
                });
                const v = d.push(audio,id);
                if (!v) continue;
                last = v.freq;
                error = Math.abs(1200*Math.log2(last/hz));
                if (error < 1) first = Math.min(first,1000*(n+512)/rate);
                v.free();
            }
            const tag = [id,rate,note_names[i],cents,last,error,first].join(' ');
            if (error >= 1 || first > 370) console.error(tag);
            maxError = Math.max(maxError,error);
            worstLatency = Math.max(worstLatency,first);
            count++;
        }
        d.free();
    }
}
console.log({count,maxError,worstLatency});
assert.ok(maxError < 1 && worstLatency < 370);

// Stream deterministic noise, hum and harmonic-rich signals through the same
// detector without resetting between strings. Silence must not hold a pitch.
let seed = 7;
function noise() {
    seed = (Math.imul(seed,1664525) + 1013904223) >>> 0;
    return seed / 2**32 - 0.5;
}
for (const preset of [InstrumentPreset.Acoustic, InstrumentPreset.ElectricClean, InstrumentPreset.ElectricDistorted]) {
    const d = new BrowserDetector(preset,48000,82.41,329.63);
    for (const f of [0,82.41,110,146.83,196,246.94,329.63,0]) {
        const readings = [];
        for (let n=0;n<24000;n+=512) {
            const audio = Float32Array.from({length:512},(_,j)=>{
                const t = (n+j)/48000, w = 2*Math.PI*f*t;
                const hum = .012*(Math.sin(100*Math.PI*t)+Math.sin(120*Math.PI*t));
                return .08*Math.sin(w)+.12*Math.sin(2*w)+.06*Math.sin(3*w)+hum+.008*noise();
            });
            const v = d.push(audio,'standard-e');
            if (v) {
                if (n>12000) readings.push(v.freq);
                v.free();
            }
        }
        if (!f) assert.equal(readings.length,0,'hum and noise alone');
        else assert.ok(readings.length >= 5 && readings.every(x=>Math.abs(1200*Math.log2(x/f))<2),
            `preset ${preset} at ${f} Hz: ${readings}`);
    }
    for (let i=0;i<32;i++) {
        const v = d.push(new Float32Array(512),'standard-e');
        if (i>=16) assert.equal(v,undefined);
        v?.free();
    }
    d.free();
}

// Phone speakers can attenuate the fundamental while leaving strong overtones.
let state = 17;
for (const rate of [44100,48000]) for (const f of [82.41,110,329.63,111.28,81.5,440]) {
    const d = new BrowserDetector(InstrumentPreset.Acoustic,rate,82.41,329.63);
    const errors = [];
    for (let n=0; n<rate*1.6; n+=512) {
        const input = Float32Array.from({length:512},(_,j)=>{
            const w = 2*Math.PI*f*(n+j)/rate;
            state = state*16807%2147483647;
            if (f===440) return .1*Math.sin(w);
            return .025*(.05*Math.sin(w)+.6*Math.sin(2*w)+.35*Math.sin(3*w)+
                .2*Math.sin(4*w)+.35*(state/1073741824-1));
        });
        const v = d.push(input,'standard-e');
        if (!v) continue;
        if (n>rate*.3) errors.push(Math.abs(1200*Math.log2(v.freq/f)));
        v.free();
    }
    d.free();
    errors.sort((a,b)=>a-b);
    const p95 = errors[Math.floor(errors.length*.95)];
    if (f===440) assert.equal(errors.length,0,"Out-of-range A4 must not trigger an open string");
    else assert.ok(errors.length >= 30 && p95 < 2, `Weak fundamental at ${f} Hz, ${rate} Hz sample rate: ${errors.length} readings, p95 ${p95} cents`);
}

// Ending a steady A2 must not leave a spurious pitch on the display.
for (const rate of [44100,48000]) {
    const d = new BrowserDetector(InstrumentPreset.Acoustic,rate,82.41,329.63);
    const stop = rate * .8;
    let hits = 0;
    for (let n=0; n<rate; n+=512) {
        const input = Float32Array.from({length:512},(_,j)=>{
            const w = 2*Math.PI*110*(n+j)/rate;
            const envelope = Math.max(0, Math.min(1, (stop-n-j)/(rate*.05)));
            return .2*envelope*(Math.sin(w)+.6*Math.sin(2*w)+.35*Math.sin(3*w));
        });
        const v = d.push(input,'standard-e');
        if (!v) continue;
        if (n > rate*.4) {
            assert.ok(Math.abs(1200*Math.log2(v.freq/110))<2, `A2 release at ${rate}: ${v.freq}`);
            hits++;
        }
        v.free();
    }
    assert.ok(hits>=8);
    d.free();
}
