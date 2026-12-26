// Réutilise les couleurs OKLCH de l’accueil, y compris ses opacités Tailwind.
const landingColor = (name) => ({ opacityValue }) => opacityValue === undefined
  ? `var(--${name})`
  : `color-mix(in oklab, var(--${name}) calc(${opacityValue} * 100%), transparent)`

// Couleur de thème : triplet RVB dans une variable CSS, compatible avec les opacités.
const themeColor = (name) => `rgb(var(--sm-${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Lot 6A : couleurs de l'app pilotées par thème (clair / sombre / automatique).
        // Valeurs dans src/index.css ; l'opacité Tailwind reste disponible (text-ink/70).
        night: themeColor('night'),
        card: themeColor('card'),
        line: themeColor('line'),
        ink: themeColor('ink'),
        ok: themeColor('ok'),
        warn: themeColor('warn'),
        bad: themeColor('bad'),
        info: themeColor('info'),
        teranga: themeColor('teranga'),
        pitch: '#0b7a3b',
        alert: '#e5484d',
        'background': landingColor('background'),
        'foreground': landingColor('foreground'),
        'surface': landingColor('surface'),
        'surface-2': landingColor('surface-2'),
        'gold': landingColor('gold'),
        'live': landingColor('live'),
        'neon': landingColor('neon'),
        'primary': landingColor('primary'),
        'primary-foreground': landingColor('primary-foreground'),
        'secondary': landingColor('secondary'),
        'secondary-foreground': landingColor('secondary-foreground'),
        'muted': landingColor('muted'),
        'muted-foreground': landingColor('muted-foreground'),
        'accent': landingColor('accent'),
        'accent-foreground': landingColor('accent-foreground'),
        'destructive': landingColor('destructive'),
        'destructive-foreground': landingColor('destructive-foreground'),
        'border': landingColor('border'),
        'input': landingColor('input'),
        'ring': landingColor('ring'),
      },
      opacity: { 15: "0.15", 85: "0.85" },
      fontFamily: {
        sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        display: ['Bricolage Grotesque Variable', 'Inter Variable', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
