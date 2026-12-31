// Weather page: the expanded view of the desktop bar's weather dropdown
// (~/Dev/dotfiles/home/.config/quickshell/WeatherMenu.qml). It reads the place from the
// URL (?lat=38.8&lon=0.1118&place=Dénia, optional tz), asks Open-Meteo for the same data
// as the dropdown (~/Dev/dotfiles/home/.config/waybar/weather.py) and fills the empty
// containers in index.html. No styling here: only markup, classes and data attributes.
// Without lat and lon it asks the browser for the visitor's location, names it with
// Nominatim (OpenStreetMap) and falls back to Dénia if that is refused or takes too long.

import { scrollbar } from './scrollbar.js';

const API = 'https://api.open-meteo.com/v1/forecast';
const REVERSE_API = 'https://nominatim.openstreetmap.org/reverse';

// Shown when there is no place in the URL and geolocation is refused, fails or gets no
// answer within GEOLOCATION_WAIT.
const DEFAULT_PLACE = { lat: 38.84078, lon: 0.10574, name: 'Dénia', tz: 'Europe/Madrid' };
const GEOLOCATION_WAIT = 10_000;

// WMO weather codes -> name, icon and, when it differs, the icon at night (files in
// assets/images/icons). The names say the intensity; what else is worth knowing goes in
// detail(). The dropdown's weather.py has its own, shorter names.
const CODES = {
    0: ['Clear', 'sunny', 'clear-night'],
    1: ['Mainly clear', 'sunny', 'clear-night'],
    2: ['Partly cloudy', 'partly-cloudy', 'partly-cloudy-night'],
    3: ['Overcast', 'overcast'],
    45: ['Fog', 'fog'],
    48: ['Freezing fog', 'freezing-fog'],
    51: ['Light drizzle', 'drizzle'],
    53: ['Drizzle', 'drizzle'],
    55: ['Heavy drizzle', 'drizzle'],
    56: ['Freezing drizzle', 'freezing-rain'],
    57: ['Freezing drizzle', 'freezing-rain'],
    61: ['Light rain', 'light-rain'],
    63: ['Rain', 'moderate-rain'],
    65: ['Heavy rain', 'heavy-rain'],
    66: ['Freezing rain', 'freezing-rain'],
    67: ['Freezing rain', 'freezing-rain'],
    71: ['Light snow', 'light-snow'],
    73: ['Snow', 'moderate-snow'],
    75: ['Heavy snow', 'heavy-snow'],
    77: ['Snow grains', 'snow-grains'],
    80: ['Light showers', 'rain-showers'],
    81: ['Showers', 'rain-showers'],
    82: ['Heavy showers', 'heavy-rain'],
    85: ['Snow showers', 'snow-showers'],
    86: ['Heavy snow showers', 'snow-showers'],
    95: ['Thunderstorm', 'thunderstorm'],
    96: ['Thunderstorm', 'thunderstorm'],
    99: ['Thunderstorm', 'thunderstorm'],
};

// assets/images is Vite's public folder, so its files are served from the page's own folder.
const ICONS = `${import.meta.env.BASE_URL}icons/`;

// Thresholds for detail() and summary().
const HEAVY_RAIN = 7.5; // mm/h
const STRONG_GUSTS = 50; // km/h
const VERY_STRONG_GUSTS = 70; // km/h
const LOW_VISIBILITY = 200; // m
const VERY_HIGH_UV = 8; // WHO scale
const EXTREME_UV = 11; // WHO scale
const LIKELY = 50; // %, chance of rain or snow
const TEMPERATURE_CHANGE = 3; // degrees between two days' highs

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// Groups: sun, cloud, rain, snow, storm.
function kind(code) {
    if (code === 0 || code === 1) return 'sun';
    if (code >= 95) return 'storm';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 51) return 'rain';
    return 'cloud';
}

function info(code) {
    const [name, day, night = day] = CODES[code] ?? ['', 'overcast'];
    return { name, day, night, kind: kind(code) };
}

// Small DOM helper: el('span', { class: 'x', dataset: { a: 1 } }, 'text', otherNode)
function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
        if (key === 'dataset') Object.assign(node.dataset, value);
        else if (key === 'style') {
            // setProperty, so custom properties (--name) work too
            for (const [prop, v] of Object.entries(value)) node.style.setProperty(prop, v);
        }
        else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
}

