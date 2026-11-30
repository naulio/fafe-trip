// Configuration de déploiement.
// SUPABASE_URL et SUPABASE_ANON_KEY : Supabase > Project Settings > API.
// La clé « anon » est publique par conception (protégée par les règles RLS de database.sql).
// NE JAMAIS mettre ici la clé « service_role ».
// Laissez vide pour utiliser uniquement le mode local (données sur cet appareil, non synchronisées).
export const CONFIG = {
  SUPABASE_URL: 'https://dzoyrogrwpwwvoykacyg.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_ZwbMMb7wwfK82RX-G11Hsw_vL5_EmIw',
  SUPABASE_JS_URL: 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm',
  DEFAULTS_URL: './data/defaults.json',
  APP_VERSION: '1.0.0',
};

export function isRemoteConfigured() {
  return /^https:\/\/.+\.supabase\.(co|in)\/?$/.test(CONFIG.SUPABASE_URL) && CONFIG.SUPABASE_ANON_KEY.length > 40;
}
