// Map Initialization
const map = L.map('map').setView([20, 0], 3);
L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
    attribution: '&copy; OSM & CARTO',
    subdomains: 'abcd',
    maxZoom: 19
}).addTo(map);

// --- STATE ---
let waypoints = { origin: null, mid: null, dest: null };
let markers = { origin: null, mid: null, dest: null };
let routeLayer = null;
let currentRouteCoords = null;
let currentBaseTime = 0; // days
let currentBaseFuel = 0; // mt
let currentDistanceNm = 0;
let activeInputContext = 'origin';

// --- VESSEL PARAMETERS ---
const VESSEL_CLASSES = [
    { range: "2,000 - 4,000", cls: "Mini-Bulker", speed: 10.0, cons: 3.5 },
    { range: "4,000 - 6,000", cls: "Mini-Bulker", speed: 10.5, cons: 5.0 },
    { range: "6,000 - 8,000", cls: "Mini-Bulker", speed: 10.5, cons: 7.0 },
    { range: "8,000 - 10,000", cls: "Mini-Bulker", speed: 11.0, cons: 9.0 },
    { range: "10,000 - 12,000", cls: "Handysize", speed: 11.5, cons: 10.5 },
    { range: "12,000 - 14,000", cls: "Handysize", speed: 12.0, cons: 11.5 },
    { range: "14,000 - 16,000", cls: "Handysize", speed: 12.5, cons: 12.5 },
    { range: "16,000 - 18,000", cls: "Handysize", speed: 12.5, cons: 13.5 },
    { range: "18,000 - 20,000", cls: "Handysize", speed: 13.0, cons: 14.5 },
    { range: "20,000 - 22,000", cls: "Handysize", speed: 13.0, cons: 15.5 },
    { range: "22,000 - 24,000", cls: "Handysize", speed: 13.5, cons: 16.75 },
    { range: "24,000 - 26,000", cls: "Handysize", speed: 13.5, cons: 18.25 },
    { range: "26,000 - 28,000", cls: "Handysize", speed: 14.0, cons: 19.5 },
    { range: "28,000 - 30,000", cls: "Handysize", speed: 14.0, cons: 20.5 },
    { range: "30,000 - 32,000", cls: "Handysize", speed: 14.0, cons: 21.5 },
    { range: "32,000 - 34,000", cls: "Handysize", speed: 14.0, cons: 22.5 },
    { range: "34,000 - 36,000", cls: "Handysize", speed: 14.0, cons: 23.5 },
    { range: "36,000 - 38,000", cls: "Handysize", speed: 14.0, cons: 24.5 },
    { range: "38,000 - 40,000", cls: "Handysize", speed: 14.0, cons: 25.5 },
    { range: "40,000 - 42,000", cls: "Supramax", speed: 14.0, cons: 26.5 },
    { range: "42,000 - 44,000", cls: "Supramax", speed: 14.0, cons: 27.5 },
    { range: "44,000 - 46,000", cls: "Supramax", speed: 14.5, cons: 28.5 },
    { range: "46,000 - 48,000", cls: "Supramax", speed: 14.5, cons: 29.5 },
    { range: "48,000 - 50,000", cls: "Supramax", speed: 14.5, cons: 30.5 },
    { range: "50,000 - 52,000", cls: "Supramax", speed: 14.5, cons: 31.5 },
    { range: "52,000 - 54,000", cls: "Supramax", speed: 14.5, cons: 32.5 },
    { range: "54,000 - 56,000", cls: "Supramax", speed: 14.5, cons: 33.5 },
    { range: "56,000 - 58,000", cls: "Supramax", speed: 14.5, cons: 34.5 },
    { range: "58,000 - 60,000", cls: "Supramax", speed: 14.5, cons: 35.5 }
];

let currentVesselIndex = 19; // Default to 40-42k Supramax
const vesselSelect = document.getElementById('vessel-class-select');
const vesselSpeedInput = document.getElementById('vessel-speed-input');
const vesselFuelInput = document.getElementById('vessel-fuel-input');

// Populate select
window.addEventListener('DOMContentLoaded', () => {
    VESSEL_CLASSES.forEach((v, idx) => {
        const opt = document.createElement('option');
        opt.value = idx;
        opt.textContent = `${v.range} DWT (${v.cls})`;
        if (idx === currentVesselIndex) opt.selected = true;
        vesselSelect.appendChild(opt);
    });
    updateVesselDisplay();
});

