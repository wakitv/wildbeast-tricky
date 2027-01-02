/* Rewarded ads.
   Only the full CrazyGames version (release/wildbeast-mountainboard-crazygames-full.zip) asks for real ones. CrazyGames keeps ads
   off during the Basic Launch and refuses ad buttons that do nothing, so every other version has no ads and no ad buttons.
   While the game is being made (npm run dev) a test ad of three seconds stands in. */
const REAL = import.meta.env.MODE === 'crazygames-full'
const TEST = import.meta.env.DEV

let sdk = null
let playing = false
/* state: off = no ads here, ready = an ad can be asked for, blocked = an ad blocker is on. mute = the site wants silence */
let now = { state: TEST ? 'ready' : 'off', mute: false }
const listeners = new Set()
const set = (change) => {
  now = { ...now, ...change }
  listeners.forEach((f) => f())
}

export const testAd = TEST
export const adState = () => now
export const onAdState = (f) => {
  listeners.add(f)
  return () => listeners.delete(f)
}

let asked = false
export function loadAds() {
  if (!REAL || asked) return
  asked = true
  const begin = async () => {
    try {
      const s = window.CrazyGames.SDK
      await s.init()
      /* on any other site the SDK is switched off and every call would fail */
      if (s.environment !== 'crazygames' && s.environment !== 'local') return
      sdk = s
      if (playing) sdk.game.gameplayStart()
      set({ mute: !!sdk.game.settings?.muteAudio })
      sdk.game.addSettingsChangeListener?.((v) => set({ mute: !!v?.muteAudio }))
      const blocked = await sdk.ad.hasAdblock().catch(() => false)
      set({ state: blocked ? 'blocked' : 'ready' })
    } catch (e) {
      console.warn('No ads:', e?.message || e)
    }
  }
  if (window.CrazyGames) return begin()
  const tag = document.createElement('script')
  tag.src = 'https://sdk.crazygames.com/crazygames-sdk-v3.js'
  tag.onload = begin
  document.head.append(tag)
}

/* tells the site when somebody is really playing */
export function tellPlaying(on) {
  if (on === playing) return
  playing = on
  try {
    if (on) sdk?.game.gameplayStart()
    else sdk?.game.gameplayStop()
  } catch { /* only for their statistics */ }
}

/* Shows one ad. The answer is 'done' only when it was watched to the end; anything else earns nothing. */
export function watchAd(onStart) {
  return new Promise((answer) => {
    let over = false
    const end = (how) => {
      if (over) return
      over = true
      clearTimeout(slow)
      answer(how)
    }
    const slow = setTimeout(() => end('slow'), 30000)
    const adStarted = () => {
      clearTimeout(slow)
      if (!over) onStart()
    }
    if (TEST) {
      adStarted()
      setTimeout(() => end('done'), 3000)
      return
    }
    const adError = (e) => {
      if (e?.code === 'adsDisabled') set({ state: 'off' })
      if (e?.code === 'adblock') set({ state: 'blocked' })
      end(e?.code || 'other')
    }
    try {
      Promise.resolve(sdk.ad.requestAd('rewarded', { adStarted, adFinished: () => end('done'), adError })).catch(adError)
    } catch (e) {
      adError(e)
    }
  })
}
