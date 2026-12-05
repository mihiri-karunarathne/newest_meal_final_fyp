import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ward: {
          DEFAULT: '#1F6B57',
          dark: '#164F40',
          light: '#E9F2EE',
        },
        turmeric: {
          DEFAULT: '#C98F0A',
          light: '#FBF0D3',
        },
        alert: {
          DEFAULT: '#B3261E',
          light: '#F9E1DE',
        },
        ok: {
          DEFAULT: '#2E7D4F',
          light: '#E3F3E9',
        },
        ink: {
          DEFAULT: '#14302A',
          muted: '#49635D',
        },
        surface: {
          DEFAULT: '#F3F6F4',
          card: '#FFFFFF',
          border: '#D3DCD6',
        },
      },
      fontFamily: {
        sans: ['"Atkinson Hyperlegible"', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
