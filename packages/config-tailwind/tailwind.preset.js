/** @type {import('tailwindcss').Config} */
module.exports = {
  theme: {
    extend: {
      colors: {
        brand: {
          primary: '#176b51', // Calm Jade primary
          DEFAULT: '#176b51',
          hover: '#10583f',
          light: '#e9f4ef',
          mark: '#196d52',
          accent: '#c8eadb',
        },
        surface: {
          canvas: '#f6f8f6', // Warm Ivory canvas
          card: '#ffffff',
          panel: '#fafbfa',
        },
        ink: {
          primary: '#17231f',
          DEFAULT: '#17231f',
          muted: '#5c6b65',
          subtle: '#75857e',
        },
        line: {
          DEFAULT: '#e9eeeb',
          subtle: '#f0f3f1',
        },
        status: {
          wait: { text: '#8c5a12', bg: '#faf3e7', DEFAULT: '#8c5a12' },
          progress: { text: '#2d5c86', bg: '#edf4f8', DEFAULT: '#2d5c86' },
          ready: { text: '#186346', bg: '#eaf5ef', DEFAULT: '#186346' },
          danger: { text: '#9e3e36', bg: '#fbefed', DEFAULT: '#9e3e36' },
          new: { text: '#5c507b', bg: '#f2eff8', DEFAULT: '#5c507b' },
          gray: { text: '#525f59', bg: '#f0f3f1', DEFAULT: '#525f59' },
        }
      },
      fontFamily: {
        sans: ['var(--font-dm-sans)', 'DM Sans', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        heading: ['var(--font-manrope)', 'Manrope', 'DM Sans', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      boxShadow: {
        card: '0 2px 5px rgba(36, 60, 41, 0.03)',
        modal: '0 24px 90px rgba(18, 37, 27, 0.18)',
        soft: '0 12px 38px rgba(28, 49, 34, 0.04)',
      },
      borderRadius: {
        card: '10px',
        btn: '7px',
        badge: '20px',
      }
    }
  }
};