function icon(code, isDay, className = '') {
    const c = info(code);
    return el('img', {
        class: ['icon', className].filter(Boolean).join(' '),
        src: `${ICONS}${isDay ? c.day : c.night}.svg`,
        alt: c.name || 'Weather',
        dataset: { code, kind: c.kind, period: isDay ? 'day' : 'night' },
    });
}

const degrees = (t) => `${Math.round(t)}°`;
const hhmm = (iso) => iso.slice(11, 16);

// ── location from the URL ──

function readPlace() {
    const params = new URLSearchParams(location.search);
    const lat = Number.parseFloat(params.get('lat'));
    const lon = Number.parseFloat(params.get('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        return null;
    }
    return {
        lat,
        lon,
        name: params.get('place')?.trim() || `${lat}, ${lon}`,
        tz: params.get('tz')?.trim() || 'auto',
    };
}

// ── location from the browser ──

// Resolves with the position, or null if geolocation is unavailable, refused or fails.
function locate() {
    return new Promise((resolve) => {
        if (!('geolocation' in navigator)) return resolve(null);
        navigator.geolocation.getCurrentPosition(
            (position) => resolve(position.coords),
            (error) => {
                console.warn('Geolocation:', error.message);
                resolve(null);
            },
            { maximumAge: 10 * 60_000, timeout: GEOLOCATION_WAIT },
        );
    });
}

// The town or city at these coordinates, from Nominatim; the coordinates if it fails.
async function placeName(lat, lon) {
    const fallback = `${lat.toFixed(2)}, ${lon.toFixed(2)}`;
    try {
        const query = new URLSearchParams({ format: 'jsonv2', lat, lon, zoom: 10 });
        const response = await fetch(`${REVERSE_API}?${query}`, { signal: AbortSignal.timeout(5000) });
        if (!response.ok) throw new Error(`Nominatim answered ${response.status}`);
        const { address = {}, name } = await response.json();
        return address.city || address.town || address.village || address.municipality
            || name || fallback;
    } catch (error) {
        console.warn(error);
        return fallback;
    }
}

async function geolocatedPlace() {
    const coords = await locate();
    if (!coords) return null;
    const lat = coords.latitude;
    const lon = coords.longitude;
    return { lat, lon, name: await placeName(lat, lon), tz: 'auto' };
}

// ── forecast ──

async function fetchForecast(place) {
    const query = new URLSearchParams({
        latitude: place.lat,
        longitude: place.lon,
        timezone: place.tz,
        current: 'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day,precipitation,wind_gusts_10m,visibility,uv_index',
        hourly: 'temperature_2m,weather_code,precipitation_probability,is_day,wind_gusts_10m,visibility,uv_index',
        daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
        forecast_days: 6,
    });
    const response = await fetch(`${API}?${query}`);
    if (!response.ok) throw new Error(`Open-Meteo answered ${response.status}`);
    return response.json();
}

// ── rendering ──

const $ = (selector) => document.querySelector(selector);

function showStatus(state, text) {
    const status = $('.weather-status');
    status.dataset.state = state;
    status.textContent = text;
    status.hidden = false;
}

const isWet = (code) => ['rain', 'snow', 'storm'].includes(kind(code));

// What is worth adding to the condition's name about this moment, or '' if nothing is.
// Only one phrase is shown: the first rule that applies.
function detail(d) {
    const { weather_code: code, precipitation, interval, visibility } = d.current;
    const gusts = d.current.wind_gusts_10m;
    const uv = d.current.uv_index;

    if (code === 99) return 'with heavy hail';
    if (code === 96) return 'with hail';
    // precipitation is the sum of the last interval (15 minutes), not a rate.
    if (kind(code) === 'storm' && precipitation * (3600 / interval) >= HEAVY_RAIN) return 'with heavy rain';
    if (gusts >= VERY_STRONG_GUSTS) return 'with very strong gusts';
    if (gusts >= STRONG_GUSTS) return 'with strong gusts';
    if (isDenseFog(code, visibility)) return 'with very low visibility';
    if (uv >= EXTREME_UV) return 'with extreme UV';
    if (uv >= VERY_HIGH_UV) return 'with very high UV';
    return '';
}

function isDenseFog(code, visibility) {
    return (code === 45 || code === 48) && visibility !== null && visibility < LOW_VISIBILITY;
}

// ── summary: how the weather evolves until 06:00 ──

const capitalize = (text) => text[0].toUpperCase() + text.slice(1);
const hourOf = (iso) => Number(iso.slice(11, 13));

function partOfDay(hour) {
    if (hour < 6 || hour >= 22) return 'night';
    if (hour < 12) return 'morning';
    if (hour < 18) return 'afternoon';
    return 'evening';
}

// A weather code in the words of a sentence.
function sky(code) {
    if (code <= 1) return 'clear';
    if (code === 2) return 'partly cloudy';
    if (code === 3) return 'overcast';
    if (code <= 48) return 'foggy';
    if ([56, 57, 66, 67].includes(code)) return 'freezing rain';
    if (code <= 55) return 'drizzle';
    if (kind(code) === 'snow') return 'snow';
    return kind(code) === 'storm' ? 'thunderstorms' : 'rain';
}

// The value that appears most; the first one to appear wins a tie.
function mostCommon(values) {
    const counts = new Map();
    for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
    return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0];
}

