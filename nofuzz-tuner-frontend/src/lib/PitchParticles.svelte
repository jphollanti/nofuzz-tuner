<script lang="ts">
	import { onMount } from 'svelte';

	export let cents: number | null;
	export let inTune: boolean;
	export let paused: boolean;

	let canvas: HTMLCanvasElement;
	let redraw: ((paused: boolean, inTune: boolean) => void) | undefined;
	$: redraw?.(paused, inTune);

	onMount(() => {
		const ctx = canvas.getContext('2d')!;
		const reduced = matchMedia('(prefers-reduced-motion: reduce)');
		const dark = matchMedia('(prefers-color-scheme: dark)');
		const dust = Array.from({ length: 155 }, () => ({
			x: Math.random(), y: Math.random(), vx: 0, vy: 0,
			phase: Math.random() * Math.PI * 2, depth: Math.random()
		}));
		let width = 0, height = 0, frame = 0, last = 0, time = 0;

		function draw(now: number) {
			frame = 0;
			const still = reduced.matches || paused;
			const dt = still ? 0 : Math.min(0.05, (now - last) / 1000);
			last = now;
			time += dt;
			const blend = 1 - Math.exp(-dt * (inTune ? 12 : 7));
			const wind = cents === null || inTune ? 0 :
				Math.sign(cents) * (0.32 + 0.68 * Math.min(1, Math.abs(cents) / 30));
			ctx.clearRect(0, 0, width, height);
			ctx.lineCap = 'round';
			ctx.strokeStyle = inTune ? (dark.matches ? '#94f5ca' : '#006b46') :
				(dark.matches ? '#fff8e6' : '#2c2922');

			// Normalized coordinates keep each mote in place on rotation.
			for (const p of dust) {
				const depth = 0.5 + p.depth;
				let vx = 0, vy = 0;
				if (inTune) {
					vy = -0.17 * depth;
				} else if (wind) {
					// A moving vortex and a travelling wave carry neighbouring motes together.
					const x = p.x - 0.5 - 0.12 * Math.sin(time * 1.8);
					const y = p.y - 0.5 - 0.1 * Math.cos(time * 1.4);
					const gust = 1.6 + 0.7 * Math.sin(time * 3 - 6 * p.y);
					const spin = wind * gust / (0.65 + 3 * (x*x + y*y));
					vx = -y * spin + wind * (0.18 + 0.14 * Math.sin(9 * p.y - time * 4));
					vy = x * spin + wind * 0.12 * Math.sin(8 * p.x + time * 3);
				} else {
					vx = 0.018 * depth * Math.sin(time * 0.6 + p.phase + p.y * 3);
					vy = 0.013 * depth * Math.cos(time * 0.48 + p.phase + p.x * 4);
				}
				p.vx += (vx - p.vx) * blend;
				p.vy += (vy - p.vy) * blend;
				p.x = (1 + p.x + dt * p.vx) % 1;
				p.y = (1 + p.y + dt * p.vy) % 1;

				// Fade before wrapping. Short exposure streaks reveal the local wind.
				const edge = Math.min(1, 7 * Math.min(p.x, 1-p.x, p.y, 1-p.y));
				const exposure = still ? 0 : 0.036;
				const x = p.x * width, y = p.y * height;
				ctx.globalAlpha = edge * (0.14 + 0.42 * p.depth) * (paused ? 0.3 : 1);
				ctx.lineWidth = 0.8 + 1.8 * p.depth ** 2;
				ctx.beginPath();
				ctx.moveTo(x, y);
				ctx.lineTo(x - exposure * p.vx * width + 0.01, y - exposure * p.vy * height);
				ctx.stroke();
			}
			if (!still) frame = requestAnimationFrame(draw);
		}

		function schedule() {
			if (!frame) frame = requestAnimationFrame(draw);
		}
		redraw = schedule;
		const observer = new ResizeObserver(() => {
			const scale = Math.min(2, window.devicePixelRatio || 1);
			width = canvas.clientWidth;
			height = canvas.clientHeight;
			canvas.width = width * scale;
			canvas.height = height * scale;
			ctx.setTransform(scale, 0, 0, scale, 0, 0);
			schedule();
		});
		observer.observe(canvas);
		reduced.addEventListener('change', schedule);
		dark.addEventListener('change', schedule);
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
			reduced.removeEventListener('change', schedule);
			dark.removeEventListener('change', schedule);
		};
	});
</script>

<canvas bind:this={canvas}></canvas>

<style>
	canvas { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
</style>