const updateVesselDisplay = () => {
    const v = VESSEL_CLASSES[currentVesselIndex];
    vesselSpeedInput.value = v.speed.toFixed(1);
    vesselFuelInput.value = v.cons.toFixed(1);
};

// Handle Change
vesselSelect.addEventListener('change', (e) => {
    currentVesselIndex = parseInt(e.target.value);
    updateVesselDisplay();
    recalculateRouteStats();
});

vesselSpeedInput.addEventListener('input', () => {
    recalculateRouteStats();
});

vesselFuelInput.addEventListener('input', () => {
    recalculateRouteStats();
});

const recalculateRouteStats = () => {
    if (currentDistanceNm <= 0) return;

    // Pull from the physical input fields to allow manual overrides
    const speed = parseFloat(vesselSpeedInput.value) || 12.0;
    const cons = parseFloat(vesselFuelInput.value) || 20.0;

    currentBaseTime = currentDistanceNm / (speed * 24);
    currentBaseFuel = currentBaseTime * cons;

    document.getElementById('res-time').textContent = `${Math.floor(currentBaseTime)}d ${Math.round((currentBaseTime % 1) * 24)}h`;
    document.getElementById('res-fuel').textContent = `${currentBaseFuel.toFixed(1)} MT`;

    // Auto-update weather modifiers too if they exist
    if (!weatherPanel.classList.contains('hidden')) {
        const adjPctText = document.getElementById('weather-adj').textContent;
        // Extract percentage from string like "+10% (message)"
        const match = adjPctText.match(/\+(\d+)%/);
        const adjPct = match ? parseFloat(match[1]) : 0;
        const mult = 1 + (adjPct / 100);

        const adjTime = currentBaseTime * mult;
        const adjFuel = currentBaseFuel * mult;

        document.getElementById('weather-time').textContent = `${Math.floor(adjTime)}d ${Math.round((adjTime % 1) * 24)}h`;
        document.getElementById('weather-fuel').textContent = `${adjFuel.toFixed(1)} MT`;
    }
};

// Custom Port State
let isCustomPortMode = false;
let cpTempMarker = null;
let cpSelectedCoords = null;

const coordsEl = {
    origin: document.getElementById('origin-coords'),
    mid: document.getElementById('mid-coords'),
    dest: document.getElementById('dest-coords')
};
const inputs = {
    origin: document.getElementById('search-origin'),
    mid: document.getElementById('search-mid'),
    dest: document.getElementById('search-dest')
};
const resultsBox = {
    origin: document.getElementById('results-origin'),
    mid: document.getElementById('results-mid'),
    dest: document.getElementById('results-dest')
};
const containers = {
    origin: document.getElementById('container-origin'),
    mid: document.getElementById('container-mid'),
    dest: document.getElementById('container-dest')
};
const historyLists = {
    origin: document.getElementById('history-origin'),
    mid: document.getElementById('history-mid'),
    dest: document.getElementById('history-dest')
};

const calcBtn = document.getElementById('calculate-btn');
const clearBtn = document.getElementById('clear-btn');
const weatherBtn = document.getElementById('weather-btn');
const resultsPanel = document.getElementById('results-panel');
const weatherPanel = document.getElementById('weather-panel');
const wrapperPanel = document.getElementById('centered-results-wrapper');

// Custom Icons
const createIcon = (color) => L.divIcon({
    className: 'custom-div-icon',
    html: `<div style="background-color: ${color}; width: 12px; height: 12px; border-radius: 50%; border: 2px solid white; box-shadow: 0 0 5px rgba(0,0,0,0.5);"></div>`,
    iconSize: [16, 16], iconAnchor: [8, 8]
});
const icons = {
    origin: createIcon('#4ade80'),
    mid: createIcon('#facc15'),
    dest: createIcon('#f87171')
};

const formatCoord = (lat, lng) => `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lng).toFixed(4)}° ${lng >= 0 ? 'E' : 'W'}`;

// --- HISTORY STATE ---
const loadHistory = (type) => JSON.parse(localStorage.getItem(`history_${type}`)) || [];
const saveHistory = (type, item) => {
    let history = loadHistory(type);
    history = history.filter(h => h.name !== item.name); // remove duplicates
    history.unshift(item);
    if (history.length > 10) history.pop();
    localStorage.setItem(`history_${type}`, JSON.stringify(history));
};

const renderHistory = (wpType, searchType) => {
    const history = loadHistory(searchType);
    historyLists[wpType].innerHTML = '';
    history.forEach(item => {
        const span = document.createElement('span');
        span.className = 'history-item';
        span.textContent = item.name;
        span.onclick = () => {
            setWaypoint(wpType, item.lat, item.lng, item.name);
            saveHistory(searchType, item); // move to top
        };
        historyLists[wpType].appendChild(span);
    });
};

