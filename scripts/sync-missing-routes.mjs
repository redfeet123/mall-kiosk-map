/**
 * Safely backfill missing `route_points` in Supabase from DEFAULT_NAVIGATION_DATA
 * without overwriting any store names, logos, or routes already edited in /admin.
 *
 * Usage:
 *   node --env-file=.env scripts/sync-missing-routes.mjs
 */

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

const { data: units, error } = await supabase
  .from('units')
  .select('id, floor_id, slug, route_points');

if (error) {
  console.error('Failed to fetch units:', error.message);
  process.exit(1);
}

let updated = 0;
for (const u of units) {
  const hasRoute = Array.isArray(u.route_points) && u.route_points.length > 0;
  const fallback = DEFAULT_NAVIGATION_DATA[u.floor_id]?.[u.slug];
  if (!hasRoute && fallback) {
    const { error: upErr } = await supabase
      .from('units')
      .update({ route_points: fallback })
      .eq('id', u.id);
    if (upErr) {
      console.error(`Failed updating ${u.floor_id}/${u.slug}:`, upErr.message);
    } else {
      updated += 1;
    }
  }
}

console.log(`Synced missing routes for ${updated} units.`);

