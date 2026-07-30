import { defineConfig } from 'unocss'

// Attributify stays off on purpose — the lecture's thesis is that markup
// stays semantic; attributified classes would undercut that on the slide.
export default defineConfig({
  theme: {
    colors: {
      bg: 'var(--g-bg)',
      ink: 'var(--g-ink)',
      muted: 'var(--g-muted)',
      accent: 'var(--g-accent)',
      'accent-text': 'var(--g-accent-text)',
      orb1: 'var(--g-orb-1)',
      orb2: 'var(--g-orb-2)',
      orb3: 'var(--g-orb-3)',
    },
    fontFamily: {
      display: '"Departure Mono", monospace',
      body: '"IBM Plex Mono", monospace',
    },
  },
  shortcuts: {
    'glass-stage': 'min-h-screen flex flex-col items-center justify-center gap-5 bg-bg',

    // The canvas box must fit the whole panel plus room around it for the glow:
    // the drawn element is clipped to its border box, and the canvas clips
    // whatever the host overflows. The generous padding is what gives the ambient
    // glow space to sink into the background before it reaches a border.
    'glass-surface': 'block w-152 h-190',
    'glass-surface-collapsed': 'block w-0 h-0 overflow-hidden',
    'glass-host': 'block w-full p-25',

    'glass-toggle':
      'font-body text-xs tracking-wide bg-white/5 border border-white/12 rounded-lg text-muted px-3 py-2 cursor-pointer hover:text-ink hover:border-white/25',

    'glass-form': 'flex flex-col gap-6 w-100 p-7',
    'glass-head': 'flex flex-col gap-1.5',
    'glass-eyebrow': 'font-display text-2.5 tracking-0.25em uppercase text-accent-text m-0',
    'glass-title': 'font-display text-7 leading-none text-ink m-0',
    'glass-sub': 'font-body text-3 leading-relaxed text-muted m-0',

    'glass-fieldset': 'flex flex-col gap-4 border-0 p-0 m-0',
    'glass-row': 'flex flex-col gap-1.5',
    'glass-label': 'font-body text-2.75 tracking-0.12em uppercase text-muted',
    // font-semibold: heavier glyph coverage gives the canvas glyph-mask more to work
    // with, so the specular refill reads as glass rather than a thin outline.
    'glass-field':
      'w-full font-body font-semibold text-3.5 text-ink bg-white/5 border border-white/12 rounded-xl px-3.5 py-2.5 outline-none transition-colors placeholder-white/25 placeholder-font-normal hover:border-white/20 focus:border-accent focus:bg-white/8',

    'glass-check': 'flex items-center gap-2.5',
    'glass-checkbox': 'w-4 h-4 accent-accent cursor-pointer',
    'glass-check-label': 'font-body text-3 text-muted cursor-pointer',

    'glass-submit':
      'font-body text-3.5 tracking-wide text-ink bg-accent/25 border border-accent/50 rounded-xl py-3 mt-1 cursor-pointer transition-colors hover:bg-accent/35 focus:bg-accent/35 focus:border-accent outline-none',

    'sr-only': 'absolute w-px h-px p-0 -m-px overflow-hidden whitespace-nowrap border-0',
  },
  preflights: [
    {
      getCSS: () => `
        *, *::before, *::after { box-sizing: border-box; }
        body { margin: 0; background: var(--g-bg); }
        /* The <select> popup is rendered by the OS, not by us: without color-scheme
           it draws a light popup and inherits the page's near-white text, so the
           options were white-on-white. The explicit option colours cover platforms
           that ignore color-scheme. */
        :root { color-scheme: dark; }
        option {
          background-color: #12151C;
          color: var(--g-ink);
          font-weight: 400;
        }
        :root {
          --g-bg: #07080C;
          --g-ink: #E9ECF6;
          /* --g-muted and --g-accent-text are set from measured WCAG contrast against
             the brightest painted glass, not picked by eye. Darkening either, or
             lowering --g-glass-scrim, drops small text below AA. */
          --g-muted: #CBD0DC;
          --g-accent: #8B7CFF;
          --g-accent-text: #D9D3FF;

          --g-orb-1: #7C5CFF;
          --g-orb-2: #22D3EE;
          --g-orb-3: #F472B6;

          --g-glass-scrim: rgba(7, 8, 12, 0.84);
          --g-glass-tint: rgba(255, 255, 255, 0.05);
          --g-sheen: rgba(255, 255, 255, 0.10);
          --g-edge: #A9B4FF;
          --g-edge-base: rgba(255, 255, 255, 0.12);
          --g-focus: #9C8CFF;
        }
        :root[data-glass-accent='cyan'] {
          --g-accent: #35D6F2;
          --g-accent-text: #A8ECFB;
          --g-orb-1: #22D3EE;
          --g-orb-2: #6366F1;
          --g-orb-3: #2DD4BF;
          --g-edge: #9BE9FF;
          --g-focus: #4FDDF5;
        }
        @font-face {
          font-family: 'Departure Mono';
          src: url('/fonts/departure-mono.woff2') format('woff2');
          font-weight: 400;
          font-style: normal;
          font-display: block;
        }
      `,
    },
  ],
})
