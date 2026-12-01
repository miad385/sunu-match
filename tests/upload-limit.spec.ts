import { expect, it } from 'vitest'
import { fileSizeError } from '../src/lib/upload-limit'

it('accepte un segment estimé à 30 Mo et un fichier de 50 Mo', () => {
  expect(fileSizeError(30_000_000)).toBeUndefined()
  expect(fileSizeError(50_000_000)).toBeUndefined()
})

it('signale tout dépassement du plafond de 50 Mo et indique la taille', () => {
  expect(fileSizeError(50_000_001)).toBe('Fichier de 50,01 Mo : l’offre actuelle accepte 50 Mo par fichier.')
  expect(fileSizeError(75_000_000)).toBe('Fichier de 75 Mo : l’offre actuelle accepte 50 Mo par fichier.')
})
