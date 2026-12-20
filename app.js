const TMDB_API_KEY = 'dc691868b09daaabe9acc238ed898cf7';
const BACKDROP_BASE = "https://image.tmdb.org/t/p/w1280";
const POSTER_BASE = "https://image.tmdb.org/t/p/w500";
const DISCUSSION_GROUP_ID = '-1003555701279';
const TELEGRAM_TOKEN = '7287243554:AAHa43wD_V2roGLep1aQgKHn0vqXHYlFp-M';
const HIANIME_API = 'https://hianime-api.priyanshuzx120.workers.dev';

let movieData = [];
let sliderPool = [];
let currentSliderIndex = 0;
let sliderTimer = null;
let searchDebounceTimer = null;
let watchlist = JSON.parse(localStorage.getItem('cineview_watchlist')) || [];

/**
 * 1. INITIALIZE LIBRARY
 */
async function initializeLibrary() {
    const movieGrid = document.getElementById('movieGrid');
    if (!movieGrid) return;

    const movieElements = Array.from(movieGrid.getElementsByClassName('movie-link'));

    // Sort local library (2025/2026 hits at the top)
    movieElements.sort((a, b) => {
        const isNewA = /2025|2026|New/i.test(a.innerText);
        const isNewB = /2025|2026|New/i.test(b.innerText);
        return isNewB - isNewA;
    });

    movieGrid.innerHTML = "";
    movieElements.forEach(el => {
        const img = el.querySelector('img');
        if (img) img.setAttribute('loading', 'lazy');
        movieGrid.appendChild(el);
        addWatchlistButton(el);
    });

    refreshMovieData();
    loadTop10(movieElements);
    loadTrendingAnime();
    renderWatchlist();
    setupMobileMenu();

    await prefetchSliderData();
    if (sliderPool.length > 0) {
        updateSlider(0);
        startSliderAutoplay();
    }
}

/**
 * 2. MOBILE MENU TOGGLE
 */
function setupMobileMenu() {
    const toggleBtn = document.querySelector('.menu-toggle');
    const navLinks = document.querySelector('.nav-links');
    if (!toggleBtn || !navLinks) return;

    toggleBtn.addEventListener('click', () => {
        navLinks.classList.toggle('active');
    });

    // Auto-close menu when clicking a link on Android/mobile
    navLinks.querySelectorAll('a').forEach(link => {
        link.addEventListener('click', () => navLinks.classList.remove('active'));
    });
}

/**
 * 3. PRE-FETCH SLIDER DATA
 */
async function prefetchSliderData() {
    try {
        const res = await fetch(`https://api.themoviedb.org/3/trending/all/day?api_key=${TMDB_API_KEY}`);
        const data = await res.json();

        sliderPool = (data.results || [])
            .filter(item => item.backdrop_path && item.poster_path)
            .map(item => {
                const tmdbId = item.id.toString();
                const title = (item.title || item.name || "").toLowerCase();

                const localMatch = movieData.find(m =>
                    (m.id && m.id === tmdbId) ||
                    m.title.toLowerCase() === title ||
                    title.includes(m.title.toLowerCase())
                );

                return {
                    title: item.title || item.name,
                    rating: item.vote_average ? item.vote_average.toFixed(1) : 'N/A',
                    backdrop: BACKDROP_BASE + item.backdrop_path,
                    poster: POSTER_BASE + item.poster_path,
                    link: localMatch
                        ? localMatch.link
                        : `newplayer/player.html?tmdb=${item.id}&title=${encodeURIComponent(item.title || item.name)}&type=${item.media_type === 'tv' ? 'series' : 'movie'}&isHindi=true`
                };
            });

        sliderPool.sort(() => Math.random() - 0.5);
    } catch (e) {
        console.error("Slider loading error", e);
    }
}

function startSliderAutoplay() {
    clearInterval(sliderTimer);
    sliderTimer = setInterval(() => changeSlide(1), 10000);
}

function changeSlide(direction = 1) {
    if (sliderPool.length === 0) return;
    currentSliderIndex = (currentSliderIndex + direction + sliderPool.length) % sliderPool.length;
    updateSlider(currentSliderIndex);
    startSliderAutoplay();
}

/**
 * 4. SMOOTH SLIDER UPDATE
 */
