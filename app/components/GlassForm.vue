<script setup lang="ts">
// Zero knowledge of the canvas. If this component ever reaches for canvas/paint
// APIs, the "DOM stays the source of truth" thesis of the whole demo is dead.
const callsign = ref('')
const accessCode = ref('')
const channel = ref('alpha')
const keepSession = ref(false)

function onSubmit() {
  // demo-only — no backend, just proves the form is real and interactive
}
</script>

<template>
  <form class="glass-form" novalidate @submit.prevent="onSubmit">
    <header class="glass-head">
      <p class="glass-eyebrow">Secure channel</p>
      <h1 class="glass-title">CONNECT</h1>
      <p class="glass-sub">Authenticate to open a session on the relay.</p>
    </header>

    <fieldset class="glass-fieldset">
      <legend class="sr-only">Operator credentials</legend>

      <div class="glass-row">
        <label class="glass-label" for="callsign">Callsign</label>
        <input
          id="callsign"
          v-model="callsign"
          class="glass-field"
          type="text"
          placeholder="ghost-1"
          autocomplete="off"
          spellcheck="false"
          required
        >
      </div>

      <div class="glass-row">
        <label class="glass-label" for="access-code">Access code</label>
        <input
          id="access-code"
          v-model="accessCode"
          class="glass-field"
          type="password"
          placeholder="••••••••"
          autocomplete="off"
          required
        >
      </div>

      <div class="glass-row">
        <label class="glass-label" for="channel">Channel</label>
        <select id="channel" v-model="channel" class="glass-field">
          <option value="alpha">Alpha</option>
          <option value="bravo">Bravo</option>
          <option value="charlie">Charlie</option>
        </select>
      </div>

      <div class="glass-check">
        <input id="keep-session" v-model="keepSession" class="glass-checkbox" type="checkbox">
        <label class="glass-check-label" for="keep-session">Keep this session open</label>
      </div>
    </fieldset>

    <button class="glass-submit" type="submit">
      Connect
    </button>
  </form>
</template>
