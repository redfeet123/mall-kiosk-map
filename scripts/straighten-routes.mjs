/**
 * Straighten all existing `route_points` in Supabase to exact 90-degree
 * orthogonal corridor segments.
 *
 * Usage:
 *   node --env-file=.env scripts/straighten-routes.mjs
 */

import { createClient } from '@supabase/supabase-js';
import { snapRoutes } from '../src/utils/routeGeometry.js';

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
  if (!Array.isArray(u.route_points) || u.route_points.length === 0) continue;
  const snapped = snapRoutes(u.route_points);
  if (JSON.stringify(snapped) !== JSON.stringify(u.route_points)) {
    const { error: upErr } = await supabase
      .from('units')
      .update({ route_points: snapped })
      .eq('id', u.id);
    if (upErr) {
      console.error(`Failed updating ${u.floor_id}/${u.slug}:`, upErr.message);
    } else {
      updated += 1;
    }
  }
}

console.log(`Straightened ${updated} routes in Supabase.`);