// The hours the summary covers, as indexes: from the next one until 06:00. With less than
// three left it starts at 06:00 and covers the whole day instead.
function summaryHours(d) {
    const { time } = d.hourly;
    const isSix = (k) => hourOf(time[k]) === 6;
    let start = currentHourIndex(d) + 1;
    let end = start + 1;
    while (end < time.length && !isSix(end)) end++;
    if (end - start < 3) {
        start = isSix(start) ? start : end;
        end = Math.min(start + 24, time.length);
    }
    return time.map((_, k) => k).slice(start, end);
}

// Splits the hours into stretches of the same weather. Rain or snow that is likely and
// lasts two hours or more is a stretch of its own; the rest goes by parts of the day.
function stretches(d, hours) {
    const h = d.hourly;
    const isLikely = (k) => isWet(h.weather_code[k]) && (h.precipitation_probability[k] ?? 100) >= LIKELY;

    // Wet runs, joined when two dry hours or less separate them.
    const runs = [];
    for (const k of hours.filter(isLikely)) {
        const run = runs.at(-1);
        if (run && k - run.last <= 3) {
            run.broken ||= k - run.last > 1;
            run.last = k;
            run.wet.push(k);
        } else runs.push({ first: k, last: k, wet: [k], broken: false });
    }

    const list = [];
    const addDry = (from, to) => {
        const parts = [];
        for (let k = from; k < to; k++) {
            const name = partOfDay(hourOf(h.time[k]));
            if (parts.at(-1)?.name !== name) parts.push({ name, skies: [] });
            const code = h.weather_code[k];
            parts.at(-1).skies.push(isWet(code) ? `a chance of ${sky(code)}` : sky(code));
        }
        // An hour alone says little next to the others.
        const long = parts.filter((part) => part.skies.length > 1);
        for (const { name, skies } of long) {
            const what = mostCommon(skies);
            const previous = list.at(-1);
            if (previous?.parts && previous.what === what) previous.parts.push(name);
            else list.push({ what, parts: [name] });
        }
    };

    let next = hours[0];
    const end = hours.at(-1) + 1;
    for (const run of runs.filter((r) => r.wet.length > 1)) {
        addDry(next, run.first);
        const skies = run.wet.map((k) => sky(h.weather_code[k]));
        let what = mostCommon(skies);
        if (what !== 'thunderstorms' && skies.includes('thunderstorms')) what += ' and thunderstorms';
        if (run.broken) what += ' on and off';
        list.push({ what, from: run.first, to: run.last + 1 });
        next = run.last + 1;
    }
    addDry(next, end);
    return list;
}