const getSearchType = (wpType) => document.querySelector(`input[name="type-${wpType}"]:checked`).value;

const setWaypoint = (type, lat, lng, title) => {
    waypoints[type] = [lat, lng];
    if (markers[type]) map.removeLayer(markers[type]);

    let markerText = title ? title : "Map Point";
    markers[type] = L.marker([lat, lng], { icon: icons[type] }).bindTooltip(markerText).addTo(map);
    inputs[type].value = markerText;
    coordsEl[type].textContent = formatCoord(lat, lng);

    calcBtn.disabled = !(waypoints.origin && waypoints.dest);
    resultsBox[type].classList.add('hidden');
    weatherBtn.classList.add('hidden');
    weatherPanel.classList.add('hidden');

    // Hide search panel and switch to Map radio locally if clicked on map
    if (title === "Map Point") {
        document.querySelector(`input[name="type-${type}"][value="map"]`).checked = true;
        containers[type].classList.add('hidden');
    }
};

// Map Click Logic
map.on('click', (e) => {
    const { lat, lng } = e.latlng;

    // Custom Port Mode override
    if (isCustomPortMode) {
        cpSelectedCoords = [lat, lng];
        if (cpTempMarker) map.removeLayer(cpTempMarker);
        cpTempMarker = L.marker([lat, lng], { icon: createIcon('#3b82f6') }).addTo(map);
        document.getElementById('cp-coords-display').textContent = formatCoord(lat, lng);
        checkCpForm();
        return;
    }

    // Persistent Midpoint logic
    const midRadio = document.querySelector(`input[name="type-mid"]:checked`);
    const isMidMapLocked = activeInputContext === 'mid' && midRadio && midRadio.value === 'map';

    if (isMidMapLocked) {
        setWaypoint('mid', lat, lng, "Map Point");
        return;
    }

    // Default sequential map click logic
    if (activeInputContext === 'mid' || (!waypoints.origin && !waypoints.dest && !waypoints.mid)) {
        if (activeInputContext === 'mid') setWaypoint('mid', lat, lng, "Map Point");
        else setWaypoint('origin', lat, lng, "Map Point");
    } else if (!waypoints.origin) {
        setWaypoint('origin', lat, lng, "Map Point");
    } else if (!waypoints.dest) {
        setWaypoint('dest', lat, lng, "Map Point");
    } else {
        setWaypoint(activeInputContext, lat, lng, "Map Point");
    }
});

// Setup Radio Buttons
['origin', 'mid', 'dest'].forEach(wpType => {
    const radios = document.querySelectorAll(`input[name="type-${wpType}"]`);
    radios.forEach(radio => {
        radio.addEventListener('change', (e) => {
            activeInputContext = wpType;
            const sType = e.target.value;
            if (sType === 'map') {
                containers[wpType].classList.add('hidden');
            } else {
                containers[wpType].classList.remove('hidden');
                renderHistory(wpType, sType);
                inputs[wpType].focus();
            }
        });
    });
});

// Input focus tracking
inputs.origin.addEventListener('focus', () => activeInputContext = 'origin');
inputs.mid.addEventListener('focus', () => activeInputContext = 'mid');
inputs.dest.addEventListener('focus', () => activeInputContext = 'dest');

// Search autocomplete logic
const setupSearch = (wpType) => {
    let timeout = null;
    inputs[wpType].addEventListener('input', (e) => {
        const q = e.target.value;
        if (q.length < 2) {
            resultsBox[wpType].classList.add('hidden');
            return;
        }
        const sType = getSearchType(wpType);

        clearTimeout(timeout);
        timeout = setTimeout(async () => {
            const res = await fetch(`/api/search?q=${q}&filter_type=${sType}`);
            const data = await res.json();
            resultsBox[wpType].innerHTML = '';
            if (data.length > 0) {
                data.forEach(item => {
                    const div = document.createElement('div');
                    div.className = 'search-result-item';
                    div.innerHTML = `<strong>${item.name}</strong> <span>${item.type === 'vessel' ? 'IMO: ' + item.imo : item.country || 'Port'}</span>`;
                    div.onclick = () => {
                        setWaypoint(wpType, item.lat, item.lng, item.name);
                        saveHistory(sType, item);
                        renderHistory(wpType, sType);
                    };
                    resultsBox[wpType].appendChild(div);
                });
                resultsBox[wpType].classList.remove('hidden');
            } else {
                resultsBox[wpType].classList.add('hidden');
            }
        }, 300);
    });
};
setupSearch('origin'); setupSearch('mid'); setupSearch('dest');

