/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        night: '#0a0f0d',
        card: '#121a16',
        line: '#1f2b24',
        pitch: '#0b7a3b',
        teranga: '#f2b01e',
        alert: '#e5484d',
      },
      fontFamily: { sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'] },
    },
  },
  plugins: [],
}
