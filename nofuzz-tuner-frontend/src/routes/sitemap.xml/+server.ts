import { guides, origin } from '$lib/guides';

export const prerender = true;

export function GET() {
	const urls = guides.map(g => `<url><loc>${origin}${g.path}</loc></url>`).join('\n');
	return new Response(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>`, { headers: { 'Content-Type': 'application/xml' } });
}
