// Lot 6B : remplace les couleurs codées pour le fond sombre par les tokens de thème.
// Usage : node scripts/theme-tokens.mjs [--dry]
// Règle de prudence : une ligne qui pose un fond coloré (bouton vert, vidéo, badge)
// garde son texte blanc, lisible dans les deux thèmes.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dry = process.argv.includes('--dry')
const COLORED_BG = /\b(?:bg-(?:pitch|alert|black|teranga(?!\/)|red-[5-9]00(?!\/)|emerald-[5-9]00(?!\/)|sky-[4-9]00(?!\/)|blue-[4-9]00(?!\/)|yellow-400|amber-400(?!\/)|\[)|from-black|via-black|to-black)/
const WHITE = /(?<![\w-])((?:[a-z0-9-]+:)*)(text|border|bg|ring|divide|placeholder|outline)-white(\/\d{1,3})?(?![\w-])/g
const TONES = [
  [/(?<![\w-])((?:[a-z0-9-]+:)*)text-emerald-(?:100|200|300|400)(?![\w-])/g, '$1text-ok'],
  [/(?<![\w-])((?:[a-z0-9-]+:)*)text-(?:amber-(?:100|200|300)|yellow-200)(?![\w-])/g, '$1text-warn'],
  [/(?<![\w-])((?:[a-z0-9-]+:)*)text-red-(?:200|300)(?![\w-])/g, '$1text-bad'],
  [/(?<![\w-])((?:[a-z0-9-]+:)*)text-sky-(?:200|300)(?![\w-])/g, '$1text-info'],
]

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name !== 'landing' && name !== 'node_modules') walk(p, out)
    } else if (p.endsWith('.tsx')) out.push(p)
  }
  return out
}

let changed = 0
for (const file of walk('src')) {
  const src = readFileSync(file, 'utf8')
  const lines = src.split('\n').map((line) => {
    if (COLORED_BG.test(line)) return line
    let next = line.replace(WHITE, (m, pre, kind, op) => (kind === 'bg' && !op ? m : `${pre}${kind}-ink${op ?? ''}`))
    for (const [re, to] of TONES) next = next.replace(re, to)
    return next
  })
  const out = lines.join('\n')
  if (out !== src) {
    changed += 1
    if (!dry) writeFileSync(file, out)
    console.log(file)
  }
}
console.log(`${changed} fichier(s) ${dry ? 'à modifier' : 'modifié(s)'}`)
