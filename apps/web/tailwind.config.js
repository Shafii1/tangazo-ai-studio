/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#050d09',
          900: '#07110d',
          800: '#0b1a14',
          700: '#10251c',
          600: '#173529',
        },
        mint: {
          100: '#ddfbef',
          200: '#b8f6dd',
          300: '#8df0c4',
          400: '#55ddaa',
          500: '#2fc78c',
          600: '#1ea873',
        },
        sun: {
          100: '#fff7d6',
          200: '#ffeda8',
          300: '#ffe08a',
          400: '#ffcc4d',
          500: '#f5b51b',
        },
      },
      fontFamily: {
        sans: [
          'Inter',
          'ui-sans-serif',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'Roboto',
          'Helvetica Neue',
          'Arial',
          'sans-serif',
        ],
        display: [
          'Satoshi',
          'Inter',
          'ui-sans-serif',
          'system-ui',
          'Segoe UI',
          'sans-serif',
        ],
      },
      boxShadow: {
        glow: '0 0 0 1px rgba(85, 221, 170, 0.16), 0 24px 80px -24px rgba(47, 199, 140, 0.45)',
      },
      keyframes: {
        float: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '1' },
        },
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'pulse-soft': 'pulseSoft 3s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
