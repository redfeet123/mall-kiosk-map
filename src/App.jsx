import React, { useState, useEffect, useCallback } from 'react';
import Sidebar from './components/Sidebar';
import FloorMap from './components/FloorMap';
import Legend from './components/Legend';
import AdminApp from './admin/AdminApp';
import './App.css';
import { getKioskScale } from './utils/kioskScale';
import { fetchFloorData } from './services/mapService';
import { isSupabaseConfigured } from './services/supabaseClient';

const FLOORS = ['ground-floor', 'first-floor', 'restaurant-floor'];
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

const FLOOR_LABELS = {
  'ground-floor': 'Ground Floor',
  'first-floor': '1st Floor',
  'restaurant-floor': 'Restaurant Floor',
};

const KioskApp = () => {
  const [selectedStoreId, setSelectedStoreId] = useState(null);
  const [currentTime, setCurrentTime] = useState("");
  const [activeFloor, setActiveFloor] = useState('ground-floor');
  const [floorPayloads, setFloorPayloads] = useState({});
  const [allStores, setAllStores] = useState([]);
  const [showRoute, setShowRoute] = useState(false);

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

  // Fetching Store Data & Timer
  const loadAllFloors = useCallback(() => {
    Promise.all(FLOORS.map(floor => fetchFloorData(floor)))
      .then(payloads => {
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

    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 1000);

    const refreshTimer = isSupabaseConfigured
      ? setInterval(loadAllFloors, REFRESH_INTERVAL_MS)
      : null;

    return () => {
      clearInterval(timer);
      if (refreshTimer) clearInterval(refreshTimer);
    };
  }, [loadAllFloors]);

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
  const selectedFeatureOnFloor = (floorPayloads[activeFloor]?.geojson?.features || [])
    .find(f => f.properties.id === selectedStoreId);
  const selectedTargetName = selectedStoreData?.properties?.name || selectedFeatureOnFloor?.properties?.name;
  const showMultiFloorBanner = Boolean(selectedStoreId && activeFloor !== 'ground-floor' && selectedTargetName);

  return (
    <div className="kiosk-wrapper">
      <section className="map-section" style={{ position: 'relative', width: '100%', height: '100%' }}>

        <div className="floor-switcher">
          {['restaurant-floor', 'first-floor', 'ground-floor'].map(f => (
            <button
              key={f}
              className={`floor-btn ${activeFloor === f ? 'active' : ''}`}
              onClick={() => {
                setActiveFloor(f);
                setSelectedStoreId(null);
                setShowRoute(false);
              }}
            >
              {f === 'ground-floor' ? 'GF' : f === 'first-floor' ? '1F' : 'RF'}
            </button>
          ))}
        </div>

        <div className="canvas-container-wrapper" style={{ width: '100%', height: '100%' }}>
          <FloorMap
            floor={activeFloor}
            floorData={floorPayloads[activeFloor]?.geojson}
            routes={floorPayloads[activeFloor]?.routes}
            selectedId={selectedStoreId}
            onMapClick={handleStoreClick}
            showRoute={showRoute}
          />
        </div>

        {showMultiFloorBanner && (
          <div className="multi-floor-banner" role="status">
            <span className="banner-floor-tag">{FLOOR_LABELS[activeFloor]}</span>
            <span className="banner-text">
              Take the escalator or lift up to reach <strong>{selectedTargetName}</strong>
            </span>
            <button
              type="button"
              className="banner-link-btn"
              onClick={() => {
                setActiveFloor('ground-floor');
                setSelectedStoreId('escalator_up');
                setShowRoute(true);
              }}
            >
              View GF Escalator
            </button>
          </div>
        )}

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
              <span className="category-tag">{selectedStoreData.properties.type}</span>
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
        selectedStoreId={selectedStoreId}
        onStoreSelect={handleStoreClick}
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