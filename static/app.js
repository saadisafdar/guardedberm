(function () {
  'use strict';

  const DEFAULT_COORDS = { lat: 33.7833, lon: 72.7167 };

  let state = {
    initialized: false,
    user: null,
    coords: { ...DEFAULT_COORDS },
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

  async function init(force = false) {
    if (state.initialized && !force) return state;
    const data = await apiFetch('/api/init/');
    state.user = data.user || null;
    state.coords = data.coords || { ...DEFAULT_COORDS };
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

  async function login(email, password) {
    return apiFetch('/api/auth/login/', {
      method: 'POST',
      body: { email, password }
    });
  }

  async function register(payload) {
    return apiFetch('/api/auth/register/', {
      method: 'POST',
      body: payload
    });
  }

  function getUser() {
    return state.user;
  }

  async function updateProfile(payload) {
    const data = await apiFetch('/api/profile/', {
      method: 'POST',
      body: payload
    });
    state.user = data.user;
    return data.user;
  }

  function getCoords() {
    return {
      lat: Number(state.coords.lat) || DEFAULT_COORDS.lat,
      lon: Number(state.coords.lon) || DEFAULT_COORDS.lon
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
      const data = await apiFetch('/api/coords/', {
        method: 'POST',
        body: { lat: parsedLat, lon: parsedLon }
      });
      state.coords = data.coords;
    }
    return state.coords;
  }

  function getReports() {
    return state.reports;
  }

  async function refreshReports() {
    const data = await apiFetch('/api/reports/');
    state.reports = data.reports || [];
    return state.reports;
  }

  async function createReport(data) {
    const formData = new FormData();
    formData.append('category', data.category);
    formData.append('description', data.description);
    formData.append('lat', String(data.lat));
    formData.append('lon', String(data.lon));
    if (data.photoFile) {
      formData.append('photo', data.photoFile);
    }
    const res = await apiFetch('/api/reports/', {
      method: 'POST',
      body: formData
    });
    if (res.report) {
      state.reports.unshift(res.report);
    }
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

  function getAlerts() {
    return state.alerts;
  }

  async function refreshAlerts() {
    const data = await apiFetch('/api/alerts/');
    state.alerts = data.alerts || [];
    return state.alerts;
  }

  async function addAlert(alert) {
    const res = await apiFetch('/api/alerts/', {
      method: 'POST',
      body: alert
    });
    if (res.alert && !state.alerts.some(a => a.id === res.alert.id)) {
      state.alerts.unshift(res.alert);
    }
    return res.alert;
  }

  async function dismissAlert(id) {
    await apiFetch(`/api/alerts/${encodeURIComponent(id)}/dismiss/`, { method: 'POST' });
    state.alerts = state.alerts.filter(a => String(a.id) !== String(id));
  }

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

  async function fetchWeather(lat, lon) {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,precipitation,rain,wind_speed_10m`);
    if (!res.ok) throw new Error('Weather fetch failed');
    return res.json();
  }

  async function fetchEarthquakes(lat, lon, radius = 300) {
    const startTime = new Date(Date.now() - 86400000).toISOString();
    let url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=2.5&limit=10&orderby=time&starttime=${encodeURIComponent(startTime)}`;
    if (lat && lon) url += `&latitude=${lat}&longitude=${lon}&maxradiuskm=${radius}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Seismic fetch failed');
    return res.json();
  }

  async function geocodeAddress(address) {
    const coords = address.split(',').map(Number);
    if (coords.length === 2 && coords.every(n => !isNaN(n)) && coords[0] >= -90 && coords[0] <= 90) {
      return { lat: coords[0], lon: coords[1], displayName: address };
    }
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(address)}`);
    const data = await res.json();
    if (!data[0]) throw new Error('Location not found');
    return { lat: Number(data[0].lat), lon: Number(data[0].lon), displayName: data[0].display_name };
  }

  async function reverseGeocode(lat, lon) {
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}`);
    const data = await res.json();
    return data.display_name || 'Unknown Location';
  }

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
    toastEl.innerHTML = `<div class="d-flex"><div class="toast-body">${escapeHtml(message)}</div><button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>`;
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
    init, login, register, getUser, updateProfile,
    getCoords, saveCoords,
    getReports, refreshReports, createReport, upvoteReport, deleteReport,
    getAlerts, refreshAlerts, addAlert, dismissAlert,
    haversineDistance, calculateRiskScore, escapeHtml,
    fetchWeather, fetchEarthquakes, geocodeAddress, reverseGeocode,
    showToast, setLoading
  };
})();