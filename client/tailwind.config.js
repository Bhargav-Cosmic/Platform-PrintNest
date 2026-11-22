/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eff5ff',
          100: '#dbeafe',
          200: '#bfdbfe',
          500: '#315ecb',
          600: '#2563eb',
          700: '#1d4ed8',
          800: '#1e40af',
          900: '#1e3a8a',
          bg: '#f5f7fb',
          card: '#ffffff',
          border: '#dce3f0',
          text: '#172033',
          muted: '#64748b'
        }
      },
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace']
      },
      boxShadow: {
        'brand': '0 9px 24px rgba(29, 78, 216, 0.12)',
        'card': '0 4px 20px rgba(0, 0, 0, 0.05)',
        'modal': '0 20px 50px rgba(15, 23, 42, 0.15)'
      }
    },
  },
  plugins: [],
}
