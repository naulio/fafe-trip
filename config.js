// Configuration de déploiement.
// SUPABASE_URL et SUPABASE_ANON_KEY : Supabase > Project Settings > API.
// La clé « anon » est publique par conception (protégée par les règles RLS de database.sql).
// NE JAMAIS mettre ici la clé « service_role ».
// Laissez vide pour utiliser uniquement le mode local (données sur cet appareil, non synchronisées).
export const CONFIG = {
  SUPABASE_URL: 'https://dzoyrogrwpwwvoykacyg.supabase.co',
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6b3lyb2dyd3B3d3ZveWthY3lnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwNjgxOTAsImV4cCI6MjExMTY0NDE5MH0.KQJnEkIKhTkgT6U4CkvWgs1FzE6CmBHMSHJwEvhmAlI',
  SUPABASE_JS_URL: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm',
  DEFAULTS_URL: './data/defaults.json',
  APP_VERSION: '1.0.0',
};

export function isRemoteConfigured() {
  return /^https:\/\/.+\.supabase\.(co|in)\/?$/.test(CONFIG.SUPABASE_URL) && CONFIG.SUPABASE_ANON_KEY.length > 40;
}
