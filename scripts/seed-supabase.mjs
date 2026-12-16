/**
 * One-time idempotent seed script to migrate existing floor JSONs,
 * navigation routes, and store logos into Supabase.
 *
 * Usage:
 *   VITE_SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed-supabase.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { DEFAULT_NAVIGATION_DATA } from '../src/data/defaultNavigation.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false },
});

const FLOORS = [
  { id: 'ground-floor', label: 'GF', title: 'Ground Floor', sort_order: 1 },
  { id: 'first-floor', label: '1F', title: 'First Floor', sort_order: 2 },
  { id: 'restaurant-floor', label: 'RF', title: 'Restaurant Floor', sort_order: 3 },
];

async function uploadLogos() {
  const logosDir = path.resolve('public/assets/logos');
  const files = fs.readdirSync(logosDir).filter((f) => /\.(png|svg|webp|jpg)$/i.test(f));
  const urlBySlug = new Map();

  for (const file of files) {
    const slug = file.replace(/\.[^.]+$/, '');
    const buffer = fs.readFileSync(path.join(logosDir, file));
    const ext = path.extname(file).slice(1).toLowerCase();
    const contentType = ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;

    const { error } = await supabase.storage
      .from('logos')
      .upload(file, buffer, { contentType, upsert: true });

    if (error) {
      console.warn(`Logo upload failed for ${file}:`, error.message);
      continue;
    }

    const { data } = supabase.storage.from('logos').getPublicUrl(file);
    urlBySlug.set(slug, data.publicUrl);
  }

  return urlBySlug;
}

async function seed() {
  console.log('1/3 Upserting floors...');
  const { error: floorErr } = await supabase
    .from('floors')
    .upsert(FLOORS, { onConflict: 'id' });
  if (floorErr) throw floorErr;

  console.log('2/3 Uploading logos...');
  const logoUrls = await uploadLogos();

  console.log('3/3 Upserting units and routes...');
  for (const floor of FLOORS) {
    const jsonPath = path.resolve(`public/assets/maps/${floor.id}.json`);
    const geojson = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const floorRoutes = DEFAULT_NAVIGATION_DATA[floor.id] || {};

    const rows = geojson.features.map((f) => {
      const p = f.properties;
      const cleanSlug = p.id.replace(/-[0-9]$/, '');
      return {
        floor_id: floor.id,
        slug: p.id,
        name: p.name || p.id,
        type: p.type,
        icon: p.icon || null,
        description: p.description || null,
        logo_url: logoUrls.get(p.id) || logoUrls.get(cleanSlug) || null,
        polygon: f.geometry.coordinates,
        route_points: floorRoutes[p.id] || null,
        updated_by: 'seed-script',
      };
    });

    const { error: unitErr } = await supabase
      .from('units')
      .upsert(rows, { onConflict: 'floor_id,slug' });
    if (unitErr) throw unitErr;

    console.log(`  Seeded ${rows.length} units for ${floor.id}`);
  }

  console.log('Done!');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

