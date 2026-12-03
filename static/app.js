(function () {
  'use strict';

  const DEFAULT_COORDS = { lat: 33.7833, lon: 72.7167 };
  const CACHE_TTL = 5 * 60 * 1000;
  const pendingJsonRequests = new Map();

  let state = {
    initialized: false,
    user: null,
    coords: { ...DEFAULT_COORDS },
    preferences: {
      geofenceRadius: 5,
      travelMode: 'Car',
      secondaryLocation: null
    },
    reports: [],
    alerts: []
  };

  function getCookie(name) {
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return decodeURIComponent(parts.pop().split(';').shift());
    return '';
  }

  async function apiFetch(url, options = {}) {
    const opts = { credentials: 'same-origin', ...options };
    opts.headers = { ...(options.headers || {}) };

    const method = (opts.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      opts.headers['X-CSRFToken'] = getCookie('csrftoken');
    }

    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(opts.body);
    }

    const res = await fetch(url, opts);
    if (res.status === 401 || res.status === 403) {
      if (window.location.pathname !== '/') {
        window.location.href = '/';
      }
      throw new Error('Authentication required.');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Server request failed.');
    }
    return data;
  }

  /* Local & Session Storage Helpers */
  function getValue(key, fallback = null) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : value;
    } catch (error) {
      return fallback;
    }
  }

  function setStorageValue(key, value) {
    try {
      localStorage.setItem(key, String(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function removeValue(key) {
    try {
      localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  function getStorage(key, fallback) {
    try {
      const item = getValue(key);
      return item === null ? fallback : JSON.parse(item);
    } catch (error) {
      removeValue(key);
      return fallback;
    }
  }

  function setStorage(key, value) {
    try {
      return setStorageValue(key, JSON.stringify(value));
    } catch (error) {
      return false;
    }
  }

  function getSessionStorage(key, fallback = null) {
    try {
      const value = sessionStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch (error) {
      try { sessionStorage.removeItem(key); } catch (e) { }
      return fallback;
    }
  }

  function setSessionStorage(key, value) {
    try {
      sessionStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  /* DOM Helpers */
  function setText(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.textContent = String(value);
    return true;
  }

  function setValue(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.value = value;
    return true;
  }

  function setHtml(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.innerHTML = value;
    return true;
  }

  function setChecked(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.checked = Boolean(value);
    return true;
  }

  function setSource(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.src = value;
    return true;
  }

  function setClassName(id, value) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.className = value;
    return true;
  }

  function toggleClass(id, className, enabled) {
    const element = document.getElementById(id);
    if (!element) return false;
    element.classList.toggle(className, Boolean(enabled));
    return true;
  }

  /* Django Backend State Initialization */
  async function init(force = false) {
    if (state.initialized && !force) return state;
    const data = await apiFetch('/api/init/');
    state.user = data.user || null;
    state.coords = data.coords || { ...DEFAULT_COORDS };
    state.preferences = { ...state.preferences, ...(data.preferences || {}) };
    state.reports = data.reports || [];
    state.alerts = data.alerts || [];
    state.initialized = true;
    bindLogoutButtons();
    return state;
  }

  function bindLogoutButtons() {
    document.querySelectorAll('.logout-btn').forEach(btn => {
      if (btn.dataset.bound) return;
      btn.dataset.bound = '1';
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        try {
          await apiFetch('/api/auth/logout/', { method: 'POST' });
        } finally {
          window.location.href = '/';
        }
      });
    });
  }

  /* Auth & Profile APIs */
  async function login(email, password) {
    return apiFetch('/api/auth/login/', { method: 'POST', body: { email, password } });
  }

  async function register(payload) {
    return apiFetch('/api/auth/register/', { method: 'POST', body: payload });
  }

  function getUser() {
    return state.user;
  }

  function getOwnerId() {
    return state.user ? String(state.user.id) : '';
  }

  async function updateProfile(payload) {
    const data = await apiFetch('/api/profile/', { method: 'POST', body: payload });
    state.user = data.user;
    return data.user;
  }

  async function changePassword(payload) {
    return apiFetch('/api/profile/password/', { method: 'POST', body: payload });
  }

  /* Coordinates & Preferences APIs */
  function getCoords() {
    const lat = Number(state.coords.lat);
    const lon = Number(state.coords.lon);
    return {
      lat: Number.isFinite(lat) && lat >= -90 && lat <= 90 ? lat : DEFAULT_COORDS.lat,
      lon: Number.isFinite(lon) && lon >= -180 && lon <= 180 ? lon : DEFAULT_COORDS.lon
    };
  }

  async function saveCoords(lat, lon, persist = true) {
    const parsedLat = Number(lat);
    const parsedLon = Number(lon);
    if (isNaN(parsedLat) || isNaN(parsedLon) || parsedLat < -90 || parsedLat > 90 || parsedLon < -180 || parsedLon > 180) {
      throw new Error('Invalid coordinates provided.');
    }
    state.coords = { lat: parsedLat, lon: parsedLon };
    if (persist) {
      const data = await apiFetch('/api/coords/', { method: 'POST', body: { lat: parsedLat, lon: parsedLon } });
      state.coords = data.coords;
    }
    return state.coords;
  }

  function getPreferences() {
    return state.preferences;
  }

  async function savePreferences(prefs) {
    state.preferences = { ...state.preferences, ...prefs };
    return apiFetch('/api/preferences/', { method: 'POST', body: prefs });
  }

  /* Hazard Reports APIs */
  function getReports() {
    return Array.isArray(state.reports) ? state.reports : [];
  }

  async function refreshReports() {
    const data = await apiFetch('/api/reports/');
    state.reports = data.reports || [];
    return state.reports;
  }

  async function createReport(data) {
    const formData = new FormData();
    formData.append('category', data.category);
    formData.append('severity', data.severity || 'Moderate');
    formData.append('roadStatus', data.roadStatus || 'Passable with Caution');
    formData.append('impactTags', JSON.stringify(Array.isArray(data.impactTags) ? data.impactTags : []));
    formData.append('locationName', data.locationName || '');
    formData.append('description', data.description);
    formData.append('lat', String(data.lat));
    formData.append('lon', String(data.lon));
    if (data.photoFile) {
      formData.append('photo', data.photoFile);
    }
    const res = await apiFetch('/api/reports/', { method: 'POST', body: formData });
    if (res.report) state.reports.unshift(res.report);
    return res.report;
  }

  async function upvoteReport(id) {
    const res = await apiFetch(`/api/reports/${id}/upvote/`, { method: 'POST' });
    if (res.report) {
      const idx = state.reports.findIndex(r => String(r.id) === String(id));
      if (idx !== -1) state.reports[idx] = res.report;
    }
    return res.report;
  }

  async function deleteReport(id) {
    await apiFetch(`/api/reports/${id}/delete/`, { method: 'POST' });
    state.reports = state.reports.filter(r => String(r.id) !== String(id));
  }

  /* Alerts APIs */
  function getAlerts() {
    return Array.isArray(state.alerts) ? state.alerts : [];
  }

  async function refreshAlerts() {
    const data = await apiFetch('/api/alerts/');
    state.alerts = data.alerts || [];
    return state.alerts;
  }

  async function addAlert(alert) {
    const res = await apiFetch('/api/alerts/', { method: 'POST', body: alert });
    if (res.alert && !state.alerts.some(a => a.id === res.alert.id)) {
      state.alerts.unshift(res.alert);
    }
    return res.alert;
  }

  async function dismissAlert(id) {
    await apiFetch(`/api/alerts/${encodeURIComponent(id)}/dismiss/`, { method: 'POST' });
    state.alerts = state.alerts.map(a => String(a.id) === String(id) ? { ...a, dismissed: true } : a);
  }

  /* Geospatial & Risk Logic */
  function haversineDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function calculateRiskScore(lat, lon, precipitation = 0, earthquakes = []) {
    const verified = getReports().filter(r => r.status === 'Verified' && haversineDistance(lat, lon, r.lat, r.lon) <= 5);
    let seismicFactor = 0;
    earthquakes.forEach(eq => {
      const [eqLon, eqLat] = eq.geometry.coordinates;
      const dist = haversineDistance(lat, lon, eqLat, eqLon);
      if (dist <= 100) seismicFactor = Math.max(seismicFactor, Math.max(0, eq.properties.mag * (1 - dist / 100) * 2));
    });
    return Math.min(100, (precipitation * 3.5) + (verified.length * 15) + seismicFactor);
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' }[m]));
  }

  /* Cached & Debounced External Feeds */
  async function fetchCachedJson(key, fetcher) {
    const cached = getSessionStorage(key);
    if (cached && cached.expiresAt > Date.now() && cached.data) return cached.data;
    if (pendingJsonRequests.has(key)) return pendingJsonRequests.get(key);
    const request = fetcher().then(data => {
      setSessionStorage(key, { expiresAt: Date.now() + CACHE_TTL, data });
      return data;
    }).finally(() => pendingJsonRequests.delete(key));
    pendingJsonRequests.set(key, request);
    return request;
  }

  function createDebouncedJsonRequest() {
    let timer = null;
    let controller = null;
    let rejectPending = null;
    return url => new Promise((resolve, reject) => {
      if (timer) clearTimeout(timer);
      if (controller) controller.abort();
      if (rejectPending) {
        const error = new Error('A newer location request replaced this one.');
        error.name = 'AbortError';
        rejectPending(error);
      }

      const requestController = new AbortController();
      controller = requestController;
      rejectPending = reject;
      timer = setTimeout(async () => {
        timer = null;
        try {
          const response = await fetch(url, { signal: requestController.signal });
          if (!response.ok) throw new Error('Location lookup failed.');
          resolve(await response.json());
        } catch (error) {
          reject(error);
        } finally {
          if (controller === requestController) {
            controller = null;
            rejectPending = null;
          }
        }
      }, 400);
    });
  }

  const requestNominatim = createDebouncedJsonRequest();

  async function fetchWeather(lat, lon) {
    const key = `guardedberm:weather:${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}`;
    return fetchCachedJson(key, async () => {
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,rain,wind_speed_10m`);
      if (!res.ok) throw new Error('Weather fetch failed');
      return res.json();
    });
  }

  async function fetchEarthquakes(lat, lon) {
    const hasCoords = lat !== null && lat !== undefined && lon !== null && lon !== undefined &&
      Number.isFinite(Number(lat)) && Number.isFinite(Number(lon));
    const key = `guardedberm:earthquakes:${hasCoords ? `${Number(lat).toFixed(2)},${Number(lon).toFixed(2)}` : 'global'}`;
    return fetchCachedJson(key, async () => {
      const startTime = new Date(Date.now() - 86400000).toISOString();
      let url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5&limit=100&orderby=time&starttime=${encodeURIComponent(startTime)}`;
      if (hasCoords) url += `&latitude=${lat}&longitude=${lon}&maxradiuskm=300`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Seismic fetch failed');
      return res.json();
    });
  }

  async function geocodeAddress(address) {
    const coords = address.split(',').map(Number);
    if (coords.length === 2 && coords.every(n => !isNaN(n)) &&
      coords[0] >= -90 && coords[0] <= 90 && coords[1] >= -180 && coords[1] <= 180) {
      return { lat: coords[0], lon: coords[1], displayName: address };
    }
    if (coords.length === 2 && coords.every(n => !isNaN(n)) && (coords[0] < -90 || coords[0] > 90 || coords[1] < -180 || coords[1] > 180)) {
      throw new Error('Invalid coordinates.');
    }
    const data = await requestNominatim(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`);
    if (!data[0]) throw new Error('Location not found');
    return { lat: Number(data[0].lat), lon: Number(data[0].lon), displayName: data[0].display_name };
  }

  async function reverseGeocode(lat, lon) {
    const data = await requestNominatim(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`);
    return data.display_name || 'Unknown Location';
  }

  /* UI Feedback Helpers */
  function showToast(message, type = 'danger') {
    let container = document.getElementById('toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'toast-container';
      container.className = 'toast-container position-fixed bottom-0 end-0 p-3';
      document.body.appendChild(container);
    }
    const toastEl = document.createElement('div');
    toastEl.className = `toast align-items-center text-bg-${type} border-0`;
    toastEl.innerHTML = '<div class="d-flex"><div class="toast-body"></div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>';
    toastEl.querySelector('.toast-body').textContent = String(message);
    container.appendChild(toastEl);
    new bootstrap.Toast(toastEl, { delay: 4000 }).show();
    toastEl.addEventListener('hidden.bs.toast', () => toastEl.remove());
  }

  function setLoading(button, isLoading, text = 'Loading...') {
    if (!button) return;
    if (isLoading) {
      button.dataset.originalText = button.innerHTML;
      button.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span>${text}`;
      button.disabled = true;
    } else {
      button.innerHTML = button.dataset.originalText || 'Submit';
      button.disabled = false;
    }
  }

  window.GuardedBerm = {
    init, login, register, getUser, updateProfile, changePassword,
    getCoords, saveCoords, getPreferences, savePreferences,
    getReports, refreshReports, createReport, upvoteReport, deleteReport, getOwnerId,
    getAlerts, refreshAlerts, addAlert, dismissAlert,
    haversineDistance, calculateRiskScore, escapeHtml,
    fetchWeather, fetchEarthquakes, geocodeAddress, reverseGeocode,
    showToast, setLoading,
    getJson: getStorage, setJson: setStorage, getValue, setValue: setStorageValue, removeValue,
    getSessionJson: getSessionStorage, setSessionJson: setSessionStorage,
    setText, setValueForElement: setValue, setHtml,
    setChecked, setSource, setClassName, toggleClass
  };
})();