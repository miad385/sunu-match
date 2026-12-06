import { expect, it } from 'vitest'
import { fileSizeError, R2_FILE_LIMIT, uploadSizeError } from '../src/lib/upload-limit'

it('accepte un segment estimé à 30 Mo et un fichier de 50 Mo', () => {
  expect(fileSizeError(30_000_000)).toBeUndefined()
  expect(fileSizeError(50_000_000)).toBeUndefined()
})

it('signale tout dépassement du plafond de 50 Mo et indique la taille', () => {
  expect(fileSizeError(50_000_001)).toBe('Fichier de 50,01 Mo : l’offre actuelle accepte 50 Mo par fichier.')
  expect(fileSizeError(75_000_000)).toBe('Fichier de 75 Mo : l’offre actuelle accepte 50 Mo par fichier.')
})

it('autorise jusqu’à 5 Go lorsque Cloudflare R2 direct est activé', () => {
  expect(uploadSizeError(200_000_000, true)).toBeUndefined()
  expect(uploadSizeError(R2_FILE_LIMIT, true)).toBeUndefined()
  expect(uploadSizeError(R2_FILE_LIMIT + 1, true)).toContain('5 Go')
  expect(uploadSizeError(60_000_000, false)).toContain('50 Mo')
})

it('active Cloudflare R2 (5 Go) par défaut sans retomber sur 50 Mo', () => {
  expect(uploadSizeError(250_000_000)).toBeUndefined()
})