function updateSlider(index = currentSliderIndex) {
    if (sliderPool.length === 0) return;
    const current = sliderPool[index];

    const el = {
        title: document.getElementById('sliderTitle'),
        rating: document.getElementById('movieRating'),
        img: document.getElementById('sliderImg'),
        bg: document.getElementById('sliderBg'),
        btn: document.getElementById('playBtn')
    };

    if (!el.title || !el.bg) return;

    const tempImg = new Image();
    const tempBg = new Image();
    let loaded = 0;

    const checkAllLoaded = () => {
        loaded++;
        if (loaded === 2) {
            el.bg.style.backgroundImage = `url('${current.backdrop}')`;
            el.img.src = current.poster;
            el.title.innerText = current.title;
            el.rating.innerHTML = `⭐ ${current.rating}`;
            el.btn.href = current.link;

            el.title.classList.remove('skeleton');
            el.rating.classList.remove('skeleton');
            el.img.style.opacity = "1";
        }
    };

    el.title.classList.add('skeleton');
    el.rating.classList.add('skeleton');
    el.img.style.opacity = "0.25";

    tempImg.onload = checkAllLoaded;
    tempBg.onload = checkAllLoaded;
    tempImg.src = current.poster;
    tempBg.src = current.backdrop;
}

/**
 * 5. DEBOUNCED GLOBAL SEARCH (TMDB + HiAnime Worker)
 */
function handleSearchInput(e) {
    const term = e.target.value.toLowerCase().trim();
    filterLocalGrid(term);

    clearTimeout(searchDebounceTimer);
    if (term.length > 2) {
        searchDebounceTimer = setTimeout(() => fetchGlobalSearch(term), 350);
    } else {
        document.querySelectorAll('.tmdb-result').forEach(el => el.remove());
        const requestBox = document.getElementById('requestBox');
        if (requestBox) requestBox.classList.add('hidden');
    }
}

function filterLocalGrid(term) {
    let localMatches = 0;
    document.querySelectorAll('#movieGrid .movie-link:not(.tmdb-result)').forEach(link => {
        const titleText = link.querySelector('h3')?.innerText.toLowerCase() || '';
        const isMatch = titleText.includes(term);
        link.style.display = isMatch ? '' : 'none';
        if (isMatch) localMatches++;
    });
    return localMatches;
}

