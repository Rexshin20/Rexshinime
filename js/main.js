/* Site scripts */

'use strict';

(function ($) {

    /*------------------
        Preloader
    --------------------*/
    $(window).on('load', function () {
        $(".loader").fadeOut();
        $("#preloder").delay(200).fadeOut("slow");

        /*------------------
            FIlter
        --------------------*/
        $('.filter__controls li').on('click', function () {
            $('.filter__controls li').removeClass('active');
            $(this).addClass('active');
        });
        if ($('.filter__gallery').length > 0) {
            var containerEl = document.querySelector('.filter__gallery');
            var mixer = mixitup(containerEl);
        }
    });

    /*------------------
        Background Set
    --------------------*/
    $('.set-bg').each(function () {
        var bg = $(this).data('setbg');
        $(this).css('background-image', 'url(' + bg + ')');
    });

    // Header tunggal: hapus menu lama, lalu pasang satu struktur konsisten di semua halaman.
    $('.home-help').remove();

    var $nav = $('.header__menu.mobile-menu > ul');
    if ($nav.length) {
        $nav.html(
            '<li class="' + (window.location.pathname.endsWith('/index.html') || window.location.pathname === '/' ? 'active' : '') + '"><a href="./index.html">Beranda</a></li>' +
            '<li><a href="#" class="header-category-link">Kategori</a>' +
            '<ul class="dropdown">' +
            '<li><a href="./categories.html?filter=all">Semua Konten</a></li>' +
            '<li><a href="./categories.html?filter=ongoing">Anime Ongoing</a></li>' +
            '<li><a href="./categories.html?filter=completed">Anime Tamat</a></li>' +
            '<li><a href="./categories.html?source=donghua&filter=all">Donghua</a></li>' +
            '</ul></li>'
        );
    }

    var $headerRight = $('.header__right');
    $headerRight.find('.header-search-switch').remove();
    $headerRight.append('<button type="button" class="header-search-switch" aria-label="Cari anime atau donghua"><i class="fa fa-search"></i></button>');

    if (!$('#headerSearchModal').length) {
        $('body').append(
            '<div id="headerSearchModal" class="search-model header-search-modal" aria-hidden="true">' +
            '<button type="button" class="search-close-switch" aria-label="Tutup pencarian"><i class="icon_close"></i></button>' +
            '<form id="headerSearchForm" class="search-model-form header-search-form" role="search">' +
            '<div class="header-search-title">Cari Konten</div>' +
            '<div class="header-search-row">' +
            '<input id="headerSearchInput" type="search" placeholder="Ketik judul anime atau donghua..." aria-label="Cari anime atau donghua" autocomplete="off">' +
            '<button type="submit" class="header-search-submit"><i class="fa fa-search"></i><span>Cari</span></button>' +
            '</div></form></div>'
        );
    }

    $(document).on('click', '.header-search-switch', function (event) {
        event.preventDefault();
        $('#headerSearchModal').stop(true, true).fadeIn(180).attr('aria-hidden', 'false');
        setTimeout(function () { $('#headerSearchInput').trigger('focus'); }, 200);
    });

    $(document).on('click', '.search-close-switch', function () {
        $('#headerSearchModal').stop(true, true).fadeOut(180).attr('aria-hidden', 'true');
    });

    $(document).on('keydown', function (event) {
        if (event.key === 'Escape') $('#headerSearchModal').stop(true, true).fadeOut(180).attr('aria-hidden', 'true');
    });

    $(document).on('submit', '#headerSearchForm', function (event) {
        event.preventDefault();
        var q = $('#headerSearchInput').val().trim();
        if (!q) {
            $('#headerSearchInput').trigger('focus');
            return;
        }
        window.location.href = './categories.html?q=' + encodeURIComponent(q);
    });

    if (!$('#headerSearchResults').length) {
        $('#headerSearchForm').after('<div id="headerSearchResults" class="header-search-results"><div class="header-search-hint">Mulai ketik untuk melihat hasil.</div></div>');
    }

    var headerSearchTimer = null;
    var headerSearchSeq = 0;

    function headerSearchRows(response, source) {
        var rows = findSearchArray(response, source);
        return rows.map(function (row) {
            var slug = row.animeId || row.slug || row.id || row.anime_id || '';
            var status = row.status || row.release_day || row.last_release_date || row.type || (source === 'donghua' ? 'Donghua' : 'Anime');
            return {
                title: row.title || 'Tanpa Judul',
                slug: slug,
                poster: row.poster || row.thumb || row.posterUrl || '',
                status: status,
                source: source
            };
        });
    }

    function findSearchArray(response, source) {
        if (!response) return [];
        if (Array.isArray(response)) return response;

        var preferred = source === 'donghua'
            ? [response.data, response.ongoing_donghua, response.donghua, response.results, response.animeList]
            : [response.data && response.data.animeList, response.data && response.data.anime_list, response.data && response.data.results, response.data, response.animeList, response.results];

        for (var i = 0; i < preferred.length; i++) {
            if (Array.isArray(preferred[i])) return preferred[i];
        }

        // fallback: cari array objek berjudul di satu level
        var keys = Object.keys(response);
        for (var k = 0; k < keys.length; k++) {
            var v = response[keys[k]];
            if (Array.isArray(v) && v.length && typeof v[0] === 'object') return v;
            if (v && typeof v === 'object' && !Array.isArray(v)) {
                var sub = Object.keys(v);
                for (var j = 0; j < sub.length; j++) {
                    if (Array.isArray(v[sub[j]]) && v[sub[j]].length && typeof v[sub[j]][0] === 'object') return v[sub[j]];
                }
            }
        }
        return [];
    }

    $(document).on('input', '#headerSearchInput', function () {
        var q = $(this).val().trim();
        clearTimeout(headerSearchTimer);
        if (!q) {
            ++headerSearchSeq; // batalkan hasil yang sedang jalan
            $('#headerSearchResults').html('<div class="header-search-hint">Mulai ketik untuk melihat hasil.</div>');
            return;
        }
        headerSearchTimer = setTimeout(function () {
            var requestId = ++headerSearchSeq;
            $('#headerSearchResults').html('<div class="header-search-hint">Mencari "' + $('<div>').text(q).html() + '"...</div>');

            // Cari DUA-DUANYA dari API asli (anime + donghua), tanpa perlu pilih, bukan data statis lokal.
            var animeReq = window.AnimeAPI.fetch('search', null, { q: q }).catch(function () { return null; });
            var donghuaReq = window.AnimeAPI.fetch('donghuaSearch', null, { q: q, page: 1 }).catch(function () { return null; });

            Promise.all([animeReq, donghuaReq]).then(function (results) {
                if (requestId !== headerSearchSeq) return; // abaikan hasil yang sudah ketinggalan
                var rows = headerSearchRows(results[0], 'anime').concat(headerSearchRows(results[1], 'donghua'));
                if (!rows.length) {
                    $('#headerSearchResults').html('<div class="header-search-hint">Tidak ada hasil untuk kata itu.</div>');
                    return;
                }
                // anime dulu, donghua setelahnya; batasi biar rapi
                rows = rows.slice(0, 12);
                $('#headerSearchResults').html(rows.map(function (row) {
                    var title = row.title || 'Tanpa Judul';
                    var slug = row.slug || '';
                    var poster = row.poster || '';
                    var source = row.source === 'donghua' ? 'donghua' : 'anime';
                    var detail = './anime-details.html?id=' + encodeURIComponent(slug) + (source === 'donghua' ? '&source=donghua' : '');
                    var label = source === 'donghua' ? 'Donghua' : 'Anime';
                    var status = row.status ? (label + ' · ' + row.status) : label;
                    return '<a class="header-search-result" href="' + detail + '">' +
                        (poster ? '<img src="' + poster + '" alt="">' : '<span class="header-search-fallback">' + title.charAt(0) + '</span>') +
                        '<span><strong>' + $('<div>').text(title).html() + '</strong><small>' + $('<div>').text(status).html() + '</small></span>' +
                        '</a>';
                }).join(''));
            });
        }, 350);
    });

    /*------------------
		Navigation
	--------------------*/
    $(".mobile-menu").slicknav({
        prependTo: '#mobile-menu-wrap',
        allowParentLinks: true
    });

    function placeHeaderSearch() {
        var $search = $('.header-search-switch').first();
        var $mobileMenu = $('#mobile-menu-wrap .slicknav_menu');
        if (!$search.length) return;

        if (window.matchMedia('(max-width: 991px)').matches && $mobileMenu.length) {
            $search.appendTo($mobileMenu);
        } else {
            $search.appendTo('.header__right');
        }
    }

    placeHeaderSearch();
    $(window).on('resize', placeHeaderSearch);

    /*------------------
		Hero Slider
	--------------------*/
    var hero_s = $(".hero__slider");
    var heroInit = function () {
        hero_s.owlCarousel({
            loop: true,
            margin: 0,
            items: 1,
            dots: true,
            nav: true,
            navText: ["<span class='arrow_carrot-left'></span>", "<span class='arrow_carrot-right'></span>"],
            animateOut: 'fadeOut',
            animateIn: 'fadeIn',
            smartSpeed: 1200,
            autoHeight: false,
            autoplay: true,
            mouseDrag: false
        });
    };

    if (hero_s.length && window.AnimeAPI && window.AnimeAPI.loadHero) {
        window.AnimeAPI.loadHero(hero_s, heroInit);
    } else if (hero_s.length) {
        heroInit();
    }

    /*------------------
        Niceselect
    --------------------*/
    $('select').niceSelect();

    /* Kategori pakai native select sekali panah, tanpa panah nice-select dobel. */
    $('#apiFilterSelect').niceSelect('destroy');

    /*------------------
        Scroll To Top
    --------------------*/
    $("#scrollToTopButton").click(function() {
        $("html, body").animate({ scrollTop: 0 }, "slow");
        return false;
    });

    /*------------------
        Data anime dari API (js/config.js)
    --------------------*/
    // Seluruh kartu anime bisa diklik (bukan cuma judulnya)
    $(document).on('click', '.product__item', function (event) {
        if ($(event.target).closest('a').length) return;

        var url = $(this).find('h5 a').attr('href');
        if (url && url !== '#') {
            window.location.href = url;
        }
    });

    if (window.AnimeAPI) {
        // Halaman depan: baris-baris anime (dari config.sections)
        window.AnimeAPI.loadSections();

        if ($('#donghuaHomeGrid').length && window.AnimeAPI.loadDonghuaHome) {
            window.AnimeAPI.loadDonghuaHome(1);
            $(document).on('click', '#donghuaHomePagination [data-page]', function (event) {
                event.preventDefault();
                var page = parseInt($(this).attr('data-page'), 10) || 1;
                window.AnimeAPI.loadDonghuaHome(page);
                $('#donghuaHomeGrid').get(0).scrollIntoView({ behavior: 'smooth', block: 'start' });
            });
        }

        // Bandung "Recently Updated"
        window.AnimeAPI.loadRecentlyUpdated &&
            window.AnimeAPI.loadRecentlyUpdated(document.getElementById('recentlyUpdated'));

        // Kotak yang punya atribut data-api-endpoint
        window.AnimeAPI.loadBindings();

        // Form pencarian dengan atribut data-api-search
        window.AnimeAPI.bindSearch();

        // Halaman katalog + pagination
        if ($('#apiList').length) {
            var params = new URLSearchParams(window.location.search);
            var q = params.get('q');
            var filter = params.get('filter');
            var catalogSource = params.get('source') === 'donghua' ? 'donghua' : 'anime';
            var catalogPage = 1;
            var PAGE_SIZE = catalogSource === 'donghua' ? 20 : 25;

            if ($('#catalogHeading').length) {
                $('#catalogHeading').text(catalogSource === 'donghua' ? 'Daftar Donghua' : 'Daftar Anime');
            }
            if (catalogSource === 'donghua') {
                $('.breadcrumb__links span').text('Daftar Donghua');
                $('#apiFilterSelect option[value="all"]').text('Semua Donghua');
                $('#apiFilterSelect option[value="ongoing"]').text('Ongoing Donghua');
                $('#apiFilterSelect option[value="completed"]').text('Donghua Tamat');

                var $filterMenu = $('#apiFilterSelect').next('.nice-select');
                $filterMenu.find('.option[data-value="all"]').text('Semua Donghua');
                $filterMenu.find('.option[data-value="ongoing"]').text('Ongoing Donghua');
                $filterMenu.find('.option[data-value="completed"]').text('Donghua Tamat');
                $filterMenu.find('.current').text($('#apiFilterSelect option:selected').text());

                $('.home-chips a[href*="filter="]').each(function () {
                    var filterValue = new URL(this.href).searchParams.get('filter') || 'all';
                    this.href = './categories.html?source=donghua&filter=' + encodeURIComponent(filterValue);
                });
            }

            if (filter) {
                var valid = $('#apiFilterSelect option').filter(function () {
                    return $(this).val() === filter;
                }).length;
                if (valid) $('#apiFilterSelect').val(filter);
            }

            var catalogEndpoint = $('#apiFilterSelect').val() || 'all';

            function renderPagination(page, hasNext) {
                var start = 1, end = 5;
                if (page > 3) {
                    start = page - 2;
                    end = page + 2;
                }
                if (!hasNext) {
                    end = page;
                    start = Math.max(1, page - 4);
                }

                var html = '<a href="#" data-page="' + (page - 1) + '"' +
                    (page <= 1 ? ' class="disabled"' : '') + '><i class="fa fa-angle-left"></i></a>';

                for (var i = start; i <= end; i++) {
                    html += '<a href="#" data-page="' + i + '"' +
                        (i === page ? ' class="current-page"' : '') + '>' + i + '</a>';
                }

                html += '<a href="#" data-page="' + (page + 1) + '"' +
                    (hasNext ? '' : ' class="disabled"') + '><i class="fa fa-angle-right"></i></a>';

                $('#apiPagination').html(html);
            }

            function loadCatalog() {
                var options = { endpoint: catalogEndpoint, source: catalogSource };
                var clientPaged = catalogEndpoint === 'all';

                if (catalogSource === 'donghua') {
                    options.dataPath = catalogEndpoint === 'completed' ? 'completed_donghua' :
                        (catalogEndpoint === 'recent' ? 'latest_donghua' : 'ongoing_donghua');
                }

                if (q) {
                    options.endpoint = 'search';
                    options.query = { q: q };
                    if (catalogSource === 'donghua') options.dataPath = '';
                } else if (clientPaged && catalogSource !== 'donghua') {
                    // /unlimited mengembalikan semua anime sekaligus → potong di browser.
                    options.dataPath = 'data.list';
                    options.offset = (catalogPage - 1) * PAGE_SIZE;
                    options.limit = PAGE_SIZE;
                } else if (catalogSource === 'donghua' && catalogEndpoint === 'all') {
                    options.query = { page: Math.ceil(catalogPage / 3) };
                    options.offset = (catalogPage - 1) * PAGE_SIZE;
                    options.limit = PAGE_SIZE;
                } else {
                    options.query = { page: catalogPage };
                }

                window.AnimeAPI.loadList('#apiList', options, function (rows, total, apiHasMore) {
                    var punyaHalamanBerikut;
                    if (clientPaged) {
                        punyaHalamanBerikut = (total || rows.length) > catalogPage * PAGE_SIZE;
                        if (catalogSource === 'donghua') punyaHalamanBerikut = punyaHalamanBerikut || apiHasMore;
                    } else {
                        punyaHalamanBerikut = !q && rows.length >= PAGE_SIZE;
                    }
                    renderPagination(catalogPage, punyaHalamanBerikut);
                });
            }

            if (q) $('#search-input').val(q);
            loadCatalog();

            $('#apiFilterSelect').on('change', function () {
                catalogEndpoint = $(this).val();
                catalogPage = 1;
                loadCatalog();
            });

            $(document).on('click', '#apiPagination a', function (event) {
                event.preventDefault();
                if ($(this).hasClass('disabled')) return;
                catalogPage = parseInt($(this).attr('data-page'), 10) || 1;
                loadCatalog();
                $('html, body').animate({ scrollTop: $('#apiList').offset().top - 80 }, 300);
            });
        }

        // Halaman detail
        if ($('#detailTitle').length) {
            window.AnimeAPI.loadDetail();
        }

        // Halaman nonton (anime-watching.html)
        if ($('#iframePlayerWrap').length && window.AnimeAPI.loadWatch) {
            window.AnimeAPI.loadWatch();
        }

        var $oldProduct = $('.product.spad').first();
        var $hero = $('.hero').first();
        var $cleanHost = $hero.length ? $hero : $oldProduct;
        if ($cleanHost.length && !$('.home-clean').length) {
            $cleanHost.after(
                '<section class="recent spad home-clean">' +
                '<div class="container">' +
                '<div class="trending__product">' +
                '<div class="row home-source-row">' +
                '<div class="col-lg-8 col-md-8 col-sm-8"><div class="section-title"><h4 id="homeCleanTitle">Anime Ongoing</h4></div></div>' +
                '<div class="col-lg-4 col-md-4 col-sm-4"><div class="home-source-tabs" aria-label="Jenis konten">' +
                '<button type="button" class="active" data-source="anime">Anime</button>' +
                '<button type="button" data-source="donghua">Donghua</button>' +
                '</div></div>' +
                '</div>' +
                '<div class="row" id="homeCleanGrid"></div>' +
                '<div class="home-clean-pagination" id="homeCleanPagination" aria-label="Paginasi beranda">' +
                '<button type="button" data-page="1" class="active" aria-current="page">1</button>' +
                '<button type="button" data-page="2">2</button>' +
                '<button type="button" data-page="3">3</button>' +
                '<button type="button" data-page="4">4</button>' +
                '<button type="button" data-page="5">5</button>' +
                '</div>' +
                '</div></div></section>'
            );
        }

        $('.product.spad').hide();
        $('section.recent.spad').not('.home-clean').hide();

        var homeSource = 'anime';
        var homePage = 1;

        function loadHomeClean(source, page) {
            homeSource = source;
            homePage = page;
            $('#homeCleanTitle').text(source === 'donghua' ? 'Donghua Terbaru' : 'Anime Ongoing');
            $('.home-source-tabs button').removeClass('active').css({ 'background': 'rgba(255,255,255,.08)', 'border-color': 'rgba(255,255,255,.18)', 'color': '#ffffff' });
            $('.home-source-tabs button[data-source="' + source + '"]').addClass('active').css({ 'background': '#e53637', 'border-color': '#e53637', 'color': '#ffffff' });
            $('#homeCleanPagination button').removeClass('active').removeAttr('aria-current').css({ 'background': 'rgba(255,255,255,.08)', 'border-color': 'rgba(255,255,255,.18)', 'color': '#ffffff' });
            $('#homeCleanPagination button[data-page="' + page + '"]').addClass('active').attr('aria-current', 'page').css({ 'background': '#e53637', 'border-color': '#e53637', 'color': '#ffffff' });

            if (window.AnimeAPI && window.AnimeAPI.loadHomeClean) {
                window.AnimeAPI.loadHomeClean('#homeCleanGrid', source, page);
            }
        }

        $(document).on('click', '.home-source-tabs button', function (event) {
            event.preventDefault();
            loadHomeClean($(this).attr('data-source'), 1);
        });

        $(document).on('click', '#homeCleanPagination button', function (event) {
            event.preventDefault();
            loadHomeClean(homeSource, parseInt($(this).attr('data-page'), 10) || 1);
        });

        $(document).on('click', '#homeCleanGrid .api-retry-button', function (event) {
            event.preventDefault();
            loadHomeClean(homeSource, homePage);
        });

        loadHomeClean('anime', 1);
    }

})(jQuery);
