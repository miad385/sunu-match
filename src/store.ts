import { create } from 'zustand'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'

interface AppState {
  session: Session | null
  loading: boolean
  offlineOwnerId: string | null
  /** Espace courant du sélecteur : 'personal' | 'org:<uuid>' | 'competition:<uuid>' | 'team:<uuid>' */
  spaceKey: string
  setSession: (s: Session | null) => void
  setSpaceKey: (k: string) => void
  init: () => Promise<void>
  signOut: () => Promise<void>
}

export const useApp = create<AppState>((set) => ({
  session: null,
  loading: true,
  offlineOwnerId: localStorage.getItem('sunu.offline.owner'),
  spaceKey: localStorage.getItem('spaceKey') ?? 'personal',
  setSession: (session) => set({ session }),
  setSpaceKey: (k) => {
    localStorage.setItem('spaceKey', k)
    set({ spaceKey: k })
  },
  init: async () => {
    const { data } = await supabase.auth.getSession()
    const remember = (session: Session | null) => {
      if (session) localStorage.setItem('sunu.offline.owner', session.user.id)
      set({ session, loading: false, offlineOwnerId: localStorage.getItem('sunu.offline.owner') })
    }
    remember(data.session)
    supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' && navigator.onLine) localStorage.removeItem('sunu.offline.owner')
      remember(session)
    })
  },
  signOut: async () => {
    localStorage.removeItem('sunu.offline.owner')
    set({ session: null, offlineOwnerId: null })
    await supabase.auth.signOut({ scope: 'local' })
  },
}))
