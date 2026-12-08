/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: { DEFAULT: '#F8F4EE', 50: '#FCFAF6', 100: '#F8F4EE', 200: '#F1EADF' },
        champagne: { DEFAULT: '#E9DCC5', 100: '#F3EBDD', 200: '#E9DCC5', 300: '#DCC8A6' },
        beige: { DEFAULT: '#CDB99A', 400: '#CDB99A', 500: '#B39C79' },
        gold: { DEFAULT: '#A8742A', light: '#C9A46A', dark: '#7E5820' },
        ink: { DEFAULT: '#141210', 900: '#141210', 800: '#1F1C19', 700: '#2E2A26', 500: '#5E5750', 400: '#857C72', 300: '#ABA196' },
      },
      fontFamily: {
        serif: ['"Noto Serif Georgian"', '"Cormorant Garamond"', 'Georgia', 'serif'],
        display: ['"Cormorant Garamond"', '"Noto Serif Georgian"', 'Georgia', 'serif'],
        sans: ['"Noto Sans Georgian"', 'Inter', 'system-ui', 'sans-serif'],
      },
      letterSpacing: { luxe: '0.28em' },
      boxShadow: {
        soft: '0 1px 2px rgba(20,18,16,.04), 0 8px 24px -12px rgba(20,18,16,.12)',
        lift: '0 30px 60px -30px rgba(20,18,16,.35)',
      },
    },
  },
  plugins: [],
};
