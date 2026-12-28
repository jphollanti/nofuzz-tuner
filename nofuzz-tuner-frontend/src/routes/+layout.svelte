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

<main>
	<slot />
</main>

<style>
	main {
		position: fixed;
		inset: 0;
		height: 100%;
		height: 100dvh;
		overflow: hidden;
		overflow: clip;
	}
</style>
