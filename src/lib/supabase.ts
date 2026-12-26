import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string

if (!url || !key) {
  // Message explicite : c'est l'erreur de configuration la plus fréquente.
  console.error('Configuration manquante : VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY')
}

// Sans configuration (tests unitaires, CI), createClient('') lèverait une erreur dès
// l'import et ferait tomber tout module qui dépend du client. Une adresse invalide
// garde l'import sûr : les requêtes échouent proprement, l'écran affiche l'erreur.
export const supabase = createClient(url || 'https://config-manquante.invalid', key || 'cle-absente', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { headers: { 'x-application-name': 'sunu-match' } },
})

/** URL de l'endpoint d'upload reprenable (TUS) du Storage. */
export const resumableUploadUrl = `${url}/storage/v1/upload/resumable`
