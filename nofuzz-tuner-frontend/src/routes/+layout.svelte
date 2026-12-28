<svelte:head>
	<meta property="og:type" content="website" />
	<meta property="og:image" content="https://www.nofuzz.app/cover.png" />
	<meta name="twitter:card" content="summary_large_image" />
	<!-- PWA / install prompts -->
	<link rel="manifest" href="/manifest.webmanifest" />
	<meta name="theme-color" content="#121212" />

	<!-- App‑object schema for richer search results -->
	<script type="application/ld+json">
	{
	  "@context": "https://schema.org",
	  "@type": "SoftwareApplication",
	  "name": "No-Fuzz Guitar Tuner",
	  "applicationCategory": "MusicApplication",
	  "operatingSystem": "Web",
	  "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
	  "featureList": [
	    "High-accuracy YIN pitch detection",
		"Standard tuning",
		"Drop D tuning",
	    "No ads"
	  ],
	  "screenshot": "https://www.nofuzz.app/cover.png",
	  "url": "https://www.nofuzz.app/"
	}
	</script>
</svelte:head>

<script>
	import '../app.css';
</script>

<div class="app">
	<main>
		<slot />
	</main>

	<footer>
		<p></p>
	</footer>
</div>

<style>
	:global(.app) {
		height: 100svh;                /* safe on load */
		display: flex;
		flex-direction: column;
	}
	@supports (height: 100dvh) {     /* modern browsers track URL-bar hide/show */
		:global(.app) { height: 100dvh; }
	}
	/* Chrome/Safari/Firefox modern override */
	@supports (height: 100dvh) {
		:global(.app) { min-height: 100dvh; }   /* tracks URL-bar hide/show */
	}

	main {
		flex: 1;
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
	}

	footer {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		padding: 12px;
	}

	@media (min-width: 480px) {
		footer {
			padding: 12px 0;
		}
	}
</style>
