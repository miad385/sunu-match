import { beforeEach, describe, expect, it, vi } from 'vitest'

// Client Supabase factice : on enregistre chaque appel pour vérifier le routage.
const calls: { rpc: string[]; invoke: string[] } = { rpc: [], invoke: [] }
let isSuperAdmin = false
let rpcErrors: Record<string, { message: string } | null> = {}

vi.mock('../src/lib/supabase', () => {
  const jobsQuery = {
    select: () => jobsQuery,
    eq: () => jobsQuery,
    in: () => jobsQuery,
    limit: async () => ({ data: [] }),
  }
  return {
    supabase: {
      rpc: async (name: string) => {
        calls.rpc.push(name)
        if (name === 'is_super_admin') return { data: isSuperAdmin, error: null }
        if (rpcErrors[name]) return { data: null, error: rpcErrors[name] }
        return { data: 628, error: null }
      },
      from: () => jobsQuery,
      functions: {
        invoke: async (name: string) => {
          calls.invoke.push(name)
          return { data: { ok: true, remoteId: 'rp-1', runpodStatus: 'IN_QUEUE' }, error: null }
        },
      },
    },
  }
})

const store = new Map<string, string>()
vi.stubGlobal('window', {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
  },
})

const mod = await import('../src/lib/cloudDispatch')

beforeEach(() => {
  calls.rpc = []
  calls.invoke = []
  isSuperAdmin = false
  rpcErrors = {}
  store.clear()
})

describe('Lot 5A · moteur d’analyse par défaut', () => {
  it('RunPod est le moteur par défaut, pour tout le monde', () => {
    expect(mod.getEnginePreference()).toBe('runpod')
    expect(mod.resolveEngine(false)).toBe('runpod')
    expect(mod.resolveEngine(true)).toBe('runpod')
  })

  it('le PC local n’est accordé qu’au super admin', () => {
    mod.setEnginePreference('local')
    expect(mod.resolveEngine(false)).toBe('runpod')
    expect(mod.resolveEngine(true)).toBe('local')
  })

  it('un compte standard qui a forcé « local » part quand même sur RunPod', async () => {
    mod.setEnginePreference('local')
    const res = await mod.startDetection({ matchId: 'm', recordingId: 'r' })
    expect(res.ok).toBe(true)
    expect(calls.rpc).toContain('is_super_admin')
    expect(calls.rpc).toContain('queue_cloud_analysis')
    expect(calls.rpc).not.toContain('enqueue_job')
    expect(calls.invoke).toEqual(['dispatch-runpod'])
  })

  it('le super admin en mode local met en file pour le Studio, sans appeler RunPod', async () => {
    mod.setEnginePreference('local')
    isSuperAdmin = true
    const res = await mod.startDetection({ matchId: 'm', recordingId: 'r' })
    expect(res.ok).toBe(true)
    expect(calls.rpc).toContain('enqueue_job')
    expect(calls.rpc).not.toContain('queue_cloud_analysis')
    expect(calls.invoke).toEqual([])
  })

  it('un refus serveur (non responsable du match) est remonté sans appel RunPod', async () => {
    rpcErrors.queue_cloud_analysis = { message: 'Seuls les responsables du match peuvent lancer l’analyse' }
    const res = await mod.requestCloudAnalysis('r')
    expect(res.ok).toBe(false)
    expect(res.message).toContain('responsables du match')
    expect(calls.invoke).toEqual([])
  })
})