function skySentence(d, hours) {
    const { time } = d.hourly;
    const start = hours[0];
    const end = hours.at(-1) + 1;
    const list = stretches(d, hours);

    const isWhole = list.length === 1 && (list[0].parts || (list[0].from === start && list[0].to === end));
    if (isWhole) {
        const hour = hourOf(time[start]);
        let when = 'for the rest of the day';
        if (hour === 6) when = 'all day';
        else if (partOfDay(hour) === 'night') when = 'for the rest of the night';
        else if (partOfDay(hour) === 'evening') when = 'this evening and tonight';
        return `${capitalize(list[0].what)} ${when}.`;
    }

    // Two changes at most, and rain or snow before anything else.
    while (list.length > 3) {
        const dry = list.findLastIndex((stretch, i) => i > 0 && stretch.parts);
        list.splice(dry > 0 ? dry : list.length - 1, 1);
    }

    const texts = list.map((stretch, i) => {
        const { what, parts, from, to } = stretch;
        if (!parts) {
            const isOn = from === currentHourIndex(d) + 1 && isWet(d.current.weather_code);
            if (isOn) return `${what} until ${hhmm(time[to])}`;
            if (to === end) return `${what} from ${hhmm(time[from])} on`;
            return `${what} from ${hhmm(time[from])} to ${hhmm(time[to])}`;
        }
        // Next to rain or snow, their hours already say when.
        if ((list[i - 1] && !list[i - 1].parts) || (list[i + 1] && !list[i + 1].parts)) return what;
        if (parts.at(-1) === 'night') {
            return parts.length === 1 ? `${what} tonight` : `${what} from this ${parts[0]} on`;
        }
        return `${what} this ${parts.join(', ').replace(/, (?=\w+$)/, ' and ')}`;
    });
    return `${capitalize(texts.join(', then '))}.`;
}

// The one thing to watch out for in those hours, or '' if there is none or detail()
// already says it.
function warningSentence(d, hours) {
    const h = d.hourly;
    const said = detail(d);
    const highest = (values) => hours.reduce((best, k) => (values[k] > values[best] ? k : best));

    const gust = highest(h.wind_gusts_10m);
    if (h.wind_gusts_10m[gust] >= STRONG_GUSTS && !said.includes('gusts')) {
        return `Gusts of up to ${Math.round(h.wind_gusts_10m[gust])} km/h around ${hhmm(h.time[gust])}.`;
    }
    const fog = hours.find((k) => isDenseFog(h.weather_code[k], h.visibility[k]));
    if (fog !== undefined && !said.includes('visibility')) return `Dense fog around ${hhmm(h.time[fog])}.`;
    const uv = highest(h.uv_index);
    if (h.uv_index[uv] >= VERY_HIGH_UV && !said.includes('UV')) {
        return `${h.uv_index[uv] >= EXTREME_UV ? 'Extreme' : 'Very high'} UV around ${hhmm(h.time[uv])}.`;
    }
    return '';
}

function temperatureSentence(d, hours) {
    const { time, temperature_2m: temperature } = d.hourly;
    const night = hours.filter((k) => partOfDay(hourOf(time[k])) === 'night');
    const low = `Low of ${degrees(Math.min(...night.map((k) => temperature[k])))} tonight`;
    const [today, tomorrow] = d.daily.temperature_2m_max.map(Math.round);
    // After midnight the day ahead is already today, with no earlier high to compare it to.
    if (hourOf(time[hours[0]]) < 6) return `${low}, and up to ${degrees(today)} today.`;
    let change = 'similar';
    if (tomorrow - today >= TEMPERATURE_CHANGE) change = 'warmer';
    if (today - tomorrow >= TEMPERATURE_CHANGE) change = 'colder';
    return `${low}, and ${change} tomorrow, up to ${degrees(tomorrow)}.`;
}

function summary(d) {
    const hours = summaryHours(d);
    return [skySentence(d, hours), warningSentence(d, hours), temperatureSentence(d, hours)]
        .filter(Boolean).join(' ');
}

function renderNow(d, place) {
    const c = info(d.current.weather_code);
    $('.now-icon').replaceWith(icon(d.current.weather_code, d.current.is_day, 'now-icon'));
    $('.now-temp').textContent = degrees(d.current.temperature_2m);
    $('.now-condition').textContent = c.name;
    const phrase = detail(d);
    $('.now-detail').textContent = phrase;
    $('.now-detail').hidden = !phrase;
    $('.now-summary').textContent = summary(d);
    $('.now-feels').textContent = `Feels like ${degrees(d.current.apparent_temperature)}`;
    $('.now-place').textContent = place.name;
}

function renderDetails(d) {
    const sunrise = d.daily.sunrise[0];
    const sunset = d.daily.sunset[0];
    $('.detail-wind .detail-value').textContent = `${Math.round(d.current.wind_speed_10m)} km/h`;
    $('.detail-humidity .detail-value').textContent = `${d.current.relative_humidity_2m}%`;
    $('.detail-sunrise .detail-value').replaceChildren(el('time', { datetime: sunrise }, hhmm(sunrise)));
    $('.detail-sunset .detail-value').replaceChildren(el('time', { datetime: sunset }, hhmm(sunset)));
}

