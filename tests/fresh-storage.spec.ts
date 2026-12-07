import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'jeton-test' } } }) } },
}))

const { downloadFresh, downloadFreshJson } = await import('../src/lib/freshStorage')

describe('Résultats d’analyse toujours frais (relance = nouvelle lecture)', () => {
  it('contourne le cache HTTP et garde le jeton de l’utilisateur', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return new Response(JSON.stringify({ quality: { calibrated_rate: 1 } }), { status: 200 })
    })
    const meta = await downloadFreshJson<{ quality: { calibrated_rate: number } }>('proxies', 'm/r/analyse/meta.json')
    expect(meta?.quality.calibrated_rate).toBe(1)
    expect(calls[0].init.cache).toBe('no-store')
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe('Bearer jeton-test')
    expect(calls[0].url).toContain('/storage/v1/object/proxies/m/r/analyse/meta.json')
  })

  it('renvoie null quand l’objet est absent', async () => {
    vi.stubGlobal('fetch', async () => new Response('absent', { status: 404 }))
    expect(await downloadFresh('proxies', 'x/y/summary.json')).toBeNull()
  })
})
