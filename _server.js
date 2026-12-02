const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');

const root = __dirname;
const port = Number(process.env.PORT) || 8000;
const maxPosterBytes = 8 * 1024 * 1024;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml'
};

function proxyPoster(url, res) {
  let imageUrl;
  try {
    imageUrl = new URL(url);
  } catch (error) {
    res.writeHead(400);
    res.end('invalid poster URL');
    return;
  }

  if (imageUrl.protocol !== 'https:' || imageUrl.hostname !== 'anichin.moe' ||
    !imageUrl.pathname.startsWith('/wp-content/uploads/')) {
    res.writeHead(403);
    res.end('poster host not allowed');
    return;
  }

  const request = https.get(imageUrl, {
    headers: {
      'Referer': 'https://anichin.moe/',
      'User-Agent': 'Mozilla/5.0',
      'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    }
  }, function (response) {
    const contentType = response.headers['content-type'] || '';
    if (response.statusCode !== 200 || !contentType.startsWith('image/')) {
      response.resume();
      res.writeHead(502);
      res.end('poster unavailable');
      return;
    }

    let bytes = 0;
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff'
    });
    response.on('data', function (chunk) {
      bytes += chunk.length;
      if (bytes > maxPosterBytes) {
        response.destroy();
        res.destroy();
      }
    });
    response.pipe(res);
  });

  request.setTimeout(10000, function () { request.destroy(new Error('poster request timed out')); });
  request.on('error', function () {
    if (!res.headersSent) {
      res.writeHead(502);
      res.end('poster request failed');
    }
  });
}

const apiOrigin = 'https://www.sankavollerei.web.id';
const apiPrefix = '/_api';
const apiMaxBytes = 8 * 1024 * 1024;
const apiCacheTtl = 30 * 1000;
const apiCacheLimit = 120;
const apiCache = new Map();

function apiCacheable(pathname) {
  // URL stream/server bisa berubah/kedaluwarsa, jadi jangan di-cache.
  return !/\/episode\/|\/server\//.test(pathname);
}

function getApiCache(key) {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    apiCache.delete(key);
    return null;
  }
  return hit;
}

function putApiCache(key, body, contentType) {
  if (apiCache.size >= apiCacheLimit) {
    apiCache.delete(apiCache.keys().next().value);
  }
  apiCache.set(key, { body: body, contentType: contentType, expires: Date.now() + apiCacheTtl });
}

function fetchUpstream(target, redirects, done) {
  let settled = false;
  function finish(error, statusCode, contentType, body) {
    if (settled) return;
    settled = true;
    done(error, statusCode, contentType, body);
  }

  const request = https.get(target, {
    headers: {
      'Accept': 'application/json',
      'Origin': apiOrigin,
      'Referer': apiOrigin + '/',
      'User-Agent': 'Mozilla/5.0 (compatible; Rexshinime API proxy)'
    }
  }, function (response) {
    if ([301, 302, 303, 307, 308].indexOf(response.statusCode) !== -1 &&
      response.headers.location && redirects < 3) {
      response.resume();
      fetchUpstream(new URL(response.headers.location, target).href, redirects + 1, finish);
      return;
    }

    const chunks = [];
    let bytes = 0;
    response.on('data', function (chunk) {
      bytes += chunk.length;
      if (bytes > apiMaxBytes) {
        response.destroy(new Error('API response too large'));
        return;
      }
      chunks.push(chunk);
    });
    response.on('end', function () {
      finish(null, response.statusCode || 502,
        response.headers['content-type'] || 'application/json; charset=utf-8',
        Buffer.concat(chunks));
    });
    response.on('error', finish);
  });

  request.setTimeout(15000, function () { request.destroy(new Error('API request timed out')); });
  request.on('error', finish);
}

function proxyApi(req, res, requestUrl) {
  if (req.method !== 'GET') {
    res.writeHead(405, { 'Allow': 'GET' });
    res.end('method not allowed');
    return;
  }

  const upstreamPath = requestUrl.pathname.slice(apiPrefix.length);
  if (!upstreamPath.startsWith('/anime')) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('api path not allowed');
    return;
  }

  const cacheKey = upstreamPath + (requestUrl.search || '');
  const cacheable = apiCacheable(upstreamPath);

  if (cacheable) {
    const cached = getApiCache(cacheKey);
    if (cached) {
      res.writeHead(200, {
        'Content-Type': cached.contentType,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'X-Proxy-Cache': 'HIT'
      });
      res.end(cached.body);
      return;
    }
  }

  fetchUpstream(apiOrigin + upstreamPath + (requestUrl.search || ''), 0,
    function (error, statusCode, contentType, body) {
      if (error) {
        res.writeHead(502, {
          'Content-Type': 'application/json; charset=utf-8',
          'Access-Control-Allow-Origin': '*'
        });
        res.end(JSON.stringify({ status: 'error', message: 'API proxy gagal: ' + error.message }));
        return;
      }

      if (cacheable && statusCode === 200) putApiCache(cacheKey, body, contentType);

      res.writeHead(statusCode, {
        'Content-Type': contentType,
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
        'X-Proxy-Cache': 'MISS'
      });
      res.end(body);
    });
}

const server = http.createServer(function (req, res) {
  let requestUrl;
  try {
    requestUrl = new URL(req.url, 'http://localhost');
  } catch (error) {
    res.writeHead(400);
    res.end('invalid request');
    return;
  }

  if (requestUrl.pathname === apiPrefix || requestUrl.pathname.startsWith(apiPrefix + '/')) {
    proxyApi(req, res, requestUrl);
    return;
  }

  if (requestUrl.pathname === '/_poster') {
    if (req.method !== 'GET') {
      res.writeHead(405, { 'Allow': 'GET' });
      res.end('method not allowed');
      return;
    }
    proxyPoster(requestUrl.searchParams.get('url') || '', res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Allow': 'GET, HEAD' });
    res.end('method not allowed');
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(requestUrl.pathname);
  } catch (error) {
    res.writeHead(400);
    res.end('invalid path');
    return;
  }
  if (pathname === '/') pathname = '/index.html';

  const file = path.resolve(root, '.' + pathname);
  if (file !== root && !file.startsWith(root + path.sep)) {
    res.writeHead(403);
    res.end('forbidden');
    return;
  }

  fs.readFile(file, function (error, contents) {
    if (error) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store'
    });
    res.end(req.method === 'HEAD' ? undefined : contents);
  });
});

// Jaga koneksi tetap hidup lebih lama supaya browser tidak membuang request
// API yang datang setelah halaman selesai memuat.
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

server.listen(port, function () {
  console.log('Rexshinime ready at http://localhost:' + port);
});