async function fetchGlobalSearch(term) {
    const movieGrid = document.getElementById('movieGrid');
    const requestBox = document.getElementById('requestBox');
    if (!movieGrid) return;

    document.querySelectorAll('.tmdb-result').forEach(el => el.remove());

    const localLibMap = new Set();
    let localMatches = 0;

    document.querySelectorAll('#movieGrid .movie-link:not(.tmdb-result)').forEach(link => {
        if (link.style.display !== 'none') localMatches++;
        if (link.dataset.id) localLibMap.add(link.dataset.id.toString());
        const t = link.querySelector('h3')?.innerText.toLowerCase();
        if (t) localLibMap.add(t);
    });

    // 5A. TMDB Global Search (Movies & Series)
    try {
        const res = await fetch(`https://api.themoviedb.org/3/search/multi?api_key=${TMDB_API_KEY}&query=${encodeURIComponent(term)}&language=en-US`);
        const data = await res.json();

        let results = (data.results || []).filter(m => {
            const isValidMedia = m.media_type === 'movie' || m.media_type === 'tv';
            const mTitle = (m.title || m.name || "").toLowerCase();
            const mId = (m.id || "").toString();
            return isValidMedia && !localLibMap.has(mId) && !localLibMap.has(mTitle);
        });

        results.sort((a, b) => {
            const dateA = new Date(a.release_date || a.first_air_date || '1900-01-01');
            const dateB = new Date(b.release_date || b.first_air_date || '1900-01-01');
            return dateB - dateA || b.popularity - a.popularity;
        });

        if (results.length > 0) {
            if (requestBox) requestBox.classList.add('hidden');
            results.slice(0, 12).forEach(movie => {
                const type = movie.media_type;
                const tmdbCard = document.createElement('a');
                tmdbCard.className = 'movie-link tmdb-result';
                tmdbCard.href = `newplayer/player.html?tmdb=${movie.id}&title=${encodeURIComponent(movie.title || movie.name)}&isHindi=true&type=${type === 'tv' ? 'series' : 'movie'}`;

                const releaseYear = (movie.release_date || movie.first_air_date || 'N/A').split('-')[0];
                const posterUrl = movie.poster_path
                    ? `${POSTER_BASE}${movie.poster_path}`
                    : 'https://via.placeholder.com/500x750?text=No+Poster';

                tmdbCard.innerHTML = `
                    <div class="movie-card">
                        <div class="movie-poster-container">
                            <span class="external-badge">${releaseYear >= 2025 ? 'NEW' : 'LIVE'}</span>
                            <img src="${posterUrl}" class="movie-poster" loading="lazy" alt="${movie.title || movie.name}">
                        </div>
                        <div class="movie-info">
                            <h3>${movie.title || movie.name}</h3>
                            <p>${releaseYear} | ${type === 'tv' ? 'Series' : 'Movie'}</p>
                        </div>
                    </div>
                `;
                movieGrid.appendChild(tmdbCard);
            });
        } else if (localMatches === 0 && requestBox) {
            requestBox.classList.remove('hidden');
        }
    } catch (err) {
        console.error("Search Error", err);
    }

    // 5B. Live Anime Search via HiAnime Cloudflare Worker
    try {
        const animeRes = await fetch(`${HIANIME_API}/api/v2/search?keyword=${encodeURIComponent(term)}&page=1`);
        const animeJson = await animeRes.json();
        const animeResults = (animeJson?.data?.response || []).slice(0, 8);
        if (animeResults.length > 0 && requestBox) requestBox.classList.add('hidden');

        animeResults.forEach(anime => {
            const card = document.createElement('a');
            card.className = 'movie-link tmdb-result';
            card.href = `newplayer/player.html?anime=${encodeURIComponent(anime.id)}&title=${encodeURIComponent(anime.title)}&type=anime`;
            card.innerHTML = `
                <div class="movie-card">
                    <div class="movie-poster-container">
                        <span class="external-badge" style="background:#10b981;">ANIME</span>
                        <img src="${anime.poster || 'https://via.placeholder.com/500x750?text=No+Poster'}" class="movie-poster" loading="lazy" alt="${anime.title}">
                    </div>
                    <div class="movie-info">
                        <h3>${anime.title}</h3>
                        <p>SUB ${anime.episodes?.sub ?? '-'} · DUB ${anime.episodes?.dub ?? '-'}</p>
                    </div>
                </div>
            `;
            movieGrid.appendChild(card);
        });
    } catch (err) {
        console.warn("Anime search error", err);
    }
}

/**
 * 5C. LOAD TRENDING ANIME SHELF (Cloudflare Worker)
 */
async function loadTrendingAnime() {
    const animeGrid = document.getElementById('animeGrid');
    if (!animeGrid) return;

    try {
        const res = await fetch(`${HIANIME_API}/api/v2/animes/top-airing?page=1`);
        const json = await res.json();
        const list = (json?.data?.response || []).slice(0, 12);

        animeGrid.innerHTML = "";
        list.forEach(anime => {
            const card = document.createElement('a');
            card.className = 'movie-link';
            card.href = `newplayer/player.html?anime=${encodeURIComponent(anime.id)}&title=${encodeURIComponent(anime.title)}&type=anime`;
            card.innerHTML = `
                <div class="movie-card">
                    <div class="movie-poster-container">
                        <span class="external-badge" style="background:#10b981;">${anime.type || 'ANIME'}</span>
                        <img src="${anime.poster || 'https://via.placeholder.com/500x750?text=No+Poster'}" class="movie-poster" loading="lazy" alt="${anime.title}">
                    </div>
                    <div class="movie-info">
                        <h3>${anime.title}</h3>
                        <p>SUB ${anime.episodes?.sub ?? '-'} · DUB ${anime.episodes?.dub ?? '-'}</p>
                    </div>
                </div>
            `;
            animeGrid.appendChild(card);
        });
    } catch (e) {
        console.error("Trending anime load error", e);
    }
}

/**
 * 6. UTILS, TOP 10 & WATCHLIST
 */
function refreshMovieData() {
    movieData = Array.from(document.querySelectorAll('#movieGrid .movie-link')).map(card => ({
        link: card.getAttribute('href'),
        title: card.querySelector('h3')?.innerText || 'Untitled',
        id: card.dataset.id || "",
        searchTitle: card.querySelector('h3')?.innerText.replace(/\[.*?\]/g, '').trim() || ''
    }));
}

