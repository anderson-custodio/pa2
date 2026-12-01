const token = name => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        surface: token('surface'),
        panel: token('panel'),
        raised: token('raised'),
        'raised-2': token('raised-2'),
        line: token('line'),
        'line-strong': token('line-strong'),
        fg: token('fg'),
        'fg-2': token('fg-2'),
        muted: token('muted'),
        subtle: token('subtle'),
        faint: token('faint'),
        accent: token('accent'),
        'accent-hover': token('accent-hover'),
        pos: token('pos'),
        'pos-soft': token('pos-soft'),
        neg: token('neg'),
        'neg-soft': token('neg-soft'),
        warn: token('warn'),
        'warn-soft': token('warn-soft')
      }
    }
  },
  plugins: []
};
