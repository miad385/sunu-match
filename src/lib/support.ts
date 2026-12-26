/**
 * Contact d'aide pendant l'alpha, réglé par variables d'environnement Netlify
 * (aucune coordonnée personnelle dans le dépôt) :
 * VITE_SUPPORT_WHATSAPP = numéro international sans « + » ni espaces ; VITE_SUPPORT_EMAIL.
 */
export function supportUrl(context = ''): string | null {
  const wa = String(import.meta.env.VITE_SUPPORT_WHATSAPP ?? '').replace(/\D/g, '')
  const text = `Bonjour SUNU MATCH, j’ai besoin d’aide${context ? ` (${context})` : ''} : `
  if (wa.length >= 8) return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`
  const mail = String(import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim()
  if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) {
    return `mailto:${mail}?subject=${encodeURIComponent('Aide SUNU MATCH')}&body=${encodeURIComponent(text)}`
  }
  return null
}