// Clear
clearBtn.addEventListener('click', () => {
    ['origin', 'mid', 'dest'].forEach(k => {
        if (markers[k]) map.removeLayer(markers[k]);
        waypoints[k] = null;
        markers[k] = null;
        inputs[k].value = '';
        coordsEl[k].textContent = 'Not set (Click Map)';
        resultsBox[k].classList.add('hidden');
        document.querySelector(`input[name="type-${k}"][value="map"]`).checked = true;
        containers[k].classList.add('hidden');
    });
    if (routeLayer) map.removeLayer(routeLayer);
    routeLayer = null;
    calcBtn.disabled = true;
    wrapperPanel.classList.add('hidden');
    weatherPanel.classList.add('hidden');
    weatherBtn.classList.add('hidden');
    activeInputContext = 'origin';
    currentDistanceNm = 0; // Reset distance
});

// Calculate Route
calcBtn.addEventListener('click', async () => {
    if (!waypoints.origin || !waypoints.dest) return;
    calcBtn.textContent = 'Calculating...'; calcBtn.disabled = true;
    if (routeLayer) map.removeLayer(routeLayer);

    try {
        const reqBody = {
            origin: [waypoints.origin[1], waypoints.origin[0]],
            destination: [waypoints.dest[1], waypoints.dest[0]],
            midpoint: waypoints.mid ? [waypoints.mid[1], waypoints.mid[0]] : null
        };
        const response = await fetch('/api/route', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        if (!response.ok) throw new Error('API Error');

        const geojson = await response.json();
        currentRouteCoords = geojson.geometry.coordinates; // save for weather

        routeLayer = L.geoJSON(geojson, { style: { color: '#60a5fa', weight: 3, dashArray: '5, 10' } }).addTo(map);
        map.fitBounds(routeLayer.getBounds(), { padding: [50, 50] });

        currentDistanceNm = geojson.properties.length;

        document.getElementById('res-distance').textContent = `${currentDistanceNm.toFixed(0)} NM`;
        recalculateRouteStats(); // Calculate and display time/fuel based on selected vessel

        wrapperPanel.classList.remove('hidden');
        weatherPanel.classList.add('hidden');
        weatherBtn.classList.remove('hidden'); // allow weather checking

        // Auto-close sidebar on mobile after calculation
        if (window.innerWidth <= 768) {
            document.querySelector('.sidebar').classList.remove('mobile-open');
        }

    } catch (e) {
        alert("Routing failed: " + e.message);
    } finally {
        calcBtn.textContent = 'Calculate Route'; calcBtn.disabled = false;
    }
});

// Get Weather Impact
weatherBtn.addEventListener('click', async () => {
    if (!currentRouteCoords) return;
    weatherBtn.textContent = 'Checking...'; weatherBtn.disabled = true;

    try {
        const speedKts = parseFloat(vesselSpeedInput.value) || 12.0;

        const reqBody = {
            route_coords: currentRouteCoords,
            speed: speedKts
        };
        const response = await fetch('/api/weather', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody)
        });
        if (!response.ok) throw new Error('API Error');

        const data = await response.json();

        document.getElementById('weather-status').innerHTML = data.weather_html;
        document.getElementById('weather-wave').textContent = `${data.avg_wave_meters} m`;

        let pct = 0;
        if (data.impact_level === 3) pct = 15;
        if (data.impact_level === 2) pct = 5;

        document.getElementById('weather-adj').textContent = `+${pct}% (Estimated Delay)`;
        if (pct === 0) {
            document.getElementById('weather-adj').textContent = "No significant delay expected";
        }

        weatherPanel.classList.remove('hidden');
        recalculateRouteStats(); // Re-trigger UI update now that weather panel is visible

    } catch (e) {
        alert("Failed to fetch weather: " + e.message);
    } finally {
        weatherBtn.textContent = 'Check Weather'; weatherBtn.disabled = false;
    }
});

// --- CUSTOM PORT ADDITION LOGIC ---
const cpNameInput = document.getElementById('cp-name');
const cpCountryInput = document.getElementById('cp-country');
const cpSelectBtn = document.getElementById('cp-select-map-btn');
const cpAddBtn = document.getElementById('cp-add-btn');
const cpMsg = document.getElementById('cp-message');
const cpToggleBtn = document.getElementById('cp-toggle-panel-btn');
const cpPanel = document.getElementById('custom-port-panel');

