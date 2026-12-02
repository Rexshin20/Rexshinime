/* ============================================================
   API HELPER — Otakudesu API (Auto-Scan Tanpa Link Web Otakudesu)
   ============================================================ */
(function () {
    'use strict';

    var cache = {};

    function cfg() {
        return window.ANIME_API || {};
    }

    function fieldsFor(source) {
        return source === 'donghua' ? ((cfg().donghua || {}).fields || {}) : (cfg().fields || {});
    }

    function endpointFor(source, endpoint) {
        var sourceEndpoints = source === 'donghua' ? (cfg().donghua || {}).endpoints : null;
        return (sourceEndpoints && sourceEndpoints[endpoint]) || endpoint;
    }

    function detailUrl(id, source) {
        return './anime-details.html?id=' + encodeURIComponent(id) +
            (source === 'donghua' ? '&source=donghua' : '');
    }

    function posterSrc(url, source, id) {
        if (!url) return '';
        if (source !== 'donghua') return posterHi(url);

        var host = String(window.location && window.location.hostname || '');
        var isLocal = host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0';
        if (isLocal) return '/_poster?url=' + encodeURIComponent(url);

        var extension = '';
        try {
            extension = new URL(url).pathname.match(/\.(?:jpe?g|png|webp)$/i);
        } catch (error) {
            return url;
        }
        return id && extension
            ? './img/donghua-posters/' + encodeURIComponent(id) + extension[0].toLowerCase()
            : url;
    }

    function esc(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function readField(obj, path) {
        if (!obj || !path) return '';
        var value = path.split('.').reduce(function (o, key) {
            return o ? o[key] : '';
        }, obj);
        return value === undefined || value === null ? '' : value;
    }

    function unwrap(data, path) {
        if (!path) return data;
        var value = path.split('.').reduce(function (o, key) {
            return o ? o[key] : undefined;
        }, data);
        return value === undefined ? data : value;
    }

    function pickArray(response, path) {
        var rows = unwrap(response, path);

        if (!Array.isArray(rows) && rows && typeof rows === 'object') {
            var keys = Object.keys(rows);
            for (var i = 0; i < keys.length; i++) {
                if (Array.isArray(rows[keys[i]])) {
                    rows = rows[keys[i]];
                    break;
                }
            }
        }

        return Array.isArray(rows) ? rows : [];
    }

    function flattenRows(rows) {
        var groupKeys = ['animeList', 'list', 'batchList'];
        if (!Array.isArray(rows) || !rows.length || typeof rows[0] !== 'object') return rows;

        for (var k = 0; k < groupKeys.length; k++) {
            var key = groupKeys[k];
            if (!Array.isArray(rows[0][key])) continue;
            var out = [];
            for (var j = 0; j < rows.length; j++) {
                if (Array.isArray(rows[j][key])) out = out.concat(rows[j][key]);
            }
            return out;
        }
        return rows;
    }

    function pickArraySmart(response, path) {
        var rows = pickArray(response, path);
        if (rows.length) return rows;

        var alternatif = [
            'data.ongoing.animeList',
            'data.completed.animeList',
            'data.ongoing_anime',
            'data.complete_anime',
            'data.animeList',
            'data.list',
            'data'
        ];
        for (var i = 0; i < alternatif.length; i++) {
            rows = pickArray(response, alternatif[i]);
            if (rows.length) return rows;
        }
        return [];
    }

    function buildUrl(endpointKey, params, query) {
        var c = cfg();
        var path = (c.endpoints && c.endpoints[endpointKey]) || '/';
        var rest = {};

        if (params) {
            Object.keys(params).forEach(function (key) {
                path = path.split(':' + key).join(encodeURIComponent(params[key]));
            });
        }

        if (query) {
            Object.keys(query).forEach(function (key) {
                var value = query[key];
                if (value === undefined || value === null || value === '') return;

                // Endpoint /search/:q memakai kata kunci sebagai bagian path.
                if (path.indexOf(':' + key) !== -1) {
                    path = path.split(':' + key).join(encodeURIComponent(value));
                } else {
                    rest[key] = value;
                }
            });
        }

        // Kalau config search sempat bukan /search/:q, tetap paksa format yang benar.
        if (endpointKey === 'search' && query && query.q && path.indexOf('/search/') === -1) {
            path = '/search/' + encodeURIComponent(query.q);
            delete rest.q;
        }

        var url = c.baseUrl + (c.basePath || '') + path;
        var parts = [];
        Object.keys(rest).forEach(function (key) {
            parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(rest[key]));
        });

        if (parts.length) {
            url += (url.indexOf('?') === -1 ? '?' : '&') + parts.join('&');
        }

        return url;
    }

    function request(endpointKey, params, query) {
        var c = cfg();
        var url = buildUrl(endpointKey, params, query);

        if (cache[url]) return cache[url];

        var headers = { 'Accept': 'application/json' };
        Object.keys(c.headers || {}).forEach(function (key) {
            headers[key] = c.headers[key];
        });

        if (c.apiKey) {
            headers['Authorization'] = 'Bearer ' + c.apiKey;
        }

        var attempts = 0;
        var promise;

        // GitHub Pages memanggil API lintas domain. Di jaringan seluler request
        // pertama kadang lambat; beri ruang lalu retry sekali untuk error jaringan.
        var REQUEST_TIMEOUT = 15000;

        function performRequest() {
            attempts++;
            // Batasi waktu tunggu supaya API yang tidak merespons tidak
            // membuat halaman macet di "Memuat data..." selamanya.
            var controller = (typeof AbortController !== 'undefined') ? new AbortController() : null;
            var timer = controller ? setTimeout(function () { controller.abort(); }, REQUEST_TIMEOUT) : null;
            var opts = { headers: headers };
            if (controller) opts.signal = controller.signal;

            return fetch(url, opts).then(function (response) {
                if (timer) clearTimeout(timer);
                if (!response.ok) {
                    if ((response.status === 500 || response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504) && attempts < 2) {
                        return new Promise(function (resolve) {
                            setTimeout(resolve, attempts * 700);
                        }).then(performRequest);
                    }
                    throw new Error('HTTP ' + response.status + ' (' + url + ')');
                }
                return response.json();
            }, function (error) {
                if (timer) clearTimeout(timer);
                if (attempts < 2 && error && error.name !== 'AbortError') {
                    return new Promise(function (resolve) {
                        setTimeout(resolve, attempts * 700);
                    }).then(performRequest);
                }
                throw error;
            });
        }

        promise = performRequest().catch(function (error) {
            delete cache[url];
            throw error;
        });

        cache[url] = promise;
        return promise;
    }

    function normalizeGenres(genres) {
        if (!genres) return '';

        if (Array.isArray(genres)) {
            return genres.map(function (genre) {
                if (genre && typeof genre === 'object') {
                    return genre.name || genre.title || genre.slug || '';
                }
                return genre;
            }).filter(Boolean).join(', ');
        }

        if (typeof genres === 'object') {
            return Object.keys(genres).map(function (key) {
                return genres[key];
            }).join(', ');
        }

        return String(genres);
    }

    function textValue(value) {
        if (value === undefined || value === null) return '';
        if (Array.isArray(value)) {
            return value.map(textValue).filter(Boolean).join('\n\n');
        }
        if (typeof value === 'object') {
            if (Array.isArray(value.paragraphs)) {
                return value.paragraphs.map(textValue).filter(Boolean).join('\n\n');
            }
            if (value.paragraphs) return textValue(value.paragraphs);
            if (value.text) return textValue(value.text);
            return '';
        }
        return String(value);
    }

    function posterHi(url) {
        if (!url) return '';
        return String(url)
            .replace(/(\.(?:jpg|jpeg|png|webp))-\d+x\d+\.(?:jpg|jpeg|png|webp)(?=\?|#|$)/i, '$1')
            .replace(/-\d+x\d+(?=\.[a-zA-Z0-9]+(?:\?|#|$))/i, '');
    }

    function svgEscape(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&apos;');
    }

    // Poster cadangan dibuat lokal supaya tidak pernah ada kartu kosong walaupun
    // API detail/AniList gagal atau kena rate limit.
    function fallbackPoster(title) {
        var clean = String(title || '').trim() || 'Anime';
        var words = clean.split(/\s+/).filter(Boolean);
        var initials = (words[0] || clean).charAt(0);
        if (words[1]) initials += words[1].charAt(0);
        initials = initials.toUpperCase() || 'A';

        var hash = 0;
        for (var i = 0; i < clean.length; i++) {
            hash = (hash * 31 + clean.charCodeAt(i)) % 360;
        }
        var hue = hash;
        var label = clean.length > 34 ? clean.slice(0, 32) + '…' : clean;

        var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="460" height="650" viewBox="0 0 460 650">' +
            '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
            '<stop offset="0" stop-color="hsl(' + hue + ',48%,26%)"/>' +
            '<stop offset="1" stop-color="hsl(' + ((hue + 45) % 360) + ',52%,11%)"/>' +
            '</linearGradient></defs>' +
            '<rect width="460" height="650" fill="url(#g)"/>' +
            '<circle cx="230" cy="250" r="118" fill="#fff" opacity="0.06"/>' +
            '<text x="230" y="292" text-anchor="middle" font-family="Arial,sans-serif" font-size="112" font-weight="700" fill="#fff" opacity="0.88">' + svgEscape(initials) + '</text>' +
            '<text x="230" y="574" text-anchor="middle" font-family="Arial,sans-serif" font-size="26" fill="#fff">' + svgEscape(label) + '</text>' +
            '</svg>';
        return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }

    // ---------- Poster HD dari AniList ----------
    // Poster dari API Otakudesu biasanya 225x318 (pecah kalau dipasang di kartu
    // 330px atau hero). AniList menyediakan cover 460x650, jadi dipakai sebagai
    // pengganti. Kalau judul tidak ketemu, poster API tetap dipakai.
    var HD_CACHE_KEY = 'rexshinime.hdposters.v1';
    var HD_CACHE_LIMIT = 1500;
    var HD_ENDPOINT = 'https://graphql.anilist.co';
    // AniList membatasi 30 cost per menit. Satu judul = 1 cost, jadi cukup
    // sekali request untuk 30 judul teratas (hero + grid beranda).
    var HD_BATCH_SIZE = 30;
    var HD_BATCH_DELAY = 60000;
    var hdCache = (function () {
        try {
            var saved = JSON.parse(window.localStorage.getItem(HD_CACHE_KEY) || '{}');
            return saved && typeof saved === 'object' ? saved : {};
        } catch (error) {
            return {};
        }
    })();
    var hdRequested = {};
    var hdPending = {};
    var hdWaiters = {};
    var hdScanTimer = null;
    var hdSaveTimer = null;
    var hdCooldownUntil = 0;

    function normalizeTitle(value) {
        return String(value || '')
            .toLowerCase()
            .replace(/\bsub(?:title)?\s*indo(?:nesia)?\b/g, ' ')
            .replace(/[^a-z0-9]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function compactTitle(value) {
        return normalizeTitle(value).replace(/\s+/g, '');
    }

    function editDistance(a, b) {
        if (a === b) return 0;
        var previous = [];
        var current = [];
        var i, j;
        for (j = 0; j <= b.length; j++) previous[j] = j;
        for (i = 1; i <= a.length; i++) {
            current = [i];
            for (j = 1; j <= b.length; j++) {
                var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
                current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
            }
            previous = current;
        }
        return previous[b.length];
    }

    // "onepice" tetap ketemu "One Piece": cari substring compact dan toleransi
    // satu huruf salah/hilang.
    function fuzzyCompactScore(title, needle) {
        if (!needle) return 0;
        if (title.indexOf(needle) !== -1) return 3;

        for (var len = Math.max(1, needle.length - 1); len <= needle.length + 1; len++) {
            for (var i = 0; i + len <= title.length; i++) {
                if (editDistance(needle, title.substr(i, len)) <= 1) return 2;
            }
        }
        return 0;
    }

    function saveHdCacheSoon() {
        if (hdSaveTimer) return;
        hdSaveTimer = setTimeout(function () {
            hdSaveTimer = null;
            try {
                var keys = Object.keys(hdCache);
                if (keys.length > HD_CACHE_LIMIT) {
                    keys.slice(0, keys.length - HD_CACHE_LIMIT).forEach(function (key) {
                        delete hdCache[key];
                    });
                }
                window.localStorage.setItem(HD_CACHE_KEY, JSON.stringify(hdCache));
            } catch (error) {
                // localStorage penuh/diblokir: poster HD tetap tampil di halaman ini.
            }
        }, 800);
    }

    function applyHdPoster(el, url) {
        if (!el || !url || !isAttached(el)) return;

        if (el.tagName === 'IMG') {
            if (el.getAttribute('src') === url) return;
            var label = el.getAttribute('data-hd-title') || el.getAttribute('alt') || '';
            el.onerror = function () {
                this.onerror = null;
                this.src = fallbackPoster(label);
            };
            el.src = url;
        } else {
            var originalBg = el.getAttribute('data-original-bg');
            if (originalBg === null) {
                var match = String(el.style.backgroundImage || '').match(/url\(["']?([^"')]+)["']?\)/);
                originalBg = match ? match[1] : (el.getAttribute('data-setbg') || '');
                el.setAttribute('data-original-bg', originalBg);
            }
            el.style.backgroundImage = 'url("' + url + '")' +
                (originalBg ? ', url("' + originalBg + '")' : '');
        }

        el.setAttribute('data-hd-applied', '1');
    }

    function retryHdEntries(entries, delay) {
        hdCooldownUntil = Date.now() + delay;
        entries.forEach(function (entry) {
            delete hdRequested[entry.key];
            hdPending[entry.key] = entry;
        });
        if (!hdScanTimer) hdScanTimer = setTimeout(scanHdTargets, delay);
    }

    function fetchHdBatches(entries, start) {
        if (start >= entries.length) return;

        if (Date.now() < hdCooldownUntil) {
            setTimeout(function () {
                fetchHdBatches(entries, start);
            }, hdCooldownUntil - Date.now());
            return;
        }

        var batch = entries.slice(start, start + HD_BATCH_SIZE);
        var aliases = batch.map(function (entry, index) {
            // Page mengembalikan array kosong kalau judul tidak ketemu.
            // Root Media malah melempar 404 dan bisa menggagalkan batch.
            return 'a' + index + ': Page(perPage: 1) { media(search: ' + JSON.stringify(entry.title) +
                ', type: ANIME) { coverImage { extraLarge large } } }';
        }).join('\n');

        fetch(HD_ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify({ query: 'query {\n' + aliases + '\n}' })
        }).then(function (response) {
            if (response.status === 429) {
                var limited = new Error('HTTP 429');
                limited.status = 429;
                throw limited;
            }
            // AniList mengembalikan 404 kalau sebagian judul tidak ketemu,
            // tapi judul lain tetap ada di response. Tetap dipakai.
            if (response.status === 404) return response.json();
            if (!response.ok) throw new Error('HTTP ' + response.status);
            return response.json();
        }).then(function (json) {
            var data = (json && json.data) || {};

            batch.forEach(function (entry, index) {
                var result = data['a' + index];
                var first = result && result.media && result.media[0];
                var url = first && first.coverImage && (first.coverImage.extraLarge || first.coverImage.large);
                if (!url) return;

                hdCache[entry.key] = url;
                entry.nodes.forEach(function (el) { applyHdPoster(el, url); });

                var waiters = hdWaiters[entry.key] || [];
                waiters.forEach(function (el) { applyHdPoster(el, url); });
                delete hdWaiters[entry.key];
            });

            saveHdCacheSoon();
        }).catch(function (error) {
            if (error && error.status === 429) {
                retryHdEntries(batch, HD_BATCH_DELAY);
            } else {
                batch.forEach(function (entry) { delete hdWaiters[entry.key]; });
            }
        }).then(function () {
            if (start + HD_BATCH_SIZE < entries.length) {
                setTimeout(function () {
                    fetchHdBatches(entries, start + HD_BATCH_SIZE);
                }, HD_BATCH_DELAY);
            }
        });
    }

    function scanHdTargets() {
        hdScanTimer = null;

        var entries = Object.keys(hdPending).map(function (key) {
            return hdPending[key];
        });
        hdPending = {};
        if (!entries.length) return;

        // Prioritaskan yang paling atas. Sisanya tetap pakai poster dari API.
        entries = entries.slice(0, HD_BATCH_SIZE);
        entries.forEach(function (entry) { hdRequested[entry.key] = true; });
        fetchHdBatches(entries, 0);
    }

    function enrichHdPosters(target) {
        if (!target || !target.querySelectorAll) return;

        var nodes = [];
        if (target.matches && target.matches('[data-hd-title]')) nodes.push(target);
        Array.prototype.push.apply(nodes, target.querySelectorAll('[data-hd-title]'));
        Array.prototype.forEach.call(nodes, function (el) {
            var title = el.getAttribute('data-hd-title');
            var key = normalizeTitle(title);
            if (!key) return;

            if (hdCache[key]) {
                applyHdPoster(el, hdCache[key]);
                return;
            }

            if (hdRequested[key]) {
                (hdWaiters[key] = hdWaiters[key] || []).push(el);
                return;
            }

            var entry = hdPending[key];
            if (!entry) {
                entry = hdPending[key] = { key: key, title: title, nodes: [] };
            }
            entry.nodes.push(el);
        });

        if (!hdScanTimer) hdScanTimer = setTimeout(scanHdTargets, 120);
    }

    function renderCard(item) {
        var source = arguments[1];
        var f = fieldsFor(source);
        var id = readField(item, f.id) || item.slug || item.animeId || item.id || '';
        var title = readField(item, f.title) || 'Tanpa Judul';
        var poster = readField(item, f.poster) || item.thumb || item.poster || '';
        var status = readField(item, f.status) || item.release_day || item.last_release_date || 'Anime';
        var genres = normalizeGenres(readField(item, f.genres)) || item.sub || item.type || 'Sub Indo';
        var episodes = readField(item, f.episodes) || item.episode_count || item.episodes_count || item.current_episode || item.total_episode || '';
        var rating = readField(item, f.rating) || item.score || '';

        var href = detailUrl(id, source);
        var placeholder = fallbackPoster(title);
        var posterFull = poster ? posterSrc(poster, source, id) : placeholder;
        var fallback = poster
            ? "if(this.dataset.posterFallback!=='1'){this.dataset.posterFallback='1';this.src='" + esc(poster) + "'}else{this.onerror=null;this.src='" + esc(placeholder) + "'}"
            : "this.onerror=null;this.src='" + esc(placeholder) + "'";

        var html = '<div class="col-lg-4 col-md-6 col-sm-6">';
        html += '<div class="product__item">';
        html += '<a class="product__item__pic" href="' + href + '">';
        html += '<img src="' + esc(posterFull) + '" alt="' + esc(title) + '" loading="lazy"' +
            ' data-anime-id="' + esc(id) + '" data-hd-title="' + esc(title) + '"' +
            (poster ? ' data-poster-fallback="0"' : '') +
            (fallback ? ' onerror="' + fallback + '"' : '') + '>';
        if (episodes) html += '<div class="ep">' + esc(episodes) + '</div>';
        if (rating) html += '<div class="view"><i class="fa fa-star"></i> ' + esc(rating) + '</div>';
        html += '</a>';
        html += '<div class="product__item__text">';
        html += '<ul><li>' + esc(status) + '</li><li>' + esc(genres) + '</li></ul>';
        html += '<h5><a href="' + href + '">' + esc(title) + '</a></h5>';
        html += '</div></div></div>';

        return html;
    }

    function renderSidebarCard(item) {
        var source = arguments[1];
        var f = fieldsFor(source);
        var id = readField(item, f.id) || item.slug || item.animeId || item.id || '';
        var title = readField(item, f.title) || 'Tanpa Judul';
        var poster = readField(item, f.poster) || item.thumb || item.poster || '';
        var episodes = readField(item, f.episodes) || item.episode_count || item.total_episode || '';
        var rating = readField(item, f.rating) || item.score || '';
        var href = detailUrl(id, source);
        var posterFull = poster ? posterSrc(poster, source, id) : fallbackPoster(title);

        var html = '<a class="product__sidebar__view__item set-bg" href="' + href + '"' +
            ' data-hd-title="' + esc(title) + '"' +
            ' style="background-image:url(&quot;' + esc(posterFull) + '&quot;);display:block;"';
        html += '>';
        if (episodes) html += '<div class="ep">' + esc(episodes) + '</div>';
        if (rating) html += '<div class="view"><i class="fa fa-star"></i> ' + esc(rating) + '</div>';
        html += '<h5><span>' + esc(title) + '</span></h5>';
        html += '</a>';
        return html;
    }

    function pickRenderer(type) {
        return type === 'sidebar' ? renderSidebarCard : renderCard;
    }

    function statusHtml(message) {
        return '<div class="col-lg-12"><p class="api-status">' + esc(message) + '</p></div>';
    }

    function errorHtml(error) {
        var message = error && error.name === 'AbortError'
            ? 'Server terlalu lama merespons. Periksa koneksi lalu coba lagi.'
            : 'Koneksi ke server sedang terganggu. Periksa internet lalu coba lagi.';
        return '<div class="col-lg-12"><p class="api-status api-status-error">' + esc(message) +
            ' <button type="button" class="api-retry-button">Coba lagi</button></p></div>';
    }

    // ---------- Halaman depan ----------
    function sectionData(section) {
        return request(endpointFor(section.source, section.endpoint || 'home'), section.params, section.query).then(function (response) {
            var dataPath = section.dataPath;
            if (dataPath === undefined || dataPath === null) {
                dataPath = section.source === 'donghua' ? (cfg().donghua || {}).dataPath : cfg().dataPath;
            }
            return pickArraySmart(response, dataPath || '');
        });
    }

    function loadSections() {
        (cfg().sections || []).forEach(function (section) {
            var box = document.querySelector(section.container);
            if (!box) return;

            box.innerHTML = statusHtml('Memuat data...');

            sectionData(section).then(function (rows) {
                if (section.limit) rows = rows.slice(0, section.limit);

                if (!rows.length) {
                    box.innerHTML = statusHtml('Belum ada data.');
                    return;
                }

                var render = pickRenderer(section.type);
                box.innerHTML = rows.map(function (item) { return render(item, section.source); }).join('');
                enrichHdPosters(box);
            }).catch(function (error) {
                box.innerHTML = errorHtml(error);
            });
        });
    }

    // ---------- Hero slider (beranda) ----------
    function loadHero($slider, init) {
        if (!$slider || !$slider.length) {
            if (typeof init === 'function') init();
            return;
        }

        request('home').then(function (response) {
            return pickArraySmart(response, 'data.ongoing.animeList');
        }).then(function (rows) {
            if (!Array.isArray(rows) || !rows.length) {
                if (typeof init === 'function') init();
                return;
            }

            rows = rows.slice(0, 3);
            var f = cfg().fields || {};
            var html = rows.map(function (item, i) {
                var id = readField(item, f.id) || item.slug || item.id || '';
                var title = readField(item, f.title) || 'Anime';
                var poster = readField(item, f.poster) || item.thumb || item.poster || '';
                var desc = textValue(readField(item, f.description)) || 'Tonton anime sub Indo terbaru dan terpopuler.';
                var label = item.current_episode || (i === 0 ? 'Trending' : i === 1 ? 'Populer' : 'Terbaru');
                var detailUrl = './anime-details.html?id=' + encodeURIComponent(id);
                var bg = poster ? posterHi(poster) : fallbackPoster(title);

                var slide = '<div class="hero__items set-bg" data-hd-title="' + esc(title) + '"' +
                    ' style="background-image:url(&quot;' + esc(bg) + '&quot;)"' +
                    ' data-setbg="' + esc(bg) + '">';
                slide += '<div class="row"><div class="col-lg-7"><div class="hero__text">';
                slide += '<div class="label">' + esc(label) + '</div>';
                slide += '<h2>' + esc(title) + '</h2>';
                slide += '<p>' + esc(String(desc).slice(0, 140)) + (String(desc).length > 140 ? '...' : '') + '</p>';
                slide += '<a href="' + detailUrl + '"><span>Lihat Detail</span> <i class="fa fa-angle-right"></i></a>';
                slide += '</div></div></div></div>';
                return slide;
            }).join('');

            $slider.html(html);
            if (typeof init === 'function') init();
            enrichHdPosters($slider[0]);
        }).catch(function () {
            if (typeof init === 'function') init();
        });
    }

    // ---------- Recently Updated (home) ----------
    function loadRecentlyUpdated(row, onDone) {
        if (!row) { if (typeof onDone === 'function') onDone(); return; }

        row.innerHTML = statusHtml('Memuat anime terbaru...');

        listData({ endpoint: 'recent', dataPath: 'data.animeList', limit: 0 }).then(function (rows) {
            if (!rows.length) {
                row.innerHTML = statusHtml('Belum ada data.');
                if (typeof onDone === 'function') onDone();
                return;
            }

            rows = rows.slice(0, 8);
            row.innerHTML = rows.map(renderCard).join('');
            enrichHdPosters(row);
            if (typeof onDone === 'function') onDone();
        }).catch(function (error) {
            row.innerHTML = errorHtml(error);
            if (typeof onDone === 'function') onDone();
        });
    }

    // ---------- Halaman katalog ----------
    function listData(options) {
        options = options || {};

        if (options.source === 'donghua' && (options.endpoint === 'all' || options.endpoint === 'list')) {
            var ongoingEndpoint = endpointFor('donghua', 'ongoing');
            var completedEndpoint = endpointFor('donghua', 'completed');
            var targetPage = parseInt(options.query && options.query.page, 10) || 1;
            var combined = [];
            var seen = {};
            var latestHasMore = false;

            function loadPage(page) {
                return Promise.all([
                    request(ongoingEndpoint, null, { page: page }),
                    request(completedEndpoint, null, { page: page })
                ]).then(function (responses) {
                    var ongoing = pickArraySmart(responses[0], 'ongoing_donghua');
                    var completed = pickArraySmart(responses[1], 'completed_donghua');
                    latestHasMore = ongoing.length >= 30 || completed.length >= 30;

                    flattenRows(ongoing.concat(completed)).forEach(function (row) {
                        var slug = String(row && (row.slug || row.id) || '');
                        if (!slug || seen[slug]) return;
                        seen[slug] = true;
                        combined.push(row);
                    });

                    if (page < targetPage && (ongoing.length || completed.length)) return loadPage(page + 1);

                    combined.hasMore = latestHasMore;
                    return combined;
                });
            }

            return loadPage(1);
        }

        var endpoint = endpointFor(options.source, options.endpoint || 'list');
        var query = options.query ? Object.assign({}, options.query) : {};
        var endpointPath = (cfg().endpoints || {})[endpoint] || '';
        if (options.source === 'donghua' && endpointPath.indexOf(':page') !== -1 && !query.page) query.page = 1;

        return request(endpoint, options.params, query).then(function (response) {
            var dataPath = options.dataPath;
            if (dataPath === undefined || dataPath === null) {
                dataPath = options.source === 'donghua' ? (cfg().donghua || {}).dataPath : cfg().dataPath;
            }
            var rows = pickArraySmart(response, dataPath || '');
            return flattenRows(rows);
        });
    }

    // ---------- Poster untuk endpoint "all" ----------
    // /unlimited hanya mengirim title + animeId, jadi poster diambil dari /anime/:id.
    // Hanya kartu yang terlihat yang diambil, maksimal 2 request sekaligus, dan
    // hasilnya disimpan di localStorage supaya halaman lain tidak request ulang.
    var POSTER_CACHE_KEY = 'rexshinime.posters.v1';
    var POSTER_CACHE_LIMIT = 3000;
    var POSTER_CONCURRENCY = 2;
    var POSTER_DELAY = 220;
    var posterCache = (function () {
        try {
            var saved = JSON.parse(window.localStorage.getItem(POSTER_CACHE_KEY) || '{}');
            return saved && typeof saved === 'object' ? saved : {};
        } catch (error) {
            return {};
        }
    })();
    var posterQueue = [];
    var posterActive = 0;
    var posterSaveTimer = null;
    var posterCooldownUntil = 0;
    var posterCooldownTimer = null;

    function savePosterCache() {
        posterSaveTimer = null;
        try {
            var keys = Object.keys(posterCache);
            if (keys.length > POSTER_CACHE_LIMIT) {
                keys.slice(0, keys.length - POSTER_CACHE_LIMIT).forEach(function (key) {
                    delete posterCache[key];
                });
            }
            window.localStorage.setItem(POSTER_CACHE_KEY, JSON.stringify(posterCache));
        } catch (error) {
            // localStorage penuh/diblokir: poster tetap tampil di halaman ini.
        }
    }

    function rememberPoster(id, url) {
        posterCache[id] = url;
        if (posterSaveTimer) return;
        posterSaveTimer = setTimeout(savePosterCache, 800);
    }

    function isAttached(el) {
        if (!el) return false;
        if (typeof el.isConnected === 'boolean') return el.isConnected;
        return document.documentElement.contains(el);
    }

    function setPoster(img, url) {
        if (!img || !url) return;
        // Poster HD dari AniList sudah lebih tajam; jangan ditimpa poster 225px.
        if (img.getAttribute('data-hd-applied') === '1') return;
        var label = img.getAttribute('data-hd-title') || img.getAttribute('alt') || '';
        img.onerror = function () {
            this.onerror = null;
            this.src = fallbackPoster(label);
        };
        img.src = posterHi(url);
    }

    function pumpPosterQueue() {
        if (Date.now() < posterCooldownUntil) {
            if (!posterCooldownTimer) {
                posterCooldownTimer = setTimeout(function () {
                    posterCooldownTimer = null;
                    pumpPosterQueue();
                }, posterCooldownUntil - Date.now());
            }
            return;
        }

        if (posterActive >= POSTER_CONCURRENCY || !posterQueue.length) return;

        var job = posterQueue.shift();
        posterActive++;

        if (!isAttached(job.img)) {
            posterActive--;
            pumpPosterQueue();
            return;
        }

        request('detail', { id: job.id }).then(function (response) {
            var data = unwrap(response, cfg().dataPath) || {};
            var f = cfg().fields || {};
            var poster = readField(data, f.poster) || data.poster || data.thumb || '';
            if (poster && isAttached(job.img)) {
                setPoster(job.img, poster);
                rememberPoster(job.id, poster);
            } else if (isAttached(job.img) && job.img.getAttribute('data-hd-applied') !== '1') {
                job.img.src = fallbackPoster(job.title);
            }
        }).catch(function (error) {
            // Kena rate limit: tunda sebentar lalu coba sekali lagi.
            if (job.tries !== 1 && String(error && error.message).indexOf('429') !== -1) {
                job.tries = 1;
                posterQueue.unshift(job);
                posterCooldownUntil = Date.now() + 20000;
            }
            if (isAttached(job.img) && job.img.getAttribute('data-hd-applied') !== '1') {
                job.img.src = fallbackPoster(job.title);
            }
        }).then(function () {
            posterActive--;
            setTimeout(pumpPosterQueue, POSTER_DELAY);
        });

        pumpPosterQueue();
    }

    function queuePoster(img, id) {
        posterQueue.push({
            img: img,
            id: id,
            title: img.getAttribute('data-hd-title') || img.getAttribute('alt') || ''
        });
        pumpPosterQueue();
    }

    var posterObserver = ('IntersectionObserver' in window) ? new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;

            var img = entry.target;
            posterObserver.unobserve(img);

            var id = img.getAttribute('data-anime-id');
            if (!id) return;

            if (posterCache[id]) {
                setPoster(img, posterCache[id]);
                return;
            }

            queuePoster(img, id);
        });
    }, { rootMargin: '250px' }) : null;

    function enrichPosters(target) {
        posterQueue.length = 0;
        if (posterObserver) posterObserver.disconnect();

        var imgs = target.querySelectorAll('img[data-anime-id]');
        Array.prototype.forEach.call(imgs, function (img) {
            var id = img.getAttribute('data-anime-id');
            if (!id) return;

            if (posterCache[id]) {
                setPoster(img, posterCache[id]);
            } else if (posterObserver) {
                posterObserver.observe(img);
            } else {
                queuePoster(img, id);
            }
        });
    }

    // Endpoint /search/:q kadang balas 500 untuk kata kunci tertentu. Kalau itu
    // terjadi, filter daftar anime dari /unlimited sebagai cadangan.
    function fallbackSearch(target, options, render, onDone) {
        var query = (options.query && options.query.q) || '';
        var needle = compactTitle(query);
        var tokens = normalizeTitle(query).split(' ').filter(function (word) {
            return word.length >= 2;
        });

        return listData({
            endpoint: 'all',
            source: options.source,
            dataPath: options.source === 'donghua' ? 'ongoing_donghua' : 'data.list'
        }).then(function (all) {
            var titleOf = function (row) {
                return normalizeTitle(readField(row, fieldsFor(options.source).title) || row.title || '');
            };
            var scoreOf = function (row) {
                var title = titleOf(row);
                var score = fuzzyCompactScore(title.replace(/\s+/g, ''), needle);
                tokens.forEach(function (word) {
                    if (title.indexOf(word) !== -1) score += 1;
                });
                return score;
            };

            var results = (needle || tokens.length) ? all.filter(function (row) {
                return scoreOf(row) > 0;
            }) : [];
            results.sort(function (a, b) { return scoreOf(b) - scoreOf(a); });

            if (!results.length) {
                target.innerHTML = statusHtml('Anime dengan kata kunci "' + esc(query) + '" tidak ditemukan.');
                if (typeof onDone === 'function') onDone([], 0);
                return;
            }

            target.innerHTML = results.map(function (item) { return render(item, options.source); }).join('');
            enrichPosters(target);
            enrichHdPosters(target);
            if (typeof onDone === 'function') onDone(results, results.length);
        }).catch(function () {
            target.innerHTML = statusHtml('Pencarian sedang terganggu. Coba lagi sebentar.');
            if (typeof onDone === 'function') onDone([], 0);
        });
    }

    function renderRows(target, options, onDone) {
        target.innerHTML = statusHtml('Memuat data dari API...');

        return listData(options).then(function (semua) {
            var total = semua.length;
            var hasMore = Boolean(semua.hasMore);
            var rows = semua;
            var render = pickRenderer(options.type);

            if (options.offset) rows = rows.slice(options.offset);
            if (options.limit) rows = rows.slice(0, options.limit);

            if (!rows.length) {
                if (options.endpoint === 'search' && options.query && options.query.q) {
                    return fallbackSearch(target, options, render, onDone);
                }
                target.innerHTML = statusHtml('Belum ada data.');
                if (typeof onDone === 'function') onDone(rows, total);
                return;
            }

            target.innerHTML = rows.map(function (item) { return render(item, options.source); }).join('');
            if (options.endpoint === 'all' && options.source !== 'donghua') enrichPosters(target);
            enrichHdPosters(target);
            if (typeof onDone === 'function') onDone(rows, total, hasMore);
        }).catch(function (error) {
            if (options.endpoint === 'search' && options.query && options.query.q) {
                return fallbackSearch(target, options, pickRenderer(options.type), onDone);
            }
            target.innerHTML = errorHtml(error);
            if (typeof onDone === 'function') onDone([], 0);
        });
    }

    function loadList(containerSelector, options, onDone) {
        var box = document.querySelector(containerSelector);
        if (box) return renderRows(box, options || {}, onDone);
    }

    function loadBindings() {
        var nodes = document.querySelectorAll('[data-api-endpoint]');

        Array.prototype.forEach.call(nodes, function (el) {
            renderRows(el, {
                endpoint: el.getAttribute('data-api-endpoint'),
                dataPath: el.getAttribute('data-api-path') || cfg().dataPath,
                source: el.getAttribute('data-api-source') || 'anime',
                limit: parseInt(el.getAttribute('data-api-limit'), 10) || 0,
                type: el.getAttribute('data-api-type') || 'card'
            });
        });
    }

    function bindSearch() {
        var forms = document.querySelectorAll('[data-api-search]');

        Array.prototype.forEach.call(forms, function (form) {
            form.addEventListener('submit', function (event) {
                event.preventDefault();

                var input = form.querySelector('input[name="q"]') || form.querySelector('input');
                var target = form.getAttribute('data-api-target');
                if (!target) return;

                loadList(target, {
                    endpoint: form.getAttribute('data-api-endpoint') || 'list',
                    source: form.getAttribute('data-api-source') || 'anime',
                    query: { q: input ? input.value : '' }
                });
            });
        });
    }

    // ---------- Halaman detail ----------
    function getDetailId() {
        return new URLSearchParams(window.location.search).get('id');
    }

    function setText(selector, value) {
        var el = document.querySelector(selector);
        if (el && value !== '' && value !== undefined && value !== null) {
            el.textContent = textValue(value);
        }
    }

    function fillDetail(item, id, source) {
        var f = fieldsFor(source);
        var title = readField(item, f.title) || item.japanese_title || 'Tanpa Judul';
        var poster = readField(item, f.poster) || item.thumb || item.poster;
        var description = textValue(readField(item, f.description) || item.sinopsis || '');
        var genres = normalizeGenres(readField(item, f.genres));
        var status = readField(item, f.status) || '';
        var epList = item.episode_lists || item.episodes_list || item.episodeList || item.episodes || [];
        var epCount = item.episode_count || item.episodes_count || (Array.isArray(epList) ? epList.length : '');
        var rating = readField(item, f.rating) || item.score || '';
        var releaseDate = readField(item, f.releaseDate) || item.release_date || item.aired || item.released_on || '';
        var japanese = item.japanese || item.japanese_title || '';
        var type = item.type || '';
        var studios = item.studios || item.producers || item.studio || '';
        var duration = item.duration || '';

        setText('#detailBreadcrumb', title);
        setText('#detailTitle', title);
        setText('#detailJapanese', japanese);
        setText('#detailDescription', description);
        setText('#detailStatus', status);
        setText('#detailGenres', genres);
        setText('#detailEpisodes', epCount);
        setText('#detailRating', rating);
        setText('#detailYear', releaseDate);
        setText('#detailType', type);
        setText('#detailStudios', studios);
        setText('#detailDuration', duration);

        var posterEl = document.querySelector('#detailPoster');
        if (posterEl) {
            posterEl.setAttribute('data-hd-title', title);
            posterEl.style.backgroundImage = 'url("' + (poster ? posterSrc(poster, source, id) : fallbackPoster(title)) + '")';
            enrichHdPosters(posterEl);
        }

        var watchEl = document.querySelector('#detailWatch');
        if (watchEl && id) {
            watchEl.href = './anime-watching.html?anime=' + encodeURIComponent(id) +
                (source === 'donghua' ? '&source=donghua' : '');
        }

        var episodeBox = document.querySelector('#detailEpisodeList');
        if (episodeBox) {
            episodeBox.innerHTML = '';
            var epTitle = document.createElement('div');
            epTitle.className = 'section-title';
            epTitle.innerHTML = '<h5>Daftar Episode</h5>';
            episodeBox.appendChild(epTitle);

            if (!Array.isArray(epList) || !epList.length) {
                var empty = document.createElement('p');
                empty.className = 'api-status';
                empty.textContent = 'Daftar episode belum tersedia.';
                episodeBox.appendChild(empty);
            } else {
                epList.forEach(function (ep) {
                    var a = document.createElement('a');
                    var epSlug = ep.slug || ep.episode_slug || ep.episodeId || ep.id || '';
                    var label = ep.episode || ep.title || epSlug;
                    a.href = './anime-watching.html?anime=' + encodeURIComponent(id) +
                        (epSlug ? '&ep=' + encodeURIComponent(epSlug) : '') +
                        (source === 'donghua' ? '&source=donghua' : '');
                    a.textContent = label;
                    episodeBox.appendChild(a);
                });
            }
        }
    }

    function loadDetail() {
        var id = getDetailId();
        var source = new URLSearchParams(window.location.search).get('source') === 'donghua' ? 'donghua' : 'anime';
        var watchEl = document.querySelector('#detailWatch');

        if (!id) {
            // Tanpa ?id= halaman ini tidak punya data. Jangan tampilkan konten contoh.
            if (watchEl) watchEl.style.display = 'none';
            return;
        }

        request(endpointFor(source, 'detail'), { id: id }).then(function (response) {
            var dataPath = source === 'donghua' ? (cfg().donghua || {}).dataPath : cfg().dataPath;
            return unwrap(response, dataPath);
        }).then(function (item) {
            fillDetail(item || {}, id, source);
        }).catch(function (error) {
            console.error('Gagal memuat detail:', error);

            var title = String(id)
                .replace(/-sub(?:title)?-indonesia$/i, '')
                .replace(/-sub-indo$/i, '')
                .replace(/-/g, ' ')
                .replace(/\b\w/g, function (c) { return c.toUpperCase(); })
                .trim() || 'Anime';

            setText('#detailBreadcrumb', title);
            setText('#detailTitle', title);
            setText('#detailDescription', 'Data anime tidak bisa dimuat. Coba refresh halaman atau pilih anime lain dari Daftar Anime.');
            if (watchEl) watchEl.style.display = 'none';

            var posterEl = document.querySelector('#detailPoster');
            if (posterEl) {
                posterEl.setAttribute('data-hd-title', title);
                posterEl.style.backgroundImage = 'url("' + fallbackPoster(title) + '")';
                enrichHdPosters(posterEl);
            }
        });
    }

    // ---------- Player & daftar server ----------
    // DesuStream/odcdn/odstream mengirim X-Frame-Options, jadi kalau di-embed
    // yang muncul malah halaman error browser. Server begini tidak dimuat di
    // iframe; kita tampilkan keterangan + tombol buka di tab baru.
    var EMBED_BLOCKED_PATTERN = /desustream|odcdn|odstream/i;

    // filedon.co, blogger.com (label "blogs"), dan vidhide menyisipkan iklan
    // di dalam player. Supaya iklan tidak muncul di halaman kita, semuanya
    // dibuka di tab baru saja. MEGA diprioritaskan karena embed-nya bersih.
    var AD_PRONE_PATTERN = /filedon|blogger|blogs|vidhide/i;

    function matchesPattern(pattern, url, label) {
        return pattern.test(String(url || '') + ' ' + String(label || ''));
    }

    function isFrameBlockedEmbed(url, label) {
        return matchesPattern(EMBED_BLOCKED_PATTERN, url, label);
    }

    function isAdProneEmbed(url, label) {
        return matchesPattern(AD_PRONE_PATTERN, url, label);
    }

    function isAdProneOption(option) {
        return isAdProneEmbed(option && option.url, option && (option.server || option.label));
    }

    function isBlockedOption(option) {
        return isFrameBlockedEmbed(option && option.url, option && (option.server || option.label)) ||
            isAdProneOption(option);
    }

    function optionScore(option) {
        if (isBlockedOption(option)) return -1;

        var quality = parseInt(option.quality, 10) || 0;
        var provider = String(option.server || '').toLowerCase();
        var providerBonus = 0;

        if (provider.indexOf('blog') !== -1) providerBonus = 30;
        else if (provider.indexOf('filedon') !== -1) providerBonus = 20;
        else if (provider.indexOf('mega') !== -1) providerBonus = 10;

        return quality * 100 + providerBonus;
    }

    function buildServerOptions(data) {
        var options = [];
        var streaming = data.streaming || {};
        var mainStream = streaming.main_url || {};

        if (mainStream.url) {
            options.push({
                label: 'Stream Utama - ' + (mainStream.name || 'Default'),
                quality: 'Default',
                server: mainStream.name || 'Default',
                main: true,
                url: mainStream.url
            });
        }

        (streaming.servers || []).forEach(function (server) {
            if (!server.url || server.url === mainStream.url) return;
            options.push({
                label: server.name || 'Server ' + (options.length + 1),
                quality: '',
                server: server.name || '',
                url: server.url
            });
        });

        if (data.defaultStreamingUrl) {
            options.push({
                label: 'Stream Utama (Default)',
                quality: 'Default',
                server: 'DesuStream',
                main: true,
                url: data.defaultStreamingUrl
            });
        }

        var qualities = (data.server && data.server.qualities) || [];
        qualities.forEach(function (quality) {
            (quality.serverList || []).forEach(function (server) {
                var provider = String(server.title || '').trim();
                options.push({
                    label: quality.title + ' - ' + provider,
                    quality: quality.title,
                    server: provider,
                    serverId: server.serverId,
                    url: ''
                });
            });
        });

        return options;
    }

    function resolveServerUrl(option) {
        if (option.url) return Promise.resolve(option.url);
        if (!option.serverId) return Promise.reject(new Error('Server tidak punya ID.'));

        return request('server', { serverId: option.serverId }).then(function (response) {
            var data = unwrap(response, cfg().dataPath) || response || {};
            var url = data.url || data.stream_url || data.link || '';
            if (!url) throw new Error('URL server tidak ditemukan.');
            option.url = url;
            return url;
        });
    }

    function showPlayerFallback(option, reason, iframeWrap, iframeEl, noticeEl) {
        var fallback = document.getElementById('playerFallback');
        var titleEl = document.getElementById('playerFallbackTitle');
        var textEl = document.getElementById('playerFallbackText');
        var linkEl = document.getElementById('playerFallbackLink');
        var adProne = isAdProneOption(option);

        var defaultMessage = adProne
            ? 'Penyedia ini memasang iklan di dalam video. Supaya tidak mengganggu, silakan buka di tab baru atau pilih server lain seperti MEGA di bawah.'
            : ('Penyedia ' + (option.server || 'stream') + ' membatasi pemutaran di dalam situs lain. Silakan buka di tab baru atau pilih server lain di bawah.');
        var message = reason || defaultMessage;

        if (fallback) fallback.style.display = 'flex';
        if (titleEl) {
            if (adProne) titleEl.textContent = 'Server ini bisa ada iklan';
            else titleEl.textContent = option.main
                ? 'Stream utama tidak bisa diputar di situs'
                : 'Server ini tidak bisa diputar di situs';
        }
        if (textEl) textEl.textContent = message;
        if (linkEl) {
            if (option.url) {
                linkEl.href = option.url;
                linkEl.style.display = 'inline-block';
            } else {
                linkEl.style.display = 'none';
            }
        }

        iframeEl.style.display = 'none';
        iframeEl.removeAttribute('src');
        iframeWrap.style.display = 'block';

        if (noticeEl) {
            noticeEl.innerHTML = esc(message) + (option.url
                ? ' <a href="' + esc(option.url) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-left:8px;padding:5px 12px;background:#e53637;color:#fff;border-radius:4px;font-weight:700;text-decoration:none;"><i class="fa fa-external-link"></i> Buka di Tab Baru</a>'
                : '');
        }
    }

    function hidePlayerFallback(iframeWrap, iframeEl) {
        var fallback = document.getElementById('playerFallback');
        if (fallback) fallback.style.display = 'none';
        iframeEl.style.display = 'block';
    }

    function setPlayerUrl(option, iframeWrap, iframeEl, noticeEl) {
        if (!option || !option.url) return;

        if (isBlockedOption(option)) {
            showPlayerFallback(option, '', iframeWrap, iframeEl, noticeEl);
            return;
        }

        hidePlayerFallback(iframeWrap, iframeEl);
        iframeEl.removeAttribute('sandbox');
        iframeEl.src = option.url;
        iframeWrap.style.display = 'block';

        if (noticeEl) {
            noticeEl.innerHTML = 'Sedang memutar: <strong>' + esc(option.label) + '</strong>. Kalau player tidak muncul, coba server lain atau ' +
                '<a href="' + esc(option.url) + '" target="_blank" rel="noopener noreferrer" style="display:inline-block;margin-left:8px;padding:5px 12px;background:#e53637;color:#fff;border-radius:4px;font-weight:700;text-decoration:none;">' +
                '<i class="fa fa-external-link"></i> Buka di Tab Baru</a>';
        }
    }

    function playOption(option, iframeWrap, iframeEl, noticeEl) {
        if (!option) return;
        if (noticeEl) noticeEl.textContent = 'Memuat server ' + option.label + '...';

        resolveServerUrl(option).then(function (url) {
            option.url = url;
            setPlayerUrl(option, iframeWrap, iframeEl, noticeEl);
        }).catch(function (error) {
            if (noticeEl) noticeEl.textContent = 'Gagal memuat ' + option.label + ': ' + error.message;
        });
    }

    function renderServerList(options, activeIndex, iframeWrap, iframeEl, noticeEl) {
        var serverWrap = document.getElementById('serverList');
        if (!serverWrap) return;

        serverWrap.style.display = 'block';
        var html = '<div class="section-title"><h5>Pilih Server / Resolusi</h5></div>';

        options.forEach(function (option, index) {
            var blocked = isBlockedOption(option);
            var adProne = isAdProneOption(option);
            var hint = adProne
                ? ' <span style="font-size:11px;opacity:.7;">(bisa ada iklan)</span>'
                : (blocked ? ' <span style="font-size:11px;opacity:.7;">(tab baru)</span>' : '');
            var tooltip = adProne
                ? 'Penyedia ini memasang iklan, dibuka di tab baru'
                : (blocked ? 'Tidak bisa diputar di dalam situs' : '');

            html += '<a href="#" class="srv-btn' + (index === activeIndex ? ' active' : '') + '" data-index="' + index + '"' +
                (tooltip ? ' title="' + esc(tooltip) + '"' : '') + '>' +
                esc(option.label) + hint +
                '</a>';
        });

        serverWrap.innerHTML = html;

        serverWrap.querySelectorAll('.srv-btn').forEach(function (btn) {
            btn.addEventListener('click', function (event) {
                event.preventDefault();
                var index = parseInt(btn.getAttribute('data-index'), 10);
                serverWrap.querySelectorAll('.srv-btn').forEach(function (b) { b.classList.remove('active'); });
                btn.classList.add('active');
                playOption(options[index], iframeWrap, iframeEl, noticeEl);
            });
        });
    }

    function loadEpisodeVideo(episodeSlug, noticeEl, serverWrap, iframeWrap, iframeEl, source) {
        if (noticeEl) noticeEl.textContent = 'Memuat video & daftar server...';
        request(endpointFor(source, 'episode'), { episodeId: episodeSlug }).then(function (res) {
            var dataPath = source === 'donghua' ? (cfg().donghua || {}).dataPath : cfg().dataPath;
            var data = unwrap(res, dataPath) || {};
            var title = data.episode || data.title || episodeSlug;
            setText('.breadcrumb__links span', title);

            var options = buildServerOptions(data);

            if (!options.length) {
                if (noticeEl) noticeEl.textContent = 'Link streaming & pilihan server tidak ditemukan untuk episode ini.';
                return;
            }

            // Pilih server yang bisa di-embed dan kualitasnya paling tinggi.
            var bestIdx = 0;
            options.forEach(function (option, index) {
                if (optionScore(option) > optionScore(options[bestIdx])) bestIdx = index;
            });

            renderServerList(options, bestIdx, iframeWrap, iframeEl, noticeEl);
            playOption(options[bestIdx], iframeWrap, iframeEl, noticeEl);
        }).catch(function (err) {
            if (noticeEl) noticeEl.textContent = 'Gagal memuat video: ' + err.message;
        });
    }

    function loadWatch() {
        var params = new URLSearchParams(window.location.search);
        var animeSlug = params.get('anime') || params.get('id');
        var episodeSlug = params.get('ep') || params.get('episode');
        var source = params.get('source') === 'donghua' ? 'donghua' : 'anime';

        var iframeWrap = document.getElementById('iframePlayerWrap');
        var iframeEl = document.getElementById('videoIframe');
        var noticeEl = document.getElementById('watchNotice');
        var epWrap = document.getElementById('episodeList');
        var serverWrap = document.getElementById('serverList');

        if (!iframeWrap || !iframeEl) return;

        if (!animeSlug && !episodeSlug) {
            if (noticeEl) noticeEl.textContent = 'Pilih anime dari halaman detail untuk mulai menonton.';
            return;
        }

        if (animeSlug) {
            request(endpointFor(source, 'detail'), { id: animeSlug }).then(function (res) {
                var dataPath = source === 'donghua' ? (cfg().donghua || {}).dataPath : cfg().dataPath;
                var data = unwrap(res, dataPath) || {};
                var episodes = data.episode_lists || data.episodes_list || data.episodeList || data.episodes || [];

                if (!Array.isArray(episodes) || !episodes.length) {
                    if (noticeEl) noticeEl.textContent = 'Daftar episode tidak ditemukan.';
                    return;
                }

                var defaultEp = episodes[episodes.length - 1];
                var activeEp = episodeSlug || defaultEp.slug || defaultEp.episode_slug || defaultEp.episodeId;

                if (epWrap) {
                    var html = '<div class="section-title"><h5>List Episode</h5></div>';
                    episodes.forEach(function (ep) {
                        var epSlug = ep.slug || ep.episode_slug || ep.episodeId || ep.id;
                        var label = ep.episode || ep.title || epSlug;
                        var isActive = epSlug === activeEp ? ' active' : '';
                        html += '<a href="?anime=' + encodeURIComponent(animeSlug) + '&ep=' + encodeURIComponent(epSlug) +
                            (source === 'donghua' ? '&source=donghua' : '') + '" class="' + isActive + '">' + esc(label) + '</a>';
                    });
                    epWrap.innerHTML = html;
                }

                loadEpisodeVideo(activeEp, noticeEl, serverWrap, iframeWrap, iframeEl, source);
            }).catch(function (err) {
                if (noticeEl) noticeEl.textContent = 'Gagal memuat episode: ' + err.message;
            });
        } else if (episodeSlug) {
            loadEpisodeVideo(episodeSlug, noticeEl, serverWrap, iframeWrap, iframeEl, source);
        }
    }

    function loadHomeClean(containerSelector, source, page) {
        var box = document.querySelector(containerSelector);
        page = Math.max(1, Math.min(5, parseInt(page, 10) || 1));
        if (!box) return;

        box.setAttribute('style', window.innerWidth <= 767
            ? 'display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:16px 10px!important;margin:0!important;width:100%!important'
            : (window.innerWidth <= 991
                ? 'display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:22px 14px!important;margin:0!important;width:100%!important'
                : 'display:grid!important;grid-template-columns:repeat(6,minmax(0,1fr))!important;gap:22px 14px!important;margin:0!important;width:100%!important'));

        box.innerHTML = statusHtml('Memuat data...');
        box.setAttribute('data-request-key', source + ':' + page);

        var endpoint = endpointFor(source, 'ongoing');
        var dataPath = source === 'donghua' ? 'ongoing_donghua' : 'data.animeList';

        request(endpoint, null, { page: page }).then(function (response) {
            if (box.getAttribute('data-request-key') !== source + ':' + page) return;
            var rows = flattenRows(pickArraySmart(response, dataPath)).slice(0, 12);
            if (!rows.length) {
                box.innerHTML = statusHtml(source === 'donghua'
                    ? 'Belum ada Donghua untuk halaman ini.'
                    : 'Belum ada Anime untuk halaman ini.');
                return;
            }

            box.innerHTML = rows.map(function (item) {
                return renderCard(item, source);
            }).join('');
            enrichHdPosters(box);
        }).catch(function (error) {
            if (box.getAttribute('data-request-key') !== source + ':' + page) return;
            box.innerHTML = errorHtml(error);
        });
    }

    function loadDonghuaHome(page, onDone) {
        var box = document.querySelector('#donghuaHomeGrid');
        var pagination = document.querySelector('#donghuaHomePagination');
        page = Math.max(1, Math.min(5, parseInt(page, 10) || 1));

        if (!box) {
            if (typeof onDone === 'function') onDone([]);
            return;
        }

        box.innerHTML = statusHtml('Memuat Donghua...');

        var ongoingUrl = endpointFor('donghua', 'ongoing');
        var latestUrl = endpointFor('donghua', 'latest');

        Promise.all([
            request(ongoingUrl, null, { page: page }),
            request(latestUrl, null, { page: page })
        ]).then(function (responses) {
            var ongoing = pickArraySmart(responses[0], 'ongoing_donghua');
            var latest = pickArraySmart(responses[1], 'latest_donghua');
            var seen = {};

            var rows = flattenRows(ongoing.concat(latest)).filter(function (item) {
                var id = String(item && (item.slug || item.id) || '');
                if (!id || seen[id]) return false;
                seen[id] = true;
                return true;
            }).slice(0, 12);

            if (!rows.length) {
                box.innerHTML = statusHtml('Belum ada Donghua untuk halaman ini.');
            } else {
                box.innerHTML = rows.map(function (item) {
                    return renderCard(item, 'donghua');
                }).join('');
                enrichHdPosters(box);
            }

            if (pagination) {
                pagination.querySelectorAll('[data-page]').forEach(function (button) {
                    var active = parseInt(button.getAttribute('data-page'), 10) === page;
                    button.classList.toggle('active', active);
                    if (active) button.setAttribute('aria-current', 'page');
                    else button.removeAttribute('aria-current');
                });
            }

            if (typeof onDone === 'function') onDone(rows);
        }).catch(function (error) {
            box.innerHTML = errorHtml(error);
            if (typeof onDone === 'function') onDone([]);
        });
    }

    window.AnimeAPI = {
        fetch: request,
        readField: readField,
        renderCard: renderCard,
        loadSections: loadSections,
        loadDonghuaHome: loadDonghuaHome,
        loadHomeClean: loadHomeClean,
        loadHero: loadHero,
        loadRecentlyUpdated: loadRecentlyUpdated,
        loadList: loadList,
        loadBindings: loadBindings,
        bindSearch: bindSearch,
        loadDetail: loadDetail,
        loadWatch: loadWatch
    };
})();
