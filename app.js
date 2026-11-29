/**
 * FitRadar Map
 * Multi-Platform Gym & Fitness Pass Explorer across India (FitPass, FitSquare, and more)
 */

(function () {
  'use strict';

  // Global State
  let allStudios = [];
  let filteredStudios = [];
  let map = null;
  let markerCluster = null;
  let studioMarkersMap = new Map();
  let userMarker = null;
  let currentTileIndex = 0;
  let tileLayers = [];
  let activeStudio = null;
  let isManualPinMode = false;
  let currentMobileView = 'map'; // 'map' or 'list'

  // Filter States
  const filterState = {
    search: '',
    maxDistance: 5,
    rating4Plus: false,
    verifiedOnly: false,
    openNowOnly: false,
    selectedWorkouts: new Set(),
    selectedAmenities: new Set(),
    selectedPlatforms: new Set(['fitpass', 'fitsquare', 'cultfit']),
    selectedTiers: new Set(),
    sortBy: 'distance_asc'
  };

  // User Location State (Default Oberoi Mall, Goregaon East)
  let userCoords = [19.1742, 72.86041];
  let userLocationName = 'Goregaon East, Mumbai';
  let isLocationSet = false;

  // Storage Keys
  const STORAGE_KEY_LOCATION = 'fitpass_user_location';
  const STORAGE_KEY_RECENTS = 'fitradar_recent_searches';
  const STORAGE_KEY_THEME = 'fitradar_theme';
  const STORAGE_KEY_LAYER = 'fitradar_tile_layer';

  // Tile Providers (100% Free, Reliable, No API Key Required)
  const TILE_STYLES = [
    {
      id: 'osm',
      name: 'OpenStreetMap',
      subtitle: 'Standard Map',
      icon: 'fa-regular fa-map',
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19
    },
    {
      id: 'voyager',
      name: 'Carto Voyager',
      subtitle: 'Clean & Colorful',
      icon: 'fa-solid fa-compass',
      url: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
      attribution: '&copy; CARTO &copy; OpenStreetMap',
      maxZoom: 19
    },
    {
      id: 'dark',
      name: 'Carto Dark',
      subtitle: 'Night Mode',
      icon: 'fa-solid fa-moon',
      url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
      attribution: '&copy; CARTO &copy; OpenStreetMap',
      maxZoom: 19
    },
    {
      id: 'esri-streets',
      name: 'Esri World Street',
      subtitle: 'Detailed Streets',
      icon: 'fa-solid fa-road',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19
    },
    {
      id: 'esri-satellite',
      name: 'Esri Satellite',
      subtitle: 'Aerial Imagery',
      icon: 'fa-solid fa-earth-americas',
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attribution: 'Tiles &copy; Esri, Earthstar Geographics',
      maxZoom: 19
    }
  ];

  // Canonical Amenity Dictionary with FontAwesome 6 classes
  const AMENITY_ICONS = {
    'Air Conditioning': 'fa-solid fa-snowflake',
    'Free Wi-Fi': 'fa-solid fa-wifi',
    'Parking': 'fa-solid fa-square-parking',
    'Car Parking': 'fa-solid fa-car',
    'Bike Parking': 'fa-solid fa-motorcycle',
    'Lockers': 'fa-solid fa-lock',
    'Showers': 'fa-solid fa-shower',
    'Changing Room': 'fa-solid fa-person-booth',
    'Drinking Water': 'fa-solid fa-glass-water',
    'CCTV Surveillance': 'fa-solid fa-video',
    'Sauna': 'fa-solid fa-hot-tub-person',
    'Steam Bath': 'fa-solid fa-bath',
    'Cafe / Juice Bar': 'fa-solid fa-mug-hot',
    'Certified Trainers': 'fa-solid fa-user-tie',
    'Wheelchair Accessible': 'fa-solid fa-wheelchair',
    'First Aid': 'fa-solid fa-kit-medical',
    'Restrooms': 'fa-solid fa-restroom',
    'Restrooms (Men)': 'fa-solid fa-person',
    'Restrooms (Women)': 'fa-solid fa-person-dress',
    'Hand Sanitizers': 'fa-solid fa-pump-medical',
    'Shoe Rack': 'fa-solid fa-shoe-prints',
    'Ice Bath': 'fa-solid fa-icicles',
    'Lounge Area': 'fa-solid fa-couch',
    'Rental Equipments': 'fa-solid fa-dumbbell',
    'Contactless Attendance': 'fa-solid fa-qrcode',
    'TV': 'fa-solid fa-tv',
    'Security': 'fa-solid fa-shield-halved'
  };

  const POPULAR_WORKOUTS = [
    'Gym Workout', 'Group Classes', 'Yoga', 'Zumba', 'HIIT', 'CrossFit', 'Swimming',
    'Pilates', 'Strength Training', 'Core Workout', 'Cardio', 'Abs Workout',
    'Functional Training', 'Boxing', 'Kickboxing', 'Badminton', 'MMA', 'Dance',
    'Aerobics', 'Spinning', 'Power Yoga',
    'Gym Workout (Women Only)', 'Zumba (Women Only)', 'Yoga (Women Only)'
  ];

  // DOM Elements Cache
  const el = {};

  function queryElements() {
    el.mainLayout = document.getElementById('mainLayout');
    el.map = document.getElementById('map');
    el.changeLocationBtn = document.getElementById('changeLocationBtn');
    el.refLocationLabel = document.getElementById('refLocationLabel');
    el.headerGymCountText = document.getElementById('headerGymCountText');
    el.searchInput = document.getElementById('searchInput');
    el.clearSearchBtn = document.getElementById('clearSearchBtn');
    el.toggleMobileSearchBtn = document.getElementById('toggleMobileSearchBtn');
    el.mobileSearchDrawer = document.getElementById('mobileSearchDrawer');
    el.mobileSearchInput = document.getElementById('mobileSearchInput');
    el.clearMobileSearchBtn = document.getElementById('clearMobileSearchBtn');
    el.recenterBtn = document.getElementById('mapCenterMeBtn');
    el.toggleTileLayerBtn = document.getElementById('toggleTileLayerBtn');
    el.mapLayersMenu = document.getElementById('mapLayersMenu');
    el.layersOptionsList = document.getElementById('layersOptionsList');
    el.themeToggleBtn = document.getElementById('themeToggleBtn');
    el.themeToggleIcon = document.getElementById('themeToggleIcon');
    el.openMobileFiltersBtn = document.getElementById('openMobileFiltersBtn');
    el.mobileFilterBadge = document.getElementById('mobileFilterBadge');

    // Filter strip elements
    el.togglePlatformFitpass = document.getElementById('togglePlatformFitpass');
    el.togglePlatformFitsquare = document.getElementById('togglePlatformFitsquare');
    el.togglePlatformCultfit = document.getElementById('togglePlatformCultfit');
    el.countBadgeFitpass = document.getElementById('countBadgeFitpass');
    el.countBadgeFitsquare = document.getElementById('countBadgeFitsquare');
    el.countBadgeCultfit = document.getElementById('countBadgeCultfit');

    el.distancePillBtn = document.getElementById('distancePillBtn');
    el.distancePillLabel = document.getElementById('distancePillLabel');
    el.distanceDropdownWrapper = document.getElementById('distanceDropdownWrapper');
    el.distanceMenu = document.getElementById('distanceMenu');
    el.distanceRangeSlider = document.getElementById('distanceRangeSlider');
    el.sliderValLabel = document.getElementById('sliderValLabel');

    el.ratingFilterBtn = document.getElementById('ratingFilterBtn');
    el.openNowFilterBtn = document.getElementById('openNowFilterBtn');
    el.verifiedFilterBtn = document.getElementById('verifiedFilterBtn');
    el.resetFiltersBtn = document.getElementById('resetFiltersBtn');

    el.tierPillBtn = document.getElementById('tierPillBtn');
    el.tierPillLabel = document.getElementById('tierPillLabel');
    el.tierDropdownWrapper = document.getElementById('tierDropdownWrapper');
    el.tierChipsContainer = document.getElementById('tierChipsContainer');

    el.workoutPillBtn = document.getElementById('workoutPillBtn');
    el.workoutPillLabel = document.getElementById('workoutPillLabel');
    el.workoutDropdownWrapper = document.getElementById('workoutDropdownWrapper');
    el.workoutChipsContainer = document.getElementById('workoutChipsContainer');

    el.amenityPillBtn = document.getElementById('amenityPillBtn');
    el.amenityPillLabel = document.getElementById('amenityPillLabel');
    el.amenityDropdownWrapper = document.getElementById('amenityDropdownWrapper');
    el.amenityChipsContainer = document.getElementById('amenityChipsContainer');

    // Sidebar & Map
    el.studiosSidebar = document.getElementById('studiosSidebar');
    el.studiosList = document.getElementById('studiosList');
    el.resultsCountLabel = document.getElementById('resultsCountLabel');
    el.resultsSubtitle = document.getElementById('resultsSubtitle');
    el.sortSelect = document.getElementById('sortSelect');
    el.mapPinBanner = document.getElementById('mapPinBanner');
    el.cancelPinModeBtn = document.getElementById('cancelPinModeBtn');
    el.mapFitBoundsBtn = document.getElementById('mapFitBoundsBtn');
    el.mapCenterMeBtn = document.getElementById('mapCenterMeBtn');
    el.legendUserLabel = document.getElementById('legendUserLabel');

    // Mobile Switcher Pill
    el.mobileFloatingPill = document.getElementById('mobileFloatingPill');
    el.mobileViewToggleBtn = document.getElementById('mobileViewToggleBtn');
    el.viewToggleIcon = document.getElementById('viewToggleIcon');
    el.viewToggleLabel = document.getElementById('viewToggleLabel');
    el.mobileCountBadge = document.getElementById('mobileCountBadge');

    // Mobile Preview Card
    el.mobilePreviewCard = document.getElementById('mobilePreviewCard');
    el.closePreviewCardBtn = document.getElementById('closePreviewCardBtn');
    el.previewCardContent = document.getElementById('previewCardContent');

    // Studio Detail Modal
    el.studioModalBackdrop = document.getElementById('studioModalBackdrop');
    el.modalCloseBtn = document.getElementById('modalCloseBtn');
    el.modalBannerImg = document.getElementById('modalBannerImg');
    el.modalLogoImg = document.getElementById('modalLogoImg');
    el.modalStudioName = document.getElementById('modalStudioName');
    el.modalStudioAddress = document.getElementById('modalStudioAddress');
    el.modalAddressText = document.getElementById('modalAddressText');
    el.copyAddressBtn = document.getElementById('copyAddressBtn');
    el.modalBadgesRow = document.getElementById('modalBadgesRow');
    el.modalPlatformCardsGrid = document.getElementById('modalPlatformCardsGrid');
    el.modalAmenitiesSection = document.getElementById('modalAmenitiesSection');
    el.modalAmenitiesGrid = document.getElementById('modalAmenitiesGrid');
    el.modalWorkoutsSection = document.getElementById('modalWorkoutsSection');
    el.modalWorkoutsList = document.getElementById('modalWorkoutsList');
    el.modalAboutSection = document.getElementById('modalAboutSection');
    el.modalAboutText = document.getElementById('modalAboutText');
    el.modalGallerySection = document.getElementById('modalGallerySection');
    el.modalGalleryGrid = document.getElementById('modalGalleryGrid');
    el.modalReviewsSection = document.getElementById('modalReviewsSection');
    el.modalReviewsList = document.getElementById('modalReviewsList');
    el.modalPlatformButtonsContainer = document.getElementById('modalPlatformButtonsContainer');
    el.modalGoogleMapsLink = document.getElementById('modalGoogleMapsLink');

    // Location Selector Modal
    el.locationModalBackdrop = document.getElementById('locationModalBackdrop');
    el.locationModalCloseBtn = document.getElementById('locationModalCloseBtn');
    el.useGpsBtn = document.getElementById('useGpsBtn');
    el.dropPinManualBtn = document.getElementById('dropPinManualBtn');
    el.locationNotice = document.getElementById('locationNotice');
    el.locationNoticeText = document.getElementById('locationNoticeText');
    el.locationSearchInput = document.getElementById('locationSearchInput');
    el.clearLocationSearchBtn = document.getElementById('clearLocationSearchBtn');
    el.submitLocationSearchBtn = document.getElementById('submitLocationSearchBtn');
    el.locationResultsList = document.getElementById('locationResultsList');
    el.recentLocationsSection = document.getElementById('recentLocationsSection');
    el.recentLocationsGrid = document.getElementById('recentLocationsGrid');
    el.clearRecentBtn = document.getElementById('clearRecentBtn');
    el.popularLocationsGrid = document.getElementById('popularLocationsGrid');

    // Mobile Filters Modal
    el.mobileFilterModalBackdrop = document.getElementById('mobileFilterModalBackdrop');
    el.closeMobileFilterModalBtn = document.getElementById('closeMobileFilterModalBtn');
    el.mobileSliderDistanceVal = document.getElementById('mobileSliderDistanceVal');
    el.mobileDistancePresets = document.getElementById('mobileDistancePresets');
    el.mobileTierChipsContainer = document.getElementById('mobileTierChipsContainer');
    el.mobileWorkoutChipsContainer = document.getElementById('mobileWorkoutChipsContainer');
    el.mobileAmenityChipsContainer = document.getElementById('mobileAmenityChipsContainer');
    el.mobileResetAllFiltersBtn = document.getElementById('mobileResetAllFiltersBtn');
    el.mobileApplyFiltersBtn = document.getElementById('mobileApplyFiltersBtn');
  }

  /**
   * Main App Initialization
   */
  async function init() {
    queryElements();
    initTheme();
    loadDataset();
    initLeafletMap();
    initFiltersData();
    initLocationModalHandlers();
    bindUserEvents();
    initUserLocation();
    setMobileView('map');
  }

  /**
   * Theme Management (Light / Dark)
   */
  function initTheme() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_THEME);
      if (saved === 'dark') {
        document.body.classList.add('dark-theme');
        document.body.classList.remove('light-theme');
        if (el.themeToggleIcon) el.themeToggleIcon.className = 'fa-solid fa-sun';
      } else if (saved === 'light') {
        document.body.classList.add('light-theme');
        document.body.classList.remove('dark-theme');
        if (el.themeToggleIcon) el.themeToggleIcon.className = 'fa-solid fa-moon';
      } else {
        const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
        if (el.themeToggleIcon) el.themeToggleIcon.className = prefersDark ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      }
    } catch (e) {}
  }

  function toggleTheme() {
    const isDark = document.body.classList.contains('dark-theme') ||
      (!document.body.classList.contains('light-theme') && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);

    if (isDark) {
      document.body.classList.remove('dark-theme');
      document.body.classList.add('light-theme');
      try { localStorage.setItem(STORAGE_KEY_THEME, 'light'); } catch (e) {}
      if (el.themeToggleIcon) el.themeToggleIcon.className = 'fa-solid fa-moon';
    } else {
      document.body.classList.remove('light-theme');
      document.body.classList.add('dark-theme');
      try { localStorage.setItem(STORAGE_KEY_THEME, 'dark'); } catch (e) {}
      if (el.themeToggleIcon) el.themeToggleIcon.className = 'fa-solid fa-sun';
    }
  }

  /**
   * Load Data from window.STUDIOS_DATA or fetch fallback
   */
  function updatePlatformCountBadges(metadata) {
    const counts = metadata && metadata.platformCounts;
    if (!counts) return;
    if (el.countBadgeFitpass) el.countBadgeFitpass.textContent = (counts.fitpass || 0).toLocaleString();
    if (el.countBadgeFitsquare) el.countBadgeFitsquare.textContent = (counts.fitsquare || 0).toLocaleString();
    if (el.countBadgeCultfit) el.countBadgeCultfit.textContent = (counts.cultfit || 0).toLocaleString();
  }

  function loadDataset() {
    const raw = window.STUDIOS_DATA || window.FITPASS_DATA;
    if (raw && raw.studios) {
      allStudios = raw.studios;
      console.log(`Loaded ${allStudios.length} gyms from dataset`);
      updatePlatformCountBadges(raw.metadata);
    } else {
      console.warn("STUDIOS_DATA not found synchronously. Trying fetch fallback...");
      fetch('studios_data.json')
        .then(res => res.json())
        .then(data => {
          allStudios = data.studios || [];
          updatePlatformCountBadges(data.metadata);
          initFiltersData();
          applyFilters();
        })
        .catch(err => {
          console.error("Failed to load studios dataset:", err);
          showDataLoadError();
        });
    }
  }

  function showDataLoadError() {
    const html = `
      <div class="empty-state">
        <div class="empty-state-icon"><i class="fa-solid fa-triangle-exclamation"></i></div>
        <h3>Failed to Load Gyms</h3>
        <p>Could not load the gym directory data. Please check your network connection and reload.</p>
      </div>
    `;
    if (el.studiosList) el.studiosList.innerHTML = html;
  }

  /**
   * Initialize Leaflet Map
   */
  function initLeafletMap() {
    map = L.map('map', {
      center: userCoords,
      zoom: 13,
      zoomControl: true,
      maxZoom: 19,
      minZoom: 4
    });

    // Check saved tile layer style
    let initialIndex = 0;
    try {
      const savedLayerId = localStorage.getItem(STORAGE_KEY_LAYER);
      const matchIdx = TILE_STYLES.findIndex(s => s.id === savedLayerId);
      if (matchIdx >= 0) initialIndex = matchIdx;
    } catch (e) {}
    currentTileIndex = initialIndex;

    TILE_STYLES.forEach((style, index) => {
      const layer = L.tileLayer(style.url, {
        attribution: style.attribution,
        maxZoom: style.maxZoom || 19,
        subdomains: style.subdomains || 'abc'
      });
      tileLayers.push(layer);
      if (index === currentTileIndex) layer.addTo(map);
    });

    renderMapLayersMenu();

    // User Beacon Marker
    updateUserMarkerPopup();

    // MarkerCluster Group
    markerCluster = L.markerClusterGroup({
      chunkedLoading: true,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      zoomToBoundsOnClick: true,
      maxClusterRadius: 40
    });

    map.addLayer(markerCluster);

    // Map Click Handler: Dismiss mobile preview & dropdowns
    map.on('click', () => {
      if (el.mobilePreviewCard) el.mobilePreviewCard.style.display = 'none';
      closeAllDropdowns(null);
      if (el.mapLayersMenu) el.mapLayersMenu.style.display = 'none';
    });

    const refreshMapSize = () => {
      if (map) map.invalidateSize();
    };
    setTimeout(refreshMapSize, 150);
    setTimeout(refreshMapSize, 500);
    window.addEventListener('resize', refreshMapSize);
  }

  /**
   * Render Map Layers Popover Menu & Style Switcher
   */
  function renderMapLayersMenu() {
    if (!el.layersOptionsList) return;
    el.layersOptionsList.innerHTML = TILE_STYLES.map((style, idx) => {
      const isAct = idx === currentTileIndex;
      return `
        <button type="button" class="layer-option-btn ${isAct ? 'active' : ''}" data-layer-idx="${idx}">
          <div class="layer-left">
            <i class="${style.icon}"></i>
            <div>
              <div>${escapeHtml(style.name)}</div>
              <div style="font-size: 10px; opacity: 0.7;">${escapeHtml(style.subtitle || '')}</div>
            </div>
          </div>
          <i class="fa-solid fa-check layer-check"></i>
        </button>
      `;
    }).join('');

    el.layersOptionsList.querySelectorAll('.layer-option-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const idx = parseInt(btn.dataset.layerIdx, 10);
        selectTileLayer(idx);
      });
    });
  }

  function selectTileLayer(idx) {
    if (!map || !tileLayers.length || idx < 0 || idx >= tileLayers.length) return;
    map.removeLayer(tileLayers[currentTileIndex]);
    currentTileIndex = idx;
    map.addLayer(tileLayers[currentTileIndex]);
    const style = TILE_STYLES[currentTileIndex];
    try {
      localStorage.setItem(STORAGE_KEY_LAYER, style.id);
    } catch (e) {}
    renderMapLayersMenu();
    if (el.mapLayersMenu) el.mapLayersMenu.style.display = 'none';
  }

  /**
   * Update or create the User Beacon Marker & Popup Content
   */
  function updateUserMarkerPopup() {
    if (!map || !userCoords) return;
    if (!userMarker) {
      const userIcon = L.divIcon({
        className: 'user-marker-icon',
        html: '<div class="user-beacon"></div>',
        iconSize: [22, 22],
        iconAnchor: [11, 11]
      });
      userMarker = L.marker(userCoords, { icon: userIcon, zIndexOffset: 2000 }).addTo(map);
    } else {
      userMarker.setLatLng(userCoords);
    }

    const radiusText = filterState.maxDistance >= 99999 ? 'All India' : `< ${filterState.maxDistance} km`;
    const popupHtml = `
      <div class="user-loc-popup">
        <div class="user-loc-badge"><i class="fa-solid fa-location-crosshairs"></i> Your Location</div>
        <div class="user-loc-name">${escapeHtml(userLocationName)}</div>
        <div class="user-loc-sub">Search radius: ${radiusText}</div>
        <button class="user-loc-btn" onclick="window.openLocationSelector()">
          <i class="fa-solid fa-pen-to-square"></i> Change Location
        </button>
      </div>
    `;
    userMarker.bindPopup(popupHtml, { offset: [0, -8] });
  }

  /**
   * Fit map viewport to coverage radius (e.g. 5km)
   */
  function fitMapToRadius(radiusKm = filterState.maxDistance, animated = true) {
    if (!map || !userCoords) return;
    const r = (radiusKm >= 99999) ? 25 : Math.min(Math.max(radiusKm, 1), 50);
    // 1 deg latitude is approx 110.574 km
    const latDelta = (r * 1.08) / 110.574;
    // 1 deg longitude at user latitude
    const rad = userCoords[0] * Math.PI / 180;
    const cosLat = Math.max(0.1, Math.cos(rad));
    const lngDelta = (r * 1.08) / (111.320 * cosLat);

    const bounds = L.latLngBounds(
      [userCoords[0] - latDelta, userCoords[1] - lngDelta],
      [userCoords[0] + latDelta, userCoords[1] + lngDelta]
    );

    map.fitBounds(bounds, {
      padding: [16, 16],
      maxZoom: 15,
      animate: animated
    });
  }

  /**
   * Haversine Great-Circle Distance (Kilometers)
   */
  function calcDistanceKm(lat1, lon1, lat2, lon2) {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return 9999;
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
  }

  function recalculateAllDistances() {
    if (!userCoords) return;
    const [uLat, uLng] = userCoords;
    allStudios.forEach(s => {
      s.distance = calcDistanceKm(uLat, uLng, s.lat, s.lng);
    });
  }

  /**
   * Update active user origin location
   */
  function setUserLocation(lat, lng, name, saveToStorage = true) {
    userCoords = [lat, lng];
    userLocationName = name;
    isLocationSet = true;

    if (saveToStorage) {
      try {
        localStorage.setItem(STORAGE_KEY_LOCATION, JSON.stringify({ lat, lng, name }));
      } catch (e) {}
      addRecentSearch(name, lat, lng);
    }

    if (el.refLocationLabel) {
      el.refLocationLabel.textContent = name;
      el.refLocationLabel.title = `Active search location: ${name} (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    }
    if (el.legendUserLabel) {
      el.legendUserLabel.textContent = `You (${name.split(',')[0]})`;
    }

    recalculateAllDistances();

    if (map) {
      updateUserMarkerPopup();
      fitMapToRadius(filterState.maxDistance, true);
    }

    applyFilters();
  }

  /**
   * Reverse Geocoding via Nominatim
   */
  async function reverseGeocodeCoords(lat, lng) {
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1`;
      const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
      if (!res.ok) return;
      const data = await res.json();
      const addr = data.address || {};
      const locality = addr.suburb || addr.neighbourhood || addr.residential || addr.city_district || addr.road || '';
      const city = addr.city || addr.town || addr.state_district || addr.state || '';
      const cleanName = [locality, city].filter(Boolean).join(', ') || data.name || 'Current Location';

      userLocationName = cleanName;
      if (el.refLocationLabel) el.refLocationLabel.textContent = cleanName;
      if (el.legendUserLabel) el.legendUserLabel.textContent = `You (${cleanName.split(',')[0]})`;
      updateUserMarkerPopup();

      try {
        localStorage.setItem(STORAGE_KEY_LOCATION, JSON.stringify({ lat, lng, name: cleanName }));
      } catch (e) {}
    } catch (e) {
      console.warn('Reverse geocoding error:', e);
    }
  }

  /**
   * Request device location via Geolocation API
   */
  function requestDeviceLocation(fromUserClick = false) {
    if (!('geolocation' in navigator)) {
      openLocationModal(true, 'Geolocation is not supported by your browser.');
      return;
    }

    if (fromUserClick && el.useGpsBtn) {
      const titleEl = el.useGpsBtn.querySelector('.loc-card-title');
      if (titleEl) titleEl.textContent = 'Detecting GPS coordinates...';
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setUserLocation(lat, lng, 'Current Location', true);
        reverseGeocodeCoords(lat, lng);
        closeLocationModal();
        if (fromUserClick && el.useGpsBtn) {
          const titleEl = el.useGpsBtn.querySelector('.loc-card-title');
          if (titleEl) titleEl.textContent = 'Use My Current Location';
        }
      },
      (err) => {
        console.warn('Geolocation denied or failed:', err);
        if (fromUserClick && el.useGpsBtn) {
          const titleEl = el.useGpsBtn.querySelector('.loc-card-title');
          if (titleEl) titleEl.textContent = 'Use My Current Location';
        }
        openLocationModal(true, 'Location access was not enabled or timed out. Please choose or search your city below.');
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }

  function initUserLocation() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_LOCATION);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
          setUserLocation(parsed.lat, parsed.lng, parsed.name || 'Saved Location', false);
          return;
        }
      }
    } catch (e) {}

    requestDeviceLocation(false);
  }

  /**
   * Dynamic Major Cities from Gym Density
   */
  function getTopCitiesFromData() {
    if (!allStudios || !allStudios.length) return [];
    const cityMap = new Map();
    allStudios.forEach(s => {
      const city = (s.city || '').trim();
      if (!city || city === 'Unknown' || city.toLowerCase() === 'maharashtra' || city.length < 3) return;
      if (!cityMap.has(city)) {
        cityMap.set(city, { count: 0, latSum: 0, lngSum: 0 });
      }
      const entry = cityMap.get(city);
      entry.count += 1;
      entry.latSum += s.lat;
      entry.lngSum += s.lng;
    });

    return Array.from(cityMap.entries())
      .filter(([_, d]) => d.count >= 20)
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 10)
      .map(([cityName, d]) => ({
        name: cityName,
        count: d.count,
        lat: +(d.latSum / d.count).toFixed(6),
        lng: +(d.lngSum / d.count).toFixed(6)
      }));
  }

  function getRecentSearches() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_RECENTS) || '[]');
    } catch (e) {
      return [];
    }
  }

  function addRecentSearch(name, lat, lng) {
    if (!name || name === 'Detecting location...' || name.includes('Geolocation') || isNaN(lat) || isNaN(lng)) return;
    try {
      let recents = getRecentSearches();
      recents = recents.filter(r => r.name.toLowerCase() !== name.toLowerCase() && (Math.abs(r.lat - lat) > 0.01 || Math.abs(r.lng - lng) > 0.01));
      recents.unshift({ name, lat: +lat.toFixed(6), lng: +lng.toFixed(6), timestamp: Date.now() });
      if (recents.length > 8) recents = recents.slice(0, 8);
      localStorage.setItem(STORAGE_KEY_RECENTS, JSON.stringify(recents));
      renderRecentLocations();
    } catch (e) {}
  }

  function renderRecentLocations() {
    if (!el.recentLocationsSection || !el.recentLocationsGrid) return;
    const recents = getRecentSearches();
    if (!recents.length) {
      el.recentLocationsSection.style.display = 'none';
      el.recentLocationsGrid.innerHTML = '';
      return;
    }
    el.recentLocationsSection.style.display = 'flex';
    el.recentLocationsGrid.innerHTML = '';
    recents.forEach(item => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'loc-pill';
      btn.innerHTML = `
        <i class="fa-solid fa-clock-rotate-left text-indigo-500"></i>
        <span>${escapeHtml(item.name)}</span>
      `;
      btn.addEventListener('click', () => {
        setUserLocation(item.lat, item.lng, item.name, true);
        closeLocationModal();
      });
      el.recentLocationsGrid.appendChild(btn);
    });
  }

  function populateMajorCities() {
    if (!el.popularLocationsGrid) return;
    el.popularLocationsGrid.innerHTML = '';
    const topCities = getTopCitiesFromData();
    topCities.forEach(city => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'loc-pill';
      btn.innerHTML = `
        <span>${escapeHtml(city.name)}</span>
        <span class="loc-pill-badge">(${city.count})</span>
      `;
      btn.addEventListener('click', () => {
        setUserLocation(city.lat, city.lng, city.name, true);
        closeLocationModal();
      });
      el.popularLocationsGrid.appendChild(btn);
    });
  }

  /**
   * Manual Pin Placement Mode
   */
  function startManualPinMode() {
    isManualPinMode = true;
    closeLocationModal();

    if (el.mapPinBanner) el.mapPinBanner.style.display = 'flex';
    setMobileView('map');

    if (map) {
      map.once('click', handleManualPinClick);
    }
  }

  function cancelManualPinMode() {
    isManualPinMode = false;
    if (el.mapPinBanner) el.mapPinBanner.style.display = 'none';
    if (map) {
      map.off('click', handleManualPinClick);
    }
  }

  async function handleManualPinClick(e) {
    if (!isManualPinMode) return;
    const lat = e.latlng.lat;
    const lng = e.latlng.lng;
    cancelManualPinMode();

    let placeName = `Pin (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.address) {
          const parts = [
            data.address.suburb || data.address.neighbourhood || data.address.commercial || data.address.road || data.address.residential,
            data.address.city || data.address.town || data.address.city_district
          ].filter(Boolean);
          if (parts.length > 0) placeName = parts.join(', ');
        }
      }
    } catch (err) {}

    setUserLocation(lat, lng, placeName, true);
  }

  /**
   * Location Modal Handlers
   */
  function initLocationModalHandlers() {
    renderRecentLocations();
    populateMajorCities();

    if (el.changeLocationBtn) {
      el.changeLocationBtn.addEventListener('click', () => openLocationModal(false));
    }
    if (el.locationModalCloseBtn) {
      el.locationModalCloseBtn.addEventListener('click', closeLocationModal);
    }
    if (el.locationModalBackdrop) {
      el.locationModalBackdrop.addEventListener('click', (e) => {
        if (e.target === el.locationModalBackdrop) closeLocationModal();
      });
    }

    if (el.useGpsBtn) {
      el.useGpsBtn.addEventListener('click', () => requestDeviceLocation(true));
    }
    if (el.dropPinManualBtn) {
      el.dropPinManualBtn.addEventListener('click', startManualPinMode);
    }
    if (el.cancelPinModeBtn) {
      el.cancelPinModeBtn.addEventListener('click', cancelManualPinMode);
    }
    if (el.clearRecentBtn) {
      el.clearRecentBtn.addEventListener('click', () => {
        try {
          localStorage.removeItem(STORAGE_KEY_RECENTS);
          renderRecentLocations();
        } catch (e) {}
      });
    }

    if (el.clearLocationSearchBtn) {
      el.clearLocationSearchBtn.addEventListener('click', () => {
        el.locationSearchInput.value = '';
        el.clearLocationSearchBtn.classList.remove('visible');
        if (el.locationResultsList) el.locationResultsList.style.display = 'none';
        el.locationSearchInput.focus();
      });
    }

    if (el.locationSearchInput) {
      el.locationSearchInput.addEventListener('input', (e) => {
        const hasVal = e.target.value.trim().length > 0;
        if (el.clearLocationSearchBtn) el.clearLocationSearchBtn.classList.toggle('visible', hasVal);
      });
      el.locationSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeLocationSearch();
        }
      });
    }

    if (el.submitLocationSearchBtn) {
      el.submitLocationSearchBtn.addEventListener('click', executeLocationSearch);
    }
  }

  function openLocationModal(showNotice = false, noticeMsg = '') {
    if (el.locationNotice && el.locationNoticeText) {
      if (showNotice && noticeMsg) {
        el.locationNoticeText.textContent = noticeMsg;
        el.locationNotice.style.display = 'flex';
      } else {
        el.locationNotice.style.display = 'none';
      }
    }
    if (el.locationModalBackdrop) {
      renderRecentLocations();
      populateMajorCities();
      el.locationModalBackdrop.classList.add('open');
      // Only auto-focus on desktop devices to avoid opening mobile virtual keyboard
      if (window.innerWidth >= 768) {
        setTimeout(() => {
          if (el.locationSearchInput) el.locationSearchInput.focus();
        }, 150);
      }
    }
  }

  function closeLocationModal() {
    if (el.locationModalBackdrop) el.locationModalBackdrop.classList.remove('open');
    if (el.locationResultsList) el.locationResultsList.style.display = 'none';
  }

  async function executeLocationSearch() {
    const query = (el.locationSearchInput.value || '').trim();
    if (!query) return;

    el.submitLocationSearchBtn.disabled = true;
    el.submitLocationSearchBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
    el.locationResultsList.style.display = 'block';
    el.locationResultsList.innerHTML = `
      <div style="padding: 12px; text-align: center; color: var(--text-muted); font-size: 12px;">
        <i class="fa-solid fa-spinner fa-spin"></i> Searching locations...
      </div>
    `;

    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&countrycodes=in&limit=6&addressdetails=1`;
      const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
      if (!res.ok) throw new Error('Search failed');
      const results = await res.json();

      if (!results || results.length === 0) {
        el.locationResultsList.innerHTML = `
          <div style="padding: 12px; text-align: center; color: var(--text-muted); font-size: 12px;">
            No locations found for "<strong>${escapeHtml(query)}</strong>".
          </div>
        `;
      } else {
        el.locationResultsList.innerHTML = '';
        results.forEach(item => {
          const div = document.createElement('div');
          div.className = 'loc-result-item';
          const parts = item.display_name.split(',').map(s => s.trim());
          const primaryName = parts.slice(0, 2).join(', ');
          const secondaryName = parts.slice(2, 4).join(', ');

          div.innerHTML = `
            <i class="fa-solid fa-location-dot"></i>
            <div>
              <div style="font-weight: 700;">${escapeHtml(primaryName)}</div>
              <div style="font-size: 11px; color: var(--text-muted);">${escapeHtml(secondaryName || primaryName)}</div>
            </div>
          `;

          div.addEventListener('click', () => {
            const lat = parseFloat(item.lat);
            const lng = parseFloat(item.lon);
            const cleanName = primaryName || item.display_name.split(',')[0];
            setUserLocation(lat, lng, cleanName, true);
            closeLocationModal();
          });

          el.locationResultsList.appendChild(div);
        });
      }
    } catch (err) {
      el.locationResultsList.innerHTML = `
        <div style="padding: 12px; text-align: center; color: var(--primary); font-size: 12px;">
          Unable to search right now. Please select one of the cities below.
        </div>
      `;
    } finally {
      el.submitLocationSearchBtn.disabled = false;
      el.submitLocationSearchBtn.innerHTML = '<span>Find</span>';
    }
  }

  /**
   * Initialize Dynamic Filters Options
   */
  function initFiltersData() {
    // 1. Platform-Separated Tiers (FitSquare vs Cult.fit)
    const TIER_GROUPS = [
      { key: 'fitsquare', label: 'FitSquare Tiers', dotClass: 'fs-dot', order: ['Basic', 'Premium', 'Elite'] },
      { key: 'cultfit', label: 'Cult.fit Pass', dotClass: 'cf-dot', order: ['Pro', 'Elite', 'Play'] }
    ];

    const collectedByPlatform = { fitsquare: new Set(), cultfit: new Set() };
    allStudios.forEach(s => {
      const pd = s.platform_details || {};
      TIER_GROUPS.forEach(g => {
        if (pd[g.key] && pd[g.key].tier) collectedByPlatform[g.key].add(pd[g.key].tier);
      });
    });

    const sortedByGroup = TIER_GROUPS.map(g => {
      const sortedTiers = Array.from(collectedByPlatform[g.key]).sort((a, b) => {
        const ia = g.order.indexOf(a);
        const ib = g.order.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      });
      return { ...g, tiers: sortedTiers };
    }).filter(g => g.tiers.length > 0);

    const renderTierChips = (container) => {
      if (!container) return;
      container.innerHTML = '';
      sortedByGroup.forEach(group => {
        const section = document.createElement('div');
        section.className = 'tier-platform-group';
        section.innerHTML = `
          <div class="tier-group-header">
            <span class="p-dot ${group.dotClass}"></span>
            <span>${escapeHtml(group.label)}</span>
          </div>
          <div class="chips-grid"></div>
        `;
        const grid = section.querySelector('.chips-grid');
        group.tiers.forEach(tier => {
          const tierKey = `${group.key}:${tier}`;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `chip-item chip-tier-${group.key}`;
          btn.dataset.tierKey = tierKey;
          btn.innerHTML = `<i class="fa-solid fa-id-badge"></i><span>${escapeHtml(tier)}</span>`;
          btn.addEventListener('click', () => {
            const willSelect = !filterState.selectedTiers.has(tierKey);
            if (willSelect) filterState.selectedTiers.add(tierKey);
            else filterState.selectedTiers.delete(tierKey);

            document.querySelectorAll(`.chip-item[data-tier-key="${tierKey}"]`).forEach(elBtn => {
              elBtn.classList.toggle('active', willSelect);
            });
            syncTierPillLabel();
            applyFilters();
          });
          grid.appendChild(btn);
        });
        container.appendChild(section);
      });
    };
    renderTierChips(el.tierChipsContainer);
    renderTierChips(el.mobileTierChipsContainer);

    // 2. Workouts (popular first, then by frequency descending)
    const workoutCounts = new Map();
    allStudios.forEach(s => (s.workouts || []).forEach(w => {
      workoutCounts.set(w, (workoutCounts.get(w) || 0) + 1);
    }));
    const sortedWorkouts = Array.from(workoutCounts.keys()).sort((a, b) => {
      const aPop = POPULAR_WORKOUTS.indexOf(a);
      const bPop = POPULAR_WORKOUTS.indexOf(b);
      if (aPop !== -1 && bPop !== -1) return aPop - bPop;
      if (aPop !== -1) return -1;
      if (bPop !== -1) return 1;
      const diff = (workoutCounts.get(b) || 0) - (workoutCounts.get(a) || 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    const renderWorkoutChips = (container) => {
      if (!container) return;
      container.innerHTML = '';
      sortedWorkouts.slice(0, 24).forEach(workout => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-item';
        btn.dataset.workout = workout;
        btn.innerHTML = `<i class="fa-solid fa-dumbbell"></i><span>${escapeHtml(workout)}</span>`;
        btn.addEventListener('click', () => {
          const willSelect = !filterState.selectedWorkouts.has(workout);
          if (willSelect) filterState.selectedWorkouts.add(workout);
          else filterState.selectedWorkouts.delete(workout);

          document.querySelectorAll('.chip-item[data-workout]').forEach(elBtn => {
            if (elBtn.dataset.workout === workout) elBtn.classList.toggle('active', willSelect);
          });
          syncWorkoutPillLabel();
          applyFilters();
        });
        container.appendChild(btn);
      });
    };
    renderWorkoutChips(el.workoutChipsContainer);
    renderWorkoutChips(el.mobileWorkoutChipsContainer);

    // 3. Amenities (canonical dictionary only, no duplicate aliases)
    const standardAmenities = Object.keys(AMENITY_ICONS);
    const renderAmenityChips = (container) => {
      if (!container) return;
      container.innerHTML = '';
      standardAmenities.forEach(amenity => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chip-item';
        btn.dataset.amenity = amenity;
        const iconClass = AMENITY_ICONS[amenity] || 'fa-solid fa-check';
        btn.innerHTML = `<i class="${iconClass}"></i><span>${escapeHtml(amenity)}</span>`;
        btn.addEventListener('click', () => {
          const willSelect = !filterState.selectedAmenities.has(amenity);
          if (willSelect) filterState.selectedAmenities.add(amenity);
          else filterState.selectedAmenities.delete(amenity);

          document.querySelectorAll('.chip-item[data-amenity]').forEach(elBtn => {
            if (elBtn.dataset.amenity === amenity) elBtn.classList.toggle('active', willSelect);
          });
          syncAmenityPillLabel();
          applyFilters();
        });
        container.appendChild(btn);
      });
    };
    renderAmenityChips(el.amenityChipsContainer);
    renderAmenityChips(el.mobileAmenityChipsContainer);
  }

  function syncTierPillLabel() {
    if (!el.tierPillLabel) return;
    const count = filterState.selectedTiers.size;
    if (count === 0) {
      el.tierPillLabel.textContent = 'All Tiers';
    } else if (count === 1) {
      const [plat, tier] = Array.from(filterState.selectedTiers)[0].split(':');
      const platLabel = plat === 'cultfit' ? 'Cult.fit' : (plat === 'fitsquare' ? 'FitSquare' : plat);
      el.tierPillLabel.textContent = `${platLabel}: ${tier}`;
    } else {
      el.tierPillLabel.textContent = `Tiers (${count})`;
    }
    el.tierPillBtn.classList.toggle('active', count > 0);
  }

  function syncWorkoutPillLabel() {
    if (!el.workoutPillLabel) return;
    const count = filterState.selectedWorkouts.size;
    el.workoutPillLabel.textContent = count === 0 ? 'Workouts' : `Workouts (${count})`;
    el.workoutPillBtn.classList.toggle('active', count > 0);
  }

  function syncAmenityPillLabel() {
    if (!el.amenityPillLabel) return;
    const count = filterState.selectedAmenities.size;
    el.amenityPillLabel.textContent = count === 0 ? 'Amenities' : `Amenities (${count})`;
    el.amenityPillBtn.classList.toggle('active', count > 0);
  }

  /**
   * Mobile View Switcher (Map Mode vs List Mode)
   */
  function setMobileView(view) {
    currentMobileView = view;
    if (!el.mainLayout) return;

    if (view === 'map') {
      el.mainLayout.classList.remove('mode-list');
      el.mainLayout.classList.add('mode-map');
      if (el.viewToggleLabel) el.viewToggleLabel.innerHTML = `View List (<span id="mobileCountBadge">${filteredStudios.length}</span>)`;
      if (el.viewToggleIcon) el.viewToggleIcon.className = 'fa-solid fa-list';
      if (map) {
        setTimeout(() => map.invalidateSize(), 150);
      }
    } else {
      el.mainLayout.classList.remove('mode-map');
      el.mainLayout.classList.add('mode-list');
      if (el.viewToggleLabel) el.viewToggleLabel.textContent = 'View Map';
      if (el.viewToggleIcon) el.viewToggleIcon.className = 'fa-solid fa-map';
      if (el.mobilePreviewCard) el.mobilePreviewCard.style.display = 'none';
    }
  }

  function toggleMobileView() {
    if (currentMobileView === 'map') {
      setMobileView('list');
    } else {
      setMobileView('map');
    }
  }

  /**
   * Bind DOM Events
   */
  function bindUserEvents() {
    // Platform Toggles
    const setupPlatformToggle = (btn, platformKey) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        if (filterState.selectedPlatforms.has(platformKey)) {
          if (filterState.selectedPlatforms.size === 1) return;
          filterState.selectedPlatforms.delete(platformKey);
          btn.classList.remove('active');
        } else {
          filterState.selectedPlatforms.add(platformKey);
          btn.classList.add('active');
        }
        applyFilters();
      });
    };
    setupPlatformToggle(el.togglePlatformFitpass, 'fitpass');
    setupPlatformToggle(el.togglePlatformFitsquare, 'fitsquare');
    setupPlatformToggle(el.togglePlatformCultfit, 'cultfit');

    // Desktop Search Input
    let debounceTimer = null;
    const handleSearchInput = (val) => {
      clearTimeout(debounceTimer);
      if (el.clearSearchBtn) el.clearSearchBtn.classList.toggle('visible', val.length > 0);
      if (el.clearMobileSearchBtn) el.clearMobileSearchBtn.classList.toggle('visible', val.length > 0);
      debounceTimer = setTimeout(() => {
        filterState.search = val.toLowerCase();
        applyFilters();

        // On mobile: if searching, show the matching gyms list immediately!
        if (val.length > 0 && window.innerWidth < 900 && currentMobileView === 'map') {
          setMobileView('list');
        }
      }, 200);
    };

    if (el.searchInput) {
      el.searchInput.addEventListener('input', (e) => {
        if (el.mobileSearchInput) el.mobileSearchInput.value = e.target.value;
        handleSearchInput(e.target.value.trim());
      });
    }

    if (el.clearSearchBtn) {
      el.clearSearchBtn.addEventListener('click', () => {
        el.searchInput.value = '';
        if (el.mobileSearchInput) el.mobileSearchInput.value = '';
        handleSearchInput('');
      });
    }

    // Mobile Search Input & Drawer Toggle
    if (el.toggleMobileSearchBtn && el.mobileSearchDrawer) {
      el.toggleMobileSearchBtn.addEventListener('click', () => {
        const isVisible = el.mobileSearchDrawer.style.display !== 'none';
        el.mobileSearchDrawer.style.display = isVisible ? 'none' : 'block';
        if (!isVisible && el.mobileSearchInput) {
          el.mobileSearchInput.focus();
        }
      });
    }

    if (el.mobileSearchInput) {
      el.mobileSearchInput.addEventListener('input', (e) => {
        if (el.searchInput) el.searchInput.value = e.target.value;
        handleSearchInput(e.target.value.trim());
      });
      el.mobileSearchInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.target.blur(); // Dismiss mobile keyboard
          if (window.innerWidth < 900) {
            setMobileView('list');
          }
        }
      });
    }

    if (el.clearMobileSearchBtn) {
      el.clearMobileSearchBtn.addEventListener('click', () => {
        el.mobileSearchInput.value = '';
        if (el.searchInput) el.searchInput.value = '';
        handleSearchInput('');
      });
    }

    // Theme Toggle Button
    if (el.themeToggleBtn) {
      el.themeToggleBtn.addEventListener('click', toggleTheme);
    }

    // Helper for robust fixed-position filter dropdowns
    function toggleFilterDropdown(wrapper) {
      if (!wrapper) return;
      const isOpen = wrapper.classList.contains('open');
      closeAllDropdowns(null);
      if (isOpen) return;

      wrapper.classList.add('open');
      const menu = wrapper.querySelector('.filter-menu');
      const trigger = wrapper.querySelector('.dropdown-trigger') || wrapper;
      if (menu && trigger) {
        const rect = trigger.getBoundingClientRect();
        menu.style.position = 'fixed';
        menu.style.top = `${Math.round(rect.bottom + 6)}px`;
        const menuWidth = Math.min(menu.offsetWidth || 230, window.innerWidth - 16);
        let left = rect.left;
        if (left + menuWidth > window.innerWidth - 8) {
          left = window.innerWidth - menuWidth - 8;
        }
        if (left < 8) left = 8;
        menu.style.left = `${Math.round(left)}px`;
        menu.style.zIndex = '2500';
      }
    }

    // Distance Dropdown & Presets
    if (el.distancePillBtn && el.distanceDropdownWrapper) {
      el.distancePillBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFilterDropdown(el.distanceDropdownWrapper);
      });
    }

    if (el.distanceMenu) {
      el.distanceMenu.addEventListener('click', (e) => {
        const item = e.target.closest('.menu-item');
        if (!item) return;
        el.distanceMenu.querySelectorAll('.menu-item').forEach(m => m.classList.remove('active'));
        item.classList.add('active');

        const dist = item.dataset.distance;
        setDistanceFilter(dist === 'all' ? 99999 : parseFloat(dist));
        el.distanceDropdownWrapper.classList.remove('open');
      });
    }

    if (el.distanceRangeSlider) {
      el.distanceRangeSlider.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10);
        setDistanceFilter(val);
      });
    }

    if (el.mobileDistancePresets) {
      el.mobileDistancePresets.addEventListener('click', (e) => {
        const btn = e.target.closest('.dist-btn');
        if (!btn) return;
        const dist = btn.dataset.distance;
        setDistanceFilter(dist === 'all' ? 99999 : parseFloat(dist));
      });
    }

    // Tiers Dropdown
    if (el.tierPillBtn && el.tierDropdownWrapper) {
      el.tierPillBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFilterDropdown(el.tierDropdownWrapper);
      });
    }

    // Workouts Dropdown
    if (el.workoutPillBtn && el.workoutDropdownWrapper) {
      el.workoutPillBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFilterDropdown(el.workoutDropdownWrapper);
      });
    }

    // Amenities Dropdown
    if (el.amenityPillBtn && el.amenityDropdownWrapper) {
      el.amenityPillBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFilterDropdown(el.amenityDropdownWrapper);
      });
    }

    // Keep dropdown open when interacting with chips/slider
    document.querySelectorAll('.filter-menu').forEach(m => {
      m.addEventListener('click', (e) => {
        if (e.target.closest('.slider-box') || e.target.closest('.filter-chip')) {
          e.stopPropagation();
        }
      });
    });

    // Close dropdowns when clicking outside
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.filter-dropdown-wrapper') && !e.target.closest('.map-layers-popover') && !e.target.closest('#toggleTileLayerBtn')) {
        closeAllDropdowns(null);
        closeAllDropdowns(null);
      }
    });

    // Quick Filter: Rating 4.0+
    if (el.ratingFilterBtn) {
      el.ratingFilterBtn.addEventListener('click', () => {
        filterState.rating4Plus = !filterState.rating4Plus;
        el.ratingFilterBtn.classList.toggle('active', filterState.rating4Plus);
        applyFilters();
      });
    }

    // Quick Filter: Open Now
    if (el.openNowFilterBtn) {
      el.openNowFilterBtn.addEventListener('click', () => {
        filterState.openNowOnly = !filterState.openNowOnly;
        el.openNowFilterBtn.classList.toggle('active', filterState.openNowOnly);
        applyFilters();
      });
    }

    // Quick Filter: Verified Only
    if (el.verifiedFilterBtn) {
      el.verifiedFilterBtn.addEventListener('click', () => {
        filterState.verifiedOnly = !filterState.verifiedOnly;
        el.verifiedFilterBtn.classList.toggle('active', filterState.verifiedOnly);
        applyFilters();
      });
    }

    // Reset Filters
    if (el.resetFiltersBtn) {
      el.resetFiltersBtn.addEventListener('click', resetAllFilters);
    }

    // Sorting Dropdown
    if (el.sortSelect) {
      el.sortSelect.addEventListener('change', (e) => {
        filterState.sortBy = e.target.value;
        applyFilters();
      });
    }

    // Recenter map & My Location
    const recenterAction = () => {
      if (userCoords && map) {
        fitMapToRadius(filterState.maxDistance, true);
        if (userMarker) userMarker.openPopup();
      }
    };
    if (el.recenterBtn) el.recenterBtn.addEventListener('click', recenterAction);
    if (el.mapCenterMeBtn) {
      el.mapCenterMeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        requestDeviceLocation(true);
      });
    }

    // Fit Bounds (Coverage zone for active distance)
    if (el.mapFitBoundsBtn) {
      el.mapFitBoundsBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        fitMapToRadius(filterState.maxDistance, true);
      });
    }

    // Tile Layer Popover Menu Switcher
    if (el.toggleTileLayerBtn) {
      el.toggleTileLayerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!el.mapLayersMenu) return;
        const isVis = el.mapLayersMenu.style.display !== 'none';
        closeAllDropdowns(null);
        el.mapLayersMenu.style.display = isVis ? 'none' : 'block';
      });
    }

    // Mobile View Switcher Pill
    if (el.mobileViewToggleBtn) {
      el.mobileViewToggleBtn.addEventListener('click', toggleMobileView);
    }

    // Mobile Filters Modal
    if (el.openMobileFiltersBtn && el.mobileFilterModalBackdrop) {
      el.openMobileFiltersBtn.addEventListener('click', () => {
        el.mobileFilterModalBackdrop.classList.add('open');
      });
    }
    if (el.closeMobileFilterModalBtn && el.mobileFilterModalBackdrop) {
      el.closeMobileFilterModalBtn.addEventListener('click', () => {
        el.mobileFilterModalBackdrop.classList.remove('open');
      });
    }
    if (el.mobileApplyFiltersBtn && el.mobileFilterModalBackdrop) {
      el.mobileApplyFiltersBtn.addEventListener('click', () => {
        el.mobileFilterModalBackdrop.classList.remove('open');
      });
    }
    if (el.mobileResetAllFiltersBtn) {
      el.mobileResetAllFiltersBtn.addEventListener('click', resetAllFilters);
    }

    // Close preview card
    if (el.closePreviewCardBtn) {
      el.closePreviewCardBtn.addEventListener('click', () => {
        if (el.mobilePreviewCard) el.mobilePreviewCard.style.display = 'none';
      });
    }

    // Studio Detail Modal Close
    if (el.modalCloseBtn) {
      el.modalCloseBtn.addEventListener('click', closeModal);
    }
    if (el.studioModalBackdrop) {
      el.studioModalBackdrop.addEventListener('click', (e) => {
        if (e.target === el.studioModalBackdrop) closeModal();
      });
    }

    // Copy Address Button
    if (el.copyAddressBtn && el.modalAddressText) {
      el.copyAddressBtn.addEventListener('click', () => {
        navigator.clipboard.writeText(el.modalAddressText.textContent).then(() => {
          const icon = el.copyAddressBtn.querySelector('i');
          icon.className = 'fa-solid fa-check text-green-600';
          setTimeout(() => { icon.className = 'fa-regular fa-copy'; }, 1500);
        });
      });
    }

    // Keyboard ESC to close any modal
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal();
        closeLocationModal();
        if (el.mobileFilterModalBackdrop) el.mobileFilterModalBackdrop.classList.remove('open');
        cancelManualPinMode();
      }
    });
  }

  function closeAllDropdowns(except) {
    document.querySelectorAll('.filter-dropdown-wrapper').forEach(w => {
      if (w !== except) w.classList.remove('open');
    });
    if (el.mapLayersMenu && except !== el.mapLayersMenu) {
      el.mapLayersMenu.style.display = 'none';
    }
  }

  function setDistanceFilter(val) {
    filterState.maxDistance = val;
    if (val >= 99999) {
      if (el.distancePillLabel) el.distancePillLabel.textContent = 'All India';
      if (el.sliderValLabel) el.sliderValLabel.textContent = 'All India';
      if (el.mobileSliderDistanceVal) el.mobileSliderDistanceVal.textContent = 'All India';
      if (el.resultsSubtitle) el.resultsSubtitle.textContent = 'Nationwide';
    } else {
      if (el.distancePillLabel) el.distancePillLabel.textContent = `< ${val} km`;
      if (el.sliderValLabel) el.sliderValLabel.textContent = `${val} km`;
      if (el.mobileSliderDistanceVal) el.mobileSliderDistanceVal.textContent = `${val} km`;
      if (el.resultsSubtitle) el.resultsSubtitle.textContent = `within ${val} km`;
    }
    if (el.distanceRangeSlider) el.distanceRangeSlider.value = Math.min(50, val);

    if (el.mobileDistancePresets) {
      el.mobileDistancePresets.querySelectorAll('.dist-btn').forEach(btn => {
        const d = btn.dataset.distance;
        const isAct = (d === 'all' && val >= 99999) || (parseFloat(d) === val);
        btn.classList.toggle('active', isAct);
      });
    }

    if (el.distanceMenu) {
      el.distanceMenu.querySelectorAll('.menu-item').forEach(m => {
        const d = m.dataset.distance;
        const isAct = (d === 'all' && val >= 99999) || (parseFloat(d) === val);
        m.classList.toggle('active', isAct);
      });
    }

    applyFilters();
    fitMapToRadius(val, true);
    updateUserMarkerPopup();
  }

  /**
   * Reset All Filters to defaults
   */
  function resetAllFilters() {
    filterState.search = '';
    filterState.maxDistance = 5;
    filterState.rating4Plus = false;
    filterState.verifiedOnly = false;
    filterState.openNowOnly = false;
    filterState.selectedWorkouts.clear();
    filterState.selectedAmenities.clear();
    filterState.selectedPlatforms = new Set(['fitpass', 'fitsquare', 'cultfit']);
    filterState.selectedTiers.clear();
    filterState.sortBy = 'distance_asc';

    if (el.searchInput) el.searchInput.value = '';
    if (el.mobileSearchInput) el.mobileSearchInput.value = '';
    if (el.clearSearchBtn) el.clearSearchBtn.classList.remove('visible');
    if (el.clearMobileSearchBtn) el.clearMobileSearchBtn.classList.remove('visible');

    if (el.togglePlatformFitpass) el.togglePlatformFitpass.classList.add('active');
    if (el.togglePlatformFitsquare) el.togglePlatformFitsquare.classList.add('active');
    if (el.togglePlatformCultfit) el.togglePlatformCultfit.classList.add('active');

    if (el.ratingFilterBtn) el.ratingFilterBtn.classList.remove('active');
    if (el.openNowFilterBtn) el.openNowFilterBtn.classList.remove('active');
    if (el.verifiedFilterBtn) el.verifiedFilterBtn.classList.remove('active');

    document.querySelectorAll('.chip-item.active').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('#distanceMenu .menu-item').forEach(m => {
      m.classList.toggle('active', m.dataset.distance === '5');
    });

    syncTierPillLabel();
    syncWorkoutPillLabel();
    syncAmenityPillLabel();
    setDistanceFilter(5);
  }

  /**
   * Filter & Sort Engine
   */
  function applyFilters() {
    const query = filterState.search;

    filteredStudios = allStudios.filter(studio => {
      // Platform filter
      const studioPlatforms = studio.platforms || ['fitpass'];
      const hasPlatform = studioPlatforms.some(p => filterState.selectedPlatforms.has(p));
      if (!hasPlatform) return false;

      // Platform-specific Membership Tier filter (fitsquare:Tier / cultfit:Tier)
      if (filterState.selectedTiers.size > 0) {
        const pDetails = studio.platform_details || {};
        const studioTierKeys = studioPlatforms
          .filter(p => filterState.selectedPlatforms.has(p) && pDetails[p] && pDetails[p].tier)
          .map(p => `${p}:${pDetails[p].tier}`);
        if (!studioTierKeys.some(k => filterState.selectedTiers.has(k))) return false;
      }

      // Distance filter
      if (studio.distance > filterState.maxDistance) return false;

      // Rating 4.0+
      if (filterState.rating4Plus && (studio.rating || 0) < 4.0) return false;

      // Verified only
      if (filterState.verifiedOnly && !studio.verified) return false;

      // Open now
      if (filterState.openNowOnly && !isStudioOpenNow(studio.open_time)) return false;

      // Search text
      if (query) {
        const nameMatch = studio.name.toLowerCase().includes(query);
        const localityMatch = (studio.locality || '').toLowerCase().includes(query);
        const cityMatch = (studio.city || '').toLowerCase().includes(query);
        const addressMatch = (studio.address || '').toLowerCase().includes(query);
        const workoutMatch = (studio.workouts || []).some(w => w.toLowerCase().includes(query));
        if (!nameMatch && !localityMatch && !cityMatch && !addressMatch && !workoutMatch) return false;
      }

      // Selected Workouts
      if (filterState.selectedWorkouts.size > 0) {
        const setW = new Set(studio.workouts || []);
        let match = false;
        for (const w of filterState.selectedWorkouts) {
          if (setW.has(w)) { match = true; break; }
        }
        if (!match) return false;
      }

      // Selected Amenities
      if (filterState.selectedAmenities.size > 0) {
        const setA = new Set(studio.amenities || []);
        for (const a of filterState.selectedAmenities) {
          if (!setA.has(a)) return false;
        }
      }

      return true;
    });

    // Sort
    filteredStudios.sort((a, b) => {
      switch (filterState.sortBy) {
        case 'distance_asc':
          return a.distance - b.distance;
        case 'rating_desc':
          return (b.rating || 0) - (a.rating || 0) || a.distance - b.distance;
        case 'reviews_desc':
          return (b.rating_count || 0) - (a.rating_count || 0);
        case 'name_asc':
          return a.name.localeCompare(b.name);
        default:
          return a.distance - b.distance;
      }
    });

    // Update Counts
    const totalCount = filteredStudios.length;
    if (el.resultsCountLabel) el.resultsCountLabel.textContent = `Showing ${totalCount.toLocaleString()} gym${totalCount === 1 ? '' : 's'}`;
    if (el.headerGymCountText) el.headerGymCountText.textContent = `${totalCount.toLocaleString()} Gyms Nearby`;
    if (el.mobileCountBadge) el.mobileCountBadge.textContent = totalCount.toLocaleString();

    updateFilterBadgeCount();
    renderMapMarkers();
    renderCardsList();
  }

  function updateFilterBadgeCount() {
    let count = 0;
    if (filterState.rating4Plus) count++;
    if (filterState.verifiedOnly) count++;
    if (filterState.openNowOnly) count++;
    count += filterState.selectedWorkouts.size;
    count += filterState.selectedAmenities.size;
    if (filterState.selectedPlatforms.size < 3) count++;
    count += filterState.selectedTiers.size;
    if (filterState.maxDistance !== 5) count++;

    if (el.mobileFilterBadge) {
      if (count > 0) {
        el.mobileFilterBadge.textContent = count;
        el.mobileFilterBadge.style.display = 'flex';
      } else {
        el.mobileFilterBadge.style.display = 'none';
      }
    }

    if (el.resetFiltersBtn) {
      el.resetFiltersBtn.style.display = count > 0 ? 'inline-flex' : 'none';
    }
  }

  function isStudioOpenNow(openTimeStr) {
    if (!openTimeStr || typeof openTimeStr !== 'string') return true;
    const parts = openTimeStr.split('-');
    if (parts.length !== 2) return true;
    try {
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();
      const [startH, startM] = parts[0].split(':').map(Number);
      const [endH, endM] = parts[1].split(':').map(Number);
      const startMin = startH * 60 + startM;
      const endMin = endH * 60 + endM;

      if (startMin <= endMin) {
        return currentMinutes >= startMin && currentMinutes <= endMin;
      } else {
        return currentMinutes >= startMin || currentMinutes <= endMin;
      }
    } catch (e) {
      return true;
    }
  }

  /**
   * Render Map Markers
   */
  function renderMapMarkers() {
    if (!markerCluster) return;
    markerCluster.clearLayers();
    studioMarkersMap.clear();

    const newMarkers = [];

    filteredStudios.forEach(studio => {
      const platforms = studio.platforms || ['fitpass'];
      let pinClass = 'pin-fitpass';
      if (platforms.length > 1) pinClass = 'pin-multipass';
      else if (platforms[0] === 'fitsquare') pinClass = 'pin-fitsquare';
      else if (platforms[0] === 'cultfit') pinClass = 'pin-cultfit';

      const gymIcon = L.divIcon({
        className: 'gym-marker-icon',
        html: `<div class="gym-pin ${pinClass}"><i class="fa-solid fa-dumbbell"></i></div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 30],
        popupAnchor: [0, -28]
      });

      const marker = L.marker([studio.lat, studio.lng], { icon: gymIcon });
      const isOpen = isStudioOpenNow(studio.open_time);
      const ratingStars = studio.rating ? studio.rating.toFixed(1) : 'New';

      const platformBadgesHtml = formatPlatformBadgesHtml(studio, false);

      const popupHtml = `
        <div class="popup-card">
          <div class="popup-img-wrap">
            <img class="popup-img" src="${studio.image || 'https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'}" alt="${escapeHtml(studio.name)}" loading="lazy" onerror="this.src='https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'">
            ${studio.logo ? `<img class="popup-logo" src="${studio.logo}" alt="Logo" onerror="this.style.display='none'">` : ''}
          </div>
          <div class="popup-body">
            <div style="display: flex; gap: 4px; flex-wrap: wrap; margin-bottom: 4px;">${platformBadgesHtml}</div>
            <h3 class="popup-name">${escapeHtml(studio.name)}</h3>
            <div class="popup-location-line">
              <i class="fa-solid fa-location-dot" style="color: var(--primary);"></i>
              <span>${escapeHtml(studio.locality || studio.city)} • <strong style="color: var(--primary);">${studio.distance} km</strong></span>
            </div>
            <div class="popup-stats-line">
              <div class="card-rating">
                <i class="fa-solid fa-star"></i>
                <span>${ratingStars}</span>
                <span style="opacity: 0.7;">(${studio.rating_count})</span>
              </div>
              <div class="card-open-status ${isOpen ? 'status-open' : 'status-closed'}">
                ● ${isOpen ? 'Open Now' : 'Closed'}
              </div>
            </div>
            <button class="popup-btn-detail" onclick="window.viewStudioDetails('${studio.id}')">
              <i class="fa-solid fa-circle-info"></i> View Full Details
            </button>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml, { maxWidth: 290, minWidth: 260 });

      marker.on('click', () => {
        if (window.innerWidth < 900) {
          // On mobile: suppress balloon popup so only the bottom preview card slides up cleanly
          setTimeout(() => {
            if (marker.getPopup() && marker.isPopupOpen()) {
              marker.closePopup();
            }
          }, 10);
          showMobilePreviewCard(studio);
          map.panTo([studio.lat, studio.lng], { animate: true });
        } else {
          highlightStudioCard(studio.id);
        }
      });

      studioMarkersMap.set(String(studio.id), marker);
      newMarkers.push(marker);
    });

    markerCluster.addLayers(newMarkers);
  }

  /**
   * Show Mobile Bottom Preview Card when a Pin is clicked
   */
  function showMobilePreviewCard(studio) {
    if (!el.mobilePreviewCard || !el.previewCardContent) return;

    const isOpen = isStudioOpenNow(studio.open_time);
    const ratingStars = studio.rating ? studio.rating.toFixed(1) : 'New';
    const platformBadgesHtml = formatPlatformBadgesHtml(studio, false);

    const directionsUrl = userCoords
      ? `https://www.google.com/maps/dir/?api=1&origin=${userCoords[0]},${userCoords[1]}&destination=${studio.lat},${studio.lng}`
      : `https://www.google.com/maps/dir/?api=1&destination=${studio.lat},${studio.lng}`;

    el.previewCardContent.innerHTML = `
      <div class="preview-top-row">
        <img class="preview-thumb" src="${studio.image || 'https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'}" alt="${escapeHtml(studio.name)}" onerror="this.src='https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'">
        <div class="preview-info">
          <div style="display: flex; gap: 4px; margin-bottom: 2px;">${platformBadgesHtml}</div>
          <div class="preview-name">${escapeHtml(studio.name)}</div>
          <div class="preview-meta">
            <strong style="color: var(--primary);">${studio.distance} km away</strong> • ${escapeHtml(studio.locality || studio.city)}
          </div>
          <div style="display: flex; align-items: center; gap: 8px; margin-top: 3px;">
            <span class="card-rating"><i class="fa-solid fa-star"></i> ${ratingStars} (${studio.rating_count})</span>
            <span class="card-open-status ${isOpen ? 'status-open' : 'status-closed'}">● ${isOpen ? 'Open' : 'Closed'}</span>
          </div>
        </div>
      </div>
      <div class="preview-bottom-actions">
        <a href="${directionsUrl}" target="_blank" rel="noopener noreferrer" class="btn-preview-nav btn-nav-primary">
          <i class="fa-solid fa-diamond-turn-right"></i> Directions
        </a>
        <button type="button" class="btn-preview-nav btn-nav-details" onclick="window.viewStudioDetails('${studio.id}')">
          <i class="fa-solid fa-circle-info"></i> Details
        </button>
      </div>
    `;

    el.mobilePreviewCard.style.display = 'block';
  }

  /**
   * Render Studio Cards (Unified list for Desktop Sidebar & Mobile Full-Screen List)
   */
  function renderCardsList() {
    if (!el.studiosList) return;
    el.studiosList.innerHTML = '';

    if (filteredStudios.length === 0) {
      el.studiosList.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon"><i class="fa-solid fa-dumbbell"></i></div>
          <h3>No Gyms Found</h3>
          <p>No gyms match your current filter settings. Try expanding your search radius or clearing active filters.</p>
          <button type="button" class="btn-empty-reset" onclick="window.resetFiltersTrigger()">Reset Filters</button>
        </div>
      `;
      return;
    }

    const initialBatch = filteredStudios.slice(0, 35);
    appendCards(initialBatch);

    let renderedCount = initialBatch.length;
    el.studiosList.onscroll = () => {
      if (renderedCount >= filteredStudios.length) return;
      const { scrollTop, scrollHeight, clientHeight } = el.studiosList;
      if (scrollTop + clientHeight >= scrollHeight - 350) {
        const nextBatch = filteredStudios.slice(renderedCount, renderedCount + 25);
        appendCards(nextBatch);
        renderedCount += nextBatch.length;
      }
    };
  }

  function appendCards(studios) {
    studios.forEach(studio => {
      const card = document.createElement('div');
      card.className = 'studio-card';
      card.id = `studio-card-${studio.id}`;

      const ratingStars = studio.rating ? studio.rating.toFixed(1) : 'New';
      const isOpen = isStudioOpenNow(studio.open_time);
      const platforms = studio.platforms || ['fitpass'];

      const cardPlatformsHtml = formatPlatformBadgesHtml(studio, true);

      const amenitiesHtml = (studio.amenities || []).slice(0, 4).map(a => {
        const icon = AMENITY_ICONS[a] || 'fa-solid fa-check';
        return `<span class="card-amenity-icon" title="${escapeHtml(a)}"><i class="${icon}"></i></span>`;
      }).join('');

      const directionsUrl = userCoords
        ? `https://www.google.com/maps/dir/?api=1&origin=${userCoords[0]},${userCoords[1]}&destination=${studio.lat},${studio.lng}`
        : `https://www.google.com/maps/dir/?api=1&destination=${studio.lat},${studio.lng}`;

      card.innerHTML = `
        <div class="card-thumb-wrap">
          <img class="card-thumb" src="${studio.image || 'https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'}" alt="${escapeHtml(studio.name)}" loading="lazy" onerror="this.src='https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg'">
          ${studio.logo ? `<img class="card-logo-badge" src="${studio.logo}" alt="Logo" onerror="this.style.display='none'">` : ''}
        </div>
        <div class="card-content">
          <div>
            <div class="card-title-row">
              <h3 class="card-name" title="${escapeHtml(studio.name)}">${escapeHtml(studio.name)}</h3>
              ${studio.verified ? '<i class="fa-solid fa-certificate verified-icon" title="Verified Gym"></i>' : ''}
            </div>
            <div class="card-platforms">${cardPlatformsHtml}</div>
            <div class="card-meta-line">
              <span class="card-distance">${studio.distance} km</span>
              <span>•</span>
              <span class="card-locality">${escapeHtml(studio.locality || studio.city)}</span>
            </div>
            <div class="card-stats-line">
              <span class="card-rating"><i class="fa-solid fa-star"></i> ${ratingStars}</span>
              <span class="card-review-count">(${studio.rating_count})</span>
              <span class="card-open-status ${isOpen ? 'status-open' : 'status-closed'}">● ${isOpen ? 'Open' : 'Closed'}</span>
            </div>
          </div>
          ${amenitiesHtml ? `<div class="card-amenities-row">${amenitiesHtml}</div>` : ''}
          <div class="card-actions-row">
            <a href="${directionsUrl}" target="_blank" rel="noopener noreferrer" class="btn-card-action btn-card-directions" onclick="event.stopPropagation()">
              <i class="fa-solid fa-diamond-turn-right"></i> Directions
            </a>
            <button type="button" class="btn-card-action btn-card-details" onclick="event.stopPropagation(); window.viewStudioDetails('${studio.id}')">
              <i class="fa-solid fa-circle-info"></i> Details
            </button>
          </div>
        </div>
      `;

      card.addEventListener('click', () => {
        focusStudioOnMap(studio);
      });

      el.studiosList.appendChild(card);
    });
  }

  function focusStudioOnMap(studio) {
    highlightStudioCard(studio.id);

    if (window.innerWidth < 900) {
      setMobileView('map');
      showMobilePreviewCard(studio);
    }

    const marker = studioMarkersMap.get(String(studio.id));
    if (marker && markerCluster && map) {
      markerCluster.zoomToShowLayer(marker, () => {
        map.setView([studio.lat, studio.lng], Math.max(map.getZoom(), 15), { animate: true });
        if (window.innerWidth >= 900) {
          marker.openPopup();
        }
      });
    }
  }

  function highlightStudioCard(studioId) {
    document.querySelectorAll('.studio-card.active').forEach(c => c.classList.remove('active'));
    const card = document.getElementById(`studio-card-${studioId}`);
    if (card) {
      card.classList.add('active');
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  /**
   * Shared Platform Badge Formatter (Map popups, preview drawer & list cards)
   */
  function formatPlatformBadgesHtml(studio, detailed = false) {
    const platforms = studio.platforms || ['fitpass'];
    const pDetails = studio.platform_details || {};
    return platforms.map(p => {
      if (p === 'fitpass') {
        return `<span class="platform-tag pt-fitpass">${detailed ? '<i class="fa-solid fa-check"></i> ' : ''}FitPass</span>`;
      }
      if (p === 'fitsquare') {
        const tier = (pDetails.fitsquare && pDetails.fitsquare.tier) || (detailed ? 'Pass' : '');
        const tierKey = (tier || 'standard').toLowerCase();
        const label = tier
          ? (detailed ? `FitSquare: ${escapeHtml(tier)}` : `FitSquare ${escapeHtml(tier)}`)
          : 'FitSquare';
        return `<span class="platform-tag pt-fitsquare-${tierKey}">${detailed ? '<i class="fa-solid fa-cube"></i> ' : ''}${label}</span>`;
      }
      if (p === 'cultfit') {
        const tier = (pDetails.cultfit && pDetails.cultfit.tier) || '';
        const tierKey = tier ? `pt-cultfit-${tier.toLowerCase()}` : 'pt-cultfit';
        const label = tier
          ? (detailed ? `Cult.fit: ${escapeHtml(tier)}` : `Cult.fit ${escapeHtml(tier)}`)
          : 'Cult.fit';
        return `<span class="platform-tag ${tierKey}">${detailed ? '<i class="fa-solid fa-fire-flame-curved"></i> ' : ''}${label}</span>`;
      }
      return `<span class="platform-tag">${escapeHtml(p)}</span>`;
    }).join(detailed ? '' : ' ');
  }

  /**
   * Studio Details Modal
   */
  function openModal(studio) {
    activeStudio = studio;

    const fallbackBanner = 'https://cdn.fitimg.in/studio-profile-6CC82C76E06C6C.jpeg';
    el.modalBannerImg.onerror = () => {
      el.modalBannerImg.onerror = null;
      el.modalBannerImg.src = fallbackBanner;
    };
    el.modalBannerImg.src = studio.image || (studio.gallery && studio.gallery[0]) || fallbackBanner;

    if (el.modalLogoImg) {
      if (studio.logo) {
        el.modalLogoImg.onerror = () => { el.modalLogoImg.style.display = 'none'; };
        el.modalLogoImg.src = studio.logo;
        el.modalLogoImg.style.display = '';
      } else {
        el.modalLogoImg.style.display = 'none';
      }
    }
    el.modalStudioName.textContent = studio.name;
    el.modalAddressText.textContent = studio.address || `${studio.locality}, ${studio.city}`;

    const isOpen = isStudioOpenNow(studio.open_time);
    el.modalBadgesRow.innerHTML = `
      <span class="detail-pill" style="background: var(--primary-light); color: var(--primary);">
        <i class="fa-solid fa-location-dot"></i> ${studio.distance} km away
      </span>
      <span class="detail-pill" style="background: #FEF3C7; color: #B45309;">
        <i class="fa-solid fa-star"></i> ${studio.rating ? studio.rating.toFixed(1) : 'New'} (${studio.rating_count} reviews)
      </span>
      <span class="detail-pill" style="background: ${isOpen ? '#ECFDF5' : '#F1F5F9'}; color: ${isOpen ? '#059669' : '#64748B'};">
        <i class="fa-solid fa-clock"></i> ${isOpen ? 'Open Now' : 'Closed'} (${studio.open_time})
      </span>
      ${studio.verified ? '<span class="detail-pill" style="background: #EFF6FF; color: #1D4ED8;"><i class="fa-solid fa-shield-halved"></i> Verified</span>' : ''}
    `;

    // Supported Platforms & Access Cards
    if (el.modalPlatformCardsGrid) {
      el.modalPlatformCardsGrid.innerHTML = '';
      const platforms = studio.platforms || ['fitpass'];
      const pDetails = studio.platform_details || {};

      const renderPlatformCard = (cfg) => {
        const card = document.createElement('div');
        card.className = `pac-card ${cfg.cardClass}`;
        card.innerHTML = `
          <div class="pac-card-header">
            <span class="pac-brand" style="color: ${cfg.brandColor};"><i class="${cfg.brandIcon}"></i> ${cfg.brandLabel}</span>
            <span class="platform-tag ${cfg.tagClass}">${escapeHtml(cfg.tagLabel)}</span>
          </div>
          <div class="pac-body">
            <div><strong>${escapeHtml(cfg.title)}</strong></div>
            <div><i class="fa-solid fa-star text-amber-500"></i> ${cfg.rating ? cfg.rating.toFixed(1) : 'New'} (${cfg.ratingCount || 0} reviews)</div>
            ${cfg.telephone ? `<div><i class="fa-solid fa-phone text-blue-600"></i> ${escapeHtml(cfg.telephone)}</div>` : ''}
            <div style="color: ${cfg.noteColor};"><i class="${cfg.noteIcon}"></i> ${escapeHtml(cfg.noteText)}</div>
          </div>
          <a href="${cfg.url}" target="_blank" rel="noopener noreferrer" class="pac-btn ${cfg.btnClass}">
            <span>${cfg.btnLabel}</span> <i class="fa-solid fa-arrow-up-right-from-square"></i>
          </a>
        `;
        el.modalPlatformCardsGrid.appendChild(card);
      };

      platforms.forEach(p => {
        if (p === 'fitpass') {
          const fp = pDetails.fitpass || {
            name: studio.name,
            rating: studio.rating,
            rating_count: studio.rating_count,
            url: studio.url || `https://fitpass.co.in/studio/${studio.id}`
          };
          renderPlatformCard({
            cardClass: 'card-fitpass',
            brandColor: 'var(--fitpass)',
            brandIcon: 'fa-solid fa-ticket',
            brandLabel: 'FITPASS',
            tagClass: 'pt-fitpass',
            tagLabel: 'All-Access Pass',
            title: fp.name || studio.name,
            rating: fp.rating,
            ratingCount: fp.rating_count,
            noteColor: '#059669',
            noteIcon: 'fa-solid fa-circle-check',
            noteText: 'Included in all FitPass memberships',
            url: fp.url,
            btnClass: 'pac-btn-fitpass',
            btnLabel: 'View on FitPass'
          });
        } else if (p === 'fitsquare') {
          const fs = pDetails.fitsquare || {
            name: studio.name,
            tier: 'Standard',
            rating: studio.rating,
            rating_count: studio.rating_count,
            url: `https://fitsquare.in/gym/${studio.id}`
          };
          const tier = fs.tier || 'Standard';
          renderPlatformCard({
            cardClass: 'card-fitsquare',
            brandColor: 'var(--fitsquare)',
            brandIcon: 'fa-solid fa-cube',
            brandLabel: 'FITSQUARE',
            tagClass: `pt-fitsquare-${tier.toLowerCase()}`,
            tagLabel: `${tier} Tier`,
            title: fs.name || studio.name,
            rating: fs.rating,
            ratingCount: fs.rating_count,
            telephone: fs.telephone,
            noteColor: 'var(--fitsquare)',
            noteIcon: 'fa-solid fa-tag',
            noteText: 'Lifetime valid session pack access',
            url: fs.url,
            btnClass: 'pac-btn-fitsquare',
            btnLabel: 'View on FitSquare'
          });
        } else if (p === 'cultfit') {
          const cf = pDetails.cultfit || {
            name: studio.name,
            tier: 'Elite',
            center_format: 'Elite Gym',
            rating: studio.rating,
            rating_count: studio.rating_count,
            url: studio.url || 'https://www.cult.fit/lp/cult/center'
          };
          const tier = cf.tier || 'Elite';
          const tagLabel = cf.center_format || cf.badge_label || `${tier} Center`;
          const membershipLabel = cf.membership || `Cultpass ${tier.toUpperCase()}`;
          renderPlatformCard({
            cardClass: 'card-cultfit',
            brandColor: 'var(--cultfit)',
            brandIcon: 'fa-solid fa-fire-flame-curved',
            brandLabel: 'CULT.FIT',
            tagClass: `pt-cultfit-${tier.toLowerCase()}`,
            tagLabel,
            title: cf.name || studio.name,
            rating: cf.rating,
            ratingCount: cf.rating_count,
            telephone: cf.telephone,
            noteColor: 'var(--cultfit)',
            noteIcon: 'fa-solid fa-crown',
            noteText: `Included in ${membershipLabel} access`,
            url: cf.url || 'https://www.cult.fit/lp/cult/center',
            btnClass: 'pac-btn-cultfit',
            btnLabel: 'View on Cult.fit'
          });
        }
      });
    }

    // Amenities Grid
    if (studio.amenities && studio.amenities.length > 0) {
      el.modalAmenitiesSection.style.display = 'flex';
      el.modalAmenitiesGrid.innerHTML = studio.amenities.map(a => {
        const icon = AMENITY_ICONS[a] || 'fa-solid fa-check';
        return `
          <div class="amenity-cell">
            <i class="${icon}"></i>
            <span>${escapeHtml(a)}</span>
          </div>
        `;
      }).join('');
    } else {
      el.modalAmenitiesSection.style.display = 'none';
    }

    // Workouts
    if (studio.workouts && studio.workouts.length > 0) {
      el.modalWorkoutsSection.style.display = 'flex';
      el.modalWorkoutsList.innerHTML = studio.workouts.map(w =>
        `<span class="workout-badge">${escapeHtml(w)}</span>`
      ).join('');
    } else {
      el.modalWorkoutsSection.style.display = 'none';
    }

    // About
    if (studio.about) {
      el.modalAboutSection.style.display = 'flex';
      el.modalAboutText.textContent = studio.about;
    } else {
      el.modalAboutSection.style.display = 'none';
    }

    // Gallery
    const galleryItems = (studio.gallery_detailed && studio.gallery_detailed.length > 0)
      ? studio.gallery_detailed.map(g => g.url)
      : (studio.gallery && studio.gallery.length > 0 ? studio.gallery : (studio.image ? [studio.image] : []));

    if (galleryItems.length > 0) {
      el.modalGallerySection.style.display = 'flex';
      el.modalGalleryGrid.innerHTML = galleryItems.map(url => `
        <img class="gallery-photo-thumb" src="${url}" alt="Gallery" loading="lazy" onclick="window.setModalHeroPhoto('${url}')">
      `).join('');
    } else {
      el.modalGallerySection.style.display = 'none';
    }

    // Reviews
    if (studio.reviews && studio.reviews.length > 0) {
      el.modalReviewsSection.style.display = 'flex';
      el.modalReviewsList.innerHTML = studio.reviews.map(r => `
        <div class="review-item-card">
          <div class="review-meta">
            <span>${escapeHtml(r.user_name || 'Fitness Member')}</span>
            <span class="card-rating"><i class="fa-solid fa-star"></i> ${r.star || 5}</span>
          </div>
          <p class="review-text">${escapeHtml(r.message || 'Great fitness center.')}</p>
        </div>
      `).join('');
    } else {
      el.modalReviewsSection.style.display = 'none';
    }

    // Directions Link
    el.modalGoogleMapsLink.href = userCoords
      ? `https://www.google.com/maps/dir/?api=1&origin=${userCoords[0]},${userCoords[1]}&destination=${studio.lat},${studio.lng}`
      : `https://www.google.com/maps/dir/?api=1&destination=${studio.lat},${studio.lng}`;

    el.studioModalBackdrop.classList.add('open');
  }

  function closeModal() {
    if (el.studioModalBackdrop) el.studioModalBackdrop.classList.remove('open');
  }

  // Utilities
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  // Global window handlers
  window.viewStudioDetails = function (id) {
    const s = allStudios.find(item => String(item.id) === String(id));
    if (s) openModal(s);
  };

  window.setModalHeroPhoto = function (src) {
    if (el.modalBannerImg) el.modalBannerImg.src = src;
  };

  window.openLocationSelector = function () {
    openLocationModal();
  };

  window.resetFiltersTrigger = resetAllFilters;

  document.addEventListener('DOMContentLoaded', init);

})();
