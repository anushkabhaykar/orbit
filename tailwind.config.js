/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        orbit: {
          50: '#EEF3FF',
          100: '#DCE6FF',
          200: '#B9CCFF',
          300: '#8AABFF',
          400: '#5580FF',
          500: '#2558FF',
          600: '#1641DB',
          700: '#1334AD',
          800: '#152E8A',
          900: '#172A6F',
        },
        paper: '#F6F5F1',
        ink: '#111318',
        hairline: '#E2E0D8',
      },
      boxShadow: {
        card: '0 1px 2px rgba(17, 19, 24, 0.04)',
        elevated: '0 8px 30px rgba(17, 19, 24, 0.06)',
        modal: '0 24px 64px rgba(17, 19, 24, 0.16)',
      },
      animation: {
        'fade-up': 'fadeUp 0.35s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        'pulse-soft': 'pulseSoft 2.2s ease-in-out infinite',
      },
      keyframes: {
        fadeUp: {
          '0%': { opacity: '0', transform: 'translateY(10px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        pulseSoft: {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.45' },
        },
      },
    },
  },
  plugins: [],
};