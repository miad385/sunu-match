export type UploadMode = 'wifi' | 'mobile' | 'manual'
type Connection = EventTarget & { type?: string; saveData?: boolean }
const key = 'sunu.upload.mode'

/** Lit le choix persistant d’envoi. Sans API type réseau (PC/Safari), évite de bloquer en Wi-Fi seul. */
export function readUploadMode(): UploadMode {
  const value = localStorage.getItem(key)
  if (value === 'wifi' || value === 'mobile' || value === 'manual') return value
  if (localStorage.getItem('wifiOnly') !== null) {
    return localStorage.getItem('wifiOnly') === '0' ? 'mobile' : 'wifi'
  }
  return connection()?.type ? 'wifi' : 'mobile'
}

/** Enregistre la politique qui s’applique immédiatement à la file de cet appareil. */
export function setUploadMode(mode: UploadMode) {
  localStorage.setItem(key, mode)
  window.dispatchEvent(new Event('sunu-upload-policy'))
}

/** Donne le signal réseau disponible dans le navigateur. */
export function connection() {
  return (navigator as Navigator & { connection?: Connection }).connection
}

/** Décide si les données vidéo peuvent être envoyées maintenant. */
export function uploadAllowed(mode: UploadMode, online: boolean, type?: string, saveData?: boolean, manual = false) {
  if (!online) return false
  if (mode === 'manual') return manual
  if (mode === 'mobile') return true
  return !saveData && (type === 'wifi' || type === 'ethernet')
}

/** Vérifie la condition réseau et le consentement en cours. */
export function canUpload(manual = false) {
  const c = connection()
  return uploadAllowed(readUploadMode(), navigator.onLine, c?.type, c?.saveData, manual)
}
