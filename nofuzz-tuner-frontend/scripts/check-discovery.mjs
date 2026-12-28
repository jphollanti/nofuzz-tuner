import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync('build' + path, 'utf8');
const origin = 'https://www.nofuzz.app';
assert.ok(read('/robots.txt').includes('Sitemap: ' + origin + '/sitemap.xml'));
const urls = [...read('/sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]);
assert.ok(urls.includes(origin + '/'));
assert.ok(urls.length >= 13);
const titles = new Set();
const descriptions = new Set();
for (const url of urls) {
	const { pathname, origin: host } = new URL(url);
	assert.equal(host, origin);
	const html = read(pathname + 'index.html');
	assert.ok(html.includes(`rel="canonical" href="${url}"`), url);
	assert.ok(html.includes(`property="og:url" content="${url}"`), url);
	assert.equal(html.match(/<h1\b/g)?.length, 1, url);
	assert.equal(html.match(/<title>/g)?.length, 1, url);
	assert.equal(html.match(/name="description"/g)?.length, 1, url);
	titles.add(html.match(/<title>([^<]+)<\/title>/)[1]);
	descriptions.add(html.match(/name="description" content="([^"]+)"/)[1]);
	const links = [...html.matchAll(/<a href="([^"]+)"/g)].map(m => origin + m[1]);
	assert.deepEqual(links.sort(), [...urls].sort(), url);
}
assert.equal(titles.size, urls.length);
assert.equal(descriptions.size, urls.length);
console.log(`Verified ${urls.length} static tuner pages`);
