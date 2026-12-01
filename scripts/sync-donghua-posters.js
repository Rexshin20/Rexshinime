'use strict';

const fs = require('fs');
const path = require('path');

const apiBase = 'https://www.sankavollerei.web.id/anime/donghua';
const outputDir = path.join(__dirname, '..', 'img', 'donghua-posters');
const maxPages = 20;
const concurrency = 5;

function delay(milliseconds) {
    return new Promise(function (resolve) { setTimeout(resolve, milliseconds); });
}

async function fetchJson(url) {
    const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'Rexshinime poster snapshot' }
    });
    if (!response.ok) throw new Error('API returned HTTP ' + response.status + ' for ' + url);
    return response.json();
}

function imageExtension(url) {
    const extension = path.extname(new URL(url).pathname).toLowerCase();
    return ['.jpg', '.jpeg', '.png', '.webp'].includes(extension) ? extension : '';
}

async function downloadPoster(item) {
    const slug = String(item.slug || '').toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) return false;

    let imageUrl;
    try {
        imageUrl = new URL(item.poster);
    } catch (error) {
        return false;
    }

    const extension = imageExtension(imageUrl.href);
    if (imageUrl.protocol !== 'https:' || imageUrl.hostname !== 'anichin.moe' ||
        !imageUrl.pathname.startsWith('/wp-content/uploads/') || !extension) return false;

    const outputFile = path.join(outputDir, slug + extension);
    if (fs.existsSync(outputFile) && fs.statSync(outputFile).size > 0) return true;

    const response = await fetch(imageUrl, {
        headers: {
            Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
            Referer: 'https://anichin.moe/',
            'User-Agent': 'Mozilla/5.0 (compatible; Rexshinime poster snapshot)'
        }
    });
    const contentType = response.headers.get('content-type') || '';
    if (!response.ok || !contentType.startsWith('image/')) return false;

    const image = Buffer.from(await response.arrayBuffer());
    if (!image.length || image.length > 4 * 1024 * 1024) return false;

    await fs.promises.writeFile(path.join(outputDir, slug + extension), image);
    return true;
}

async function runPool(items) {
    let next = 0;
    let saved = 0;
    const workers = Array.from({ length: concurrency }, async function () {
        while (next < items.length) {
            const item = items[next++];
            try {
                if (await downloadPoster(item)) saved++;
            } catch (error) {
                console.warn('Skipped ' + (item.slug || 'unknown') + ': ' + error.message);
            }
        }
    });
    await Promise.all(workers);
    return saved;
}

async function main() {
    await fs.promises.mkdir(outputDir, { recursive: true });
    const itemsBySlug = new Map();

    for (let page = 1; page <= maxPages; page++) {
        const pageCounts = {};
        for (const kind of ['ongoing', 'completed']) {
            const response = await fetchJson(apiBase + '/' + kind + '/' + page);
            const rows = response[kind + '_donghua'];
            if (!Array.isArray(rows)) throw new Error('Missing ' + kind + '_donghua on page ' + page);
            pageCounts[kind] = rows.length;
            rows.forEach(function (item) {
                if (item && item.slug && item.poster && !itemsBySlug.has(item.slug)) {
                    itemsBySlug.set(item.slug, item);
                }
            });
            await delay(1100);
        }
        if (pageCounts.ongoing < 30 && pageCounts.completed < 30) break;
    }

    const items = Array.from(itemsBySlug.values());
    const saved = await runPool(items);
    console.log('Saved ' + saved + ' of ' + items.length + ' Donghua posters to img/donghua-posters.');
}

main().catch(function (error) {
    console.error(error.message);
    process.exitCode = 1;
});