// The current hour's index: the hourly time matching current.time truncated to the hour.
function currentHourIndex(d) {
    const i = d.hourly.time.indexOf(`${d.current.time.slice(0, 13)}:00`);
    return Math.max(0, i);
}

function renderHours(d) {
    const h = d.hourly;
    const start = currentHourIndex(d);
    const count = Math.min(24, h.time.length - start);
    const items = [];
    for (let n = 0; n < count; n++) {
        const k = start + n;
        items.push(el('li', { class: n === 0 ? 'hour hour-now' : 'hour' },
            el('time', { class: 'hour-time', datetime: h.time[k] }, n === 0 ? 'Now' : h.time[k].slice(11, 13)),
            icon(h.weather_code[k], h.is_day[k], 'hour-icon'),
            el('span', { class: 'hour-temp' }, degrees(h.temperature_2m[k])),
        ));
    }
    $('.hours-list').replaceChildren(...items);
}

function renderDays(d) {
    const day = d.daily;
    // One scale for all six days: the lowest min to the highest max.
    const lo = Math.min(...day.temperature_2m_min);
    const hi = Math.max(...day.temperature_2m_max);
    const span = hi - lo || 1;
    const pct = (v) => `${(v * 100).toFixed(2)}%`;

    const items = day.time.map((date, i) => {
        const min = day.temperature_2m_min[i];
        const max = day.temperature_2m_max[i];
        const rain = day.precipitation_probability_max[i];
        const name = i === 0 ? 'Today' : DAY_NAMES[new Date(`${date}T12:00`).getDay()];
        const start = (min - lo) / span;
        const width = (max - min) / span;

        return el('li', { class: i === 0 ? 'day day-today' : 'day' },
            el('time', { class: 'day-name', datetime: date }, name),
            icon(day.weather_code[i], true, 'day-icon'),
            el('span', { class: 'day-rain', dataset: { rain: rain ?? '' } },
                rain >= 20 ? `${rain}%` : ''),
            el('span', { class: 'day-min' }, degrees(min)),
            // The bar: the track is the whole scale, the inner span is this day's range.
            // Start and width are given as data attributes and as custom properties.
            el('span', {
                class: 'day-range',
                'aria-hidden': 'true',
                dataset: { min, max, lo, hi },
                style: { '--range-start': pct(start), '--range-width': pct(width) },
            }, el('span', { class: 'day-range-bar' })),
            el('span', { class: 'day-max' }, degrees(max)),
        );
    });
    $('.days-list').replaceChildren(...items);
}

function renderCredit() {
    const now = new Date();
    const time = $('.credit-time');
    time.dateTime = now.toISOString();
    time.textContent = now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function render(d, place) {
    renderNow(d, place);
    renderDetails(d);
    renderHours(d);
    renderDays(d);
    renderCredit();
    document.title = `Weather · ${place.name}`;
    $('.weather-status').hidden = true;
    for (const node of document.querySelectorAll('.now, .details, .hours, .days, .credit')) {
        node.hidden = false;
    }
}

// Each load gets a number; only the latest one may render, so a slow earlier request
// (e.g. Dénia's) never overwrites a later one (the geolocated place).
let latestLoad = 0;

async function load(place) {
    const id = ++latestLoad;
    try {
        const data = await fetchForecast(place);
        if (id === latestLoad) render(data, place);
    } catch (error) {
        console.error(error);
        if (id === latestLoad) showStatus('error', 'Couldn’t load the forecast. Try again later.');
    }
}

async function main() {
    document.documentElement.classList.replace('no-js', 'js');
    scrollbar($('.hours-list'), $('.hours-scrollbar'));
    const place = readPlace();
    if (place) return load(place);

    // No place in the URL: ask for the visitor's location. Dénia is shown if that is
    // refused or fails, or if there is no answer in time (a permission prompt that is
    // left open never reports back); a position that arrives later still replaces it.
    showStatus('locating', 'Finding your location…');
    let fallbackShown = false;
    const showDefault = () => {
        if (fallbackShown) return;
        fallbackShown = true;
        load(DEFAULT_PLACE);
    };
    const timer = setTimeout(showDefault, GEOLOCATION_WAIT);
    const here = await geolocatedPlace();
    clearTimeout(timer);
    if (here) load(here);
    else showDefault();
}

main();
