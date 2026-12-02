/* ============================================================
    KONFIGURASI API  —  ANIME + DONGHUA
    ============================================================ */

var isLocalServer = (function () {
    var location = (typeof window !== 'undefined' && window.location) || {};
    var hostname = location.hostname || '';
    return hostname === 'localhost' || hostname === '127.0.0.1' ||
        hostname === '0.0.0.0' || (location.protocol === 'http:' && location.port === '8000');
})();

window.ANIME_API = {

    /*
     * Kalau dibuka lewat `node _server.js`, semua request API lewat proxy
     * lokal (/_api) supaya bebas CORS. Kalau di-host statis (mis. GitHub
     * Pages), request langsung ke API asli.
     */
    baseUrl: isLocalServer ? '' : 'https://www.sankavollerei.web.id',

    /* Prefix path API */
    basePath: isLocalServer ? '/_api/anime' : '/anime',

    /* API key / token (kosongkan jika tidak butuh) */
    apiKey: '',

    /* Header tambahan (opsional) */
    headers: {},

    /* Endpoint anime yang sudah digunakan sebelumnya */
    endpoints: {
        home:        '/home',
        all:         '/unlimited',
        recent:      '/ongoing-anime',
        ongoing:     '/ongoing-anime',
        completed:   '/complete-anime',
        popular:     '/complete-anime',
        movies:      '/complete-anime',
        list:        '/unlimited',
        schedule:    '/schedule',
        genres:      '/genre',
        byGenre:     '/genre/:genreId',
        search:      '/search/:q',
        detail:      '/anime/:id',
        episode:     '/episode/:episodeId',
        video:       '/episode/:episodeId',
        server:      '/server/:serverId',
        donghuaHome:      '/donghua/home/:page',
        donghuaAll:       '/donghua/ongoing/:page',
        donghuaLatest:    '/donghua/latest/:page',
        donghuaOngoing:   '/donghua/ongoing/:page',
        donghuaCompleted: '/donghua/completed/:page',
        donghuaSchedule:  '/donghua/schedule',
        donghuaGenres:    '/donghua/genres',
        donghuaByGenre:   '/donghua/genres/:genreId/:page',
        donghuaSearch:    '/donghua/search/:q/:page',
        donghuaDetail:    '/donghua/detail/:id',
        donghuaEpisode:   '/donghua/episode/:episodeId',
        donghuaLetter:    '/donghua/az-list/:slug/:page',
        donghuaSeasons:   '/donghua/seasons/:year'
    },

    /* Pembungkus utama response API */
    dataPath: 'data',

    /* Nama field sesuai struktur response anime */
    fields: {
        id:          'animeId',
        title:       'title',
        poster:      'poster',
        description: 'synopsis',
        genres:      'genreList',
        status:      'status',
        episodes:    'episodes',
        rating:      'score',
        releaseDate: 'aired',
        video:       'stream_url'
    },

    donghua: {
        dataPath: '',
        endpoints: {
            home: 'donghuaHome',
            all: 'donghuaAll',
            latest: 'donghuaLatest',
            ongoing: 'donghuaOngoing',
            completed: 'donghuaCompleted',
            schedule: 'donghuaSchedule',
            genres: 'donghuaGenres',
            byGenre: 'donghuaByGenre',
            search: 'donghuaSearch',
            detail: 'donghuaDetail',
            episode: 'donghuaEpisode',
            letter: 'donghuaLetter',
            seasons: 'donghuaSeasons'
        },
        fields: {
            id: 'slug',
            title: 'title',
            poster: 'poster',
            description: 'synopsis',
            genres: 'genres',
            status: 'status',
            episodes: 'episodes_count',
            rating: 'rating',
            releaseDate: 'released',
            video: 'streaming.main_url.url'
        }
    },

    /* Bagian beranda: section anime lama tetap, Donghua memakai grid khusus */
    sections: [
        { container: '#trendingGrid', endpoint: 'home', dataPath: 'data.ongoing.animeList', limit: 6 },
        { container: '#popularGrid',  endpoint: 'home', dataPath: 'data.completed.animeList', limit: 6 },
        { container: '#recentGrid',   endpoint: 'home', dataPath: 'data.ongoing.animeList', limit: 6 },
        { container: '#liveGrid',     endpoint: 'home', dataPath: 'data.completed.animeList', limit: 6 }
    ]
};