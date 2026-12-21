import React, { useEffect, useState, useCallback } from 'react';
import { supabase, isSupabaseConfigured } from '../services/supabaseClient';
import { fetchAdminUnits } from '../services/mapService';
import { snapOrthogonalPath } from '../utils/routeGeometry';
import { getAdminUnitColors } from '../data/brandColors';
import AdminLogin from './AdminLogin';
import UnitEditor from './UnitEditor';
import './Admin.css';

const isWallUnit = (u) => u.type === 'wall' || (u.slug || '').toLowerCase().includes('wall');
const isCorridorUnit = (u) => u.type === 'path';

const getLayerPriority = (u) => {
  if (isWallUnit(u)) return 0;
  if (isCorridorUnit(u)) return 1;
  if (u.type === 'empty') return 2;
  if (u.type === 'service') return 4;
  return 3; // retail, food, fun, banking
};

const getPolygonCenter = (polygon) => {
  const ring = polygon?.[0] || [];
  if (ring.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
};

const normalizeRoutes = (routePoints) => {
  if (!Array.isArray(routePoints) || routePoints.length === 0) return [];
  return Array.isArray(routePoints[0]) ? routePoints : [routePoints];
};

const ROUTE_COLORS = ['#3A6A95', '#1d4ed8', '#7c3aed'];

const CATEGORY_LABELS = {
  retail: 'Fashion',
  food: 'Dining',
  fun: 'Entertainment',
  banking: 'Banking',
  empty: 'Empty',
  service: 'Facility',
};

const FLOORS = [
  { id: 'ground-floor', label: 'GF' },
  { id: 'first-floor', label: '1F' },
  { id: 'restaurant-floor', label: 'RF' },
];

const AdminApp = () => {
  const [session, setSession] = useState(null);
  const [authChecked, setAuthChecked] = useState(!isSupabaseConfigured);
  const [floor, setFloor] = useState('ground-floor');
  const [units, setUnits] = useState([]);
  const [selectedUnit, setSelectedUnit] = useState(null);
  const [routeMode, setRouteMode] = useState(false);
  const [placeMode, setPlaceMode] = useState(false);
  const [showAllPaths, setShowAllPaths] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setAuthChecked(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadUnits = useCallback(async (floorId) => {
    if (!session) return;
    try {
      const rows = await fetchAdminUnits(floorId);
      setError('');
      setUnits(rows);
    } catch (err) {
      setError(err?.message || 'Failed to load units.');
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    fetchAdminUnits(floor)
      .then((rows) => {
        if (active) {
          setError('');
          setUnits(rows);
        }
      })
      .catch((err) => {
        if (active) setError(err?.message || 'Failed to load units.');
      });
    return () => { active = false; };
  }, [floor, session]);

  const handleSvgClick = (e) => {
    if ((!routeMode && !placeMode) || !selectedUnit) return;
    const svg = e.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgPt = pt.matrixTransform(svg.getScreenCTM().inverse());
    const x = Math.round(svgPt.x);
    const y = Math.round(svgPt.y);

    if (placeMode) {
      const box = getPolygonCenter(selectedUnit.polygon);
      const halfW = Math.max(20, Math.round((box.w || 60) / 2));
      const halfH = Math.max(20, Math.round((box.h || 60) / 2));
      setSelectedUnit({
        ...selectedUnit,
        polygon: [[[x - halfW, y - halfH], [x + halfW, y - halfH], [x + halfW, y + halfH], [x - halfW, y + halfH], [x - halfW, y - halfH]]],
      });
      setPlaceMode(false);
      return;
    }

    const existing = Array.isArray(selectedUnit.route_points)
      ? (Array.isArray(selectedUnit.route_points[0]) ? selectedUnit.route_points[0] : selectedUnit.route_points)
      : [];
    const nextPoint = existing.length > 0
      ? (() => {
          const prev = existing[existing.length - 1];
          return Math.abs(y - prev.y) <= Math.abs(x - prev.x)
            ? { x, y: prev.y }
            : { x: prev.x, y };
        })()
      : { x, y };
    setSelectedUnit({ ...selectedUnit, route_points: snapOrthogonalPath([...existing, nextPoint]) });
  };

  const handleAddKiosk = () => {
    setRouteMode(false);
    setPlaceMode(true);
    setSelectedUnit({
      id: null,
      floor_id: floor,
      slug: `kiosk-${Date.now().toString().slice(-4)}`,
      name: 'NEW KIOSK',
      type: 'retail',
      description: '',
      logo_url: null,
      brand_color: null,
      polygon: [[[900, 500], [960, 500], [960, 560], [900, 560], [900, 500]]],
      route_points: [],
    });
  };

  const editableUnits = units.filter((u) => !isCorridorUnit(u) && !isWallUnit(u));

  // Merge unsaved/edited selectedUnit into map preview and paint back-to-front
  // (walls -> corridors -> empty -> stores -> services, smaller units on top).
  const mapUnits = [...units.map((u) => (selectedUnit?.id && u.id === selectedUnit.id ? selectedUnit : u))];
  if (selectedUnit && !selectedUnit.id) {
    mapUnits.push(selectedUnit);
  }
  mapUnits.sort((a, b) => {
    const diff = getLayerPriority(a) - getLayerPriority(b);
    if (diff !== 0) return diff;
    const ca = getPolygonCenter(a.polygon);
    const cb = getPolygonCenter(b.polygon);
    return (cb.w * cb.h) - (ca.w * ca.h);
  });

  if (!isSupabaseConfigured) {
    return (
      <div className="admin-shell">
        <header className="admin-topbar">
          <h1>Mall Kiosk Admin</h1>
          <a href="/" className="admin-link-btn">Back to Kiosk</a>
        </header>
        <div className="admin-login-wrap">
          <div className="admin-login-card">
            <h2>Supabase Not Configured</h2>
            <p>
              Copy <code>.env.example</code> to <code>.env</code>, add your{' '}
              <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>,
              run <code>supabase/schema.sql</code>, and restart the dev server.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!authChecked) {
    return <div className="admin-shell"><div className="admin-login-wrap">Loading...</div></div>;
  }

  if (!session) {
    return (
      <div className="admin-shell">
        <header className="admin-topbar">
          <h1>Mall Kiosk Admin</h1>
          <a href="/" className="admin-link-btn">Back to Kiosk</a>
        </header>
        <AdminLogin onLogin={setSession} />
      </div>
    );
  }

  const activeRoutes = normalizeRoutes(selectedUnit?.route_points);

  return (
    <div className="admin-shell">
      <header className="admin-topbar">
        <div className="admin-topbar-brand">
          <img
            src="/assets/logos/north-walk-logo.png"
            alt="The North Walk"
            className="admin-topbar-logo"
          />
          <h1>Store Admin</h1>
        </div>
        <div className="admin-topbar-actions">
          <span>{session.user.email}</span>
          <a href="/" className="admin-link-btn">View Kiosk</a>
          <button
            type="button"
            className="admin-btn"
            onClick={() => supabase.auth.signOut()}
          >
            Sign Out
          </button>
        </div>
      </header>

      {error && <div className="admin-error" style={{ margin: 12 }}>{error}</div>}

      <div className="admin-main">
        <aside className="admin-sidebar">
          <div className="admin-floor-tabs">
            {FLOORS.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`admin-floor-tab ${floor === f.id ? 'active' : ''}`}
                onClick={() => {
                  setFloor(f.id);
                  setSelectedUnit(null);
                  setRouteMode(false);
                  setPlaceMode(false);
                }}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div style={{ padding: '10px 10px 0' }}>
            <button type="button" className="admin-btn admin-btn-primary" style={{ width: '100%' }} onClick={handleAddKiosk}>
              + Add New Kiosk / Unit
            </button>
          </div>
          <div className="admin-unit-list">
            {editableUnits.map((u) => (
              <button
                key={u.id}
                type="button"
                className={`admin-unit-row ${selectedUnit?.id === u.id ? 'selected' : ''}`}
                onClick={() => { setSelectedUnit(u); setRouteMode(false); setPlaceMode(false); }}
              >
                <span style={{ fontWeight: 600, fontSize: 13 }}>{u.name}</span>
                <span className={`admin-badge ${u.type}`}>{CATEGORY_LABELS[u.type] || u.type}</span>
              </button>
            ))}
          </div>
        </aside>

        <section className="admin-canvas-pane">
          <div className="admin-canvas-hint">
            <span>
              {placeMode
                ? 'Placement mode: click anywhere on the floor map to place the new kiosk.'
                : routeMode
                  ? 'Route mode: click along the corridor to add waypoints.'
                  : 'Click any unit on the map to select and edit it.'}
            </span>
            <button
              type="button"
              className={`admin-btn ${showAllPaths ? 'admin-btn-primary' : ''}`}
              onClick={() => setShowAllPaths((v) => !v)}
            >
              {showAllPaths ? 'Hide All Paths' : 'Show All Paths'}
            </button>
          </div>
          <svg
            className="admin-svg-map"
            viewBox="170 295 1580 480"
            onClick={handleSvgClick}
          >
            {mapUnits.map((u) => {
              const pts = (u.polygon?.[0] || []).map(([x, y]) => `${x},${y}`).join(' ');
              const key = u.id || 'draft-unit';
              const isSelected = selectedUnit && (u.id ? selectedUnit.id === u.id : !selectedUnit.id);
              const wall = isWallUnit(u);
              const corridor = isCorridorUnit(u);
              const brandVisual = getAdminUnitColors(u.slug, u.type, u.brand_color);
              const fill =
                wall ? '#f7f4ec'
                  : corridor ? '#e6e2d8'
                    : brandVisual.fill;
              const stroke =
                isSelected ? '#0f172a'
                  : wall ? '#cbd5e1'
                    : corridor ? '#d4cfc4'
                      : brandVisual.stroke;
              const center = getPolygonCenter(u.polygon);
              const iconName = u.icon === 'lift' ? 'elevator' : (u.icon === 'stair' ? 'stairs' : u.icon);
              const showIcon = Boolean(iconName) && center.w >= 25 && center.h >= 25;
              const iconSize = Math.min(34, Math.min(center.w, center.h) * 0.72);
              const showLabel = !wall && !corridor && !showIcon && center.w > 25 && center.h > 20;
              const fontSize = Math.max(9, Math.min(14, center.w / Math.max((u.name || '').length * 0.65, 4)));

              return (
                <g
                  key={key}
                  style={{ cursor: (wall || corridor || routeMode || placeMode) ? 'crosshair' : 'pointer' }}
                  onClick={(ev) => {
                    if (routeMode || placeMode || wall || corridor) return;
                    ev.stopPropagation();
                    setSelectedUnit(u);
                  }}
                >
                  <polygon
                    points={pts}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isSelected ? 4 : (wall || corridor ? 1.5 : 2.8)}
                  />
                  {showIcon && (
                    <image
                      href={`/assets/icons/${iconName}.svg`}
                      x={center.x - iconSize / 2}
                      y={center.y - iconSize / 2}
                      width={iconSize}
                      height={iconSize}
                      style={{ pointerEvents: 'none' }}
                    />
                  )}
                  {showLabel && (
                    <text
                      x={center.x}
                      y={center.y}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={fontSize}
                      fontWeight={u.type === 'empty' ? '500' : '700'}
                      fill={u.type === 'empty' ? '#64748b' : '#0f172a'}
                      style={{ pointerEvents: 'none', userSelect: 'none' }}
                    >
                      {u.name}
                    </text>
                  )}
                </g>
              );
            })}
            {showAllPaths && units.map((u) => {
              if (selectedUnit?.id && u.id === selectedUnit.id) return null;
              const paths = normalizeRoutes(u.route_points);
              return paths.map((path, rIdx) => (
                <polyline
                  key={`bg-route-${u.id}-${rIdx}`}
                  points={path.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="#94a3b8"
                  strokeWidth="2.5"
                  strokeDasharray="6 6"
                  opacity="0.65"
                  style={{ pointerEvents: 'none' }}
                />
              ));
            })}
            {activeRoutes.map((path, rIdx) => {
              const stroke = ROUTE_COLORS[rIdx % ROUTE_COLORS.length];
              return (
                <g key={`active-route-${rIdx}`} style={{ pointerEvents: 'none' }}>
                  <polyline
                    points={path.map((p) => `${p.x},${p.y}`).join(' ')}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="4.5"
                    strokeDasharray="8 6"
                  />
                  {path.map((p, idx) => (
                    <circle key={idx} cx={p.x} cy={p.y} r="6" fill={stroke} />
                  ))}
                </g>
              );
            })}
          </svg>
        </section>

        <UnitEditor
          unit={selectedUnit}
          actorEmail={session.user.email}
          routeMode={routeMode}
          placeMode={placeMode}
          onToggleRouteMode={() => { setPlaceMode(false); setRouteMode((v) => !v); }}
          onTogglePlaceMode={() => { setRouteMode(false); setPlaceMode((v) => !v); }}
          onUnitChange={setSelectedUnit}
          onSaved={(saved) => {
            setSelectedUnit(saved);
            loadUnits(floor);
          }}
          onDeleted={() => {
            setSelectedUnit(null);
            setRouteMode(false);
            setPlaceMode(false);
            loadUnits(floor);
          }}
          onCancelDraft={() => {
            setSelectedUnit(null);
            setRouteMode(false);
            setPlaceMode(false);
          }}
        />
      </div>
    </div>
  );
};

export default AdminApp;
