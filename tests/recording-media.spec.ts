import { beforeEach, describe, expect, it, vi } from 'vitest'

const { invoke, createSignedUrl } = vi.hoisted(() => ({
  invoke: vi.fn(),
  createSignedUrl: vi.fn(),
}))

vi.mock('../src/lib/supabase', () => ({
  supabase: { functions: { invoke }, storage: { from: () => ({ createSignedUrl }) } },
}))

import { resolveRecordingDownloadUrl } from '../src/lib/recordingMedia'

const matchId = '66a8c21c-8b25-466d-b774-60ef8fa31008'
const recordingId = 'dda0f24c-c973-4f8a-9d59-d0707ab6b410'
const prefix = `${matchId}/${recordingId}`
const proxyUri = `proxies/${prefix}/proxy.mp4`

describe('téléchargement de la vidéo normale', () => {
  beforeEach(() => vi.resetAllMocks())

  it('demande un lien de téléchargement de la source R2 sans réutiliser le lien du lecteur', async () => {
    invoke.mockResolvedValue({ data: { url: 'https://example.com/download' }, error: null })
    await expect(resolveRecordingDownloadUrl({ matchId, recordingId, proxyUri, rawUri: `r2://matches/${prefix}/0000.mp4` }))
      .resolves.toBe('https://example.com/download')
    expect(invoke).toHaveBeenCalledWith('presign-r2-upload', { body: { action: 'download', matchId, recordingId } })
    expect(createSignedUrl).not.toHaveBeenCalled()
  })

  it('applique le nom de téléchargement au proxy privé des anciens matchs', async () => {
    createSignedUrl.mockResolvedValue({ data: { signedUrl: 'https://example.com/file?download' }, error: null })
    await expect(resolveRecordingDownloadUrl({ matchId, recordingId, proxyUri }))
      .resolves.toBe('https://example.com/file?download')
    expect(createSignedUrl).toHaveBeenCalledWith(`${prefix}/proxy.mp4`, 3600, { download: 'sunu-match-66a8c21c-video.mp4' })
    await expect(resolveRecordingDownloadUrl({ matchId, recordingId, proxyUri: 'proxies/autre-match/proxy.mp4' }))
      .resolves.toBeNull()
    expect(createSignedUrl).toHaveBeenCalledTimes(1)
  })
})
