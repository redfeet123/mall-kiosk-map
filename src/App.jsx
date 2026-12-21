import React, { useState, useEffect, useCallback, useRef } from 'react';
import Sidebar from './components/Sidebar';
import FloorMap from './components/FloorMap';
import Legend from './components/Legend';
import AdminApp from './admin/AdminApp';
import './App.css';
import { getKioskScale } from './utils/kioskScale';
import { fetchFloorData } from './services/mapService';
import { supabase, isSupabaseConfigured } from './services/supabaseClient';

const FLOORS = ['ground-floor', 'first-floor', 'restaurant-floor'];
const REFRESH_INTERVAL_MS = 30 * 1000; // Check for admin updates every 30s (no-op if unchanged)
const IDLE_RESET_MS = 60 * 1000;       // Reset map, floor, and sidebar after 60s of inactivity
const DEPLOY_CHECK_MS = 60 * 1000;     // Check for new Netlify deploys every 60s

const KioskApp = () => {
  const [selectedStoreId, setSelectedStoreId] = useState(null);
  const [currentTime, setCurrentTime] = useState("");
  const [currentDate, setCurrentDate] = useState("");
  const [activeFloor, setActiveFloor] = useState('ground-floor');
  const [floorPayloads, setFloorPayloads] = useState({});
  const [allStores, setAllStores] = useState([]);
  const [showRoute, setShowRoute] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const lastPayloadHashRef = useRef('');

  // Scaling Logic for Kiosk Resolution
  useEffect(() => {
    // Fit the 1920x1080 design into any landscape screen without clipping.
    // The wrapper's logical size fills the whole window after scaling.
    const handleScaling = () => {
      const scale = getKioskScale();

      const wrapper = document.querySelector('.kiosk-wrapper');
      if (wrapper) {
        wrapper.style.transform = `scale(${scale})`;
        wrapper.style.transformOrigin = 'top left';
        wrapper.style.width = `${window.innerWidth / scale}px`;
        wrapper.style.height = `${window.innerHeight / scale}px`;
      }
    };

    window.addEventListener('resize', handleScaling);
    document.addEventListener('fullscreenchange', handleScaling);
    document.addEventListener('webkitfullscreenchange', handleScaling);
    handleScaling();

    // Auto-enter fullscreen on first tap for old Android / kiosk browsers
    const requestKioskFullscreen = () => {
      const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
      if (isFs) return;
      const el = document.documentElement;
      const fn = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
      if (typeof fn === 'function') {
        try {
          const res = fn.call(el);
          if (res && typeof res.then === 'function') {
            res.then(() => {
              window.screen?.orientation?.lock?.('landscape')?.catch?.(() => {});
            }).catch(() => {});
          }
        } catch {
          // Ignore browsers that disallow programmatic fullscreen
        }
      }
    };

    // Attempt fullscreen immediately on load (succeeds in permissive kiosk WebViews);
    // standard browsers silently reject until the first tap below.
    requestKioskFullscreen();

    // Use capture phase on click/touchend so OrbitControls or stopPropagation can't block it,
    // and desktop/Android Chrome recognize it as a trusted user activation for requestFullscreen.
    document.addEventListener('click', requestKioskFullscreen, true);
    document.addEventListener('touchend', requestKioskFullscreen, { capture: true, passive: true });

    return () => {
      window.removeEventListener('resize', handleScaling);
      document.removeEventListener('fullscreenchange', handleScaling);
      document.removeEventListener('webkitfullscreenchange', handleScaling);
      document.removeEventListener('click', requestKioskFullscreen, true);
      document.removeEventListener('touchend', requestKioskFullscreen, true);
    };
  }, []);

  // Fetching Store Data & Auto-Sync when admin changes anything
  const loadAllFloors = useCallback(() => {
    Promise.all(FLOORS.map(floor => fetchFloorData(floor)))
      .then(payloads => {
        // Skip state updates when nothing changed so polling never flickers the map
        const hash = JSON.stringify(payloads.map(p => ({ g: p.geojson, r: p.routes })));
        if (hash === lastPayloadHashRef.current) return;
        lastPayloadHashRef.current = hash;

        const nextPayloads = {};
        let combined = [];
        payloads.forEach((payload, index) => {
          const floorName = FLOORS[index];
          nextPayloads[floorName] = payload;
          const features = (payload.geojson?.features || [])
            .filter(f => {
              const type = f.properties.type;
              const id = f.properties.id.toLowerCase();
              const isValidType = (type === 'retail' || type === 'food' || type === 'fun' || type === 'banking');
              const isNotPlaceholder = !id.includes('e-shop') && !id.includes('wall') && !id.includes('corridor');
              return isValidType && isNotPlaceholder;
            })
            .map(f => ({
              ...f,
              properties: { ...f.properties, floor: floorName }
            }));
          combined = [...combined, ...features];
        });

        const uniqueStoresMap = new Map();
        combined.forEach(store => {
          const id = store.properties.id;
          if (!uniqueStoresMap.has(id)) {
            uniqueStoresMap.set(id, store);
          }
        });

        setFloorPayloads(nextPayloads);
        setAllStores(Array.from(uniqueStoresMap.values()));
      })
      .catch(err => console.error("Error loading master store list:", err));
  }, []);

  useEffect(() => {
    loadAllFloors();

    const updateClock = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      setCurrentDate(now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase());
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);

    const refreshTimer = isSupabaseConfigured
      ? setInterval(loadAllFloors, REFRESH_INTERVAL_MS)
      : null;

    // Instant refresh via Supabase Realtime when units change in /admin
    let realtimeChannel = null;
    if (isSupabaseConfigured && supabase) {
      realtimeChannel = supabase
        .channel('kiosk-units-live')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'units' }, () => {
          loadAllFloors();
        })
        .subscribe();
    }

    return () => {
      clearInterval(timer);
      if (refreshTimer) clearInterval(refreshTimer);
      if (realtimeChannel && supabase) {
        supabase.removeChannel(realtimeChannel);
      }
    };
  }, [loadAllFloors]);

  // Idle auto-reset: return to Ground Floor, default camera, and clean sidebar after 60s of inactivity
  useEffect(() => {
    let idleTimer = null;

    const resetKioskView = () => {
      setActiveFloor('ground-floor');
      setSelectedStoreId(null);
      setShowRoute(false);
      setResetSignal(n => n + 1);
    };

    const bumpIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(resetKioskView, IDLE_RESET_MS);
    };

    const events = ['pointerdown', 'touchstart', 'wheel', 'keydown', 'click'];
    events.forEach(evt => window.addEventListener(evt, bumpIdleTimer, { passive: true, capture: true }));
    bumpIdleTimer();

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      events.forEach(evt => window.removeEventListener(evt, bumpIdleTimer, true));
    };
  }, []);

  // Auto-reload when a new Netlify build is deployed (production builds only)
  useEffect(() => {
    const currentScript = document.querySelector('script[type="module"][src*="/assets/"]')?.getAttribute('src');
    if (!currentScript) return; // Skip during local Vite dev

    const checkForNewDeploy = async () => {
      try {
        const res = await fetch(`/?_t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const html = await res.text();
        const match = html.match(/src="(\/assets\/[^"]+\.js)"/);
        if (match && match[1] && match[1] !== currentScript) {
          window.location.reload();
        }
      } catch {
        // Offline — stay on current cached bundle
      }
    };

    const deployTimer = setInterval(checkForNewDeploy, DEPLOY_CHECK_MS);
    return () => clearInterval(deployTimer);
  }, []);

  const handleFloorChange = useCallback((nextFloor) => {
    setActiveFloor(nextFloor);
    setSelectedStoreId(null);
    setShowRoute(false);
  }, []);

  const handleStoreClick = (id) => {
    if (!id) {
      setSelectedStoreId(null);
      setShowRoute(false);
      return;
    }

    const store = allStores.find(s => s.properties.id === id);

    if (store) {
      const targetFloor = store.properties.floor;
      setActiveFloor(targetFloor);
      setSelectedStoreId(id);
      setShowRoute(false);
    } else {
      setSelectedStoreId(id);
      setShowRoute(true);
    }
  };

  const selectedStoreData = allStores.find(s => s.properties.id === selectedStoreId);
  const CATEGORY_LABELS = { retail: 'Fashion', food: 'Dining', fun: 'Entertainment', banking: 'Banking' };
  const FLOOR_LABELS = { 'ground-floor': 'Ground Floor', 'first-floor': 'First Floor', 'restaurant-floor': 'Restaurant Floor' };

  return (
    <div className="kiosk-wrapper">
      <section className="map-section" style={{ position: 'relative', width: '100%', height: '100%' }}>

        <div className="floor-switcher" role="group" aria-label="Select Mall Floor">
          {['restaurant-floor', 'first-floor', 'ground-floor'].map(f => (
            <button
              key={f}
              type="button"
              className={`floor-btn ${activeFloor === f ? 'active' : ''}`}
              onClick={() => handleFloorChange(f)}
            >
              <span className="floor-btn-code">
                {f === 'ground-floor' ? 'GF' : f === 'first-floor' ? '1F' : 'RF'}
              </span>
              <span className="floor-btn-sub">
                {f === 'ground-floor' ? 'Ground' : f === 'first-floor' ? 'First' : 'Dining'}
              </span>
            </button>
          ))}
        </div>

        <div className="canvas-container-wrapper" style={{ width: '100%', height: '100%' }}>
          <FloorMap
            floor={activeFloor}
            floorPayloads={floorPayloads}
            floorData={floorPayloads[activeFloor]?.geojson}
            routes={floorPayloads[activeFloor]?.routes}
            selectedId={selectedStoreId}
            onMapClick={handleStoreClick}
            onFloorChange={handleFloorChange}
            showRoute={showRoute}
            resetSignal={resetSignal}
          />
        </div>

        <div className="map-overlay-title" style={{ pointerEvents: 'none' }}>THE NORTH WALK</div>
        <Legend />

        {selectedStoreId && selectedStoreData && (
          <div className="store-details-panel">
            <button className="close-panel-btn" onClick={() => { setSelectedStoreId(null); setShowRoute(false); }}>×</button>

            <div className="panel-header">
              <div className="panel-logo-bg">
                <img
                  src={selectedStoreData.properties.logo_url || `/assets/logos/${selectedStoreId.replace(/-[0-9]$/, '')}.png`}
                  onError={(e) => e.target.src = '/assets/logos/default.png'}
                  alt="logo"
                />
              </div>
              <h2>{selectedStoreData.properties.name}</h2>
              <div className="panel-meta-tags">
                <span className={`category-tag ${selectedStoreData.properties.type}`}>
                  {CATEGORY_LABELS[selectedStoreData.properties.type] || selectedStoreData.properties.type}
                </span>
                <span className="floor-meta-tag">
                  {FLOOR_LABELS[selectedStoreData.properties.floor] || FLOOR_LABELS[activeFloor]}
                </span>
              </div>
            </div>

            <div className="panel-body">
              <p className="description-text">
                {selectedStoreData.properties.description || (() => {
                  const type = selectedStoreData.properties.type;
                  const name = selectedStoreData.properties.name;
                  const floor = activeFloor.replace('-', ' ');
                  
                  if (type === 'food') {
                    return `Experience delicious dining at ${name}. Visit us on the ${floor}.`;
                  } else if (type === 'fun') {
                    return `Enjoy exciting entertainment at ${name}. Visit us on the ${floor}.`;
                  } else if (type === 'banking') {
                    return `Banking services available at ${name}. Visit us on the ${floor}.`;
                  } else {
                    return `Experience premium shopping at ${name}. Visit us on the ${floor}.`;
                  }
                })()}
              </p>
            </div>

            <div className="panel-footer">
              {!showRoute ? (
                <button className="btn-directions" onClick={() => setShowRoute(true)}>
                  GET DIRECTIONS
                </button>
              ) : (
                <button className="btn-clear" onClick={() => setShowRoute(false)}>
                  CLEAR ROUTE
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <Sidebar
        stores={allStores}
        time={currentTime}
        date={currentDate}
        selectedStoreId={selectedStoreId}
        onStoreSelect={handleStoreClick}
        resetSignal={resetSignal}
      />
    </div>
  );
};

const App = () => {
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')) {
    return <AdminApp />;
  }
  return <KioskApp />;
};

export default App;