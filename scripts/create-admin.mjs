/**
 * Create a confirmed staff user in Supabase Auth.
 *
 * Usage:
 *   node --env-file=.env scripts/create-admin.mjs <username-or-email> <password>
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const [rawUser, password] = process.argv.slice(2);

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in environment.');
  process.exit(1);
}
if (!rawUser || !password) {
  console.error('Usage: node --env-file=.env scripts/create-admin.mjs <username-or-email> <password>');
  process.exit(1);
}

const email = rawUser.includes('@') ? rawUser.trim() : `${rawUser.trim()}@northwalk.local`;
const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false },
});

const { data, error } = await supabase.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});

if (error) {
  console.error('Failed to create user:', error.message);
  process.exit(1);
}

console.log(`Created confirmed admin user: ${data.user.email} (id: ${data.user.id})`);

