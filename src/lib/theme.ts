/**
 * Thème de l'app (lot 6A) : clair, sombre ou automatique (suit le téléphone).
 * La préférence vit dans localStorage ; data-theme est posé sur <html> avant le
 * premier affichage par le petit script de index.html, puis tenu à jour ici.
 */
import { useEffect, useState } from 'react'

export type ThemePref = 'auto' | 'light' | 'dark'
export type ThemeMode = 'light' | 'dark'

const KEY = 'sunu.theme'
const EVENT = 'sunu:theme'

/** Préférence enregistrée (« auto » par défaut ou si le stockage est indisponible). */
export function readThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Thème effectif : la préférence, ou celui du système en mode automatique. */
export function resolveTheme(pref: ThemePref, systemDark: boolean): ThemeMode {
  return pref === 'auto' ? (systemDark ? 'dark' : 'light') : pref
}

function systemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
}

/** Applique le thème à la page (attribut, barre du navigateur). */
export function applyTheme(pref: ThemePref = readThemePref()): ThemeMode {
  const mode = resolveTheme(pref, systemDark())
  const root = document.documentElement
  root.dataset.theme = mode
  root.classList.toggle('dark', mode === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', mode === 'dark' ? '#0a0f0d' : '#f4f6f5')
  return mode
}

/** Enregistre la préférence et l'applique tout de suite, dans tous les composants. */
export function setThemePref(pref: ThemePref): void {
  try {
    if (pref === 'auto') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, pref)
  } catch {
    /* stockage indisponible : le choix vaut pour cette visite */
  }
  applyTheme(pref)
  window.dispatchEvent(new CustomEvent(EVENT, { detail: pref }))
}

/** Préférence + thème effectif, à jour si l'utilisateur ou le système change. */
export function useTheme(): { pref: ThemePref; mode: ThemeMode; setPref: (p: ThemePref) => void } {
  const [pref, setPref] = useState<ThemePref>(readThemePref)
  const [mode, setMode] = useState<ThemeMode>(() => resolveTheme(readThemePref(), systemDark()))
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    const sync = () => {
      const p = readThemePref()
      setPref(p)
      setMode(applyTheme(p))
    }
    sync()
    mq?.addEventListener?.('change', sync)
    window.addEventListener(EVENT, sync)
    return () => {
      mq?.removeEventListener?.('change', sync)
      window.removeEventListener(EVENT, sync)
    }
  }, [])
  return { pref, mode, setPref: setThemePref }
}
