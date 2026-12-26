import { Monitor, Moon, Sun } from 'lucide-react'
import { useTheme, type ThemePref } from '../../lib/theme'

const OPTIONS: Array<{ value: ThemePref; label: string; Icon: typeof Sun }> = [
  { value: 'light', label: 'Clair', Icon: Sun },
  { value: 'dark', label: 'Sombre', Icon: Moon },
  { value: 'auto', label: 'Auto', Icon: Monitor },
]

/**
 * Choix du thème : clair, sombre ou automatique (suit le téléphone).
 * `compact` = trois icônes seules (barre de navigation), sinon icône + libellé.
 */
export function ThemeSwitch({ compact = false, block = false }: { compact?: boolean; block?: boolean }) {
  const { pref, setPref } = useTheme()
  return (
    <div role="radiogroup" aria-label="Thème" className={`${block ? 'flex w-full' : 'inline-flex'} rounded-xl border border-line bg-night p-1`}>
      {OPTIONS.map(({ value, label, Icon }) => {
        const on = pref === value
        return (
          <button key={value} type="button" role="radio" aria-checked={on} aria-label={compact ? label : undefined}
            title={label} onClick={() => setPref(value)}
            className={`${block ? 'flex-1 justify-center px-1.5' : 'px-3'} inline-flex min-h-[40px] items-center gap-1.5 rounded-lg text-sm font-medium transition ${
              on ? 'bg-card text-ink shadow-sm' : 'text-ink/65 hover:text-ink'
            }`}>
            <Icon aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
            {!compact && label}
          </button>
        )
      })}
    </div>
  )
}
