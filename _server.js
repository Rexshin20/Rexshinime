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

http.createServer(function (req, res) {
  let requestUrl;
  try {
    requestUrl = new URL(req.url, 'http://localhost');
  } catch (error) {
    res.writeHead(400);
    res.end('invalid request');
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
}).listen(port, function () {
  console.log('Rexshinime ready at http://localhost:' + port);
});