cpToggleBtn.addEventListener('click', () => {
    cpPanel.classList.toggle('hidden');
});

const checkCpForm = () => {
    cpAddBtn.disabled = !(cpNameInput.value.trim() && cpCountryInput.value.trim() && cpSelectedCoords);
};

cpNameInput.addEventListener('input', checkCpForm);
cpCountryInput.addEventListener('input', checkCpForm);

cpSelectBtn.addEventListener('click', () => {
    isCustomPortMode = !isCustomPortMode;
    if (isCustomPortMode) {
        cpSelectBtn.classList.add('active');
        cpSelectBtn.textContent = 'Cancel Selection';
    } else {
        cpSelectBtn.classList.remove('active');
        cpSelectBtn.textContent = 'Select on Map';
        if (cpTempMarker) {
            map.removeLayer(cpTempMarker);
            cpTempMarker = null;
        }
        cpSelectedCoords = null;
        document.getElementById('cp-coords-display').textContent = 'None';
        checkCpForm();
    }
});

cpAddBtn.addEventListener('click', async () => {
    if (!cpSelectedCoords) return;

    cpAddBtn.disabled = true;
    cpAddBtn.textContent = 'Adding...';

    const newPort = {
        name: cpNameInput.value.trim(),
        country: cpCountryInput.value.trim(),
        lat: cpSelectedCoords[0],
        lng: cpSelectedCoords[1]
    };

    try {
        const response = await fetch('/api/add_port', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(newPort)
        });

        if (!response.ok) throw new Error('Failed to add port');

        cpMsg.textContent = 'Port added successfully!';
        cpMsg.classList.remove('hidden');

        // Reset form
        cpNameInput.value = '';
        cpCountryInput.value = '';
        cpSelectBtn.click(); // Cancels selection mode and clears marker

        setTimeout(() => {
            cpMsg.classList.add('hidden');
        }, 3000);

    } catch (e) {
        alert("Error adding port: " + e.message);
    } finally {
        cpAddBtn.disabled = false;
        cpAddBtn.textContent = 'Confirm Add';
    }
});

// --- MAP LAYERS LOGIC ---
const layerPortsBtn = document.getElementById('layer-ports-btn');
const layerVesselsBtn = document.getElementById('layer-vessels-btn');

let portsLayerGroup = L.layerGroup();
let vesselsLayerGroup = L.layerGroup();

layerPortsBtn.addEventListener('change', async (e) => {
    if (e.target.checked) {
        try {
            const res = await fetch('/api/all_ports');
            const data = await res.json();
            portsLayerGroup.clearLayers();
            data.forEach(p => {
                L.circleMarker([p.lat, p.lng], {
                    radius: 4, fillColor: '#3b82f6', color: '#1e3a8a', weight: 1, opacity: 1, fillOpacity: 0.8
                }).bindTooltip(`${p.name} (${p.country})`).addTo(portsLayerGroup);
            });
            portsLayerGroup.addTo(map);
        } catch (err) {
            console.error(err);
            layerPortsBtn.checked = false;
        }
    } else {
        map.removeLayer(portsLayerGroup);
    }
});

layerVesselsBtn.addEventListener('change', async (e) => {
    if (e.target.checked) {
        try {
            const res = await fetch('/api/all_vessels');
            const data = await res.json();
            vesselsLayerGroup.clearLayers();
            data.forEach(v => {
                L.circleMarker([v.lat, v.lng], {
                    radius: 5, fillColor: '#facc15', color: '#b45309', weight: 1, opacity: 1, fillOpacity: 0.9
                }).bindTooltip(`M/V ${v.name}<br>IMO: ${v.imo || 'N/A'}`).addTo(vesselsLayerGroup);
            });
            vesselsLayerGroup.addTo(map);
        } catch (err) {
            console.error(err);
            layerVesselsBtn.checked = false;
        }
    } else {
        map.removeLayer(vesselsLayerGroup);
    }
});

// --- MOBILE RESPONSIVENESS LOGIC ---
const mobileMenuBtn = document.getElementById('mobile-menu-btn');
const mobileCloseBtn = document.getElementById('mobile-close-btn');
const sidebarContent = document.querySelector('.sidebar');

if (mobileMenuBtn && mobileCloseBtn && sidebarContent) {
    mobileMenuBtn.addEventListener('click', () => {
        sidebarContent.classList.add('mobile-open');
    });

    mobileCloseBtn.addEventListener('click', () => {
        sidebarContent.classList.remove('mobile-open');
    });
}
