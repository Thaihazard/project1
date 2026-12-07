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
        moss: {
          50: '#F4F9EC',
          100: '#E4F2CF',
          200: '#CBE5A6',
          300: '#ABD474',
          400: '#8CC63F',
          500: '#6BA31E',
          600: '#4D7C0F',
          700: '#3F6212',
          800: '#365314',
          900: '#293F10',
          950: '#172508',
        },
        ochre: {
          50: '#FFF8ED',
          100: '#FEEFD6',
          200: '#FCD9A5',
          300: '#F6BC6A',
          400: '#E59838',
          500: '#D17A19',
          600: '#B45309',
          700: '#92400E',
          800: '#78350F',
          900: '#5C280C',
          950: '#3B1806',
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
