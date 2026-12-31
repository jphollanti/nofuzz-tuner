import { sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = 'https://www.nofuzz.app';
const tokenUrl = 'https://oauth2.googleapis.com/token';
const api = 'https://www.googleapis.com/webmasters/v3/sites';
const pacific = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Los_Angeles' });
let stage = 'parse GSC_SERVICE_ACCOUNT_JSON';
let status = '';

async function request(url, options = {}) {
    status = '';
    for (let attempt = 0; ; attempt++) {
        const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(20000) });
        if (response.ok) return response;
        if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            await sleep(2000 * (attempt + 1));
            continue;
        }
        status = ' (HTTP ' + response.status + ')';
        throw new Error();
    }
}

async function token() {
    const { client_email, private_key } = JSON.parse(process.env.GSC_SERVICE_ACCOUNT_JSON);
    delete process.env.GSC_SERVICE_ACCOUNT_JSON;
    if (client_email !== 'nofuzz-seo-reader@nofuzz-analytics.iam.gserviceaccount.com') throw new Error();
    const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
    const iat = Math.floor(Date.now() / 1000);
    const claims = { iss: client_email, aud: tokenUrl, iat, exp: iat + 3600,
        scope: 'https://www.googleapis.com/auth/webmasters.readonly' };
    const input = encode({ alg: 'RS256', typ: 'JWT' }) + '.' + encode(claims);
    const assertion = input + '.' + sign('RSA-SHA256', Buffer.from(input), private_key).toString('base64url');
    stage = 'authenticate the service account';
    const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion });
    const data = await (await request(tokenUrl, { method: 'POST', body })).json();
    if (!data.access_token) throw new Error();
    return data.access_token;
}

async function run() {
    const headers = { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' };
    const post = async (url, data) =>
        (await request(url, { headers, method: 'POST', body: JSON.stringify(data) })).json();
    stage = 'list properties (check Search Console API is enabled)';
    const sites = (await (await request(api, { headers })).json()).siteEntry ?? [];
    stage = 'find verified nofuzz.app property (check service account permissions)';
    const siteUrl = ['sc-domain:nofuzz.app', origin + '/'].find(url =>
        sites.some(s => s.siteUrl === url && s.permissionLevel !== 'siteUnverifiedUser'));
    if (!siteUrl) throw new Error();

    stage = 'read public sitemap';
    const xml = await (await request(origin + '/sitemap.xml')).text();
    const urls = [...new Set([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]))];
    if (!urls.includes(origin + '/') || urls.length < 13 ||
        urls.some(u => !u.startsWith(origin + '/') || new URL(u).origin !== origin)) throw new Error();

    stage = 'read search performance';
    const endpoint = api + '/' + encodeURIComponent(siteUrl) + '/searchAnalytics/query';
    const now = new Date();
    const day = ago => pacific.format(new Date(Date.parse(pacific.format(now) + 'T12:00Z') - ago * 86400000));
    const periods = [];
    // Final web search data only. Leave three days for Google's processing lag.
    for (const offset of [0, 28]) {
        const range = { startDate: day(offset + 31), endDate: day(offset + 4) };
        const rows = async dimensions => (await post(endpoint, {
            ...range, type: 'web', dataState: 'final', dimensions, rowLimit: 100
        })).rows ?? [];
        periods.push({ ...range, totals: (await rows([]))[0] ?? null,
            pages: await rows(['page']), queries: await rows(['query']) });
    }

    stage = 'inspect sitemap URLs';
    const pages = [];
    for (const inspectionUrl of urls) {
        try {
            const result = await post('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect',
                { inspectionUrl, siteUrl, languageCode: 'en-US' });
            const index = result.inspectionResult?.indexStatusResult;
            if (!index) throw new Error();
            pages.push({ url: inspectionUrl, ...index });
        } catch {
            pages.push({ url: inspectionUrl, error: 'Inspection failed' + status });
            if (status.includes('403') || status.includes('401')) break;
        }
    }
    const incomplete = pages.some(p => p.error);
    stage = 'encrypt report';
    status = '';
    execFileSync('openssl', ['cms', '-encrypt', '-binary', '-aes-256-cbc', '-outform', 'DER',
        '-out', 'report.cms', '.github/search-console/report.crt'], {
        input: JSON.stringify({ generated: now, siteUrl, periods, pages }, null, 2), stdio: 'pipe'
    });
    if (incomplete) writeFileSync('incomplete', '');
    console.log('Encrypted report created.');
}

// No raw exceptions, responses, queries or credentials in public Actions logs.
run().catch(() => {
    console.error('Unable to ' + stage + status);
    process.exitCode = 1;
});
