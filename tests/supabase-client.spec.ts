/**
 * Le client Supabase doit pouvoir être importé sans configuration (CI, tests unitaires).
 * Avant le correctif QA du 09/12/2026, createClient('') levait « supabaseUrl is required »
 * à l'import et 7 fichiers de tests tombaient avec 0 test exécuté : la CI était rouge.
 */
import { describe, expect, test, vi } from 'vitest'

describe('client Supabase sans configuration', () => {
  test("l'import ne lève pas et le client expose son API", async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
    const mod = await import('../src/lib/supabase')
    expect(typeof mod.supabase.from).toBe('function')
    expect(typeof mod.supabase.rpc).toBe('function')
    vi.unstubAllEnvs()
  })
})
