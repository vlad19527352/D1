/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: {
          950: '#0f1319',
          900: '#151a22',
          800: '#1d242e',
          700: '#2a333f',
          600: '#3b4654',
        },
        accent: {
          DEFAULT: '#6ea8fe',
          soft: '#9fc4ff',
        },
      },
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        serif: ['Georgia', 'Cambria', 'serif'],
      },
    },
  },
  plugins: [],
};
