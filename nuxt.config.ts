// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  modules: ['@unocss/nuxt'],
  typescript: {
    tsConfig: {
      include: ['../types/**/*.d.ts'],
    },
  },
  css: [
    '@fontsource/ibm-plex-mono/400.css',
    '@fontsource/ibm-plex-mono/500.css',
    '@fontsource/ibm-plex-mono/600.css',
  ],
  app: {
    head: {
      meta: [
        // Only needed if this is deployed to a URL and not run in local Canary
        // with chrome://flags/#canvas-draw-element. Fill in before deploying.
        // { 'http-equiv': 'origin-trial', content: '<TOKEN>' },
      ],
    },
  },
})
