import { create } from 'zustand'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'

interface AppState {
  session: Session | null
  loading: boolean
  wifiOnly: boolean
  /** Espace courant du sélecteur : 'personal' | 'org:<uuid>' | 'competition:<uuid>' | 'team:<uuid>' */
  spaceKey: string
  setSession: (s: Session | null) => void
  setWifiOnly: (v: boolean) => void
  setSpaceKey: (k: string) => void
  init: () => Promise<void>
  signOut: () => Promise<void>
}

export const useApp = create<AppState>((set) => ({
  session: null,
  loading: true,
  wifiOnly: localStorage.getItem('wifiOnly') === '1',
  spaceKey: localStorage.getItem('spaceKey') ?? 'personal',
  setSession: (session) => set({ session }),
  setWifiOnly: (v) => {
    localStorage.setItem('wifiOnly', v ? '1' : '0')
    set({ wifiOnly: v })
  },
  setSpaceKey: (k) => {
    localStorage.setItem('spaceKey', k)
    set({ spaceKey: k })
  },
  init: async () => {
    const { data } = await supabase.auth.getSession()
    set({ session: data.session, loading: false })
    supabase.auth.onAuthStateChange((_e, session) => set({ session }))
  },
  signOut: async () => {
    await supabase.auth.signOut()
    set({ session: null })
  },
}))
