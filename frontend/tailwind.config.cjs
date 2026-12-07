/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Montserrat', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      colors: {
        olive: {
          50: '#F8F8F5',
          100: '#EFF0EA',
          200: '#DFE1D6',
          300: '#C7CAB9',
          400: '#A6AA93',
          500: '#84896F',
          600: '#676B54',
          700: '#505442',
          800: '#3D4032',
          900: '#292B21',
          950: '#181A13',
        },
      },
      boxShadow: {
        card: '0 8px 28px -12px rgba(24, 26, 19, 0.08)',
        'card-dark': '0 16px 36px -16px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
