<script lang="ts">
	import { env as PUBLIC } from '$env/dynamic/public';
	import { fade } from 'svelte/transition';
	import workletURL from '$lib/audio/pitch-worklet.js?url';
	import PitchParticles from '$lib/PitchParticles.svelte';

	let particleCents: number | null = null;

	import DetectorWorker from '$lib/audio/detector.worker?worker';
	import { TUNINGS, INSTRUMENT_PRESETS, type InstrumentPresetType } from '$lib/audio/tunings';

	// Variables
	const buildVersion =
		(browser ? PUBLIC.PUBLIC_BUILD_VERSION : undefined)
		?? `dev-${new Date().toISOString()}`;
	/* Tooltip visibility */
	let open = false;

	let sampleRate = -1;

	let analysisMs = 0;
	import { guides, origin } from '$lib/guides';
	import type { PageData } from './$types';
	export let data: PageData;
	const guide = data.guide;
	const initialNotes = TUNINGS.find(t => t.id === guide.id)!.note_names.join(" · ");
	const title = guide.heading + ' | No-Fuzz';
	const description = guide.slug
		? `${guide.heading} for ${initialNotes}. ${guide.tip}`
		: 'Tune guitar, bass or ukulele with your microphone. Free online tuner with standard and alternate tunings, no ads or signup. Audio stays on your device.';
	let tuning = guide.id;
	let instrumentPreset: InstrumentPresetType = guide.preset;

	// Detection quality feedback
	let lastConfidence: number = 0;
	let lastRms: number = 0;

	// Debug frequency graph
	type FrequencyDataPoint = {
		timestamp: number;
		freq: number;
		confidence: number;
	};
	const DEBUG_HISTORY_SECONDS = 15;
	const DEBUG_SAMPLE_INTERVAL_MS = 50; // Sample at most every 50ms to avoid too many points
	let frequencyHistory: FrequencyDataPoint[] = [];
	let lastDebugSampleTime = 0;
	let currentDetectedFreq: number | null = null;
	let debugCanvasVisible = false;

	// Debug canvas refs
	let canvas_debug: HTMLCanvasElement | null = null;
	let ctx_debug: CanvasRenderingContext2D | null = null;

	import { onMount } from 'svelte';
	import { browser } from '$app/environment';

	let canvas_container: HTMLDivElement | null = null;

	let canvas_static: HTMLCanvasElement | null = null;
	let ctx_static: CanvasRenderingContext2D | null = null;
	let canvas_dynamic: HTMLCanvasElement | null = null;
	let ctx_dynamic: CanvasRenderingContext2D | null = null;

	let audioContext: AudioContext | null = null;
	let workletNode: AudioWorkletNode | null = null;
	let input: MediaStreamAudioSourceNode | null = null;

	function resetCanvas() {
		if (!ctx_dynamic || !canvas_dynamic) {
			console.error('Canvas or context not found');
			return;
		}
		ctx_dynamic.clearRect(0, 0, canvas_dynamic.width, canvas_dynamic.height);
	}
	
	const DPR = browser ? window.devicePixelRatio || 1 : 1;
	let radius = 200 * DPR;

	function drawScale() {
		if (!canvas_static || !ctx_static || !canvas_container) {
			console.error('Canvas or context not found');
			return;
		}
		const canvas = canvas_static;
		const ctx = ctx_static;
		// Set canvas dimensions

		const { clientWidth: w, clientHeight: h } = canvas_container;
		radius = Math.max(20, Math.min(200, w * 0.9 - h * 0.4 - 28)) * DPR;
		
		const pixW = Math.floor(w * DPR);
		const pixH = Math.floor(h * DPR);

		const width = pixW;
		const height = pixH;

		// Draw the linear scale
		const startX = 0;
		const endX = width;
		const scaleY = height / 2;

		const centerX = (endX - startX) / 2;
		const drawScaleYMin = scaleY - (height * .20);
		const drawScaleYMax = scaleY + (height * .20);

		const lineWidth = 2 * DPR; //(height * .012);

		// draw center line
		const scaleColour = getScaleColour();
		const gaugeAlpha = 0.55;
		ctx.beginPath();
		ctx.strokeStyle = scaleColour;
		ctx.fillStyle = scaleColour;
		ctx.globalAlpha = gaugeAlpha;
		ctx.lineWidth = lineWidth;
		ctx.moveTo(centerX, drawScaleYMin); // Start above the main line
		ctx.lineTo(centerX, drawScaleYMax); // End below the main line
		ctx.stroke();

		// circle
		const centerY = drawScaleYMax + radius;
		ctx.beginPath();
		ctx.strokeStyle = scaleColour;
		ctx.lineWidth = lineWidth*2;
		ctx.arc(centerX, centerY, radius, Math.PI * 1.332, Math.PI * 1.668);
		//ctx.arc(centerX, centerY, radius, Math.PI, Math.PI * 2);
		ctx.stroke();

		// Triangle (nudge) at the bottom of the circle
		const triHeight = 12 * DPR;           // how tall your nudge is
		const triWidth  = 12 * DPR;           // how wide its base is
		const baseY     = centerY + radius;  // sits flush on the circle’s bottom

		ctx.beginPath();
		ctx.moveTo(centerX - triWidth/2, baseY);      // bottom-left of circle
		ctx.lineTo(centerX + triWidth/2, baseY);      // bottom-right of circle
		ctx.lineTo(centerX,            baseY + triHeight); // pointy tip
		ctx.closePath();

		ctx.fillStyle = scaleColour;
		ctx.fill();
		ctx.strokeStyle = scaleColour;
		ctx.stroke();
		ctx.globalAlpha = 1;
	}
	
	const getScaleColour = () =>
		getComputedStyle(document.documentElement)
			.getPropertyValue('--scale-fg').trim() || '#fff';

	
	let animation = 0;
	function updateIndicator(newCents: number) {
		startCents = currentCents;
		targetCents = newCents;
		tweenStart = performance.now();
		if (!animation) animation = requestAnimationFrame(tick);
	}
	// ------------- Animation state -------------
	let currentCents = 0;           // where the needle is right now
	let targetCents  = 0;           // where we want it to end up
	let startCents   = 0;           // value at the moment the tween starts
	let tweenStart   = 0;           // time (ms) tween started
	const TWEEN_MS   = 180;         // duration of one glide (adjust to taste)

	// simple ease-out (feels a bit “springy”, but cheap)
	const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

	// ------------  Main animation loop ---------
	function tick(now: number) {
		// progress 0‥1
		const t = Math.max(0, Math.min(1, (now - tweenStart) / TWEEN_MS));
		const eased = easeOutCubic(t);

		// lerp between the start value and the latest target
		const centsNow = startCents + (targetCents - startCents) * eased;

		drawIndicator(centsNow);

		currentCents = centsNow;                   // keep state in sync

		animation = t < 1 ? requestAnimationFrame(tick) : 0;
	}

	// The full offset stays visible in the readout beyond the ±30-cent scale.
	function drawIndicator(cents: number) {
		if (!canvas_dynamic || !ctx_dynamic || !canvas_container) return;

		// Helpers
		const { clientWidth: w, clientHeight: h } = canvas_container;
		const DPR = window.devicePixelRatio || 1;
		const W = Math.floor(w * DPR);
		const H = Math.floor(h * DPR);

		ctx_dynamic.clearRect(0, 0, W, H);
		const ctx = ctx_dynamic;

		const midX = W / 2;
		const absC = Math.abs(cents);
		const colour =
			absC <= 2   ? '#4CAF50' :   // spot-on
			absC <= 10  ? '#FFEB3B' :   // close
						'#FF4C4C';    // off

		function drawNeedle(cents:number, centerX:number, centerY:number, length:number, colour:string) {
			// Clamp cents to the expected range
			cents = Math.max(-30, Math.min(30, cents));

			// Convert cents to angle in radians (max ±30° = ±π/6)
			const maxAngle = Math.PI / 6;
			const angle = (cents / 30) * maxAngle;

			ctx.save();

			ctx.translate(centerX, centerY); // Move origin to pivot point
			ctx.rotate(angle);               // Rotate needle based on tuning

			const lineWidth = 2 * DPR;

			ctx.beginPath();
			ctx.moveTo(0, -radius-lineWidth); // Needle tip
			ctx.lineTo(0, -length-radius); // Needle length upwards
			ctx.strokeStyle = colour;
			ctx.lineWidth = 2 * DPR;
			ctx.stroke();

			ctx.restore();
		}

		function drawNeedleTipTicks(centerX: number, centerY: number, length: number) {
			const maxAngle = Math.PI / 6;
			const tickRadius = radius + length + 18 * DPR;
			const scaleColour = getScaleColour();

			for (let tickCents = -30; tickCents <= 30; tickCents += 5) {
				const isCenter = tickCents === 0;
				const isMajor = tickCents % 10 === 0;
				const angle = -Math.PI / 2 + (tickCents / 30) * maxAngle;
				const tickLength = (isCenter ? 16 : isMajor ? 10 : 6) * DPR;
				const innerRadius = tickRadius - tickLength / 2;
				const outerRadius = tickRadius + tickLength / 2;
				const innerX = centerX + Math.cos(angle) * innerRadius;
				const innerY = centerY + Math.sin(angle) * innerRadius;
				const outerX = centerX + Math.cos(angle) * outerRadius;
				const outerY = centerY + Math.sin(angle) * outerRadius;

				ctx.beginPath();
				ctx.strokeStyle = scaleColour;
				ctx.globalAlpha = isCenter ? 0.55 : isMajor ? 0.32 : 0.18;
				ctx.lineWidth = (isCenter ? 2 : 1) * DPR;
				ctx.moveTo(innerX, innerY);
				ctx.lineTo(outerX, outerY);
				ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}

		const pixH = Math.floor(h * DPR);
		const height = pixH;
		const scaleY = height / 2;
		const drawScaleYMax = scaleY + (height * .20);
		const drawScaleYMin = scaleY - (height * .20);
		const needleY = drawScaleYMax + radius;
		let length = drawScaleYMax - drawScaleYMin;
		drawNeedleTipTicks(midX, needleY, length);
		drawNeedle(cents, midX, needleY, length, colour);
		

		length = (drawScaleYMax - drawScaleYMin) * .9;
		drawNeedle(cents, midX, needleY, length, getScaleColour());
	}

	// Add a frequency sample to the debug history
	function addFrequencyToHistory(freq: number, confidence: number) {
		const now = performance.now();
		if (now - lastDebugSampleTime < DEBUG_SAMPLE_INTERVAL_MS) return;
		lastDebugSampleTime = now;

		frequencyHistory.push({ timestamp: now, freq, confidence });

		// Remove old samples (older than DEBUG_HISTORY_SECONDS)
		const cutoff = now - DEBUG_HISTORY_SECONDS * 1000;
		while (frequencyHistory.length > 0 && frequencyHistory[0].timestamp < cutoff) {
			frequencyHistory.shift();
		}
	}

	// Draw the debug frequency graph
	function drawDebugGraph() {
		if (!canvas_debug || !ctx_debug) return;

		const ctx = ctx_debug;
		const DPR = window.devicePixelRatio || 1;
		const W = canvas_debug.width;
		const H = canvas_debug.height;

		// Clear
		ctx.clearRect(0, 0, W, H);

		// Background
		ctx.fillStyle = 'rgba(0, 0, 0, 0.85)';
		ctx.fillRect(0, 0, W, H);

		// Margins (right margin includes space for note labels)
		const margin = { top: 30 * DPR, right: 120 * DPR, bottom: 40 * DPR, left: 60 * DPR };
		const plotW = W - margin.left - margin.right;
		const plotH = H - margin.top - margin.bottom;

		// Get current tuning frequencies
		const tuningObj = TUNINGS.find(t => t.id === tuning) || TUNINGS[0];
		const targetFreqs = tuningObj.freqs;
		const noteNames = tuningObj.note_names;

		// Determine frequency range (log scale)
		const allFreqs = [...targetFreqs];
		if (frequencyHistory.length > 0) {
			allFreqs.push(...frequencyHistory.map(p => p.freq));
		}
		if (currentDetectedFreq) {
			allFreqs.push(currentDetectedFreq);
		}

		// Add some padding to the frequency range
		const minTargetFreq = Math.min(...targetFreqs);
		const maxTargetFreq = Math.max(...targetFreqs);
		const freqMin = Math.max(20, minTargetFreq * 0.7);
		const freqMax = maxTargetFreq * 1.4;

		// Log scale helpers
		const logMin = Math.log10(freqMin);
		const logMax = Math.log10(freqMax);
		const freqToY = (f: number) => {
			const logF = Math.log10(Math.max(freqMin, Math.min(freqMax, f)));
			const normalized = (logF - logMin) / (logMax - logMin);
			return margin.top + plotH * (1 - normalized); // Invert Y so low freqs are at bottom
		};

		// Time scale (last DEBUG_HISTORY_SECONDS seconds)
		const now = performance.now();
		const timeMin = now - DEBUG_HISTORY_SECONDS * 1000;
		const timeToX = (t: number) => {
			const normalized = (t - timeMin) / (DEBUG_HISTORY_SECONDS * 1000);
			return margin.left + plotW * normalized;
		};

		// Draw grid lines and frequency labels
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
		ctx.lineWidth = 1 * DPR;

		// Horizontal grid lines at nice frequency values
		const gridFreqs = [30, 50, 80, 100, 150, 200, 300, 400, 500];
		ctx.font = `${10 * DPR}px monospace`;
		ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
		ctx.textAlign = 'right';
		ctx.textBaseline = 'middle';

		for (const f of gridFreqs) {
			if (f >= freqMin && f <= freqMax) {
				const y = freqToY(f);
				ctx.beginPath();
				ctx.moveTo(margin.left, y);
				ctx.lineTo(W - margin.right, y);
				ctx.stroke();
				ctx.fillText(`${f}`, margin.left - 5 * DPR, y);
			}
		}

		// Draw target frequency bands/lines
		ctx.lineWidth = 2 * DPR;
		for (let i = 0; i < targetFreqs.length; i++) {
			const freq = targetFreqs[i];
			const note = noteNames[i];
			const y = freqToY(freq);

			// Draw band (±5% around target)
			const bandTop = freqToY(freq * 1.03);
			const bandBot = freqToY(freq * 0.97);
			ctx.fillStyle = 'rgba(76, 175, 80, 0.15)';
			ctx.fillRect(margin.left, bandTop, plotW, bandBot - bandTop);

			// Draw target line
			ctx.strokeStyle = 'rgba(76, 175, 80, 0.8)';
			ctx.setLineDash([5 * DPR, 5 * DPR]);
			ctx.beginPath();
			ctx.moveTo(margin.left, y);
			ctx.lineTo(W - margin.right, y);
			ctx.stroke();
			ctx.setLineDash([]);

			// Label
			ctx.fillStyle = '#4CAF50';
			ctx.font = `bold ${11 * DPR}px monospace`;
			ctx.textAlign = 'left';
			ctx.fillText(`${note} (${freq.toFixed(1)} Hz)`, W - margin.right + 5 * DPR, y);
		}

		// Draw time axis
		ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
		ctx.lineWidth = 1 * DPR;
		ctx.beginPath();
		ctx.moveTo(margin.left, H - margin.bottom);
		ctx.lineTo(W - margin.right, H - margin.bottom);
		ctx.stroke();

		// Time labels
		ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
		ctx.font = `${10 * DPR}px monospace`;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		for (let s = 0; s <= DEBUG_HISTORY_SECONDS; s += 3) {
			const t = now - (DEBUG_HISTORY_SECONDS - s) * 1000;
			const x = timeToX(t);
			ctx.fillText(`-${DEBUG_HISTORY_SECONDS - s}s`, x, H - margin.bottom + 5 * DPR);
		}

		// Draw frequency history as a line
		if (frequencyHistory.length > 1) {
			ctx.strokeStyle = 'rgba(255, 235, 59, 0.8)';
			ctx.lineWidth = 2 * DPR;
			ctx.beginPath();
			let started = false;
			for (const point of frequencyHistory) {
				const x = timeToX(point.timestamp);
				const y = freqToY(point.freq);
				if (!started) {
					ctx.moveTo(x, y);
					started = true;
				} else {
					ctx.lineTo(x, y);
				}
			}
			ctx.stroke();

			// Draw individual points with confidence-based opacity
			for (const point of frequencyHistory) {
				const x = timeToX(point.timestamp);
				const y = freqToY(point.freq);
				const alpha = 0.3 + point.confidence * 0.7;
				ctx.fillStyle = `rgba(255, 235, 59, ${alpha})`;
				ctx.beginPath();
				ctx.arc(x, y, 3 * DPR, 0, Math.PI * 2);
				ctx.fill();
			}
		}

		// Highlight current detected frequency
		if (currentDetectedFreq && frequencyHistory.length > 0) {
			const lastPoint = frequencyHistory[frequencyHistory.length - 1];
			const x = timeToX(lastPoint.timestamp);
			const y = freqToY(currentDetectedFreq);

			// Larger circle for current
			ctx.fillStyle = '#FF5722';
			ctx.beginPath();
			ctx.arc(x, y, 6 * DPR, 0, Math.PI * 2);
			ctx.fill();

			// Current frequency label
			ctx.fillStyle = '#FF5722';
			ctx.font = `bold ${12 * DPR}px monospace`;
			ctx.textAlign = 'left';
			ctx.fillText(`${currentDetectedFreq.toFixed(1)} Hz`, x + 10 * DPR, y);
		}

		// Title
		ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
		ctx.font = `bold ${12 * DPR}px monospace`;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'top';
		ctx.fillText('Frequency Debug (last 15s)', margin.left, 8 * DPR);

		// Legend - positioned below the title
		const legendY = 22 * DPR;
		const legendX = margin.left;
		ctx.font = `${10 * DPR}px monospace`;

		// Detected freq legend
		ctx.fillStyle = '#FFEB3B';
		ctx.fillRect(legendX, legendY, 10 * DPR, 10 * DPR);
		ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
		ctx.textBaseline = 'middle';
		ctx.fillText('Detected', legendX + 14 * DPR, legendY + 5 * DPR);

		// Target freq legend
		ctx.fillStyle = '#4CAF50';
		ctx.fillRect(legendX + 80 * DPR, legendY, 10 * DPR, 10 * DPR);
		ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
		ctx.fillText('Target', legendX + 94 * DPR, legendY + 5 * DPR);
	}

	// Show/hide debug graph
	function showDebugGraph() {
		debugCanvasVisible = true;
		// Use tick/setTimeout to let Svelte render the canvas first
		setTimeout(() => {
			if (canvas_debug) {
				const DPR = window.devicePixelRatio || 1;
				// Get computed size from CSS
				const rect = canvas_debug.getBoundingClientRect();
				const w = rect.width || 500;
				const h = rect.height || 300;
				canvas_debug.width = w * DPR;
				canvas_debug.height = h * DPR;
				ctx_debug = canvas_debug.getContext('2d');
				drawDebugGraph();
			}
		}, 0);
	}

	function hideDebugGraph() {
		debugCanvasVisible = false;
	}


	function resizeCanvas() {
		if (!canvas_container || !canvas_static || !canvas_dynamic || !ctx_static || !ctx_dynamic) {
			console.error("missing DOM refs");
			return;
		}

		const { clientWidth: w, clientHeight: h } = canvas_container;
		const DPR = window.devicePixelRatio || 1;
		const pixW = Math.floor(w * DPR);
		const pixH = Math.floor(h * DPR);

		if (canvas_static.width !== pixW || canvas_static.height !== pixH) {
			// redraw only when size changed
			canvas_static.width  = pixW;
			canvas_static.height = pixH;
			drawScale();
		}

		canvas_dynamic.width = pixW;
		canvas_dynamic.height = pixH;
		ctx_dynamic.clearRect(0, 0, pixW, pixH);
		if (particleCents !== null) drawIndicator(particleCents);
	}

	type MicState = 'idle' | 'starting' | 'listening' | 'error';
	let state: MicState = 'idle';
	let errorMessage = '';
	let stream: MediaStream | undefined;
	let worker: Worker | undefined;
	let revision = 0;
	let attempt = 0;
	let locked = -1;
	let active = -1;
	let completed: number[] = [];
	let stableFrom = 0;
	let candidate = -1;
	let lastReading = 0;
	let consecutive = 0;
	let readings: number[] = [];
	let weak = false;
	let clearTimer: ReturnType<typeof setTimeout>;
	let startTimer: ReturnType<typeof setTimeout>;
	$: selected = TUNINGS.find(t => t.id === tuning)!;
	$: currentGuide = guides.find(g => g.id === tuning)!;
	let settings: HTMLDialogElement;
	$: inTune = particleCents !== null && Math.abs(particleCents) <= 2;
	$: advice = particleCents === null ? '' : inTune ? 'In tune' : particleCents < 0 ? 'Flat · Tune up' : 'Sharp · Tune down';

	function clearReading() {
		clearTimeout(clearTimer);
		cancelAnimationFrame(animation);
		animation = 0;
		active = -1;
		candidate = -1;
		readings = [];
		stableFrom = 0;
		particleCents = currentDetectedFreq = null;
		lastRms = lastConfidence = 0;
		currentCents = targetCents = 0;
		resetCanvas();
	}

	function configure(port?: MessagePort) {
		clearReading();
		weak = false;
		frequencyHistory = [];
		const config = TUNINGS.find(t => t.id === tuning)!;
		worker?.postMessage({ revision: ++revision, rate: sampleRate, preset: instrumentPreset,
			tuning: config, port }, port ? [port] : []);
	}

	function changePreset(id: string) {
		instrumentPreset = id as InstrumentPresetType;
		completed = [];
		configure();
	}

	function changeTuning(id: string) {
		const next = guides.find(g => g.id === id)!;
		if (next.preset !== 'acoustic' || instrumentPreset === 'bass' || instrumentPreset === 'extended-range' || tuning === 'ukulele-gcea') {
			instrumentPreset = next.preset;
		}
		tuning = id;
		locked = -1;
		completed = [];
		configure();
	}

	function chooseString(index: number) {
		if (index === locked) return;
		locked = index;
		clearReading();
	}

	function enableManual() {
		if (locked >= 0) return;
		const next = selected.freqs.findIndex((_, i) => !completed.includes(i));
		chooseString(active >= 0 ? active : Math.max(0, next));
	}

	function acceptPitch(freq: number) {
		const offsets = selected.freqs.map(f => 1200 * Math.log2(freq / f));
		const index = locked >= 0 ? locked : offsets.reduce((best, x, i) =>
			Math.abs(x) < Math.abs(offsets[best]) ? i : best, 0);
		const cents = offsets[index];
		if (Math.abs(cents) > 400) return;
		// Hold the previous display through isolated octave errors and attack noise.
		const now = performance.now();
		if (candidate !== index || now - lastReading > 120) {
			candidate = index;
			consecutive = 0;
			readings = [];
			stableFrom = 0;
		}
		lastReading = now;
		readings.push(cents);
		if (readings.length > 3) readings.shift();
		// Confirm changes for two extra frames while the old string rings out.
		const switching = active !== -1 && active !== index;
		consecutive++;
		if (consecutive < (switching ? 5 : 3)) return;
		if (Math.max(...readings) - Math.min(...readings) > 35) {
			consecutive = 0;
			stableFrom = 0;
			return;
		}
		clearTimeout(clearTimer);
		clearTimer = setTimeout(clearReading, 450);
		const median = [...readings].sort((a,b) => a-b)[1];
		active = index;
		particleCents = median;
		weak = false;
		if (Math.abs(median) <= 2 && lastConfidence >= 0.6) {
			stableFrom ||= now;
			if (now - stableFrom >= 350 && !completed.includes(index)) completed = [...completed, index];
		} else {
			stableFrom = 0;
			if (Math.abs(median) > 5 && completed.includes(index)) completed = completed.filter(i => i !== index);
		}
		currentDetectedFreq = freq;
		addFrequencyToHistory(freq, lastConfidence);
		if (debugCanvasVisible) drawDebugGraph();
		updateIndicator(median);
	}

	function stop() {
		attempt++;
		clearTimeout(startTimer);
		clearReading();
		worker?.terminate();
		worker = undefined;
		input?.disconnect();
		workletNode?.disconnect();
		stream?.getTracks().forEach(track => track.stop());
		stream = undefined;
		void audioContext?.close();
		audioContext = null;
		state = 'idle';
		weak = false;
	}

	function fail(message: string) {
		stop();
		errorMessage = message;
		state = 'error';
	}

	async function start() {
		if (!navigator.mediaDevices?.getUserMedia) return fail('Microphone unavailable. Open this site in Safari or Chrome over HTTPS.');
		const id = ++attempt;
		completed = [];
		state = 'starting';
		try {
			const ctx = audioContext = new AudioContext();
			await ctx.resume();
			if (attempt !== id) return;
			const mic = await navigator.mediaDevices.getUserMedia({ audio: {
				echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1
			}});
			if (attempt !== id) {
				mic.getTracks().forEach(t => t.stop());
				return;
			}
			stream = mic;
			mic.getAudioTracks()[0].onended = () => {
				if (attempt === id) fail('Microphone disconnected. Reconnect it and try again.');
			};
			const failed = () => {
				if (attempt === id) fail('Audio processing stopped. Try starting the tuner again.');
			};
			startTimer = setTimeout(failed, 15000);
			await ctx.audioWorklet.addModule(workletURL);
			if (attempt !== id) return;
			sampleRate = ctx.sampleRate;
			worker = new DetectorWorker();
			worker.onerror = failed;
			worker.onmessage = ({ data }) => {
				if (attempt !== id) return;
				if (data.error) return failed();
				if (data.revision !== revision) return;
				if (data.ready) {
					clearTimeout(startTimer);
					state = 'listening';
				} else if (data.freq) {
					lastConfidence = data.confidence;
					lastRms = data.rms;
					analysisMs = data.elapsed;
					acceptPitch(data.freq);
				} else weak = data.weak;
			};
			const channel = new MessageChannel();
			configure(channel.port1);
			workletNode = new AudioWorkletNode(ctx, 'pitch-worklet', { channelCount: 1, channelCountMode: 'explicit' });
			workletNode.onprocessorerror = failed;
			workletNode.port.postMessage(channel.port2, [channel.port2]);
			input = ctx.createMediaStreamSource(mic);
			const silence = ctx.createGain();
			silence.gain.value = 0;
			input.connect(workletNode).connect(silence).connect(ctx.destination);
		} catch (error) {
			if (attempt !== id) return;
			const name = error instanceof Error ? error.name : '';
			fail(name === 'NotAllowedError' ? 'Microphone blocked. Allow microphone access in site settings, then retry.'
				: name === 'NotFoundError' ? 'No microphone found. Connect a microphone and retry.'
				: 'Could not start audio. Check your microphone and close other apps using it.');
		}
	}

	// onMount logic
	onMount(() => {
		canvas_container = document.getElementById('canvas_container') as HTMLDivElement;
		canvas_static = document.getElementById('canvas_static')  as HTMLCanvasElement;
		ctx_static = canvas_static?.getContext('2d') ?? null;
		canvas_dynamic = document.getElementById('canvas_dynamic') as HTMLCanvasElement;
		ctx_dynamic = canvas_dynamic?.getContext('2d') ?? null;

		if (!canvas_static || !ctx_static || !canvas_dynamic || !ctx_dynamic) {
			console.error('Canvas elements not found');
			return;
		}

		// this should work on mobile too
		resizeCanvas();

		// watch container size changes
		const containerRO = new ResizeObserver(() => resizeCanvas());
		containerRO.observe(canvas_container);
		window.addEventListener('resize', resizeCanvas, { passive: true }); // fall back on window resize/orientation just in case

		// watch OS light/dark toggle
		const themeMQ = window.matchMedia('(prefers-color-scheme: dark)');
		const handleThemeChange = () => {
			drawScale(); // repaint static layer in new colours
			resetCanvas(); // clear dynamic canvas, wait for next audio frame to arrive and redraw
		};
		themeMQ.addEventListener('change', handleThemeChange);
		window.addEventListener('pagehide', stop);
		return () => {
			window.removeEventListener('pagehide', stop);
			window.removeEventListener('resize', resizeCanvas);
			themeMQ.removeEventListener('change', handleThemeChange);
			containerRO.disconnect();
			stop();
		};
	});
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="description" content={description} />
	<link rel="canonical" href={origin + guide.path} />
	<meta property="og:title" content={title} />
	<meta property="og:description" content={description} />
	<meta property="og:url" content={origin + guide.path} />
</svelte:head>

<button class="settings" aria-label="Settings" aria-haspopup="dialog" on:click={() => settings.showModal()}>
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
		<path d="M10 2h4l.6 2.4 2 .9 2.2-1.2 2.9 2.9-1.2 2.2.9 2 2.1.6v3.8l-2.1.6-.9 2 1.2 2.2-2.9 2.9-2.2-1.2-2 .9-.6 2.4h-4L9.4 23l-2-.9-2.2 1.2-2.9-2.9 1.2-2.2-.9-2-2.1-.6v-3.8l2.1-.6.9-2L2.3 7l2.9-2.9 2.2 1.2 2-.9Z" transform="translate(1.2 -.33) scale(.9)"/>
		<circle cx="12" cy="12" r="3.6"/>
	</svg>
</button>

<dialog bind:this={settings} aria-labelledby="settings-title"
	on:pointerdown={e => { if (e.target === settings) settings.close(); }}>
	<form method="dialog">
		<header>
			<h2 id="settings-title">Settings</h2>
			<button>Done</button>
		</header>
		<label for="instrument">Instrument</label>
		<select class="tuning-select" id="instrument" value={instrumentPreset}
			on:change={e => changePreset(e.currentTarget.value)}>
			{#each INSTRUMENT_PRESETS as p}
				<option value={p.id}>{p.label}</option>
			{/each}
		</select>
		<label for="tuning">Tuning</label>
		<select class="tuning-select" id="tuning" value={tuning}
			on:change={e => changeTuning(e.currentTarget.value)}>
			{#each TUNINGS as t}
				<option value={t.id}>{t.label}</option>
			{/each}
		</select>
		<details class="other">
			<summary>Tuning pages</summary>
			<nav aria-label="Tuning pages" data-sveltekit-reload>
				{#each guides as g}
					<a href={g.path} aria-current={g.id === tuning ? 'page' : undefined}>{g.slug ? g.heading : 'Standard E Guitar Tuner'}</a>
				{/each}
			</nav>
		</details>
	</form>
</dialog>

<h1 class="visually-hidden">{currentGuide.heading}</h1>
<section aria-label="Instrument tuner">
	<div class="readout">
		{#if state === 'listening'}
			{#if particleCents !== null && active >= 0}
				<strong class:success={inTune}>{selected.note_names[active]}</strong>
				<span class="cents">{particleCents > 0.05 ? '+' : ''}{(Math.abs(particleCents) < 0.05 ? 0 : particleCents).toFixed(1)} ¢</span>
			{/if}
			<div role="status" class:success={inTune}>
				{advice || (weak ? 'Weak signal · Move closer' : locked >= 0 ? 'Pluck ' + selected.note_names[locked] : 'Listening · Pluck one string')}
			</div>
		{:else if state === 'error'}
			<div role="alert">{errorMessage}</div>
		{:else if state === 'starting'}
			<div role="status">Allow microphone access to tune</div>
		{:else}
			<div class="subtitle">{selected.label}</div>
		{/if}
	</div>
	<div id="canvas_container" aria-hidden="true">
		<PitchParticles cents={particleCents} trailStrength={0} particleCount={50} transparent/>
		<canvas id="canvas_static"></canvas>
		<canvas id="canvas_dynamic"></canvas>
	</div>
	<div class="strings">
		<div class="row" role="group" aria-label="String progress">
			{#each selected.note_names as note, i}
				{@const done = completed.includes(i)}
				{#if locked < 0}
					<span class="marker" class:active={active === i} class:done>
						{note}{#if done}<span class="visually-hidden"> tuned</span>{/if}
					</span>
				{:else}
					<button class="target" aria-label={note + (done ? ' tuned' : '')} aria-pressed={locked === i}
						on:click={() => chooseString(i)}>
						<span class="marker" class:done>{note}</span>
					</button>
				{/if}
			{/each}
		</div>
		<div class="modes" role="group" aria-label="String selection">
			<button aria-pressed={locked < 0} on:click={() => chooseString(-1)}>Auto</button>
			<button aria-pressed={locked >= 0} on:click={enableManual}>Manual</button>
		</div>
		{#if completed.length === selected.freqs.length}<div class="success complete" role="status">All strings tuned ✓</div>{/if}
	</div>
	<button class="mic" class:running={state === 'listening'}
		on:click={() => state === 'listening' || state === 'starting' ? stop() : start()}>
		{#if state === 'listening'}
			<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2" width="12" height="12" rx="2" fill="currentColor"/></svg>
			Stop tuner
		{:else if state === 'starting'}
			Cancel
		{:else}
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
				<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0m-7 7v4m-3 0h6"/>
			</svg>
			{state === 'error' ? 'Retry mic' : 'Start tuner'}
		{/if}
	</button>
</section>

<button
	class="info-btn"
	on:mouseenter={() => { open = true; showDebugGraph(); }}
	on:mouseleave={() => { open = false; hideDebugGraph(); }}
	on:focusin={() => { open = true; showDebugGraph(); }}
	on:focusout={() => { open = false; hideDebugGraph(); }}
	aria-label="Tuner diagnostics" aria-describedby={open ? "build-id" : undefined}>
	<!--  tiny info icon (Heroicons "information-circle")  -->
	<svg class="icon" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
		<path fill-rule="evenodd"
			d="M18 10A8 8 0 11 2 10a8 8 0 0116 0zm-8-3a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5zM9 8.75a1 1 0 012 0v6.5a1 1 0 11-2 0v-6.5z"
			clip-rule="evenodd" />
	</svg>

	{#if open}
		<div class="bubble" id="build-id" transition:fade>
			Build&nbsp;{buildVersion}<br><br>
			Preset: {instrumentPreset}<br>
			Sample rate: {sampleRate} Hz<br>
			Confidence: {(lastConfidence * 100).toFixed(0)}%<br>
			Signal (RMS): {(lastRms * 1000).toFixed(1)}<br><br>
			Analysis: {analysisMs.toFixed(2)} ms
		</div>
	{/if}
</button>

<!-- Debug frequency graph (shown on info hover) -->
{#if debugCanvasVisible}
	<div class="debug-graph-container" transition:fade>
		<canvas bind:this={canvas_debug} id="canvas_debug"></canvas>
	</div>
{/if}

<style>
	.settings, .info-btn {
		position: fixed;
		bottom: max(1rem, env(safe-area-inset-bottom));
		z-index: 20;
		color: var(--fg);
	}
	.settings { left: 0.75rem; background: transparent; padding: 0; border: 0; cursor: pointer; }
	summary { cursor: pointer; }
	.settings, .info-btn {
		width: 44px;
		height: 44px;
		display: grid;
		place-items: center;
		opacity: 0.72;
	}
	dialog::backdrop { background: #0007; }
	dialog {
		color: var(--fg);
		width: min(22rem, 100vw - 1.5rem);
		max-height: 65dvh;
		box-sizing: border-box;
		overflow: auto;
		overscroll-behavior: contain;
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 1rem;
		box-shadow: 0 8px 32px #0002;
		padding: 0;
	}
	form { padding: 1rem; }
	header { display: flex; justify-content: space-between; align-items: center; }
	header h2 { margin: 0; font-size: 1.25rem; color: inherit; }
	header button {
		background: transparent;
		color: inherit;
		border: none;
		min-height: 44px;
		cursor: pointer;
		font: inherit;
		font-weight: 600;
	}
	label { display: block; margin: 1rem 0 0.35rem; font-size: 0.9rem; }
	.other { border-top: 1px solid var(--border); margin-top: 1.25rem; }
	.other summary { padding: 0.8rem 0; }
	nav a { display: block; padding: 0.8rem 1rem; border-top: 1px solid var(--border); color: inherit; }
	nav a[aria-current] { font-weight: bold; }
	nav a:hover { background: var(--color-bg-1); }


	section {
		position: relative;
		height: 100dvh;
		display: grid;
		grid-template-rows: minmax(0,1fr) 40% minmax(100px,1fr) 5rem;
		justify-items: center;
		align-items: center;
		font-family: system-ui, sans-serif;
		--green: #086641;
	}
	@media (prefers-color-scheme: dark) { section { --green: #86eab4; } }
	.row { display: flex; justify-content: center; gap: clamp(3px, 1vw, 8px); }
	.tuning-select, section button {
		background: var(--bg);
		border: 1px solid var(--border);
		color: var(--fg);
		border-radius: 0.8rem;
		font: inherit;
		min-height: 44px;
		cursor: pointer;
	}
	.tuning-select { width: 100%; padding: 0 0.6rem; font-size: 16px; }
	.readout, .strings { text-align: center; z-index: 1; }
	.readout { font-size: clamp(16px, 2.4vh, 22px); max-width: min(92vw, 26rem); }
	.readout strong { font-size: clamp(28px, 5vh, 48px); }
	.cents { margin-left: 0.6rem; font-variant-numeric: tabular-nums; }
	.subtitle { margin-top: 0.35rem; font-size: 0.94rem; opacity: 0.78; }
	[role=alert] { font-size: 0.94rem; }
	.success { color: var(--green); font-weight: 600; }
	.strings { position: relative; display: grid; justify-items: center; gap: 0.45rem; }
	.row { width: min(96vw, 26rem); align-items: center; height: 44px; gap: 0; }
	.marker, .row button.target {
		display: grid;
		place-items: center;
		flex: 0 1 47px;
		min-width: 0;
		font-size: 0.86rem;
		font-weight: 550;
		font-variant-numeric: tabular-nums;
	}
	.row button.target { border: 0; background: transparent; padding: 0; }
	.marker { position: relative; height: 44px; }
	.target .marker { width: 100%; }
	.marker::before {
		content: '';
		position: absolute;
		width: clamp(32px, 8.6vw, 36px);
		aspect-ratio: 1;
		border-radius: 50%;
		background: color-mix(in srgb, currentColor 7%, transparent);
		z-index: -1;
	}
	.marker.active::before, .target .marker::before { box-shadow: inset 0 0 0 1px var(--fg); }
	.marker.active::before { box-shadow: inset 0 0 0 2px var(--fg); }
	.marker.done { color: var(--green); }
	.marker.done::before { background: color-mix(in srgb, var(--green) 16%, var(--bg)); }
	.marker.done::after {
		content: '✓';
		font: bold 10px/15px system-ui;
		width: 15px;
		position: absolute;
		top: 0;
		right: 0;
		border-radius: 50%;
		color: var(--bg);
		background: var(--green);
	}
	.target[aria-pressed=true] .marker { color: var(--bg); }
	.target[aria-pressed=true] .marker::before { background: var(--fg); }
	.modes { display: flex; padding: 3px; border-radius: 2rem; background: color-mix(in srgb, var(--fg) 8%, transparent); }
	.modes button { background: transparent; border: 0; width: 5rem; min-height: 38px; border-radius: 2rem; font-size: 0.85rem; }
	.modes button[aria-pressed=true] { background: var(--bg); font-weight: 600; box-shadow: 0 1px 3px #0002; }
	.complete { position: absolute; bottom: 100%; font-size: 0.85rem; }
	section button.mic {
		position: fixed;
		bottom: max(1rem, env(safe-area-inset-bottom));
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.55rem;
		width: 10rem;
		height: 46px;
		z-index: 2;
		border-radius: 2rem;
		font-size: 1rem;
		font-weight: 600;
		background: var(--fg);
		color: var(--bg);
	}
	.mic.running svg { color: #ff6262; }
	#canvas_container { width: min(96vw, 38rem); height: 100%; position: relative; }
	#canvas_container canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
	@media (max-height: 550px) {
		section { grid-template-rows: 1fr auto 4.1rem; grid-template-columns: 1fr 1fr; }
		.strings { grid-column: 1 / -1; }
		#canvas_container { width: 47vw; height: min(36dvh, 100%); }
		.readout { width: 47vw; }
		.strings { display: flex; align-items: center; }
		.row { width: min(58vw, 25rem); }
		.modes button { width: min(18vw, 5rem); }
		.settings, .info-btn, section button.mic { bottom: 0.5rem; }
	}
	.info-btn { right: 0.75rem; background: transparent; border: 0; padding: 0; cursor: help; }
	/* optional focus ring for a11y */
	.info-btn:focus-visible {
		outline: 2px solid var(--accent-500, #888);
		outline-offset: 2px;
	}

	/* icon --------------------------------------------- */
	.icon {
		width: 1.25rem;
		height: 1.25rem;
		color: var(--accent-500, #888);
		pointer-events: none;  /* keep tooltip trigger on button */
	}

	/* tooltip bubble ----------------------------------- */
	.bubble {
		position: absolute;
		bottom: 150%;
		right: 0;
		text-align: left;

		background: var(--bg);
		color: var(--fg);
		padding: 0.35rem 0.6rem;
		font: 0.72rem/1 monospace;
		border-radius: 0.3rem;
		white-space: nowrap;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
		pointer-events: none;
	}

	/* Debug frequency graph */
	.debug-graph-container {
		position: fixed;
		left: 1rem;
		bottom: 1rem;
		z-index: 9998;
		border-radius: 0.5rem;
		overflow: hidden;
		box-shadow: 0 8px 32px rgba(0, 0, 0, 0.4);
		pointer-events: none;
	}

	#canvas_debug {
		width: 500px;
		height: 300px;
		display: block;
	}

	/* Responsive adjustments for smaller screens */
	@media (max-width: 600px) {
		.debug-graph-container {
			left: 0.5rem;
			bottom: 0.5rem;
			max-width: calc(100vw - 1rem);
		}

		#canvas_debug {
			width: 100%;
			max-width: 350px;
			height: 200px;
		}
	}
</style>
