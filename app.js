(function () {
  'use strict';

  // Free OpenStreetMap services. No API key needed.
  const NOMINATIM = 'https://nominatim.openstreetmap.org';
  const ROUTERS = {
    driving: 'https://routing.openstreetmap.de/routed-car',
    foot: 'https://routing.openstreetmap.de/routed-foot',
    bike: 'https://routing.openstreetmap.de/routed-bike',
  };
  const GMAPS_MODE = { driving: 'driving', foot: 'walking', bike: 'bicycling' };
  const STORAGE_KEY = 'routewise-state-v1';

  const $ = (id) => document.getElementById(id);
  const els = {
    panel: $('panel'), handle: $('handle'),
    startLabel: $('startLabel'), locateBtn: $('locateBtn'),
    startForm: $('startForm'), startInput: $('startInput'), startResults: $('startResults'),
    stopForm: $('stopForm'), stopInput: $('stopInput'), stopResults: $('stopResults'),
    stopList: $('stopList'), roundTrip: $('roundTrip'), profile: $('profile'),
    optimizeBtn: $('optimizeBtn'), status: $('status'),
    resultBlock: $('resultBlock'), summary: $('summary'), routeList: $('routeList'),
    gmapsLink: $('gmapsLink'), clearBtn: $('clearBtn'),
  };

  const state = { start: null, stops: [] };
  let nextId = 1;

  // ---------- Map ----------
  const map = L.map('map', { zoomControl: false }).setView([31.5, 34.8], 8);
  L.control.zoom({ position: 'topright' }).addTo(map);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors',
  }).addTo(map);

  const markerLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);

  function pin(label, kind) {
    return L.divIcon({
      className: '',
      html: `<div class="pin pin-${kind}"><span>${label}</span></div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 32],
      popupAnchor: [0, -30],
    });
  }

  function drawMarkers(optimized) {
    markerLayer.clearLayers();
    if (state.start) {
      L.marker([state.start.lat, state.start.lng], { icon: pin('★', 'start') })
        .bindPopup(`<b>Start</b><br>${escapeHtml(state.start.name)}`)
        .addTo(markerLayer);
    }
    state.stops.forEach((s, i) => {
      const n = i + 1;
      L.marker([s.lat, s.lng], { icon: pin(n, optimized ? 'ordered' : 'stop') })
        .bindPopup(`<b>Stop ${n}</b><br>${escapeHtml(s.name)}`)
        .addTo(markerLayer);
    });
  }

  function fitAll() {
    const pts = [];
    if (state.start) pts.push([state.start.lat, state.start.lng]);
    state.stops.forEach((s) => pts.push([s.lat, s.lng]));
    if (pts.length === 1) map.setView(pts[0], 14);
    else if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40] });
  }

  // ---------- Helpers ----------
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function shortName(displayName) {
    return displayName.split(',').slice(0, 3).join(',').trim();
  }

  function fmtDuration(sec) {
    const m = Math.round(sec / 60);
    if (m < 60) return `${m} min`;
    return `${Math.floor(m / 60)} h ${m % 60} min`;
  }

  function fmtDistance(m) {
    return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
  }

  function setStatus(msg, kind) {
    els.status.textContent = msg || '';
    els.status.className = 'status' + (kind ? ' ' + kind : '');
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        start: state.start, stops: state.stops,
        roundTrip: els.roundTrip.checked, profile: els.profile.value,
      }));
    } catch (e) { /* storage unavailable */ }
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (!saved) return;
      state.start = saved.start || null;
      state.stops = (saved.stops || []).map((s) => ({ ...s, id: nextId++ }));
      els.roundTrip.checked = !!saved.roundTrip;
      if (saved.profile && ROUTERS[saved.profile]) els.profile.value = saved.profile;
    } catch (e) { /* ignore broken state */ }
  }

  // ---------- Geocoding ----------
  async function geocode(query) {
    const center = map.getCenter();
    const url = `${NOMINATIM}/search?format=json&limit=5&q=${encodeURIComponent(query)}` +
      `&viewbox=${center.lng - 1},${center.lat + 1},${center.lng + 1},${center.lat - 1}`;
    const res = await fetch(url, { headers: { 'Accept-Language': navigator.language || 'en' } });
    if (!res.ok) throw new Error('Search failed');
    return res.json();
  }

  async function reverseGeocode(lat, lng) {
    try {
      const res = await fetch(`${NOMINATIM}/reverse?format=json&zoom=18&lat=${lat}&lon=${lng}`,
        { headers: { 'Accept-Language': navigator.language || 'en' } });
      const data = await res.json();
      if (data && data.display_name) return shortName(data.display_name);
    } catch (e) { /* fall through */ }
    return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  }

  function renderResults(listEl, results, onPick) {
    listEl.innerHTML = '';
    if (!results.length) {
      listEl.innerHTML = '<li class="muted">No results found</li>';
      return;
    }
    results.forEach((r) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = r.display_name;
      btn.addEventListener('click', () => {
        listEl.innerHTML = '';
        onPick({ lat: parseFloat(r.lat), lng: parseFloat(r.lon), name: shortName(r.display_name) });
      });
      li.appendChild(btn);
      listEl.appendChild(li);
    });
  }

  async function handleSearch(e, input, listEl, onPick) {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    listEl.innerHTML = '<li class="muted">Searching…</li>';
    try {
      renderResults(listEl, await geocode(q), (place) => { input.value = ''; onPick(place); });
    } catch (err) {
      listEl.innerHTML = '<li class="error">Could not search right now. Check your connection.</li>';
    }
  }

  // ---------- State changes ----------
  function setStart(place) {
    state.start = place;
    invalidateRoute();
    render();
    fitAll();
  }

  function addStop(place) {
    state.stops.push({ ...place, id: nextId++ });
    invalidateRoute();
    render();
    fitAll();
  }

  function removeStop(id) {
    state.stops = state.stops.filter((s) => s.id !== id);
    invalidateRoute();
    render();
  }

  function invalidateRoute() {
    routeLayer.clearLayers();
    els.resultBlock.classList.add('hidden');
    setStatus('');
  }

  function render(optimized) {
    els.startLabel.textContent = state.start ? state.start.name : 'No start set';
    els.startLabel.classList.toggle('muted', !state.start);

    els.stopList.innerHTML = '';
    state.stops.forEach((s, i) => {
      const li = document.createElement('li');
      li.innerHTML = `<span class="num">${i + 1}</span><span class="name"></span>`;
      li.querySelector('.name').textContent = s.name;
      const del = document.createElement('button');
      del.className = 'remove';
      del.type = 'button';
      del.setAttribute('aria-label', `Remove ${s.name}`);
      del.textContent = '×';
      del.addEventListener('click', () => removeStop(s.id));
      li.appendChild(del);
      els.stopList.appendChild(li);
    });

    els.optimizeBtn.disabled = !state.start || state.stops.length === 0;
    els.optimizeBtn.textContent = state.stops.length > 1 ? 'Find best order' : 'Show route';
    els.stopList.classList.toggle('optimized', !!optimized);
    drawMarkers(optimized);
    save();
  }

  // ---------- Routing ----------
  async function fetchMatrix(points, profile) {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(`${ROUTERS[profile]}/table/v1/driving/${coords}?annotations=duration,distance`);
    if (!res.ok) throw new Error('table ' + res.status);
    const data = await res.json();
    if (data.code !== 'Ok') throw new Error(data.message || data.code);
    // Unreachable pairs come back as null — make them very expensive.
    const fix = (m) => m.map((row) => row.map((v) => (v == null ? 1e9 : v)));
    return { durations: fix(data.durations), distances: fix(data.distances) };
  }

  async function fetchRoute(points, profile) {
    const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
    const res = await fetch(`${ROUTERS[profile]}/route/v1/driving/${coords}?overview=full&geometries=geojson`);
    if (!res.ok) throw new Error('route ' + res.status);
    const data = await res.json();
    if (data.code !== 'Ok') throw new Error(data.message || data.code);
    return data.routes[0];
  }

  async function optimize() {
    if (!state.start || !state.stops.length) return;
    const roundTrip = els.roundTrip.checked;
    const profile = els.profile.value;
    const points = [state.start, ...state.stops];

    els.optimizeBtn.disabled = true;
    setStatus('Calculating the best order…');
    routeLayer.clearLayers();

    let matrix, usedFallback = false;
    try {
      matrix = await fetchMatrix(points, profile);
    } catch (err) {
      // Routing server unreachable: fall back to straight-line distances.
      usedFallback = true;
      const d = points.map((a) => points.map((b) => RouteOptimizer.haversine(a, b)));
      matrix = { durations: d, distances: d };
    }

    const order = RouteOptimizer.solve(matrix.durations, roundTrip);
    const ordered = order.map((i) => points[i]);
    const pathPoints = roundTrip ? [...ordered, state.start] : ordered;

    // How much better is this than the order the user typed?
    const naive = points.map((_, i) => i);
    const naiveCost = RouteOptimizer.tourCost(naive, matrix.durations, roundTrip);
    const bestCost = RouteOptimizer.tourCost(order, matrix.durations, roundTrip);

    let legs = [];
    let total = { duration: 0, distance: 0 };
    try {
      if (usedFallback) throw new Error('skip');
      const route = await fetchRoute(pathPoints, profile);
      L.geoJSON(route.geometry, { style: { color: '#0f766e', weight: 6, opacity: 0.85 } }).addTo(routeLayer);
      legs = route.legs.map((l) => ({ duration: l.duration, distance: l.distance }));
      total = { duration: route.duration, distance: route.distance };
    } catch (err) {
      L.polyline(pathPoints.map((p) => [p.lat, p.lng]), { color: '#0f766e', weight: 4, dashArray: '8 8' }).addTo(routeLayer);
      for (let i = 0; i < pathPoints.length - 1; i++) {
        const dist = RouteOptimizer.haversine(pathPoints[i], pathPoints[i + 1]);
        legs.push({ duration: null, distance: dist });
        total.distance += dist;
      }
      total.duration = null;
    }

    showResult(order, pathPoints, legs, total, {
      roundTrip, profile, usedFallback,
      saved: !usedFallback && state.stops.length > 1 ? naiveCost - bestCost : 0,
    });

    // Keep the stop list in the optimized order so it matches the map.
    state.stops = order.slice(1).map((i) => points[i]);
    render(true);
    map.fitBounds(routeLayer.getBounds(), { padding: [40, 40] });
    els.optimizeBtn.disabled = false;
    if (window.matchMedia('(max-width: 760px)').matches) els.panel.classList.remove('collapsed');
  }

  function showResult(order, pathPoints, legs, total, opts) {
    els.resultBlock.classList.remove('hidden');

    const parts = [];
    if (total.duration != null) parts.push(`<strong>${fmtDuration(total.duration)}</strong>`);
    parts.push(`<strong>${fmtDistance(total.distance)}</strong>`);
    let html = parts.join(' · ');
    if (opts.saved > 60) html += `<div class="saved">Saves about ${fmtDuration(opts.saved)} vs. the order you entered</div>`;
    els.summary.innerHTML = html;

    setStatus(opts.usedFallback
      ? 'Routing server unreachable — order is based on straight-line distance.'
      : '', opts.usedFallback ? 'warn' : '');

    els.routeList.innerHTML = '';
    pathPoints.forEach((p, i) => {
      const li = document.createElement('li');
      const isStart = i === 0;
      const isReturn = opts.roundTrip && i === pathPoints.length - 1;
      const badge = isStart ? '★' : isReturn ? '↩' : i;
      li.innerHTML = `<span class="num ${isStart || isReturn ? 'num-start' : ''}">${badge}</span>
        <div><div class="name"></div><div class="leg muted"></div></div>`;
      li.querySelector('.name').textContent = isStart ? `Start — ${p.name}` : isReturn ? `Back to start` : p.name;
      if (i > 0) {
        const leg = legs[i - 1];
        li.querySelector('.leg').textContent = (leg.duration != null ? fmtDuration(leg.duration) + ' · ' : '') + fmtDistance(leg.distance);
      }
      els.routeList.appendChild(li);
    });

    const ll = (p) => `${p.lat},${p.lng}`;
    const dest = pathPoints[pathPoints.length - 1];
    const mid = pathPoints.slice(1, -1);
    els.gmapsLink.href = 'https://www.google.com/maps/dir/?api=1' +
      `&origin=${ll(pathPoints[0])}&destination=${ll(dest)}` +
      (mid.length ? `&waypoints=${encodeURIComponent(mid.map(ll).join('|'))}` : '') +
      `&travelmode=${GMAPS_MODE[opts.profile]}`;
  }

  // ---------- Events ----------
  els.locateBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      setStatus('Your browser does not support location.', 'error');
      return;
    }
    els.startLabel.textContent = 'Finding you…';
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        setStart({ lat, lng, name: 'My location' });
        const name = await reverseGeocode(lat, lng);
        if (state.start && state.start.lat === lat) { state.start.name = `My location (${name})`; render(); }
      },
      (err) => {
        render();
        setStatus(err.code === 1
          ? 'Location permission denied. Type your start address instead.'
          : 'Could not get your location. Type your start address instead.', 'error');
      },
      { enableHighAccuracy: true, timeout: 15000 }
    );
  });

  els.startForm.addEventListener('submit', (e) => handleSearch(e, els.startInput, els.startResults, setStart));
  els.stopForm.addEventListener('submit', (e) => handleSearch(e, els.stopInput, els.stopResults, addStop));

  map.on('click', async (e) => {
    const { lat, lng } = e.latlng;
    const place = { lat, lng, name: `${lat.toFixed(5)}, ${lng.toFixed(5)}` };
    if (!state.start) setStart(place); else addStop(place);
    const target = state.start === place ? place : state.stops[state.stops.length - 1];
    target.name = await reverseGeocode(lat, lng);
    render();
  });

  els.optimizeBtn.addEventListener('click', optimize);
  els.roundTrip.addEventListener('change', () => { invalidateRoute(); save(); });
  els.profile.addEventListener('change', () => { invalidateRoute(); save(); });

  els.clearBtn.addEventListener('click', () => {
    state.start = null;
    state.stops = [];
    invalidateRoute();
    render();
  });

  els.handle.addEventListener('click', () => els.panel.classList.toggle('collapsed'));

  // ---------- Init ----------
  load();
  render();
  fitAll();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
