import { supabase, isSupabaseConfigured } from './supabaseClient';
import { DEFAULT_NAVIGATION_DATA } from '../data/defaultNavigation';

const CACHE_PREFIX = 'kiosk_floor_cache_v1_';

/**
 * Convert Supabase `units` rows into the GeoJSON FeatureCollection + routes map
 * expected by `App.jsx`, `Sidebar.jsx`, and `FloorMap.jsx`.
 *
 * @param {string} floorId
 * @param {Array<object>} rows
 * @returns {{ geojson: object, routes: Record<string, any> }}
 */
export function rowsToFloorPayload(floorId, rows) {
  const routes = {};
  const features = rows.map((row) => {
    if (row.route_points) {
      routes[row.slug] = row.route_points;
    }
    return {
      type: 'Feature',
      properties: {
        dbId: row.id,
        id: row.slug,
        name: row.name,
        type: row.type,
        icon: row.icon || undefined,
        description: row.description || undefined,
        logo_url: row.logo_url || undefined,
        brand_color: row.brand_color || undefined,
      },
      geometry: {
        type: 'Polygon',
        coordinates: row.polygon,
      },
    };
  });

  return {
    geojson: {
      type: 'FeatureCollection',
      metadata: { viewBox: '0 0 1920 1080', floorId },
      features,
    },
    routes,
  };
}

function readCache(floorId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${floorId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(floorId, payload) {
  try {
    localStorage.setItem(`${CACHE_PREFIX}${floorId}`, JSON.stringify(payload));
  } catch {
    // Ignore quota / privacy mode errors
  }
}

/**
 * Load floor GeoJSON + navigation routes with 3-tier resilience:
 * 1. Supabase (live) -> updates localStorage cache
 * 2. localStorage cache (offline fallback)
 * 3. Bundled static /assets/maps/<floorId>.json + DEFAULT_NAVIGATION_DATA
 *
 * @param {string} floorId
 * @returns {Promise<{ geojson: object, routes: Record<string, any>, source: string }>}
 */
export async function fetchFloorData(floorId) {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('units')
        .select('*')
        .eq('floor_id', floorId)
        .order('slug', { ascending: true });

      if (error) throw error;
      if (data && data.length > 0) {
        const payload = rowsToFloorPayload(floorId, data);
        writeCache(floorId, payload);
        return { ...payload, source: 'supabase' };
      }
    } catch (err) {
      console.warn(`[mapService] Supabase fetch failed for ${floorId}, falling back:`, err?.message || err);
    }

    const cached = readCache(floorId);
    if (cached) {
      return { ...cached, source: 'cache' };
    }
  }

  const res = await fetch(`/assets/maps/${floorId}.json`);
  if (!res.ok) {
    throw new Error(`Failed to load static map for ${floorId}: HTTP ${res.status}`);
  }
  const geojson = await res.json();
  return {
    geojson,
    routes: DEFAULT_NAVIGATION_DATA[floorId] || {},
    source: 'static',
  };
}

/**
 * Fetch raw unit rows for the /admin portal.
 * @param {string} floorId
 */
export async function fetchAdminUnits(floorId) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const { data, error } = await supabase
    .from('units')
    .select('*')
    .eq('floor_id', floorId)
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

/**
 * Upload a store logo file to Supabase Storage `logos` bucket and return its public URL.
 * @param {string} slug
 * @param {File} file
 */
export async function uploadStoreLogo(slug, file) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const ext = (file.name.split('.').pop() || 'png').toLowerCase();
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const filePath = `${safeSlug}-${Date.now()}.${ext}`;

  const { error } = await supabase.storage
    .from('logos')
    .upload(filePath, file, { contentType: file.type || 'image/png', upsert: true });
  if (error) throw error;

  const { data } = supabase.storage.from('logos').getPublicUrl(filePath);
  return data.publicUrl;
}

/**
 * Create or update a unit and record an audit log entry.
 * @param {object} unit
 * @param {string} actorEmail
 * @param {object|null} beforeData
 */
export async function saveAdminUnit(unit, actorEmail, beforeData = null) {
  if (!supabase) throw new Error('Supabase is not configured.');
  const payload = {
    floor_id: unit.floor_id,
    slug: unit.slug.trim().toLowerCase(),
    name: unit.name.trim(),
    type: unit.type,
    icon: unit.icon || null,
    description: unit.description?.trim() || null,
    logo_url: unit.logo_url || null,
    brand_color: unit.brand_color?.trim() || null,
    polygon: unit.polygon,
    route_points: unit.route_points || null,
    updated_by: actorEmail,
  };

  const persistRow = async (rowPayload) => {
    if (unit.id) {
      return supabase
        .from('units')
        .update(rowPayload)
        .eq('id', unit.id)
        .select()
        .single();
    }
    return supabase
      .from('units')
      .insert(rowPayload)
      .select()
      .single();
  };

  let { data: saved, error } = await persistRow(payload);

  // Gracefully support Supabase DBs where `brand_color` migration hasn't been run yet
  if (error && /brand_color/i.test(error.message || '')) {
    const legacyPayload = { ...payload };
    delete legacyPayload.brand_color;
    ({ data: saved, error } = await persistRow(legacyPayload));
  }
  if (error) throw error;

  await supabase.from('audit_logs').insert({
    unit_id: saved.id,
    action: unit.id ? (unit.type === 'empty' ? 'mark_empty' : 'update') : 'create',
    actor_email: actorEmail,
    before_data: beforeData,
    after_data: saved,
  });

  return saved;
}

/**
 * Delete a custom unit (e.g. a temporary gully kiosk) and log the deletion.
 * @param {object} unit
 * @param {string} actorEmail
 */
export async function deleteAdminUnit(unit, actorEmail) {
  if (!supabase) throw new Error('Supabase is not configured.');
  await supabase.from('audit_logs').insert({
    unit_id: unit.id,
    action: 'delete',
    actor_email: actorEmail,
    before_data: unit,
    after_data: null,
  });
  const { error } = await supabase.from('units').delete().eq('id', unit.id);
  if (error) throw error;
}

