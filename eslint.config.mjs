// Configuration ESLint (format plat, ESLint 9) — SUNU MATCH.
// Le typage strict reste garanti par `npm run typecheck` (tsc) ; ici on attrape
// ce que tsc ne regarde pas. Les règles qui doublonnent avec tsc sont coupées.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'worker/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      // tsc (noUnusedLocals/noUnusedParameters) couvre déjà les variables mortes.
      '@typescript-eslint/no-unused-vars': 'off',
      // Types générés par `supabase gen types` et réponses PostgREST : any assumé.
      '@typescript-eslint/no-explicit-any': 'off',
      // Le code affiche volontairement des erreurs de configuration en console.
      'no-console': 'off',
    },
  }
)