async function loadTop10(localElements) {
    const top10Grid = document.getElementById('top10Grid');
    if (!top10Grid) return;
    try {
        const res = await fetch(`https://api.themoviedb.org/3/trending/all/day?api_key=${TMDB_API_KEY}`);
        const data = await res.json();
        const trending = data.results || [];
        let matched = [];

        trending.forEach(t => {
            const tName = (t.title || t.name || "").toLowerCase();
            const match = localElements.find(el => {
                const localTitle = el.querySelector('h3')?.innerText.toLowerCase() || '';
                return el.dataset.id == t.id || localTitle.includes(tName);
            });
            if (match && !matched.includes(match)) matched.push(match);
        });

        if (matched.length < 10) {
            matched = [...new Set([...matched, ...localElements.slice(0, 15)])].slice(0, 10);
        }

        top10Grid.innerHTML = "";
        matched.slice(0, 10).forEach((el, index) => {
            const clone = el.cloneNode(true);
            clone.className = 'top10-card';
            const num = document.createElement('div');
            num.className = 'rank-num';
            num.innerText = index + 1;
            clone.appendChild(num);
            top10Grid.appendChild(clone);
        });
    } catch (e) {
        console.error("Top 10 error", e);
    }
}

async function sendRequest() {
    const input = document.querySelector('.search-input');
    const movieName = input?.value.trim();
    if (!movieName) return;

    const btn = document.getElementById('reqBtn');
    btn.innerText = "Sending...";
    btn.disabled = true;

    const message = `<b>📥 NEW MOVIE REQUEST</b>\n\n<b>🎬 Movie:</b> ${movieName}\n\n<i>CineView User Request</i>`;
    try {
        await fetch(`https://api.telegram.org/bot${TELEGRAM_TOKEN}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ chat_id: DISCUSSION_GROUP_ID, text: message, parse_mode: 'HTML' })
        });
        document.getElementById('requestBox').innerHTML = `<h3 style="color:#22c55e;">✅ Request Sent!</h3><p style="font-size: 13px; color: #9ca3af;">Admin notified.</p>`;
    } catch (e) {
        btn.innerText = "Error! Retry";
        btn.disabled = false;
    }
}

function addWatchlistButton(card) {
    const container = card.querySelector('.movie-poster-container');
    if (!container || container.querySelector('.watchlist-btn')) return;

    const href = card.getAttribute('href') || '';
    const id = href.includes('id=') ? href.split('id=')[1].split('&')[0] : card.querySelector('h3')?.innerText;

    const btn = document.createElement('button');
    btn.className = 'watchlist-btn';
    btn.setAttribute('aria-label', 'Toggle Watchlist');
    btn.innerHTML = watchlist.includes(id) ? '<i class="fas fa-heart"></i>' : '<i class="far fa-heart"></i>';

    btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (watchlist.includes(id)) {
            watchlist = watchlist.filter(item => item !== id);
            btn.innerHTML = '<i class="far fa-heart"></i>';
        } else {
            watchlist.push(id);
            btn.innerHTML = '<i class="fas fa-heart"></i>';
        }
        localStorage.setItem('cineview_watchlist', JSON.stringify(watchlist));
        renderWatchlist();
    };
    container.appendChild(btn);
}

function renderWatchlist() {
    const grid = document.getElementById('myListGrid');
    const section = document.getElementById('myListSection');
    const countEl = document.getElementById('watchlistCount');

    if (countEl) {
        countEl.innerText = watchlist.length > 0 ? `(${watchlist.length})` : '';
    }

    if (!grid || !section) return;
    if (watchlist.length === 0) {
        section.classList.add('hidden');
        return;
    }

    section.classList.remove('hidden');
    grid.innerHTML = "";
    watchlist.forEach(id => {
        const original = document.querySelector(`.movie-link[href*="id=${id}"]`);
        if (original) grid.appendChild(original.cloneNode(true));
    });
}

function filterByCategory(cat) {
    document.querySelectorAll('.filter-chip').forEach(c => {
        c.classList.toggle('active', c.dataset.filter === cat);
    });
    document.querySelectorAll('#movieGrid .movie-link:not(.tmdb-result)').forEach(link => {
        const match = (cat === 'all') || link.innerText.toLowerCase().includes(cat.toLowerCase());
        link.style.display = match ? '' : 'none';
    });
}

document.addEventListener('DOMContentLoaded', () => {
    initializeLibrary();
    document.querySelectorAll('.search-input').forEach(input => {
        input.addEventListener('input', handleSearchInput);
    });
});
