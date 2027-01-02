/* Ads and the play signals of the game sites. Each site has its own version of the game (npm run release), and only the
   part for that site ends up in it:
     poki               commercial breaks before a race, rewarded ads
     gamedistribution   ads before a race, rewarded ads; needs the Game ID in .env.gamedistribution
     crazygames-full    rewarded ads
   Every other version has no ads and no ad buttons: the plain website, and crazygames, where the Basic Launch keeps ads off.
   While the game is being made (npm run dev) a test ad of three seconds stands in. */
const MODE = import.meta.env.MODE
const TEST = import.meta.env.DEV
const GD_ID = import.meta.env.VITE_GD_GAME_ID

/* on a game site the page around the game takes care of full screen and of turning the phone */
export const PORTAL = ['poki', 'gamedistribution', 'crazygames', 'crazygames-full'].includes(MODE)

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

const script = (src, id) => new Promise((done, fail) => {
  const tag = document.createElement('script')
  Object.assign(tag, { src, onload: done, onerror: () => fail(new Error('the ad script did not load')) })
  if (id) tag.id = id
  document.head.append(tag)
})

/* What a site can do: open() runs as soon as the game starts to load, loaded() when it can be played.
   pause() may show an ad between two races, reward() one that the player asked for. */
let site = null

if (MODE === 'poki') {
  /* their script is in the head of index.html, see vite.config.js */
  const sdk = window.PokiSDK
  site = sdk && {
    /* with an ad blocker init can fail; the game goes on all the same */
    open: () => sdk.init().catch(() => {}),
    loaded: () => sdk.gameLoadingFinished(),
    play: (on) => (on ? sdk.gameplayStart() : sdk.gameplayStop()),
    pause: (started) => sdk.commercialBreak(started),
    reward: async (started) => ((await sdk.rewardedBreak(started)) ? 'done' : 'other'),
  }
}

if (MODE === 'gamedistribution') {
  let started = null
  let whole = false
  const show = async (kind, onStart) => {
    started = onStart
    whole = false
    try {
      await (kind ? window.gdsdk.showAd(kind) : window.gdsdk.showAd())
    } finally {
      started = null
      set({ mute: false })
    }
    return whole ? 'done' : 'other'
  }
  site = {
    open: () => new Promise((ready, fail) => {
      window.GD_OPTIONS = {
        gameId: GD_ID,
        onEvent(e) {
          if (e.name === 'SDK_READY') ready()
          if (e.name === 'SDK_GAME_PAUSE') {
            set({ mute: true })
            started?.()
          }
          if (e.name === 'SDK_GAME_START') set({ mute: false })
          if (e.name === 'SDK_REWARDED_WATCH_COMPLETE') whole = true
        },
      }
      script('https://html5.api.gamedistribution.com/main.min.js', 'gamedistribution-jssdk').catch(fail)
    }),
    pause: (onStart) => show('', onStart),
    reward: (onStart) => show('rewarded', onStart),
  }
}

if (MODE === 'crazygames-full') {
  let sdk = null
  site = {
    async open() {
      await script('https://sdk.crazygames.com/crazygames-sdk-v3.js')
      const s = window.CrazyGames.SDK
      await s.init()
      /* on any other site the SDK is switched off and every call would fail */
      if (s.environment !== 'crazygames' && s.environment !== 'local') throw new Error('not on CrazyGames')
      sdk = s
      set({ mute: !!sdk.game.settings?.muteAudio })
      sdk.game.addSettingsChangeListener?.((v) => set({ mute: !!v?.muteAudio }))
      return (await sdk.ad.hasAdblock().catch(() => false)) ? 'blocked' : 'ready'
    },
    play: (on) => (on ? sdk.game.gameplayStart() : sdk.game.gameplayStop()),
    reward: (adStarted) => new Promise((answer) => {
      const adError = (e) => {
        if (e?.code === 'adsDisabled') set({ state: 'off' })
        if (e?.code === 'adblock') set({ state: 'blocked' })
        answer(e?.code || 'other')
      }
      Promise.resolve(sdk.ad.requestAd('rewarded', { adStarted, adFinished: () => answer('done'), adError })).catch(adError)
    }),
  }
}

const tell = (f) => { try { f?.() } catch { /* only for their statistics */ } }
const opening = site ? Promise.resolve().then(() => site.open()) : null
opening?.catch(() => {})

/* the game can be played now */
let asked = false
export async function loadAds() {
  if (!site || asked) return
  asked = true
  try {
    const state = await opening
    tell(site.loaded)
    if (playing) tell(() => site.play?.(true))
    set({ state: state === 'blocked' ? 'blocked' : 'ready' })
  } catch (e) {
    console.warn('No ads:', e?.message || e)
  }
}

/* tells the site when somebody is really playing */
export function tellPlaying(on) {
  if (on === playing) return
  playing = on
  if (now.state !== 'off') tell(() => site?.play?.(on))
}

/* the answer of an ad, or 'slow' when it has not even started after a while */
const patient = (ask, onStart, wait) => new Promise((answer) => {
  let over = false
  const end = (how) => {
    if (over) return
    over = true
    clearTimeout(slow)
    answer(how)
  }
  const slow = setTimeout(() => end('slow'), wait)
  const started = () => {
    clearTimeout(slow)
    if (!over) onStart()
  }
  Promise.resolve().then(() => ask(started)).then(end, () => end('other'))
})

/* Between two races the site may show an ad; it decides by itself whether and when. */
export const hasBreaks = () => !!site?.pause && now.state === 'ready'
export const takeBreak = (onStart) => patient(site.pause, onStart, 8000)

/* Shows one ad. The answer is 'done' only when it was watched to the end; anything else earns nothing. */
const testReward = (started) => {
  started()
  return new Promise((answer) => { setTimeout(() => answer('done'), 3000) })
}
export const watchAd = (onStart) => patient(TEST ? testReward : site.reward, onStart, 30000)
