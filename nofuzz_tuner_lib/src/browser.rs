//! Streaming microphone path. Reject aliases before reducing the YIN lag search.
use super::*;

#[wasm_bindgen]
pub struct BrowserDetector {
    detector: YinPitchDetector,
    antialias: Vec<Biquad>,
    stride: usize,
    phase: usize,
    samples: Vec<f32>,
}

#[wasm_bindgen]
impl BrowserDetector {
    #[wasm_bindgen(constructor)]
    pub fn new(preset: InstrumentPreset, rate: usize, lowest: f64, highest: f64) -> Self {
        // Keep the rate exact (including 44.1 kHz) so resampling adds no cents bias.
        let stride = [16, 8, 4, 3, 2, 1]
            .into_iter()
            .find(|n| rate.is_multiple_of(*n) && rate / n >= 11025)
            .unwrap_or(1);
        let sr = rate / stride;
        let config = InstrumentConfig::new(preset);
        // Eight periods, rounded to FFT-friendly lengths. Bound the latency of low B.
        let needed = (8.0 * sr as f64 / lowest) as usize;
        let block = [1024, 1536, 2048, 3072, 4096]
            .into_iter()
            .find(|&n| n >= needed)
            .unwrap_or(needed.next_power_of_two());
        let mut detector = YinPitchDetector::new(
            config.yin_threshold,
            lowest * 0.8,
            highest * 1.22,
            sr,
            block,
            0,
            1,
            3,
            config.smoothing_alpha,
        );
        detector.fallback_range = Some((lowest as f32 * 0.8, highest as f32 * 1.22));
        detector.filters.push(Biquad::new_highpass(
            sr as f64,
            config.highpass_freq.min(lowest * 0.85),
            0.707,
        ));
        detector.filters.push(Biquad::new_lowpass(
            sr as f64,
            (highest * 5.0).clamp(600.0, 2400.0),
            0.707,
        ));
        // Mains notches must not remove low bass fundamentals or nearby detuned notes.
        for hz in [50., 60.] {
            if hz < lowest * 0.8 {
                detector
                    .filters
                    .push(Biquad::new_notch(sr as f64, hz, 30.0));
            }
        }
        detector.set_agc(config.enable_agc, config.target_rms);
        detector.set_harmonic_correction(config.enable_harmonic_correction);
        detector.set_streaming_hop_size(sr / 40);
        // Sixth-order Butterworth, below the new Nyquist frequency.
        let antialias = [0.517638, std::f64::consts::FRAC_1_SQRT_2, 1.931852]
            .into_iter()
            .map(|q| Biquad::new_lowpass(rate as f64, 2400., q))
            .collect();
        Self {
            detector,
            antialias,
            stride,
            phase: 0,
            samples: Vec::new(),
        }
    }

    pub fn push(&mut self, input: &[f32], tuning: &str) -> Option<PitchResult> {
        self.samples.clear();
        for &x in input {
            let mut y = f64::from(x);
            for filter in &mut self.antialias {
                y = filter.process(y);
            }
            if self.phase == 0 {
                self.samples.push(y as f32);
            }
            self.phase = (self.phase + 1) % self.stride;
        }
        if self.samples.is_empty() {
            return None;
        }
        self.detector.process_chunk_f32(&self.samples, tuning)
    }
}

impl YinPitchDetector {
    // When room rumble masks periodicity, use peaks that explain the spectrum.
    // Infer a missing fundamental only from multiple harmonics. A single peak
    // must stand well above the background and lie in the instrument range.
    pub(super) fn spectral_pitch(&self, low: f32, high: f32, tuning: &str) -> Option<f32> {
        let step = self.sample_rate as f32 / self.block as f32;
        let spectrum = &self.fft_scratch[..self.block / 2];
        let energy: f32 = spectrum.iter().map(|x| x.norm_sqr()).sum();
        let tunings = TUNINGS.lock().ok()?;
        let strings = tunings.get(tuning)?;
        let mut best = None;
        let mut best_score = 0.0;
        for i in 2..spectrum.len() - 1 {
            let power = spectrum[i].norm_sqr();
            if power < 0.025 * energy
                || power <= spectrum[i - 1].norm_sqr()
                || power < spectrum[i + 1].norm_sqr()
            {
                continue;
            }
            let peak = self.peak_frequency(i)?;
            for divisor in 1..=4 {
                let f = peak / divisor as f32;
                if f < low || f > high {
                    continue;
                }
                // Only use ambiguous spectral evidence near a known string.
                // Strong periodic signals still use unrestricted YIN above.
                if !strings
                    .values()
                    .any(|target| (f as f64 / target).log2().abs() <= 0.1)
                {
                    continue;
                }
                let mut score = 0.0;
                let mut support = 0;
                let mut second_harmonic = false;
                for h in 1..=6 {
                    let k = (f * h as f32 / step).round() as usize;
                    if k + 1 >= spectrum.len() {
                        break;
                    }
                    let strength = spectrum[k].norm_sqr();
                    if strength > energy * 0.009 {
                        support += 1;
                        second_harmonic |= h == 2 && strength > energy * 0.045;
                        score += strength.sqrt() / (h as f32).sqrt();
                    }
                }
                // Do not promote low-frequency rumble to a string. Demand
                // stronger evidence there than for upper strings.
                if f < 120.
                    && !second_harmonic
                    && support < 3
                    && (divisor > 1 || power < 0.38 * energy)
                {
                    continue;
                }
                if support < 2 && (divisor != 1 || power < energy * 0.18) {
                    continue;
                }

                if score > best_score {
                    best_score = score;
                    best = Some(f);
                }
            }
        }
        best
    }
}

impl YinPitchDetector {
    // When a small speaker attenuates the fundamental, interpolating the
    // bins around it measures mostly noise. Look for independent support
    // from the second and third harmonics of the YIN period instead.
    pub(super) fn refine_streaming_peak(&self, estimate: f32, bin: usize) -> Option<f32> {
        let spectrum = &self.fft_scratch[..self.block / 2];
        let energy: f32 = spectrum.iter().map(|x| x.norm_sqr()).sum();
        let power = spectrum[bin].norm_sqr();
        if power >= 0.025 * energy {
            return self.peak_frequency(bin);
        }

        let step = self.sample_rate as f32 / self.block as f32;
        let harmonic = |order: f32| {
            let center = (estimate * order / step).round() as usize;
            let radius = (center as f32 * 0.025).ceil() as usize;
            let peak = (center.saturating_sub(radius).max(1)
                ..=(center + radius).min(spectrum.len() - 2))
                .max_by_key(|&i| spectrum[i].norm_sqr().to_bits())?;
            let strength = spectrum[peak].norm_sqr();
            if strength < 0.02 * energy
                || strength <= spectrum[peak - 1].norm_sqr()
                || strength <= spectrum[peak + 1].norm_sqr()
            {
                return None;
            }
            Some(self.peak_frequency(peak)? / order)
        };
        if let (Some(second), Some(third)) = (harmonic(2.), harmonic(3.)) {
            if (second / third - 1.).abs() < 0.008 {
                return Some((second + third) * 0.5);
            }
        }
        // A single out-of-range tone can produce a spurious longer period.
        // Never refine that period using just the spectral leakage.
        if power < 0.001 * energy {
            return None;
        }
        self.peak_frequency(bin)
    }
}
