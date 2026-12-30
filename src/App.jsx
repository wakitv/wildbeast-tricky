import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  ArrowBigUp, ArrowLeft, ArrowRight, Flag, Gamepad2, HelpCircle, Music, Pause, Play,
  RotateCcw, Sparkles, Trophy, Users, Volume2, VolumeX, Zap,
} from 'lucide-react'

/* ============================================================================
   ROSTER + SHARED CONSTANTS
============================================================================ */

const ANIMALS = [
  {
    id: 'pip', name: 'Pip', species: 'Penguin', speed: 5, air: 3, shove: 3,
    uber: 'Belly Torpedo', blurb: 'Drills through the sky, spins on the belly, then rolls up into a cannonball.',
    sets: ['Belly Torpedo', 'Ice Spinner', 'Cannonball'],
    color: '#19d3ff', accent: '#ff2e88', fx: ['#7fe9ff', '#19a8ff', '#ffffff'],
  },
  {
    id: 'rusty', name: 'Rusty', species: 'Red Panda', speed: 4, air: 5, shove: 2,
    uber: 'Breakdance Blitz', blurb: 'Windmill, headspin, then one-handed freezes on the board.',
    sets: ['Windmill', 'Headspin', 'Freeze Combo'],
    color: '#ff7a1f', accent: '#9dff2e', fx: ['#ffb02e', '#ff5a14', '#ffe98a'],
  },
  {
    id: 'blaze', name: 'Blaze', species: 'Husky', speed: 4, air: 4, shove: 4,
    uber: 'Howling Tornado', blurb: 'The board orbits in a snow vortex, then a moon flip and a double kickflip.',
    sets: ['Howling Tornado', 'Moon Flip', 'Double Kickflip'],
    color: '#a45bff', accent: '#19d3ff', fx: ['#ffffff', '#cdb5ff', '#9be8ff'],
  },
  {
    id: 'tank', name: 'Tank', species: 'Gorilla', speed: 4, air: 3, shove: 5,
    uber: 'King Kong Slam', blurb: 'Pounds the chest, whirls the board, then slams down. The shockwave slows nearby rivals.',
    sets: ['Chest Pound', 'Board Chopper', 'King Kong Slam'],
    color: '#ffd21a', accent: '#ff3b30', fx: ['#ffd21a', '#ff7a1f', '#ffffff'],
  },
]

const LETTERS = [
  { ch: 'W', color: '#19d3ff' },
  { ch: 'I', color: '#9dff2e' },
  { ch: 'L', color: '#ffe11a' },
  { ch: 'D', color: '#ff2e88' },
]

const FINISH = 3000
const PODIUM_S = FINISH + 130
const S0 = -100
const S1 = FINISH + 300
const DS = 2
const EDGE = 17.4
const TAU = Math.PI * 2
const STANCE = Math.PI / 2
const WILD_TIME = 10
/* An Uber Trick is a combo of three sets. It runs for as long as the button is held; letting go brings
   the rider back onto the board in OUT_TIME, so the landing is up to the player. */
const SET_TIME = 0.7
const OUT_TIME = 0.32
const SET_POINTS = [0, 1500, 3500, 6000]

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))
const lerp = (a, b, t) => a + (b - a) * t
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt))
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
const rand = (a, b) => a + Math.random() * (b - a)
const ordinal = (n) => ['1st', '2nd', '3rd', '4th'][n - 1] || `${n}th`
const fmtTime = (t) => {
  const m = Math.floor(t / 60)
  return `${m}:${(t - m * 60).toFixed(2).padStart(5, '0')}`
}
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

/* ============================================================================
   COURSE DATA (s = distance down the hill, x = metres across it)
============================================================================ */

/* kind: kicker (default), table (jump over a flat deck onto a landing) or hip (a side wall that throws you back across) */
const RAMPS = [
  { s: 130, x: 0, w: 16, len: 14, h: 3.4, vy: 16 },
  { s: 330, x: -7, w: 11, len: 13, h: 3.4, vy: 17 },
  { s: 480, x: 5, w: 12, len: 13, h: 3.6, vy: 17 },
  { s: 676, x: 0, w: 25, len: 19, h: 5.6, vy: 22 },
  { s: 900, x: -12, w: 8, len: 13, h: 3.8, vy: 17.5, kind: 'hip', push: 8 },
  { s: 900, x: 12, w: 8, len: 13, h: 3.8, vy: 17.5, kind: 'hip', push: -8 },
  { s: 1060, x: 6, w: 12, len: 13, h: 3.6, vy: 17.5 },
  { s: 1240, x: 0, w: 25, len: 19, h: 5.8, vy: 22.5 },
  { s: 1445, x: -5, w: 15, len: 40, h: 3.8, vy: 17, kind: 'table', up: 14, deck: 13 },
  { s: 1605, x: 6, w: 12, len: 13, h: 3.6, vy: 18 },
  { s: 1800, x: 0, w: 26, len: 20, h: 6.2, vy: 24 },
  { s: 2385, x: 0, w: 22, len: 48, h: 4.6, vy: 19.5, kind: 'table', up: 16, deck: 17 },
  { s: 2592, x: -12, w: 8, len: 13, h: 3.8, vy: 18, kind: 'hip', push: 8 },
  { s: 2592, x: 12, w: 8, len: 13, h: 3.8, vy: 18, kind: 'hip', push: -8 },
  { s: 2852, x: 0, w: 26, len: 20, h: 6.4, vy: 24.5 },
]

/* kind: steel (default), rainbow (arches up and over), box (wide and forgiving) or log (a fallen pine) */
const RAILS = [
  { a: 212, b: 278, x0: -7, x1: -7 },
  { a: 222, b: 292, x0: 8, x1: 8 },
  { a: 400, b: 458, x0: -1, x1: -1, kind: 'box' },
  { a: 566, b: 642, x0: -9, x1: -3 },
  { a: 782, b: 862, x0: 6, x1: 3, kind: 'rainbow', rise: 3.4 },
  { a: 982, b: 1040, x0: -3, x1: -3 },
  { a: 1142, b: 1212, x0: -10, x1: -4, kind: 'log' },
  { a: 1150, b: 1208, x0: 9, x1: 9 },
  { a: 1354, b: 1422, x0: 0, x1: 6 },
  { a: 1526, b: 1586, x0: -8, x1: -8, kind: 'box' },
  { a: 1694, b: 1772, x0: 4, x1: -4 },
  { a: 1702, b: 1762, x0: -11, x1: -11, kind: 'log' },
  { a: 2290, b: 2362, x0: -6, x1: -6, kind: 'rainbow', rise: 4 },
  { a: 2296, b: 2354, x0: 7, x1: 7, kind: 'box' },
  { a: 2648, b: 2716, x0: -5, x1: 1, kind: 'log' },
  { a: 2652, b: 2720, x0: 9, x1: 9 },
].map((r) => ({ kind: 'steel', ...r, h: { rainbow: 1.1, box: 1.2, log: 1.45 }[r.kind] || 1.55 }))

/* shapes pushed into the snow itself: half-pipes and rows of rollers */
const PIPES = [{ a: 1985, b: 2168 }]
const PIPE_H = 5.4
const ROLLERS = [{ s: 2200, n: 4 }, { s: 2738, n: 3 }].map((r) => ({ ...r, gap: 17, h: 2.1, len: r.n * 17 }))

const PADS = [
  [72, 0], [186, -7], [192, 8], [312, 4], [382, -8], [540, 5], [652, 0], [764, 8], [880, 0],
  [958, 9], [1112, -9], [1128, 8], [1224, 0], [1336, 1], [1424, -6], [1514, -8], [1584, 6],
  [1670, 4], [1784, 0], [1930, -6], [1936, 6], [1974, 0], [2074, 0], [2184, 0], [2278, -6], [2370, 0],
  [2456, 0], [2574, -11], [2574, 11], [2636, -5], [2726, 5], [2834, 0],
].map(([s, x]) => ({ s, x }))

const RINGS = [
  [166, 0, 9.5], [184, 0, 8], [362, -7, 9.5], [380, -7, 8], [512, 5, 9.5], [530, 5, 8],
  [716, 0, 15], [738, -5, 16], [738, 5, 16], [762, 0, 11], [930, -5, 10], [930, 5, 10],
  [1092, 6, 10], [1110, 6, 8.5], [1280, 0, 15], [1302, 0, 17], [1326, 0, 11], [1478, -5, 10],
  [1496, -5, 8.5], [1636, 6, 10], [1654, 6, 8.5], [1842, 0, 17], [1866, -5, 19], [1866, 5, 19], [1892, 0, 13],
  [2032, 14, 12], [2076, -14, 12], [2120, 14, 12], [2326, -6, 8.5], [2424, 0, 12], [2446, 0, 11], [2624, -5, 10], [2624, 5, 10],
  [2896, 0, 17], [2920, -5, 19], [2920, 5, 19], [2946, 0, 13],
].map(([s, x, h]) => ({ s, x, h }))

/* What stands on the run. hx and hz are half its width and depth, top is how high you must be to clear it.
   Snowmen burst, gates reward riding between the poles, snowballs roll from side to side. */
const KINDS = {
  rock: { hx: 1.7, hz: 1.7, top: 2.3 },
  tree: { hx: 1.3, hz: 1.3, top: 4.6 },
  fence: { hx: 4.2, hz: 0.8, top: 1.5 },
  ball: { hx: 1.9, hz: 1.9, top: 4 },
  snowman: { hx: 1.1, hz: 1.2, top: 3 },
  gate: { hx: 2.9, hz: 0, top: 4 },
}
const OBSTACLES = [
  [40, -5, 'gate'], [62, 5, 'gate'], [84, -4, 'gate'], [106, 3, 'gate'],
  [256, 0.5, 'snowman'], [261, 2.4, 'snowman'], [300, -12, 'tree'], [440, 10, 'fence'], [462, -11, 'rock'], [596, 9, 'rock'], [622, 12, 'tree'], [836, -9, 'tree'],
  [846, -5, 'snowman'], [852, 12, 'rock'], [970, 0, 'ball', 7], [1026, 9, 'tree'], [1176, 2.5, 'fence'], [1390, -10, 'tree'], [1408, 12, 'rock'],
  [1508, 8, 'fence'], [1556, 2, 'snowman'], [1561, 0, 'snowman'], [1566, 3.4, 'snowman'], [1674, -7, 'ball', 6], [1738, 11, 'rock'], [1748, -5, 'tree'], [1952, 0, 'rock'], [1964, 12, 'tree'],
  [2316, 0, 'snowman'], [2322, 1.7, 'snowman'], [2322, -1.7, 'snowman'], [2342, 13, 'tree'],
  [2474, -7, 'gate'], [2492, 5, 'gate'], [2510, -5, 'gate'], [2528, 7, 'gate'], [2546, 0, 'gate'], [2520, 0, 'ball', 11],
  [2600, 0, 'fence'], [2684, -11, 'fence'], [2700, 4.5, 'snowman'], [2806, 0, 'ball', 10], [2822, 0, 'ball', -10],
].map(([s, x, kind, roam = 0]) => ({ s, x, home: x, kind, roam, ...KINDS[kind] }))

const GRABS = ['INDY GRAB', 'MELON GRAB', 'METHOD AIR', 'NOSE GRAB', 'STALEFISH', 'JAPAN AIR']

const pipeAt = (s) => {
  for (const p of PIPES) if (s > p.a && s < p.b) return smooth(p.a, p.a + 26, s) * (1 - smooth(p.b - 26, p.b, s))
  return 0
}
const rollerAt = (s) => ROLLERS.find((r) => s > r.s && s < r.s + r.len)

function profile(s, x) {
  const a = Math.abs(x)
  let form = 0
  if (a > 4) {
    const pipe = pipeAt(s)
    if (pipe) form = pipe * PIPE_H * Math.pow(Math.min(1, (a - 4) / 12.3), 1.8)
  }
  if (a < 20) {
    const r = rollerAt(s)
    if (r) form += r.h * Math.pow(Math.sin((Math.PI * (s - r.s)) / r.gap), 2) * (1 - smooth(14, 20, a))
  }
  if (a < 13) return form
  if (a <= 20) return form + (a - 13) * (a - 13) * 0.05
  const bumps = Math.sin(s * 0.09 + x * 0.3) * 1.5 + Math.sin(s * 0.031 + x * 0.11) * 3.2
  const drifts = a > 22 ? ((noise3(s * 0.075, x * 0.085, 1) - 0.5) * 6 + (noise3(s * 0.23, x * 0.26, 7) - 0.5) * 1.7) * Math.min(1, (a - 22) / 16) : 0
  return form + 2.45 + (a - 20) * 0.6 + bumps * Math.min(1, (a - 20) / 14) + drifts
}

const rampAt = (s, x) => {
  for (const r of RAMPS) {
    if (s >= r.s && s <= r.s + r.len && Math.abs(x - r.x) <= r.w / 2) return r
  }
  return null
}
const lipOf = (r) => r.s + (r.up || r.len)
const rampHeight = (r, s) => {
  const d = s - r.s
  const up = r.up || r.len
  if (!r.deck || d <= up) return r.h * Math.pow(clamp(d / up, 0, 1), 1.6)
  if (d <= up + r.deck) return r.h - 0.3 * smooth(0, 2, d - up)
  return (r.h - 0.3) * (1 - smooth(up + r.deck, r.len, d))
}
const railH = (r, s) => r.h + (r.rise ? r.rise * Math.sin(Math.PI * clamp((s - r.a) / (r.b - r.a), 0, 1)) : 0)
const ground = (s, x) => {
  const r = rampAt(s, x)
  return profile(s, x) + (r ? rampHeight(r, s) : 0)
}
const railX = (r, s) => lerp(r.x0, r.x1, clamp((s - r.a) / (r.b - r.a), 0, 1))

/* The centreline is integrated once from heading and pitch curves, then sampled. */
class Track {
  constructor() {
    const n = Math.floor((S1 - S0) / DS) + 1
    this.n = n
    this.P = []
    this.F = []
    this.R = []
    this.N = []
    this.K = new Float32Array(n)
    const heading = (s) =>
      (0.5 * Math.sin((TAU * s) / 430) + 0.14 * Math.sin((TAU * s) / 210)) *
      smooth(0, 140, s) * (1 - smooth(FINISH - 160, FINISH + 10, s))
    const pitch = (s) =>
      (0.27 + 0.09 * Math.sin(s / 55) + 0.045 * Math.sin(s / 23)) * smooth(-14, 40, s) * (1 - smooth(FINISH - 10, FINISH + 60, s))
    const p = new THREE.Vector3()
    const up = new THREE.Vector3(0, 1, 0)
    for (let i = 0; i < n; i++) {
      const s = S0 + i * DS
      const h = heading(s)
      const g = pitch(s)
      const k = (heading(s + 1) - heading(s - 1)) / 2
      const f = new THREE.Vector3(Math.sin(h) * Math.cos(g), -Math.sin(g), -Math.cos(h) * Math.cos(g))
      const r0 = new THREE.Vector3().crossVectors(f, up).normalize()
      const u0 = new THREE.Vector3().crossVectors(r0, f)
      const roll = k * 21
      const r = r0.clone().multiplyScalar(Math.cos(roll)).addScaledVector(u0, -Math.sin(roll))
      this.P.push(p.clone())
      this.F.push(f)
      this.R.push(r)
      this.N.push(new THREE.Vector3().crossVectors(r, f))
      this.K[i] = k
      p.addScaledVector(f, DS)
    }
  }
  frame(s, out) {
    const u = clamp((s - S0) / DS, 0, this.n - 1.001)
    const i = Math.floor(u)
    const t = u - i
    out.P.lerpVectors(this.P[i], this.P[i + 1], t)
    out.F.lerpVectors(this.F[i], this.F[i + 1], t).normalize()
    out.R.lerpVectors(this.R[i], this.R[i + 1], t).normalize()
    out.N.lerpVectors(this.N[i], this.N[i + 1], t).normalize()
    out.k = lerp(this.K[i], this.K[i + 1], t)
    return out
  }
  point(s, x, h, out = new THREE.Vector3()) {
    const f = this.frame(s, TMP_FRAME)
    return out.copy(f.P).addScaledVector(f.R, x).addScaledVector(f.N, h)
  }
  quat(s, out = new THREE.Quaternion()) {
    const f = this.frame(s, TMP_FRAME)
    TMP_M.makeBasis(f.R, f.N, TMP_V.copy(f.F).negate())
    return out.setFromRotationMatrix(TMP_M)
  }
}
const newFrame = () => ({ P: new THREE.Vector3(), F: new THREE.Vector3(), R: new THREE.Vector3(), N: new THREE.Vector3(), k: 0 })
const TMP_FRAME = newFrame()
const TMP_M = new THREE.Matrix4()
const TMP_V = new THREE.Vector3()
const TMP_C = new THREE.Color()
const FLIP_Y = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI)

/* ============================================================================
   AUDIO: effects and soundtrack are synthesised with the Web Audio API.
   To race to your own songs, drop audio files into src/music.
============================================================================ */

const SONGS = Object.values(import.meta.glob('./music/*.{mp3,m4a,aac,ogg,opus,wav,flac}', { eager: true, query: '?url', import: 'default' }))
const midi = (n) => 440 * Math.pow(2, (n - 69) / 12)

/* The race tune: four chords a phrase, two alternating progressions, and a hook for each.
   Hooks are written per bar as [sixteenth step, note]. */
const CHORDS = [
  [[45, [57, 60, 64]], [41, [57, 60, 65]], [48, [55, 60, 64]], [43, [55, 59, 62]]],
  [[41, [57, 60, 65]], [43, [59, 62, 67]], [45, [60, 64, 69]], [48, [60, 64, 67]]],
]
const HOOKS = [
  [[[0, 69], [3, 72], [6, 76], [10, 74], [12, 72]], [[0, 69], [3, 72], [6, 77], [10, 76], [12, 72]], [[0, 67], [3, 72], [6, 76], [10, 79], [12, 76]], [[0, 74], [4, 71], [8, 74], [11, 76], [14, 79]]],
  [[[0, 81], [4, 79], [6, 76], [10, 79], [12, 81]], [[0, 83], [4, 81], [6, 79], [10, 74], [12, 79]], [[0, 84], [4, 83], [6, 81], [10, 76], [12, 81]], [[0, 79], [4, 76], [8, 79], [12, 84], [14, 83]]],
]
/* what plays in each eight-bar section of the race loop */
const SECTIONS = [
  { tune: 0, drums: 2, bass: 1, arp: 1, pad: 1, lead: 0 },
  { tune: 0, drums: 2, bass: 1, arp: 1, pad: 1, lead: 1 },
  { tune: 1, drums: 1, bass: 1, arp: 1, pad: 1, lead: 0 },
  { tune: 1, drums: 2, bass: 1, arp: 1, pad: 1, lead: 1 },
]
const LOBBY = { tune: 0, drums: 0, bass: 1, arp: 1, pad: 1, lead: 0 }

class Sound {
  constructor() {
    this.ctx = null
    this.muted = false
    this.wild = false
    this.racing = false
    this.musicOn = true
    this.level = { music: 0.7, sfx: 0.8 }
    this.step = 0
    this.nextNote = 0
    this.song = null
    this.songs = 0
    this.live = false
    this.held = false
    this.soar = 0
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume()
      return
    }
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    this.build(new AC())
    this.timer = setInterval(() => this.schedule(), 40)
  }

  build(ctx) {
    this.ctx = ctx
    const gain = (v, to) => {
      const g = ctx.createGain()
      g.gain.value = v
      if (to) g.connect(to)
      return g
    }
    const limit = ctx.createDynamicsCompressor()
    limit.threshold.value = -10
    limit.knee.value = 8
    limit.ratio.value = 10
    limit.attack.value = 0.002
    limit.release.value = 0.16
    limit.connect(ctx.destination)
    this.master = gain(this.muted ? 0 : 0.85, limit)
    this.sfx = gain(this.level.sfx, this.master)

    /* music: volume <- duck (steps aside for big moments) <- tone (muffles in huge air) <- synth or song */
    this.musicVol = gain(this.musicOn ? this.level.music : 0, this.master)
    this.duck = gain(1, this.musicVol)
    this.veil = ctx.createBiquadFilter()
    this.veil.type = 'lowpass'
    this.veil.frequency.value = 18000
    this.veil.connect(this.duck)
    this.synth = gain(0.5, this.veil)
    this.drums = gain(1, this.synth)
    this.pump = gain(1, this.synth)
    this.echo = gain(0.3)
    const delay = ctx.createDelay(1)
    delay.delayTime.value = 0.326
    const back = gain(0.36, delay)
    this.echo.connect(delay).connect(back)
    delay.connect(this.pump)

    this.bake()
    /* the mountain answers: a long soft tail with two distant slaps */
    this.room = ctx.createConvolver()
    this.room.buffer = this.smp.valley
    this.send = gain(0.3, this.room)
    this.room.connect(this.master)

    this.loops = {
      wind: this.stream('rumble', [['bandpass', 420, 0.5]], this.sfx),
      gust: this.stream('white', [['bandpass', 1500, 1.4]], this.sfx),
      glide: this.stream('snow', [['bandpass', 2400, 0.5]], this.sfx),
      carve: this.stream('snow', [['highpass', 1300, 0.7], ['peaking', 3200, 1]], this.sfx),
      jet: this.stream('rumble', [['lowpass', 380, 1.5]], this.sfx),
      flame: this.stream('white', [['bandpass', 1900, 0.6]], this.sfx),
      rail: this.stream('snow', [['bandpass', 2850, 14]], this.sfx),
      ringing: this.stream('white', [['bandpass', 4720, 26]], this.sfx),
      body: this.stream('rumble', [['bandpass', 240, 3]], this.sfx),
      whirl: this.stream('white', [['bandpass', 700, 2.2]], this.sfx),
    }
    this.nextNote = ctx.currentTime + 0.1
  }

  /* Draw every recording the game needs once: noises for snow, wind and steel, drums, and the valley echo. */
  bake() {
    const rate = this.ctx.sampleRate
    const make = (sec, fn, loop = 0, channels = 1) => {
      const n = Math.floor(sec * rate)
      const over = Math.floor(loop * rate)
      const buf = this.ctx.createBuffer(channels, n, rate)
      for (let c = 0; c < channels; c++) {
        const f = fn(c)
        const d = buf.getChannelData(c)
        const tail = new Float32Array(over)
        for (let i = 0; i < n + over; i++) {
          const v = f(i / rate)
          if (i < n) d[i] = v
          else tail[i - n] = v
        }
        for (let i = 0; i < over; i++) d[i] = lerp(tail[i], d[i], i / over)
      }
      return buf
    }
    const white = () => Math.random() * 2 - 1
    const low = (k) => { let y = 0; return (x) => (y += (x - y) * k) }
    const high = (k) => { const l = low(k); return (x) => x - l(x) }
    const drop = (from, to, fall) => { let p = 0; return (t) => Math.sin((p += (TAU * (to + (from - to) * Math.exp(-t * fall))) / rate)) }
    this.smp = {
      white: make(2.3, () => white, 0.2),
      rumble: make(4.1, () => { let b = 0; return () => (b = (b + 0.03 * white()) / 1.03) * 4.2 }, 0.4),
      /* thousands of tiny crystals breaking, rather than an even hiss */
      snow: make(3.1, () => { let e = 0; const l = low(0.7); return () => { if (Math.random() < 0.006) e = Math.max(e, 0.35 + Math.random() * 1.1); e *= 0.988; return l(white()) * (0.16 + e) } }, 0.2),
      valley: make(2.4, () => { const l = low(0.3); return (t) => l(white()) * (Math.pow(1 - t / 2.4, 2) * Math.exp(-t * 2.4) + 0.5 * Math.exp(-(((t - 0.34) / 0.03) ** 2)) + 0.3 * Math.exp(-(((t - 0.61) / 0.05) ** 2))) * smooth(0, 0.012, t) }, 0, 2),
      kick: make(0.42, () => { const s = drop(178, 47, 34); const h = high(0.4); return (t) => Math.tanh((s(t) * Math.exp(-t * 8) * 1.7) + h(white()) * Math.exp(-t * 320) * 0.7) * smooth(0.42, 0.34, t) }),
      snare: make(0.32, () => { const s = drop(240, 182, 30); const h = high(0.16); return (t) => Math.tanh(s(t) * Math.exp(-t * 24) * 0.9 + h(white()) * Math.exp(-t * 15) * 1.1) * smooth(0.32, 0.24, t) }),
      clap: make(0.3, () => { const h = high(0.12); const l = low(0.5); return (t) => l(h(white())) * ([0, 0.011, 0.023].reduce((a, q) => a + (t >= q ? Math.exp(-(t - q) * 190) : 0), 0) + (t > 0.03 ? Math.exp(-(t - 0.03) * 20) * 0.7 : 0)) * 1.5 }),
      hat: make(0.09, () => { const h = high(0.75); return (t) => h(white()) * Math.exp(-t * 62) * 1.5 }),
      open: make(0.36, () => { const h = high(0.72); return (t) => h(white()) * Math.exp(-t * 11) * 1.3 }),
      cymbal: make(2.2, () => { const h = high(0.55); return (t) => h(white()) * (Math.exp(-t * 2.4) * 0.8 + Math.exp(-t * 26) * 0.6) }),
      thud: make(0.5, () => { const s = drop(120, 40, 22); const l = low(0.06); return (t) => Math.tanh(s(t) * Math.exp(-t * 9) * 1.6 + l(white()) * Math.exp(-t * 14) * 3) * smooth(0.5, 0.4, t) }),
      knock: make(0.12, () => { const a = drop(520, 390, 60); const b = drop(1240, 1130, 60); return (t) => (a(t) * 0.7 + b(t) * 0.35 + white() * 0.35 * Math.exp(-t * 500)) * Math.exp(-t * 52) }),
      crunch: make(0.6, () => { let e = 0; const l = low(0.42); return (t) => { if (Math.random() < 0.012) e = Math.random() * 1.6; e *= 0.985; return l(white()) * (0.45 * Math.exp(-t * 18) + e * Math.exp(-t * 6)) } }),
    }
  }

  stream(name, chain, out) {
    const { ctx } = this
    const src = ctx.createBufferSource()
    src.buffer = this.smp[name]
    src.loop = true
    let node = src
    const filters = chain.map(([type, freq, q]) => {
      const f = ctx.createBiquadFilter()
      f.type = type
      f.frequency.value = freq
      f.Q.value = q
      if (type === 'peaking') f.gain.value = 9
      node = node.connect(f)
      return f
    })
    const gain = ctx.createGain()
    gain.gain.value = 0
    node.connect(gain).connect(out)
    src.start(0, Math.random() * 1.5)
    return { src, filter: filters[0], gain }
  }

  setMuted(m) {
    this.muted = m
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.03)
  }
  setMusic(on) {
    this.musicOn = on
    this.setLevel('music', this.level.music)
  }
  setLevel(name, v) {
    this.level[name] = v
    if (!this.ctx) return
    if (name === 'sfx') this.sfx.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03)
    else this.musicVol.gain.setTargetAtTime(this.musicOn ? v : 0, this.ctx.currentTime, 0.05)
  }

  suspend(on) {
    if (!this.ctx) return
    if (on) {
      this.ctx.suspend()
      this.song?.pause()
    } else {
      this.ctx.resume()
      if (this.live) this.song.play().catch(() => { this.live = false })
    }
  }

  /* While paused the music drops to a murmur behind the wall. */
  hold(on) {
    this.held = on
    if (on) this.ride({})
    this.shape()
  }
  shape() {
    if (!this.ctx) return
    this.veil.frequency.setTargetAtTime(this.held ? 420 : 18000 * Math.pow(0.13, this.soar), this.ctx.currentTime, this.held ? 0.08 : 0.12)
  }

  /* The race begins: the player's own song if there is one, otherwise the built-in tune from its first bar. */
  startRace() {
    this.racing = true
    this.wild = false
    this.step = 0
    this.held = false
    this.soar = 0
    this.shape()
    if (!this.ctx) return
    this.nextNote = this.ctx.currentTime + 0.08
    if (SONGS.length) this.playSong()
  }
  stopRace() {
    this.racing = this.wild = this.held = false
    this.soar = 0
    this.shape()
    this.step = 0
    if (!this.live) return
    this.live = false
    this.songVol.gain.setTargetAtTime(0, this.ctx.currentTime, 0.35)
    clearTimeout(this.fade)
    this.fade = setTimeout(() => this.song.pause(), 1500)
    this.nextNote = this.ctx.currentTime + 1.2
  }
  playSong() {
    if (!this.song) {
      this.song = new Audio()
      this.songVol = this.ctx.createGain()
      this.ctx.createMediaElementSource(this.song).connect(this.songVol).connect(this.veil)
      this.song.addEventListener('ended', () => { if (this.live) this.playSong() })
      this.song.addEventListener('error', () => { this.live = false })
    }
    clearTimeout(this.fade)
    this.live = true
    this.song.src = SONGS[this.songs++ % SONGS.length]
    this.songVol.gain.cancelScheduledValues(this.ctx.currentTime)
    this.songVol.gain.setTargetAtTime(0.8, this.ctx.currentTime, 0.05)
    this.song.play().catch((e) => { if (e.name !== 'AbortError') this.live = false })
  }

  /* Everything continuous about riding, every frame. */
  ride({ speed = 0, carve = 0, boost = 0, grind = 0, snow = 0, whirl = 0, air = 0 }) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k)
    const L = this.loops
    const gust = 0.75 + 0.25 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1)
    set(L.wind.gain.gain, (speed * speed * 0.5 + air * 0.2) * gust)
    set(L.wind.filter.frequency, 260 + speed * 520 + air * 160)
    set(L.gust.gain.gain, (speed * speed * 0.045 + air * speed * 0.05) * gust)
    set(L.gust.filter.frequency, 900 + speed * 1300 * gust)
    set(L.glide.gain.gain, snow * speed * 0.2)
    set(L.glide.src.playbackRate, 0.7 + speed * 0.5)
    set(L.carve.gain.gain, carve * 0.4, 0.035)
    set(L.carve.src.playbackRate, 0.75 + carve * 0.45)
    set(L.jet.gain.gain, boost * 0.45)
    set(L.jet.filter.frequency, 200 + boost * 420)
    set(L.flame.gain.gain, boost * 0.075)
    set(L.rail.gain.gain, grind * 1.1, 0.02)
    set(L.rail.src.playbackRate, 0.8 + speed * 0.5)
    set(L.ringing.gain.gain, grind * 0.3, 0.02)
    set(L.body.gain.gain, grind * 0.7, 0.02)
    set(L.whirl.gain.gain, whirl * 0.17 * (0.6 + 0.4 * Math.sin(t * 24)), 0.03)
    set(L.whirl.filter.frequency, 420 + whirl * 700, 0.05)
    if (Math.abs(air - this.soar) > 0.01) {
      this.soar = air
      this.shape()
    }
  }

  /* ---- building blocks ---- */
  tone(freq, dur, { type = 'sine', vol = 0.2, at = 0, to = 0, out = this.sfx, cut = 0, wet = 0, soft = 0.006, keep = 0, detune = 0 } = {}) {
    if (!this.ctx) return
    const t = this.ctx.currentTime + at
    const o = this.ctx.createOscillator()
    const g = this.ctx.createGain()
    o.type = type
    o.detune.value = detune
    o.frequency.setValueAtTime(freq, t)
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur)
    const rise = Math.min(soft, dur * 0.6)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + rise)
    g.gain.setTargetAtTime(0, t + rise + keep * dur, (dur * (1 - keep)) / 5)
    let head = o
    if (cut) {
      const f = this.ctx.createBiquadFilter()
      f.type = 'lowpass'
      f.Q.value = 3
      f.frequency.setValueAtTime(cut, t)
      f.frequency.exponentialRampToValueAtTime(Math.max(120, cut * 0.22), t + dur)
      head = o.connect(f)
    }
    head.connect(g).connect(out)
    if (wet) this.splash(g, wet)
    o.start(t)
    o.stop(t + dur * 1.35 + 0.03)
  }

  splash(node, k) {
    const g = this.ctx.createGain()
    g.gain.value = k
    node.connect(g).connect(this.send)
  }

  hit(name, { vol = 0.5, rate = 1, at = 0, out = this.sfx, pan = 0, wet = 0, type = '', freq = 1000, to = 0, q = 0.8, dur = 0, rise = 0 } = {}) {
    if (!this.ctx) return
    const { ctx } = this
    const t = ctx.currentTime + at
    const src = ctx.createBufferSource()
    src.buffer = this.smp[name]
    src.playbackRate.value = rate
    const len = dur || src.buffer.duration / rate
    let node = src
    if (type) {
      const f = ctx.createBiquadFilter()
      f.type = type
      f.Q.value = q
      f.frequency.setValueAtTime(freq, t)
      if (to) f.frequency.exponentialRampToValueAtTime(to, t + len)
      node = node.connect(f)
    }
    const g = ctx.createGain()
    if (rise) {
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(vol, t + rise)
    } else g.gain.setValueAtTime(vol, t)
    if (dur) {
      src.loop = src.buffer.duration < dur + 1
      g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    }
    node = node.connect(g)
    if (pan) {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      node = node.connect(p)
    }
    node.connect(out)
    if (wet) this.splash(g, wet)
    src.start(t, dur ? Math.random() : 0)
    src.stop(t + len + 0.02)
  }

  bell(note, vol, at = 0) {
    this.tone(midi(note), 0.9, { vol, at, wet: 0.7 })
    this.tone(midi(note) * 2.76, 0.28, { vol: vol * 0.35, at, wet: 0.4 })
    this.tone(midi(note) * 5.4, 0.09, { vol: vol * 0.2, at })
  }

  /* Music steps back for a moment so an effect can land. */
  dip(depth, time) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const g = this.duck.gain
    g.cancelScheduledValues(t)
    g.setTargetAtTime(1 - depth, t, 0.03)
    g.setTargetAtTime(1, t + time, 0.25)
  }

  /* A slope-side crowd: breath through two vowels, a dozen voices sliding up, a few whistles. */
  cheer(k, dur = 1.6, at = 0) {
    if (!this.ctx) return
    this.hit('white', { vol: 0.62 * k, type: 'bandpass', freq: 900, to: 760, q: 1.1, dur, rise: 0.22, at, wet: 0.5 })
    this.hit('white', { vol: 0.3 * k, type: 'bandpass', freq: 2300, to: 1700, q: 1.3, dur: dur * 0.85, rise: 0.16, at, wet: 0.5 })
    for (let i = 0; i < 9; i++) {
      const f = rand(210, 520)
      this.tone(f, dur * rand(0.4, 0.8), { type: 'sawtooth', vol: 0.034 * k, to: f * rand(1.15, 1.5), cut: rand(1300, 2400), at: at + rand(0, 0.35), soft: 0.12, wet: 0.8, detune: rand(-30, 30) })
    }
    for (let i = 0; i < 2; i++) this.tone(rand(1900, 2200), 0.32, { vol: 0.02 * k, to: rand(2700, 3100), at: at + rand(0.15, dur * 0.5), soft: 0.05, wet: 0.8 })
  }

  /* ---- moments ---- */
  click() { this.hit('knock', { vol: 0.6, rate: 1.7 }); this.tone(1320, 0.05, { vol: 0.06 }) }
  beep(go) {
    if (go) {
      for (const n of [57, 64, 69, 76]) this.tone(midi(n), 0.8, { type: 'sawtooth', vol: 0.1, cut: 4200, wet: 0.5 })
      this.hit('thud', { vol: 0.8 })
      this.hit('knock', { vol: 0.7, rate: 0.6, wet: 0.5 })
      this.cheer(1, 1.8)
    } else {
      this.tone(midi(57), 0.3, { type: 'triangle', vol: 0.5, wet: 0.35, keep: 0.3 })
      this.tone(midi(69), 0.2, { type: 'square', vol: 0.09, cut: 2600 })
    }
  }
  jump(p = 0.5) {
    this.hit('knock', { vol: 0.75, rate: 0.72 + Math.random() * 0.1 })
    this.hit('thud', { vol: 0.35, rate: 1.5 })
    this.hit('crunch', { vol: 0.5, rate: 1.2 })
    this.hit('white', { vol: 0.1 + p * 0.12, type: 'bandpass', freq: 500, to: 2200 + p * 1600, q: 1.2, dur: 0.35 + p * 0.3, rise: 0.08, wet: 0.2 })
  }
  land(k = 0.5) {
    this.hit('thud', { vol: 0.5 + k * 0.6, rate: 1.25 - k * 0.35 })
    this.hit('crunch', { vol: 0.8 + k * 0.5, rate: 1.05 - k * 0.2, wet: 0.15 })
    this.hit('knock', { vol: 0.3, rate: 0.55, at: 0.012 })
    this.hit('snow', { vol: 0.16 + k * 0.3, type: 'highpass', freq: 1500, dur: 0.35 + k * 0.45, rise: 0.03 })
    if (k > 0.6) this.dip(0.3, 0.12)
  }
  grab() {
    this.hit('knock', { vol: 0.8, rate: 1.15 })
    this.hit('clap', { vol: 0.4, rate: 0.8 })
    this.hit('white', { vol: 0.06, type: 'bandpass', freq: 1800, to: 700, dur: 0.16 })
  }
  trick(level) {
    const scale = [69, 72, 76, 79, 81, 84, 88]
    const n = clamp(1 + level, 2, 6)
    for (let i = 0; i < n; i++) this.bell(scale[i], 0.12, i * 0.055)
    if (level >= 2) this.cheer(clamp(level * 0.2, 0.35, 1), 1 + level * 0.18, 0.05)
  }
  letter(i) {
    this.bell([76, 79, 83, 88][i], 0.16, 0.12)
    this.tone(midi([64, 67, 71, 76][i]), 0.5, { type: 'sawtooth', vol: 0.1, cut: 3600, at: 0.12, wet: 0.4 })
  }
  shove() {
    this.hit('thud', { vol: 1, rate: 1.35 })
    this.hit('clap', { vol: 0.45, rate: 0.55 })
    this.hit('crunch', { vol: 0.5, rate: 0.9, at: 0.04 })
    this.tone(150, 0.16, { type: 'triangle', vol: 0.3, to: 60 })
  }
  ring() { [88, 93, 100].forEach((n, i) => this.bell(n, 0.09, i * 0.05)) }
  rail() {
    this.hit('knock', { vol: 0.7, rate: 1.3, wet: 0.3 })
    ;[1180, 2870, 4310, 6100].forEach((f, i) => this.tone(f, 0.5 - i * 0.09, { vol: 0.12 / (i + 1), wet: 0.4 }))
  }
  pad() {
    this.hit('white', { vol: 0.24, type: 'bandpass', freq: 380, to: 4200, q: 1.6, dur: 0.6, rise: 0.12 })
    this.hit('thud', { vol: 0.55, rate: 1.4 })
    this.tone(110, 0.5, { type: 'sawtooth', vol: 0.13, to: 440, cut: 2400 })
  }
  /* a short run of whimpers, each lower than the last */
  sob(id, k) {
    const f = { pip: 860, rusty: 700, blaze: 540, tank: 230 }[id]
    ;[0, 0.24, 0.46, 0.8].forEach((at, i) => {
      const last = i === 3
      this.tone(f * (1.12 - i * 0.05), last ? 0.7 : 0.17, { type: 'triangle', vol: 0.16 * k, to: f * (last ? 0.62 : 0.86), at, cut: f * 5, soft: 0.03, keep: 0.4, wet: 0.4 })
      this.tone(f * 1.01 * (1.12 - i * 0.05), last ? 0.7 : 0.17, { type: 'sawtooth', vol: 0.035 * k, to: f * (last ? 0.62 : 0.86), at, cut: f * 3, soft: 0.03, keep: 0.4, wet: 0.4 })
    })
  }
  crash() {
    this.dip(0.55, 0.5)
    ;[0, 0.17, 0.33, 0.55].forEach((at, i) => {
      this.hit('thud', { vol: 1 - i * 0.2, rate: 1 + i * 0.14 + Math.random() * 0.1, at, pan: i % 2 ? 0.25 : -0.25 })
      this.hit('crunch', { vol: 1.1 - i * 0.2, rate: 0.75 + i * 0.12, at })
      if (i) this.hit('knock', { vol: 0.5 - i * 0.1, rate: 0.7 + Math.random() * 0.5, at: at + 0.05, pan: i % 2 ? -0.4 : 0.4, wet: 0.3 })
    })
    this.hit('snow', { vol: 0.5, type: 'lowpass', freq: 5200, to: 900, dur: 1.1 })
    this.hit('white', { vol: 0.07, type: 'bandpass', freq: 620, to: 420, q: 1.6, dur: 1, rise: 0.25, at: 0.1, wet: 0.6 })
  }

  /* Each animal's signature trick has a voice of its own. */
  uber(id, set = 0) {
    if (!this.ctx) return
    this.dip(0.45, 0.55)
    this.hit('white', { vol: 0.2, type: 'bandpass', freq: 300 + set * 160, to: 3800, q: 1.5, dur: 0.6, rise: 0.2, wet: 0.3 })
    if (id === 'pip') {
      /* an icy drill, a glassy whirl, a tumbling ball */
      if (!set) {
        this.warble('white', 2300, 1300, 6, 1.3, 0.7)
        this.tone(420, 0.7, { type: 'triangle', vol: 0.4, to: 1300, wet: 0.5, soft: 0.05 })
      } else if (set === 1) for (let i = 0; i < 6; i++) this.bell(88 + [0, 3, 7, 12, 7, 15][i], 0.13, i * 0.11)
      else for (let i = 0; i < 4; i++) {
        this.hit('thud', { vol: 0.6, rate: 1.1 + i * 0.12, at: i * 0.14 })
        this.tone(300 + i * 90, 0.13, { type: 'triangle', vol: 0.14, to: 620 + i * 120, at: i * 0.14, wet: 0.3 })
      }
    } else if (id === 'rusty') {
      /* a bar of breakbeat per set; the last is scratched into the freezes */
      for (const at of [0, set === 1 ? 0.26 : 0.44]) {
        this.hit('thud', { vol: 0.7, rate: 0.95, at })
        this.tone(130, 0.16, { vol: 0.28, to: 46, at })
      }
      for (const at of set === 1 ? [0.18, 0.53, 0.61] : [0.18, 0.53]) {
        this.hit('white', { vol: 0.5, type: 'bandpass', freq: 1900, to: 1200, q: 0.7, dur: 0.12, at, wet: 0.25 })
        this.hit('knock', { vol: 0.5, rate: 1.5, at })
      }
      for (let i = 0; i < 8; i++) this.hit('white', { vol: 0.14, type: 'highpass', freq: 7000, dur: 0.035, at: 0.0875 * i, pan: i % 2 ? 0.3 : -0.3 })
      for (const [at, freq, to] of [[[0.35, 700, 3000]], [[0.44, 3200, 700]], [[0, 500, 3400], [0.23, 3400, 600], [0.44, 700, 4200]]][set]) {
        this.hit('white', { vol: 0.45, type: 'bandpass', freq, to, q: 5, dur: 0.09, at, wet: 0.15 })
        this.tone(freq * 0.4, 0.09, { type: 'sawtooth', vol: 0.09, to: to * 0.4, at, cut: 3600 })
      }
    } else if (id === 'blaze') {
      /* a howl at the moon, a rush of wind, the board clattering round */
      if (!set) this.howl()
      else if (set === 1) this.warble('white', 1000, 600, 3, 2, 0.7)
      else for (let i = 0; i < 6; i++) {
        this.hit('knock', { vol: 0.5, rate: 1 + i * 0.1, at: i * 0.11, pan: i % 2 ? 0.4 : -0.4, wet: 0.3 })
        this.hit('white', { vol: 0.24, type: 'bandpass', freq: 1200 + i * 200, to: 500, dur: 0.08, at: i * 0.11 })
      }
    } else if (!set) for (let i = 0; i < 6; i++) this.hit('thud', { vol: 0.8, rate: i % 2 ? 1.45 : 1.25, at: 0.04 + i * 0.12, pan: i % 2 ? 0.3 : -0.3, wet: 0.35 })
    else if (set === 1) for (let i = 0; i < 6; i++) {
      this.hit('thud', { vol: 0.42, rate: 2.1, at: i * 0.115, pan: i % 2 ? 0.5 : -0.5 })
      this.hit('white', { vol: 0.24, type: 'bandpass', freq: 900, to: 420, dur: 0.07, at: i * 0.115, pan: i % 2 ? 0.5 : -0.5 })
    }
    else this.growl(0.5, 0.02)
  }
  warble(name, freq, depth, speed, vol, dur = 1.18) {
    const { ctx } = this
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.smp[name]
    src.loop = true
    const f = ctx.createBiquadFilter()
    f.type = 'bandpass'
    f.Q.value = 5
    f.frequency.value = freq
    const lfo = ctx.createOscillator()
    lfo.frequency.setValueAtTime(speed * 0.5, t)
    lfo.frequency.linearRampToValueAtTime(speed * 1.5, t + dur)
    const amt = ctx.createGain()
    amt.gain.value = depth
    lfo.connect(amt).connect(f.frequency)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.17)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    src.connect(f).connect(g).connect(this.sfx)
    this.splash(g, 0.4)
    for (const n of [src, lfo]) { n.start(t); n.stop(t + dur + 0.07) }
  }
  howl() {
    const { ctx } = this
    const t = ctx.currentTime + 0.05
    const curve = new Float32Array([290, 410, 560, 625, 640, 636, 628, 610, 560, 470])
    const mouth = ctx.createBiquadFilter()
    mouth.type = 'bandpass'
    mouth.Q.value = 1.1
    mouth.frequency.setValueAtTime(520, t)
    mouth.frequency.linearRampToValueAtTime(1050, t + 0.5)
    mouth.frequency.linearRampToValueAtTime(620, t + 1.45)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.5, t + 0.22)
    g.gain.setValueAtTime(0.5, t + 1)
    g.gain.linearRampToValueAtTime(0.0001, t + 1.5)
    const shake = ctx.createOscillator()
    shake.frequency.value = 5.6
    const depth = ctx.createGain()
    depth.gain.setValueAtTime(0, t)
    depth.gain.linearRampToValueAtTime(16, t + 0.9)
    shake.connect(depth)
    for (const [k, type, v] of [[1, 'triangle', 1], [2, 'sine', 0.35], [1.004, 'sawtooth', 0.16]]) {
      const o = ctx.createOscillator()
      o.type = type
      o.frequency.setValueCurveAtTime(curve.map((f) => f * k), t, 1.45)
      depth.connect(o.detune)
      const m = ctx.createGain()
      m.gain.value = v
      o.connect(m).connect(mouth)
      o.start(t)
      o.stop(t + 1.55)
    }
    shake.start(t)
    shake.stop(t + 1.55)
    mouth.connect(g).connect(this.sfx)
    this.splash(g, 1.3)
    this.warble('white', 1000, 500, 3, 0.16)
  }
  growl(dur, at) {
    const { ctx } = this
    const t = ctx.currentTime + at
    const throat = ctx.createBiquadFilter()
    throat.type = 'lowpass'
    throat.Q.value = 5
    throat.frequency.setValueAtTime(380, t)
    throat.frequency.linearRampToValueAtTime(950, t + dur * 0.45)
    throat.frequency.linearRampToValueAtTime(300, t + dur)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.4, t + 0.08)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    const flutter = ctx.createOscillator()
    flutter.type = 'sawtooth'
    flutter.frequency.value = 31
    const depth = ctx.createGain()
    depth.gain.value = 0.2
    flutter.connect(depth).connect(g.gain)
    for (const f of [72, 109]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(f, t)
      o.frequency.linearRampToValueAtTime(f * 1.3, t + dur * 0.4)
      o.frequency.linearRampToValueAtTime(f * 0.8, t + dur)
      o.connect(throat)
      o.start(t)
      o.stop(t + dur)
    }
    flutter.start(t)
    flutter.stop(t + dur)
    throat.connect(g).connect(this.sfx)
    this.splash(g, 0.5)
  }
  wildStart() {
    this.dip(0.4, 0.5)
    ;[45, 57, 64, 69, 73, 76].forEach((n, i) => this.tone(midi(n), 1.3 - i * 0.08, { type: 'sawtooth', vol: 0.085, cut: 5200, at: i * 0.045, wet: 0.5, soft: 0.02 }))
    ;[81, 85, 88, 93, 97, 100].forEach((n, i) => this.bell(n, 0.08, 0.2 + i * 0.06))
    this.hit('cymbal', { vol: 0.35, wet: 0.3 })
    this.hit('thud', { vol: 1, rate: 0.7 })
    this.cheer(1, 2.2, 0.1)
  }
  slam() {
    this.dip(0.7, 0.6)
    this.hit('thud', { vol: 1.5, rate: 0.55, wet: 0.6 })
    this.hit('thud', { vol: 0.9, rate: 0.9, at: 0.03 })
    this.tone(74, 1.1, { vol: 0.8, to: 26 })
    this.hit('crunch', { vol: 1.3, rate: 0.55, wet: 0.4 })
    this.hit('rumble', { vol: 0.9, type: 'lowpass', freq: 600, to: 90, dur: 1.6 })
    this.cheer(0.9, 2, 0.25)
  }
  firework() {
    const pan = rand(-0.6, 0.6)
    this.tone(700, 0.5, { vol: 0.03, to: 2100, soft: 0.1 })
    this.hit('thud', { vol: 0.5, rate: 0.75, at: 0.5, pan, wet: 0.9 })
    for (let i = 0; i < 12; i++) this.hit('hat', { vol: rand(0.03, 0.1), rate: rand(0.5, 1), at: 0.62 + Math.random() * 0.7, pan: pan + rand(-0.3, 0.3), wet: 0.4 })
  }
  finish() {
    this.dip(0.6, 1.8)
    const tune = [[0, 69], [0.14, 69], [0.28, 69], [0.42, 73], [0.7, 76], [0.98, 73], [1.12, 76], [1.4, 81]]
    tune.forEach(([at, n], i) => {
      const len = i === 7 ? 1.3 : 0.26
      for (const [k, v] of [[0, 0.13], [-12, 0.1], [-5, 0.06]]) this.tone(midi(n + k), len, { type: 'sawtooth', vol: v, cut: 4800, at, wet: 0.4, soft: 0.015 })
      if (i > 2) this.hit('thud', { vol: 0.5, rate: 1.1, at })
    })
    this.hit('cymbal', { vol: 0.3, at: 1.4, wet: 0.4 })
    this.cheer(1.3, 3.4, 0.1)
  }

  /* ---- soundtrack ---- */
  schedule() {
    const { ctx } = this
    if (!ctx || ctx.state !== 'running') return
    if (this.nextNote < ctx.currentTime - 0.3) this.nextNote = ctx.currentTime + 0.05
    while (this.nextNote < ctx.currentTime + 0.22) {
      const len = 60 / (this.racing ? (this.wild ? 150 : 138) : 104) / 4
      if (!this.live && this.musicOn && !this.muted) this.playStep(this.step, Math.max(0, this.nextNote - ctx.currentTime), len)
      this.nextNote += len
      this.step = (this.step + 1) % 512
    }
  }

  playStep(step, at, len) {
    const { wild } = this
    const race = this.racing
    const bar = Math.floor(step / 16)
    const i = step % 16
    const part = race ? SECTIONS[Math.floor(bar / 8)] : LOBBY
    const [root, chord] = CHORDS[part.tune][bar % 4]
    const drums = wild ? 2 : part.drums
    const D = this.drums
    const P = this.pump
    const last = race && bar % 8 === 7

    if (race) {
      const kick = drums === 2 ? [0, 6, 10].includes(i) || (bar % 2 === 1 && i === 13) : i % 8 === 0
      if (kick) {
        this.hit('kick', { vol: 0.85, at, out: D })
        const t = this.ctx.currentTime + at
        P.gain.setValueAtTime(0.42, t)
        P.gain.linearRampToValueAtTime(1, t + len * 3)
      }
      if (i === 4 || i === 12) {
        this.hit('snare', { vol: 0.5, at, out: D })
        this.hit('clap', { vol: 0.24, at, out: D })
      }
      if (drums === 2 && (i === 7 || i === 9)) this.hit('snare', { vol: 0.09, rate: 1.1, at, out: D })
      if (last && i >= 8) this.hit('snare', { vol: 0.12 + (i - 8) * 0.05, rate: 1 + (i - 8) * 0.04, at, out: D })
      if (i % 2 === 0 || drums === 2) this.hit('hat', { vol: [0.2, 0.07, 0.14, 0.09][i % 4], rate: 1 + (i % 3) * 0.03, at, out: D, pan: 0.2 })
      if (i % 4 === 2) this.hit('open', { vol: 0.11, at, out: D, pan: -0.2 })
      if (i === 0 && bar % 8 === 0) this.hit('cymbal', { vol: 0.26, at, out: D })
      if (last && i === 0) this.hit('white', { vol: 0.12, type: 'bandpass', freq: 500, to: 6500, q: 1.2, dur: len * 16, rise: len * 14, at, out: this.synth })
    } else {
      if (i === 0 || i === 10) this.hit('kick', { vol: 0.42, at, out: D })
      if (i === 8) this.hit('clap', { vol: 0.13, at, out: D })
      if (i % 4 === 2) this.hit('hat', { vol: 0.08, at, out: D })
    }

    /* bass: a growling saw over a clean low sine */
    const line = race ? { 0: 0, 2: 0, 3: 12, 6: 0, 8: 0, 10: 7, 11: 12, 14: 0 } : { 0: 0, 6: 0, 10: 7 }
    if (part.bass && line[i] !== undefined) {
      const n = root + line[i]
      this.tone(midi(n - 12), len * 1.9, { vol: 0.27, keep: 0.4, at, out: P })
      this.tone(midi(n), len * 1.7, { type: 'sawtooth', vol: 0.16, cut: wild ? 2600 : 1300, at, out: P })
    }
    /* wide chords that breathe with the kick */
    if (part.pad && i === 0) chord.forEach((n, k) => [-9, 9].forEach((d) => this.tone(midi(n), len * 16.5, { type: 'sawtooth', vol: 0.034, cut: race ? 2600 : 1300, detune: d + k * 2, soft: len * 2, keep: 0.75, at, out: P })))
    if (race && (i === 3 || i === 11)) chord.forEach((n) => this.tone(midi(n + 12), 0.13, { type: 'sawtooth', vol: 0.05, cut: 5200, at, out: P }))
    if (part.arp && (race || i % 2 === 0)) {
      const n = chord[[0, 2, 1, 2][i % 4]] + (i % 8 > 3 ? 24 : 12)
      this.tone(midi(n), 0.14, { type: 'triangle', vol: i % 4 ? 0.055 : 0.085, at, out: P })
      if (i % 4 === 0) this.tone(midi(n), 0.12, { type: 'triangle', vol: 0.09, at, out: this.echo })
    }
    if (part.lead || (wild && race)) {
      const notes = HOOKS[part.tune][bar % 4]
      const k = notes.findIndex(([q]) => q === i)
      if (k >= 0) {
        const hold = ((notes[k + 1]?.[0] ?? 16) - i) * len * 0.95
        const f = midi(notes[k][1])
        for (const d of [-8, 8]) this.tone(f, hold, { type: 'sawtooth', vol: 0.085, cut: 6200, detune: d, soft: 0.012, keep: 0.45, at, out: P })
        this.tone(f, hold, { type: 'square', vol: 0.035, keep: 0.45, at, out: P })
        this.tone(f, hold * 0.7, { type: 'triangle', vol: 0.13, at, out: this.echo })
        if (wild) this.tone(f * 2, hold * 0.8, { type: 'square', vol: 0.028, at, out: P })
      }
    }
  }
}

const sound = new Sound()

/* ============================================================================
   MATERIAL + GEOMETRY HELPERS
============================================================================ */

const solid = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra })
const neon = (color, k = 0.6) => solid(color, { emissive: color, emissiveIntensity: k })
const glow = (color, opacity = 0.6) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })

const GEO = {
  ball: new THREE.IcosahedronGeometry(1, 2),
  bit: new THREE.IcosahedronGeometry(1, 1),
  box: new THREE.BoxGeometry(1, 1, 1),
  cone: new THREE.ConeGeometry(1, 1, 6),
  tube: new THREE.CylinderGeometry(1, 1, 1, 9),
}

function add(parent, geo, mat, p = [0, 0, 0], s = [1, 1, 1], r = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(...p)
  m.scale.set(...(Array.isArray(s) ? s : [s, s, s]))
  m.rotation.set(...r)
  m.castShadow = true
  parent.add(m)
  return m
}
const grp = (parent, x = 0, y = 0, z = 0) => {
  const g = new THREE.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}

/* One shared material draws every baked mesh: colour and glow live on the vertices. */
const BAKED = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide })
BAKED.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aGlow;\nvarying float vGlow;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = aGlow;')
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vGlow;')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;')
}
const bakeable = (m) => m.isMesh && !m.isInstancedMesh && m.material.isMeshLambertMaterial && !m.material.map && !m.material.vertexColors && !m.userData.live

function bakeMeshes(meshes, useWorld) {
  const parts = meshes.map((m) => {
    if (!useWorld) m.updateMatrix()
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', src.attributes.position)
    g.setAttribute('normal', src.attributes.normal)
    g.applyMatrix4(useWorld ? m.matrixWorld : m.matrix)
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) m.material.color.toArray(col, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n).fill(m.material.emissive.getHex() ? m.material.emissiveIntensity : 0), 1))
    return g
  })
  const out = new THREE.Mesh(mergeGeometries(parts), BAKED)
  out.castShadow = out.receiveShadow = true
  return out
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

/* ============================================================================
   SCULPTING KIT
   Bodies are described as blends of ellipsoids and limbs (a distance field),
   then turned into smooth meshes with surface nets when the game loads.
============================================================================ */

const ball = (x, y, z, a, b, c, o = {}) => ({ p: [x, y, z], r: [a, b, c], ...o })
const limb = (a, b, ra, rb, o = {}) => ({ a, b, ra, rb, ...o })
const mirror = (q) => (q.p
  ? { ...q, p: [-q.p[0], q.p[1], q.p[2]], t: q.t && [q.t[0], -q.t[1], -q.t[2]] }
  : { ...q, a: [-q.a[0], q.a[1], q.a[2]], b: [-q.b[0], q.b[1], q.b[2]] })
const both = (...list) => list.flatMap((q) => [q, mirror(q)])
const chain = (pts, radii, o = {}) => pts.slice(1).map((p, i) => limb(pts[i], p, radii[i], radii[i + 1], o))

const hash3 = (x, y, z) => {
  let h = Math.imul(Math.floor(x), 374761393) + Math.imul(Math.floor(y), 668265263) + Math.imul(Math.floor(z), 1440662683)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
function noise3(x, y, z) {
  const i = Math.floor(x)
  const j = Math.floor(y)
  const k = Math.floor(z)
  let u = x - i
  let v = y - j
  let w = z - k
  u = u * u * (3 - 2 * u)
  v = v * v * (3 - 2 * v)
  w = w * w * (3 - 2 * w)
  const a = lerp(lerp(hash3(i, j, k), hash3(i + 1, j, k), u), lerp(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), u), v)
  const b = lerp(lerp(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), u), lerp(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), u), v)
  return lerp(a, b, w)
}

function primDistance(q, x, y, z) {
  if (q.p) {
    let dx = x - q.p[0]
    let dy = y - q.p[1]
    let dz = z - q.p[2]
    if (q.inv) {
      const m = q.inv
      const ax = m[0] * dx + m[3] * dy + m[6] * dz
      const ay = m[1] * dx + m[4] * dy + m[7] * dz
      dz = m[2] * dx + m[5] * dy + m[8] * dz
      dx = ax
      dy = ay
    }
    const [a, b, c] = q.r
    if (q.sq) return (Math.pow((dx / a) ** 4 + (dy / b) ** 4 + (dz / c) ** 4, 0.25) - 1) * Math.min(a, b, c)
    const k0 = Math.sqrt((dx / a) ** 2 + (dy / b) ** 2 + (dz / c) ** 2)
    const k1 = Math.sqrt((dx / (a * a)) ** 2 + (dy / (b * b)) ** 2 + (dz / (c * c)) ** 2)
    return k1 < 1e-6 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1
  }
  const bx = q.b[0] - q.a[0]
  const by = q.b[1] - q.a[1]
  const bz = q.b[2] - q.a[2]
  const px = x - q.a[0]
  const py = y - q.a[1]
  const pz = z - q.a[2]
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz), 0, 1)
  return Math.sqrt((px - bx * h) ** 2 + (py - by * h) ** 2 + (pz - bz * h) ** 2) - lerp(q.ra, q.rb, h)
}

/* surface = [roughness, metalness, relief kind, glow]; relief: 1 fabric, 2 knit, 3 skin, 4 fur undercoat */
function sculpt({ prims, cell = 0.04, grow = 0, clip, disp, paint, color = '#ffffff', surface = [0.8, 0, 0, 0], fur = false, comb = [0, -0.6, 0], soft = 0.03 }) {
  const lo = [1e9, 1e9, 1e9]
  const hi = [-1e9, -1e9, -1e9]
  const base = new THREE.Color(color)
  const list = prims.map((q) => {
    const o = { ...q, col: q.c ? new THREE.Color(q.c) : base, f: q.f ?? 0, k: q.k ?? 0.07 }
    if (q.t) o.inv = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...q.t))).elements
    if (q.cut) return o
    for (let i = 0; i < 3; i++) {
      const r = q.p ? (q.t ? Math.max(...q.r) : q.r[i]) : Math.max(q.ra, q.rb)
      const a = q.p ? q.p[i] : Math.min(q.a[i], q.b[i])
      const b = q.p ? q.p[i] : Math.max(q.a[i], q.b[i])
      lo[i] = Math.min(lo[i], a - r)
      hi[i] = Math.max(hi[i], b + r)
    }
    return o
  })
  const add_ = list.filter((q) => !q.cut)
  const cuts = list.filter((q) => q.cut)
  const pad = grow + cell * 2.5 + 0.03
  const n = [0, 1, 2].map((i) => {
    lo[i] -= pad
    return Math.ceil((hi[i] + pad - lo[i]) / cell) + 1
  })
  const field = (x, y, z) => {
    let d = 1e3
    for (const q of add_) {
      const e = primDistance(q, x, y, z)
      const h = Math.max(q.k - Math.abs(d - e), 0) / q.k
      d = Math.min(d, e) - h * h * q.k * 0.25
    }
    for (const q of cuts) {
      const e = -primDistance(q, x, y, z)
      const h = Math.max(q.k - Math.abs(d - e), 0) / q.k
      d = Math.max(d, e) + h * h * q.k * 0.25
    }
    d -= grow
    if (disp) d -= disp(x, y, z)
    if (clip) d = Math.max(d, clip(x, y, z))
    return d
  }

  const [nx, ny, nz] = n
  const val = new Float32Array(nx * ny * nz)
  const at = (i, j, k) => i + nx * (j + ny * k)
  /* Fill whole blocks that are clearly far from the surface; split the rest. */
  const fill = (i0, j0, k0, size) => {
    if (i0 >= nx || j0 >= ny || k0 >= nz) return
    if (size === 1) {
      val[at(i0, j0, k0)] = field(lo[0] + i0 * cell, lo[1] + j0 * cell, lo[2] + k0 * cell)
      return
    }
    const h = (size - 1) / 2
    const d = field(lo[0] + (i0 + h) * cell, lo[1] + (j0 + h) * cell, lo[2] + (k0 + h) * cell)
    if (Math.abs(d) * 0.55 > h * cell * 1.74) {
      const ie = Math.min(nx, i0 + size)
      for (let k = k0; k < Math.min(nz, k0 + size); k++) for (let j = j0; j < Math.min(ny, j0 + size); j++) val.fill(d, at(i0, j, k), at(ie - 1, j, k) + 1)
      return
    }
    const s = size / 2
    for (let c = 0; c < 8; c++) fill(i0 + (c & 1) * s, j0 + ((c >> 1) & 1) * s, k0 + (c >> 2) * s, s)
  }
  for (let k = 0; k < nz; k += 8) for (let j = 0; j < ny; j += 8) for (let i = 0; i < nx; i += 8) fill(i, j, k, 8)

  const index = new Int32Array(nx * ny * nz).fill(-1)
  const pos = []
  const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]]
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]
  const v = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0
    for (let c = 0; c < 8; c++) {
      v[c] = val[at(i + corner[c][0], j + corner[c][1], k + corner[c][2])]
      if (v[c] < 0) inside++
    }
    if (inside === 0 || inside === 8) continue
    let sx = 0
    let sy = 0
    let sz = 0
    let m = 0
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue
      const t = v[a] / (v[a] - v[b])
      sx += lerp(corner[a][0], corner[b][0], t)
      sy += lerp(corner[a][1], corner[b][1], t)
      sz += lerp(corner[a][2], corner[b][2], t)
      m++
    }
    index[at(i, j, k)] = pos.length / 3
    pos.push(lo[0] + (i + sx / m) * cell, lo[1] + (j + sy / m) * cell, lo[2] + (k + sz / m) * cell)
  }
  const idx = []
  const quad = (flip, a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    if (flip) idx.push(a, c, b, a, d, c)
    else idx.push(a, b, c, a, c, d)
  }
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = val[at(i, j, k)] < 0
    if (s !== val[at(i + 1, j, k)] < 0) quad(!s, index[at(i, j - 1, k - 1)], index[at(i, j, k - 1)], index[at(i, j, k)], index[at(i, j - 1, k)])
    if (s !== val[at(i, j + 1, k)] < 0) quad(!s, index[at(i - 1, j, k - 1)], index[at(i - 1, j, k)], index[at(i, j, k)], index[at(i, j, k - 1)])
    if (s !== val[at(i, j, k + 1)] < 0) quad(!s, index[at(i - 1, j - 1, k)], index[at(i, j - 1, k)], index[at(i, j, k)], index[at(i - 1, j, k)])
  }

  const count = pos.length / 3
  const nor = new Float32Array(count * 3)
  const col = new Float32Array(count * 3)
  const mat = new Float32Array(count * 4)
  const hair = fur ? new Float32Array(count * 4) : null
  const e = cell * 0.4
  const c = new THREE.Color()
  const state = { col: c, fur: 0 }
  for (let i = 0; i < count; i++) {
    let x = pos[i * 3]
    let y = pos[i * 3 + 1]
    let z = pos[i * 3 + 2]
    const d = field(x, y, z)
    const gx = field(x + e, y, z) - field(x - e, y, z)
    const gy = field(x, y + e, z) - field(x, y - e, z)
    const gz = field(x, y, z + e) - field(x, y, z - e)
    const gl = Math.hypot(gx, gy, gz) || 1
    const push = clamp(d, -cell * 0.5, cell * 0.5)
    x = pos[i * 3] -= (gx / gl) * push
    y = pos[i * 3 + 1] -= (gy / gl) * push
    z = pos[i * 3 + 2] -= (gz / gl) * push
    nor.set([gx / gl, gy / gl, gz / gl], i * 3)
    const ds = add_.map((q) => primDistance(q, x, y, z))
    const near = Math.min(...ds)
    let sum = 0
    c.setRGB(0, 0, 0)
    state.fur = 0
    add_.forEach((q, j) => {
      const w = Math.exp(-(ds[j] - near) / soft)
      sum += w
      c.r += q.col.r * w
      c.g += q.col.g * w
      c.b += q.col.b * w
      state.fur += q.f * w
    })
    c.multiplyScalar(1 / sum)
    state.fur /= sum
    if (paint) paint(x, y, z, state)
    c.toArray(col, i * 3)
    mat.set(surface, i * 4)
    if (hair) hair.set([comb[0], comb[1], comb[2], state.fur], i * 4)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4))
  if (hair) g.setAttribute('aFur', new THREE.BufferAttribute(hair, 4))
  g.setIndex(idx)
  return g
}

/* Give a stock Three.js shape the same vertex layout as sculpted pieces. */
function stock(geo, color, surface, shade) {
  geo.deleteAttribute('uv')
  const n = geo.attributes.position.count
  const col = new Float32Array(n * 3)
  const mat = new Float32Array(n * 4)
  const c = new THREE.Color(color)
  for (let i = 0; i < n; i++) {
    c.set(color)
    if (shade) shade(geo.attributes.position.getX(i), geo.attributes.position.getY(i), geo.attributes.position.getZ(i), c)
    c.toArray(col, i * 3)
    mat.set(surface, i * 4)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  geo.setAttribute('aMat', new THREE.BufferAttribute(mat, 4))
  return geo
}

/* An eye with a real pupil, fibrous iris that catches light on its lower half, dark limbal ring,
   a clear bulging cornea and a thin wet lid line. */
function eyeball(x, y, z, r, yaw, iris, lid = '#0c0a0b', open = 1) {
  const a = new THREE.Color(iris)
  const dark = a.clone().multiplyScalar(0.18)
  const bright = a.clone().lerp(new THREE.Color('#ffc46a'), 0.22)
  const ring = new THREE.Color('#050405')
  const white = new THREE.Color(lid).lerp(new THREE.Color('#7d6a62'), 0.3)
  const g = new THREE.SphereGeometry(r, 44, 40).rotateX(Math.PI / 2)
  const p = g.attributes.position
  stock(g, iris, GLOSS, (px, py, pz, c) => {
    const t = Math.acos(clamp(pz / r, -1, 1))
    const spoke = hash3(Math.round(Math.atan2(py, px) * 14), 3, 1)
    if (t < 0.34) c.copy(ring)
    else if (t < 0.88) {
      c.copy(a).lerp(bright, smooth(0.25, -0.7, py / r / Math.sin(t)) * 0.6).lerp(dark, 0.4 * spoke + smooth(0.48, 0.34, t) * 0.4 + smooth(0.66, 0.88, t) * 0.8)
    } else c.copy(ring).lerp(white, smooth(0.9, 1.1, t))
  })
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + r * 0.13 * smooth(0.72, 1, p.getZ(i) / r))
  g.computeVertexNormals()
  const rim = stock(new THREE.TorusGeometry(r * 0.97, r * 0.17, 8, 32).scale(1.1, 0.84 * open, 1).translate(0, 0, r * 0.24), lid, [0.24, 0, 3, 0])
  const upper = stock(new THREE.SphereGeometry(r * 1.12, 22, 10, 0, TAU, 0, 1.0).rotateX(0.35), lid, [0.5, 0, 3, 0])
  g.userData.bone = 'eye'
  upper.userData.bone = 'lid'
  return [g, rim, upper].map((q) => q.rotateY(yaw).translate(x, y, z))
}

/* Fine stiff hairs that grow from the muzzle and brow and droop under their own weight. */
function whiskers(roots, color) {
  return roots.flatMap(([x, y, z, dx, dy, dz, len]) => [1, -1].map((k) => {
    const at = (t) => new THREE.Vector3(k * (x + dx * len * t), y + dy * len * t - 0.32 * len * t * t, z + dz * len * t)
    const path = new THREE.CatmullRomCurve3([at(0), at(0.35), at(0.7), at(1)])
    const g = new THREE.TubeGeometry(path, 7, 0.0021, 4)
    const p = g.attributes.position
    for (let i = 0; i <= 7; i++) {
      const c = path.getPointAt(i / 7)
      for (let j = 0; j <= 4; j++) {
        const n = i * 5 + j
        const w = 1 - (i / 7) * 0.85
        p.setXYZ(n, lerp(c.x, p.getX(n), w), lerp(c.y, p.getY(n), w), lerp(c.z, p.getZ(n), w))
      }
    }
    g.userData.thin = true
    return stock(g, color, [0.4, 0, 0, 0])
  }))
}

/* ---------- shaders shared by every character ---------- */

const NOISE_GLSL = `
  float h31(vec3 p){ p = fract(p*.3183099+vec3(.1,.17,.13)); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float n31(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }`
const RELIEF_GLSL = `
  float relief(vec3 p, float k){
    if (k < .5) return 0.;
    if (k < 1.5) return n31(p*vec3(9.,6.,9.))*.014 + sin(p.x*520.+p.z*260.)*sin(p.y*520.)*.00012;
    if (k < 2.5) { float a = atan(p.x,p.z)*20., v = abs(fract(a)-.5); return smoothstep(.5,.08,v)*.0075 + smoothstep(.1,.75,abs(sin(p.y*78.+v*5.)))*.0045 + n31(p*230.)*.0016; }
    if (k < 3.5) return n31(p*34.)*.004 + n31(p*90.)*.0025 + n31(p*210.)*.0012;
    if (k < 4.5) return n31(p*vec3(60.,22.,60.))*.012;
    if (k < 5.5) return 0.;
    if (k < 6.5) { float w = n31(p*13.);
      return pow(1.-abs(2.*n31(p*vec3(22.,48.,22.)+w*2.5)-1.), 3.)*-.0045 + n31(p*85.)*.0028 + n31(p*240.)*.0013; }
    return 0.; }
  vec3 bumped(vec3 n, vec3 sp, float h){
    vec3 sx = dFdx(sp), sy = dFdy(sp), r1 = cross(sy,n), r2 = cross(n,sx); float det = dot(sx,r1);
    return normalize(abs(det)*n - sign(det)*(dFdx(h)*r1 + dFdy(h)*r2)); }`

/* Three blends four bones per vertex; two are enough here and cost half as much. */
const twoBoneSkin = (vertexShader) => vertexShader
  .replace('#include <skinbase_vertex>', `#ifdef USE_SKINNING
    mat4 skinM = bindMatrixInverse*(getBoneMatrix(skinIndex.x)*skinWeight.x + getBoneMatrix(skinIndex.y)*skinWeight.y);
  #endif`)
  .replace('#include <skinnormal_vertex>', '#ifdef USE_SKINNING\n objectNormal = mat3(skinM)*objectNormal;\n#endif')
  .replace('#include <skinning_vertex>', '#ifdef USE_SKINNING\n transformed = (skinM*vec4(transformed, 1.)).xyz;\n#endif')
const SNOWED = `
  float snowed(vec3 p, float frost){
    float low = smoothstep(.34, .02, p.y)*.52, k = max(low, frost);
    if (k < .03) return 0.;
    return smoothstep(-.02, .34, k - n31(p*vec3(13.,19.,13.))*.4 - n31(p*47.)*.32 - n31(p*150.)*.2)*.94; }`

const patchSurface = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec4 aMat;\nvarying vec4 vMat;\nvarying vec3 vObj;')
    .replace('#include <begin_vertex>', 'vMat = aMat; vObj = position;\n#include <begin_vertex>')
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec4 vMat;\nvarying vec3 vObj;\n${NOISE_GLSL}${RELIEF_GLSL}`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vMat.x;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMat.y;')
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumped(normal, -vViewPosition, relief(vObj, floor(vMat.z+.5))*smoothstep(34., 12., vViewPosition.z));')
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb*vMat.w;')
}
/* The reflections every rider shares, filled in once the renderer has drawn them. */
const GEAR = { envMap: null }
const gearMaterial = (frost) => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.55, envMap: GEAR.envMap })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFrost = frost
    patchSurface(sh)
    sh.vertexShader = twoBoneSkin(sh.vertexShader)
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying float vFold;')
      .replace('vMat = aMat;', 'vMat = aMat; vFold = 0.;\n#ifdef USE_SKINNING\n vFold = 4.*skinWeight.x*skinWeight.y;\n#endif\n')
    sh.fragmentShader = sh.fragmentShader
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying float vFold;\nuniform float uFrost;')
      .replace('void main() {', `${SNOWED}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float powder = snowed(vObj, uFrost)*step(.1, vMat.x);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86,.91,.98), powder);
        float cloth = step(.5, vMat.z)*step(vMat.z, 1.5), drape = 0., pinch = 0.;
        if (cloth > .5) {
          /* broad soft folds, tighter ones where a joint bends, and a faint weave */
          float warp = n31(vObj*5.);
          drape = 1.-abs(2.*n31(vObj*vec3(6.,12.,6.)+warp*1.7)-1.); drape *= drape;
          pinch = vFold*(.5+.5*sin(vObj.y*66.+n31(vObj*8.)*9.));
          diffuseColor.rgb *= 1.04 - drape*.13 - pinch*.16 + (warp-.5)*.1 + (n31(vObj*vec3(260.,120.,260.))-.5)*.08;
        }`)
      .replace('float roughnessFactor = vMat.x;', 'float roughnessFactor = mix(vMat.x + cloth*.14, .94, powder);')
      .replace('relief(vObj, floor(vMat.z+.5))', '(relief(vObj, floor(vMat.z+.5)) + powder*(.01+n31(vObj*80.)*.008) - cloth*(drape*.02 + pinch*.011))')
      .replace('totalEmissiveRadiance += diffuseColor.rgb*vMat.w;', `totalEmissiveRadiance += diffuseColor.rgb*vMat.w;
        vec3 eyeV = normalize(vViewPosition), mirror = reflect(-eyeV, normal);
        if (vMat.z > 4.5 && vMat.z < 5.5) {
          /* the window of sky every living eye reflects, plus the glow of the snow below */
          totalEmissiveRadiance += vec3(1.,.97,.93)*smoothstep(.952, .968, dot(mirror, normalize(vec3(-.42,.6,.68))))*1.25;
          totalEmissiveRadiance += vec3(.5,.58,.8)*smoothstep(.6, 1., dot(mirror, normalize(vec3(.35,-.62,.7))))*.045;
        } else if (vMat.z > 6.5) {
          float band = mirror.x*.55+mirror.y*.8;
          totalEmissiveRadiance += vec3(1.,.97,.95)*(smoothstep(.1,.16,band)*smoothstep(.34,.28,band)*.2 + smoothstep(.4,.43,band)*smoothstep(.5,.47,band)*.14);
        } else totalEmissiveRadiance += diffuseColor.rgb*cloth*pow(1.-abs(dot(normal, eyeV)), 3.)*.28;`)
  }
  return m
}

const FUR_TIME = { value: 0 }
const FUR_WIND = { value: 0 }
const FUR_LAYERS = 16
const coatMaterial = (frost) => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, alphaToCoverage: true })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uFrost = frost
    patchCoat(sh)
  }
  return m
}
const patchCoat = (sh) => {
  sh.uniforms.uTime = FUR_TIME
  sh.uniforms.uWind = FUR_WIND
  sh.vertexShader = twoBoneSkin(sh.vertexShader)
    .replace('#include <common>', '#include <common>\nattribute vec4 aFur;\nattribute float aLayer;\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vRoot;\nvarying vec2 vHair;\nvarying vec3 vAlong;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoot = position; vHair = vec2(aLayer, aFur.w);
      vec3 sway = vec3(sin(uTime*7.+position.y*5.), sin(uTime*6.+position.x*6.)*.5, cos(uTime*8.+position.y*7.))*(.06+uWind*.22);
      vec3 grow = normalize(normal + (aFur.xyz+sway)*aLayer*1.15);
      transformed += grow*aFur.w*aLayer;
      vAlong = normalize(normal*.35 + aFur.xyz);
      #ifdef USE_SKINNING
        vAlong = mat3(skinM)*vAlong;
      #endif
      vAlong = normalMatrix*vAlong;`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vRoot;\nvarying vec2 vHair;\nvarying vec3 vAlong;\nuniform float uFrost;\n${NOISE_GLSL}${SNOWED}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (vHair.y < .006) discard;
      float dens = mix(175., 104., smoothstep(.014,.09,vHair.y));
      float close = smoothstep(15., 4., vViewPosition.z);
      float clump = n31(vRoot*17.);
      vec3 q = vRoot*dens + clump*5., id = floor(q); float r = h31(id);
      vec3 off = (vec3(h31(id+3.1),h31(id+7.3),h31(id+11.7))-.5)*.5;
      float tip = (.42+.58*r)*(.7+.42*clump); if (vHair.x > tip) discard;
      float rad = .66*(1.-pow(vHair.x/tip,1.6)*.8);
      float a = smoothstep(rad, rad-.2, length(fract(q)-.5-off));
      if (a < .12) discard;
      diffuseColor.a = a;
      float lum = dot(diffuseColor.rgb, vec3(.3,.6,.1));
      diffuseColor.rgb *= mix(mix(.5,.8,lum), 1.18, vHair.x)*(1.+(r-.5)*mix(.24,.14,lum)*close)*(.8+.4*clump);
      float strand = r;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.86,.91,.98), snowed(vRoot, uFrost)*smoothstep(.25, .8, vHair.x));`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += (diffuseColor.rgb*.5+vec3(.02,.02,.03))*pow(1.-abs(dot(normal,normalize(vViewPosition))),2.6)*vHair.x*.6;`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec3 V = normalize(vViewPosition), T = normalize(vAlong + normal*(strand-.5)*.5), L = directionalLights[0].direction;
        float lit = clamp(dot(reflectedLight.directDiffuse, vec3(.7))/(dot(diffuseColor.rgb, vec3(.33))+.01), 0., 1.);
        float a1 = dot(T, normalize(L+V)), a2 = dot(T, normalize(vec3(0.,.8,.35)+V));
        float s1 = pow(max(0., 1.-a1*a1), 26.)*lit, s2 = pow(max(0., 1.-a2*a2), 9.);
        reflectedLight.directDiffuse += (vec3(1.,.93,.84)*s1*.2 + (diffuseColor.rgb*.45+vec3(.05,.056,.072))*s2*.62)*vHair.x; }`)
}
/* even layers come first, so drawing half the instances still spans the full coat */
const LAYER_ORDER = (() => {
  const a = []
  for (let i = 2; i <= FUR_LAYERS; i += 2) a.push(i / FUR_LAYERS)
  for (let i = 1; i <= FUR_LAYERS; i += 2) a.push(i / FUR_LAYERS)
  return new THREE.InstancedBufferAttribute(new Float32Array(a), 1)
})()

/* ============================================================================
   CHARACTERS
   Each rig faces +z. The rider root is oriented so that -z is downhill.
============================================================================ */

/* Every rider has a board of their own: its outline here, its artwork in BOARD_ART.
   Pip rides a short fat egg, Rusty a flame with a split tail, Blaze a fang sharp at both ends,
   Tank a wide plank with its corners sawn off. */
const HALF_W = { pip: 0.47, rusty: 0.4, blaze: 0.41, tank: 0.48 }
const WAIST = { pip: 0.03, rusty: 0.085, blaze: 0.06, tank: 0.022 }
function boardGeometry(id) {
  const w = HALF_W[id]
  const L = id === 'pip' ? 1.5 : 1.6
  /* rows from tail to nose: [position, inner edge, outer edge]; the inner edge opens the split tail */
  const rows = []
  const body = (from, to) => {
    for (let i = 0; i <= 16; i++) rows.push([lerp(from, to, i / 16), 0, w - Math.sin((i / 16) * Math.PI) * WAIST[id]])
  }
  const n = 14
  if (id === 'pip') {
    const m = 0.66
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI / 2; rows.push([-L + m - m * Math.cos(a), 0, w * Math.sin(a)]) }
    body(-L + m, L - m)
    for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI / 2; rows.push([L - m + m * Math.sin(a), 0, w * Math.cos(a)]) }
  } else if (id === 'rusty') {
    /* two licks of flame */
    const m = 0.66
    for (let i = 0; i <= n; i++) {
      const t = i / n
      rows.push([-L + m * t, 0.3 * Math.pow(1 - t, 0.85), 0.3 + (w - 0.3) * Math.sin(t * Math.PI / 2) + 0.05 * Math.sin(t * Math.PI)])
    }
    body(-L + m, L - 0.6)
    for (let i = 1; i <= n; i++) { const t = i / n; rows.push([L - 0.6 + 0.6 * Math.sin(t * Math.PI / 2), 0, w * Math.pow(Math.cos(t * Math.PI / 2), 1.25)]) }
  } else if (id === 'blaze') {
    for (let i = 0; i < n; i++) { const t = 1 - i / n; rows.push([-L + 0.7 - 0.7 * t, 0, w * (1 - Math.pow(t, 1.7))]) }
    body(-L + 0.7, L - 1.05)
    for (let i = 1; i <= n; i++) { const t = i / n; rows.push([L - 1.05 + 1.05 * t, 0, w * (1 - Math.pow(t, 1.8))]) }
  } else {
    const cut = 0.2
    rows.push([-L, 0, 0])
    for (let i = 0; i < 4; i++) rows.push([-L + cut * (i / 4), 0, w - cut * (1 - i / 4)])
    body(-L + cut, L - cut)
    for (let i = 1; i <= 4; i++) rows.push([L - cut + cut * (i / 4), 0, w - cut * (i / 4)])
    rows.push([L, 0, 0])
  }

  /* a grid that bends cleanly: the ends kick up, the top sheet is slightly bevelled */
  const position = []
  const uv = []
  const quad = (a, b, c, d, side) => {
    for (const [p, u] of side > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c]) {
      position.push(...p)
      uv.push(...u)
    }
  }
  const cols = 5
  const high = 0.087
  const low = 0.018
  const vertex = (row, k, side, top) => {
    const [y, inner, outer] = row
    const x = side * lerp(inner, outer - (top ? Math.min(0.012, outer - inner) : 0), k)
    const over = Math.max(0, Math.abs(y) - 1.12)
    const u = (x / w) * 0.24
    return [[x, (top ? high : low) + over * over * 1.25, -y], [top ? 0.245 + u : 0.755 - u, 0.5 + y / (L * 2)]]
  }
  const bare = ([p, [, v]]) => [p, [0.5, v]]
  for (const side of [-1, 1]) for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]]
    for (let k = 0; k < cols; k++) {
      quad(vertex(a, k / cols, side, 1), vertex(a, (k + 1) / cols, side, 1), vertex(b, (k + 1) / cols, side, 1), vertex(b, k / cols, side, 1), side)
      quad(vertex(a, k / cols, side, 0), vertex(b, k / cols, side, 0), vertex(b, (k + 1) / cols, side, 0), vertex(a, (k + 1) / cols, side, 0), side)
    }
    quad(...[vertex(a, 1, side, 0), vertex(b, 1, side, 0), vertex(b, 1, side, 1), vertex(a, 1, side, 1)].map(bare), side)
    if (a[1] > 0) quad(...[vertex(a, 0, side, 0), vertex(a, 0, side, 1), vertex(b, 0, side, 1), vertex(b, 0, side, 0)].map(bare), side)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}
const BOARDS = Object.fromEntries(ANIMALS.map(({ id }) => [id, boardGeometry(id)]))

/* ---------- board artwork, drawn on a 492 x 2048 sheet with the nose at the top ---------- */
const poly = (c, pts, fill) => {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.closePath()
  c.fillStyle = fill
  c.fill()
}
const oval = (c, x, y, rx, ry, fill, turned = 0) => {
  c.beginPath()
  c.ellipse(x, y, rx, ry, turned, 0, TAU)
  c.fillStyle = fill
  c.fill()
}
const pair = (draw) => { draw(-1); draw(1) }
const wash = (c, stops, h = 2048) => {
  const g = c.createLinearGradient(0, 0, 0, h)
  stops.forEach(([at, color]) => g.addColorStop(at, color))
  c.fillStyle = g
  c.fillRect(0, 0, 492, h)
}
const title = (c, text, y, size, font, fill, line, edge = 26, slant = 0) => {
  c.save()
  c.translate(246, y)
  c.transform(1, slant, 0, 1, 0, 0)
  c.font = `${size}px ${font}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = edge
  c.strokeStyle = line
  c.strokeText(text, 0, 0, 420)
  c.fillStyle = fill
  c.fillText(text, 0, 0, 420)
  c.restore()
}
/* a wavy band filling everything below y */
const swell = (c, y, high, waves, phase, fill, foam) => {
  c.beginPath()
  c.moveTo(-10, 2060)
  for (let x = -10; x <= 502; x += 6) c.lineTo(x, y - high * Math.pow(Math.abs(Math.sin((x / 492) * Math.PI * waves + phase)), 0.7))
  c.lineTo(502, 2060)
  c.fillStyle = fill
  c.fill()
  if (!foam) return
  c.strokeStyle = foam
  c.lineWidth = 12
  c.stroke()
}
/* tongues of fire rising from the tail */
const blazeUp = (c, base, high, n, fill, r) => {
  c.beginPath()
  c.moveTo(-20, 2060)
  c.lineTo(-20, base)
  const step = 532 / n
  for (let i = 0; i < n; i++) {
    const x = -20 + i * step
    const tip = base - high * (0.45 + r() * 0.55)
    const lick = (r() - 0.35) * step * 0.9
    c.bezierCurveTo(x + step * 0.05, base - high * 0.25, x + step * 0.1 + lick, tip + high * 0.3, x + step * 0.55 + lick, tip)
    c.bezierCurveTo(x + step * 0.4, tip + high * 0.35, x + step * 1.05, base - high * 0.22, x + step, base)
  }
  c.lineTo(512, 2060)
  c.fillStyle = fill
  c.fill()
}
const flake = (c, x, y, size, color, line) => {
  c.save()
  c.translate(x, y)
  c.strokeStyle = color
  c.lineWidth = line
  c.lineCap = 'round'
  for (let i = 0; i < 6; i++) {
    c.rotate(Math.PI / 3)
    c.beginPath()
    c.moveTo(0, 0)
    c.lineTo(0, -size)
    for (const k of [0.45, 0.72]) {
      c.moveTo(-size * 0.24, -size * (k + 0.2))
      c.lineTo(0, -size * k)
      c.lineTo(size * 0.24, -size * (k + 0.2))
    }
    c.stroke()
  }
  c.restore()
}
const BOLT = [[60, -520], [-150, 60], [-10, 40], [-90, 520], [160, -110], [20, -90], [130, -520]]
const IMPACT = 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'

const BOARD_ART = {
  pip: {
    /* a penguin surfing off an iceberg at sunset */
    base(c) {
      wash(c, [[0, '#ff2e88'], [0.2, '#ff8fb8'], [0.36, '#ffe3c2'], [1, '#ffe3c2']])
      c.globalAlpha = 0.35
      for (let i = 0; i < 16; i += 2) {
        const a = (i / 16) * TAU
        poly(c, [[246, 430], [246 + Math.cos(a) * 900, 430 + Math.sin(a) * 900], [246 + Math.cos(a + 0.39) * 900, 430 + Math.sin(a + 0.39) * 900]], '#fff2a8')
      }
      c.globalAlpha = 1
      oval(c, 246, 430, 150, 150, '#fff6b8')
      poly(c, [[-10, 900], [40, 640], [120, 560], [190, 690], [250, 600], [350, 500], [430, 660], [502, 620], [502, 900]], '#ffffff')
      poly(c, [[120, 560], [190, 690], [170, 900], [90, 900]], '#a9ecff')
      poly(c, [[350, 500], [430, 660], [440, 900], [330, 900]], '#a9ecff')
      swell(c, 860, 70, 2, 0.4, '#8df0ff', '#ffffff')
      swell(c, 990, 80, 1.5, 1.7, '#3fd2f7', '#ffffff')
      /* the rider */
      c.save()
      c.translate(246, 1060)
      c.rotate(-0.16)
      oval(c, 0, 196, 190, 26, '#ff2e88')
      pair((k) => oval(c, k * 128, 30, 30, 96, '#122056', k * -0.7))
      oval(c, 0, 20, 118, 172, '#122056')
      oval(c, 0, 62, 84, 122, '#ffffff')
      pair((k) => { oval(c, k * 38, -70, 40, 46, '#ffffff'); oval(c, k * 34, -70, 15, 20, '#0b1030'); oval(c, k * 34 + 5, -77, 5, 7, '#ffffff'); oval(c, k * 48, 180, 44, 18, '#ff9d1c') })
      poly(c, [[-34, -48], [34, -48], [0, 4]], '#ff9d1c')
      c.fillStyle = '#ff2e88'
      c.fillRect(-104, 6, 208, 34)
      poly(c, [[60, 24], [168, 6], [176, 58], [70, 46]], '#ff2e88')
      c.restore()
      swell(c, 1330, 80, 2.5, 0.2, '#19a8ee', '#ffffff')
      swell(c, 1470, 60, 2, 2.1, '#0f6fd0', '#8df0ff')
      swell(c, 1830, 60, 3, 0.9, '#0a2f8c', '#19d3ff')
      title(c, 'PIP', 1650, 270, '"Arial Rounded MT Bold", "Arial Black", sans-serif', '#ffffff', '#0a1f66', 34)
    },
    /* frosted ice with snowflakes */
    top(c, r) {
      wash(c, [[0, '#19d3ff'], [0.35, '#d8f8ff'], [0.7, '#ffffff'], [1, '#19a8ee']])
      for (let i = 0; i < 9; i++) {
        const y = i * 240 - 60
        poly(c, [[-10, y + 150], [502, y - 40], [502, y + 10 + r() * 40], [-10, y + 220]], ['#ff2e88', '#8df0ff', '#0f6fd0'][i % 3])
      }
      flake(c, 246, 320, 170, '#0a2f8c', 30)
      flake(c, 246, 320, 170, '#ffffff', 14)
      for (let i = 0; i < 14; i++) flake(c, r() * 492, 560 + r() * 1300, 26 + r() * 34, '#ffffff', 8)
      title(c, 'PIP', 1760, 230, '"Arial Rounded MT Bold", "Arial Black", sans-serif', '#ff2e88', '#ffffff', 34)
    },
  },
  rusty: {
    /* a red panda staring out of the fire */
    base(c, r) {
      wash(c, [[0, '#120a10'], [0.4, '#3a0d10'], [1, '#7a1408']])
      for (let i = 0; i < 90; i++) oval(c, r() * 492, r() * 1300, 2 + r() * 6, 4 + r() * 12, r() > 0.5 ? '#ff7a1f' : '#ffd23a', 0.3)
      blazeUp(c, 1250, 900, 4, '#c21d0a', r)
      blazeUp(c, 1330, 720, 5, '#ff5a14', r)
      blazeUp(c, 1440, 560, 5, '#ff9a1f', r)
      blazeUp(c, 1560, 360, 6, '#ffd93a', r)
      c.save()
      c.translate(246, 560)
      pair((k) => { poly(c, [[k * 70, -110], [k * 196, -196], [k * 186, -20]], '#2a0f0c'); poly(c, [[k * 100, -106], [k * 176, -160], [k * 168, -40]], '#fff2dc') })
      oval(c, 0, 10, 184, 158, '#2a0f0c')
      oval(c, 0, 4, 172, 146, '#d9531c')
      pair((k) => {
        oval(c, k * 102, 52, 62, 54, '#fff2dc')
        oval(c, k * 74, -66, 36, 22, '#fff2dc', k * 0.4)
        poly(c, [[k * 96, 6], [k * 70, 130], [k * 116, 140]], '#8a2a10')
        poly(c, [[k * 24, 10], [k * 108, -34], [k * 114, 2], [k * 54, 26]], '#160708')
        oval(c, k * 74, -2, 15, 15, '#9dff2e')
        oval(c, k * 74, -2, 5, 13, '#160708')
      })
      oval(c, 0, 74, 62, 48, '#fff2dc')
      oval(c, 0, 48, 28, 19, '#160708')
      poly(c, [[-40, 84], [40, 84], [0, 120]], '#160708')
      pair((k) => poly(c, [[k * 30, 84], [k * 12, 84], [k * 21, 106]], '#ffffff'))
      c.restore()
      title(c, 'RUSTY', 1560, 240, IMPACT, '#160708', '#9dff2e', 24, -0.14)
    },
    /* the rings of its tail, clawed open */
    top(c) {
      wash(c, [[0, '#ff7a1f'], [1, '#8a2208']])
      for (let i = 0; i < 9; i++) swell(c, 130 + i * 230, 46, 6, i, i % 2 ? '#f2a04a' : '#7a1f0c', i % 2 ? '#ffe0a8' : null)
      for (let i = -1; i < 2; i++) poly(c, [[246 + i * 96 + 70, 150], [246 + i * 96 + 96, 170], [246 + i * 96 - 50, 640], [246 + i * 96 - 74, 620]], '#9dff2e')
      title(c, 'RUSTY', 1500, 170, IMPACT, '#9dff2e', '#160708', 34, -0.14)
    },
  },
  blaze: {
    /* howling at the moon under northern lights */
    base(c, r) {
      wash(c, [[0, '#070418'], [0.3, '#2a1270'], [0.55, '#7a3be0'], [1, '#12083a']])
      for (let i = 0; i < 130; i++) oval(c, r() * 492, r() * 1000, 1 + r() * 3.4, 1 + r() * 3.4, '#ffffff')
      for (let k = 0; k < 3; k++) for (let x = -10; x < 502; x += 5) {
        const y = 330 + k * 150 + Math.sin(x * 0.011 + k * 2) * 90
        const g = c.createLinearGradient(0, y - 260, 0, y)
        g.addColorStop(0, 'rgba(25,211,255,0)')
        g.addColorStop(1, ['rgba(25,211,255,.34)', 'rgba(120,255,190,.3)', 'rgba(255,90,220,.26)'][k])
        c.fillStyle = g
        c.fillRect(x, y - 260, 5, 260)
      }
      oval(c, 246, 700, 206, 206, 'rgba(255,255,255,.22)')
      oval(c, 246, 700, 180, 180, '#fdf6ff')
      for (const [x, y, k] of [[-80, -60, 34], [60, -90, 22], [90, 30, 40], [-30, 70, 26]]) oval(c, 246 + x, 700 + y, k, k, '#dccff7')
      const wolf = [[-190, 420], [-130, 210], [-96, 120], [-124, 6], [-60, 34], [-20, -10], [40, -95], [75, -150], [96, -140], [72, -88], [34, -18], [94, -78], [102, -60], [52, 22], [34, 92], [66, 150], [48, 162], [84, 236], [62, 244], [120, 420]]
      poly(c, wolf.map(([x, y]) => [236 + x, 760 + y]), '#0a0524')
      poly(c, [[186, 772], [212, 758], [206, 780]], '#19d3ff')
      poly(c, [[-10, 1190], [90, 1120], [220, 1080], [400, 1120], [502, 1080], [502, 2060], [-10, 2060]], '#0a0524')
      poly(c, BOLT.map(([x, y]) => [246 + x * 1.35, 1560 + y * 0.95]), '#19d3ff')
      poly(c, BOLT.map(([x, y]) => [246 + x * 0.95, 1560 + y * 0.8]), '#ffffff')
      title(c, 'BLAZE', 1500, 230, IMPACT, '#ffffff', '#7a2bf0', 34, -0.1)
    },
    /* one bolt from nose to tail through splintered ice */
    top(c, r) {
      wash(c, [[0, '#2a1270'], [0.5, '#a45bff'], [1, '#1a0b52']])
      for (let i = 0; i < 46; i++) {
        const x = r() * 492
        const y = r() * 2048
        const k = 60 + r() * 150
        c.globalAlpha = 0.16 + r() * 0.3
        poly(c, [[x, y - k], [x + k * 0.5, y + k * 0.2], [x - k * 0.3, y + k * 0.7]], ['#19d3ff', '#0a0524', '#e6d4ff'][i % 3])
      }
      c.globalAlpha = 1
      poly(c, BOLT.map(([x, y]) => [236 + x * 1.35, 820 + y * 1.45]), '#0a0524')
      poly(c, BOLT.map(([x, y]) => [236 + x * 1.05, 820 + y * 1.36]), '#19d3ff')
      poly(c, BOLT.map(([x, y]) => [236 + x * 0.6, 820 + y * 1.2]), '#ffffff')
      title(c, 'BLAZE', 1570, 180, IMPACT, '#ffffff', '#0a0524', 34, -0.1)
    },
  },
  tank: {
    /* a gorilla stamped on armour plate */
    base(c, r) {
      wash(c, [[0, '#ffd21a'], [0.6, '#ffb400'], [1, '#e88b00']])
      for (const [y0, y1] of [[0, 330], [1720, 2048]]) {
        c.save()
        c.beginPath()
        c.rect(0, y0, 492, y1 - y0)
        c.clip()
        for (let i = -6; i < 12; i++) poly(c, [[-10, y0 + i * 130], [502, y0 + i * 130 - 420], [502, y0 + i * 130 - 355], [-10, y0 + i * 130 + 65]], '#17161b')
        c.restore()
      }
      c.fillStyle = '#17161b'
      c.fillRect(0, 318, 492, 24)
      c.fillRect(0, 1708, 492, 24)
      pair((k) => { for (let i = 0; i < 9; i++) { oval(c, 246 + k * 204, 400 + i * 158, 15, 15, '#8a5200'); oval(c, 246 + k * 204 - 3, 396 + i * 158, 11, 11, '#fff0a0') } })
      c.save()
      c.translate(246, 800)
      oval(c, 0, -60, 172, 200, '#17161b')
      pair((k) => oval(c, k * 172, 10, 34, 50, '#17161b'))
      oval(c, 0, 104, 158, 128, '#17161b')
      oval(c, 0, -96, 122, 46, '#ff3b30')
      oval(c, 0, -74, 122, 44, '#17161b')
      pair((k) => { oval(c, k * 58, -14, 48, 42, '#ffb400'); poly(c, [[k * 6, -14], [k * 116, -66], [k * 116, -40], [k * 20, 12]], '#17161b'); oval(c, k * 54, 0, 13, 13, '#ff3b30'); oval(c, k * 30, 64, 22, 16, '#ffb400') })
      c.beginPath()
      c.roundRect(-100, 108, 200, 84, 30)
      c.fillStyle = '#ffffff'
      c.fill()
      c.strokeStyle = '#17161b'
      c.lineWidth = 9
      for (let i = -2; i < 3; i++) { c.beginPath(); c.moveTo(i * 36, 104); c.lineTo(i * 36, 196); c.stroke() }
      c.beginPath()
      c.moveTo(-100, 150)
      c.lineTo(100, 150)
      c.stroke()
      pair((k) => poly(c, [[k * 86, 104], [k * 48, 104], [k * 67, 160]], '#fff0a0'))
      c.restore()
      /* cracks from the slam */
      c.strokeStyle = '#17161b'
      for (let i = 0; i < 11; i++) {
        let x = 246 + (r() - 0.5) * 120
        let y = 1180
        const a = Math.PI * (0.08 + (i / 10) * 0.84)
        c.lineWidth = 12
        for (let k = 0; k < 6; k++) {
          c.beginPath()
          c.moveTo(x, y)
          x += Math.cos(a + (r() - 0.5) * 1.1) * 56
          y += Math.sin(a + (r() - 0.5) * 1.1) * 40
          c.lineTo(x, y)
          c.stroke()
          c.lineWidth *= 0.72
        }
      }
      title(c, 'TANK', 1520, 262, IMPACT, '#ff3b30', '#17161b', 34)
    },
    /* black armour, yellow chevrons */
    top(c) {
      wash(c, [[0, '#2b2a31'], [0.5, '#141318'], [1, '#2b2a31']])
      for (let i = 0; i < 6; i++) {
        const y = 130 + i * 215
        poly(c, [[246, y], [502, y + 190], [502, y + 290], [246, y + 100], [-10, y + 290], [-10, y + 190]], i === 2 ? '#ff3b30' : '#ffd21a')
      }
      c.fillStyle = '#ffd21a'
      c.fillRect(0, 1560, 492, 300)
      title(c, 'TANK', 1716, 235, IMPACT, '#17161b', '#ffd21a', 10)
      pair((k) => { for (let i = 0; i < 2; i++) oval(c, 246 + k * 206, 1600 + i * 220, 14, 14, '#17161b') })
    },
  },
}

function boardArt(def) {
  const r = seeded(def.id.charCodeAt(0) * 91)
  return canvasTexture(1024, 2048, (c, w, h) => {
    for (const [x, side] of [[0, 'top'], [532, 'base']]) {
      c.save()
      c.beginPath()
      c.rect(x, 0, 492, h)
      c.clip()
      c.translate(x, 0)
      BOARD_ART[def.id][side](c, r)
      c.restore()
    }
    c.fillStyle = '#aeb6c2'
    c.fillRect(492, 0, 40, h)
    /* light wear */
    for (let i = 0; i < 170; i++) {
      c.strokeStyle = `rgba(255,255,255,${0.03 + r() * 0.1})`
      c.lineWidth = 0.6 + r()
      const x = r() * w
      const y = r() * h
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + (r() - 0.5) * 24, y + (r() - 0.5) * 300)
      c.stroke()
    }
  })
}

const mix = (s, hex, t) => s.col.lerp(TMP_C.set(hex), clamp(t, 0, 1))
const fuzz = (x, y, z, k = 14) => noise3(x * k + 40, y * k + 40, z * k + 40) - 0.5

const FABRIC = [0.62, 0, 1, 0]
const SHELL = [0.42, 0, 1, 0]
const KNIT = [0.95, 0, 2, 0]
const SKIN = [0.55, 0, 3, 0]
const UNDER = [0.95, 0, 4, 0]
const RUBBER = [0.5, 0, 0, 0]
const WET = [0.16, 0, 3, 0]
const REFLECT = [0.35, 0, 0, 0.55]
const GLOSS = [0.05, 0, 5, 0]
const HIDE = [0.46, 0, 6, 0]
const LENS = [0.07, 0.85, 7, 0.1]

/* band, cap and goggle helpers that hug whatever head they are given */
const bandOn = (prims, y0, slope, half, grow, color, surface = KNIT, cell = 0.024) =>
  sculpt({ prims: prims.map((q) => ({ ...q, c: color })), cell, grow, color, surface, clip: (x, y, z) => Math.abs(y - y0 - z * slope) - half })

function goggles(prims, y0, slope, w, front, lensA, lensB, strap, loft = 0.032) {
  const a = new THREE.Color(lensA)
  const b = new THREE.Color(lensB)
  /* the outline of the frame: a soft rectangle with a notch for the nose */
  const outline = (t, k, out = 0) => {
    const c = Math.cos(t)
    const n = Math.sin(t)
    const x = Math.sign(c) * Math.pow(Math.abs(c), 0.55) * (w * 0.95 + out) * k
    const y = Math.sign(n) * Math.pow(Math.abs(n), 0.6) * (0.071 + out) * k
    return [x, y + (y < 0 ? 0.02 * k * Math.exp(-(x * x) / (w * w * 0.09)) : 0)]
  }
  const bow = (x) => 0.055 - (x * x) / (w * w) * 0.05
  const N = 72
  const shell = (rings, color, surface, shade) => {
    const pos = []
    const idx = []
    rings.forEach((ring, j) => {
      for (let i = 0; i < N; i++) {
        const [x, y] = outline((i / N) * TAU, ring[0], ring[2])
        pos.push(x, y, bow(x) + ring[1])
        if (!j) continue
        const m = (i + 1) % N
        const [p, q, r, s] = [(j - 1) * N + i, (j - 1) * N + m, j * N + i, j * N + m]
        idx.push(p, q, r, q, s, r)
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    return stock(g, color, surface, shade).rotateX(-front.lean * 0.7).translate(0, front.y, front.z)
  }
  const arc = Array.from({ length: 9 }, (_, i) => { const t = -0.9 + (i / 8) * (Math.PI + 0.9); return [1, 0.004 + Math.sin(t) * 0.017, 0.004 + Math.cos(t) * 0.017] })
  return [
    shell([[1, -0.082, -0.01], [1, -0.03, -0.004], ...arc], '#14151d', [0.34, 0, 0, 0]),
    shell([[1, -0.004, -0.005], ...[0.94, 0.82, 0.62, 0.4, 0.2, 0.0005].map((k) => [k, -0.004 + 0.016 * Math.sqrt(1 - k * k), -0.005 * k])], lensA, LENS, (x, y, z, c) => c.copy(a).lerp(b, smooth(-w * 0.85, w * 0.85, x + y * 1.6))),
    bandOn(prims, y0, slope, 0.034, loft, strap, FABRIC, 0.02),
  ]
}

const binding = (z, trim) => {
  const out = []
  const box = (w, h, d, x, y, dz, color, s) => out.push(stock(new THREE.BoxGeometry(w, h, d).translate(x, y, z + dz), color, s))
  out.push(stock(new THREE.CylinderGeometry(0.15, 0.16, 0.03, 28).translate(0, 0.1, z), '#22242c', RUBBER))
  box(0.44, 0.035, 0.24, 0.02, 0.115, 0, '#17181f', RUBBER)
  box(0.42, 0.05, 0.018, 0.02, 0.145, 0.12, '#2c2f39', [0.35, 0.6, 0, 0])
  box(0.42, 0.05, 0.018, 0.02, 0.145, -0.12, '#2c2f39', [0.35, 0.6, 0, 0])
  const back = new THREE.CylinderGeometry(0.14, 0.12, 0.27, 20, 1, true, Math.PI * 1.2, Math.PI * 0.6).translate(0, 0.275, 0)
  const inner = back.clone().scale(0.93, 1, 0.93)
  inner.index.array.reverse()
  inner.computeVertexNormals()
  for (const g of [back, inner]) out.push(stock(g.translate(-0.03, 0, z), g === back ? trim : '#17181f', RUBBER))
  for (const [x, y, r] of [[0.02, 0.14, 0.128], [0.17, 0.115, 0.108]]) {
    out.push(stock(new THREE.TorusGeometry(r, 0.02, 8, 22, Math.PI).scale(1, 0.98, 2.1).rotateY(Math.PI / 2).translate(x, y, z), '#1d1f28', FABRIC))
    box(0.07, 0.05, 0.02, x, y + 0.03, 0.128, '#c9ced8', [0.25, 0.95, 0, 0])
  }
  return out
}

/* Returns { dims, joint: { gear: [...], fur: [...] } } */
function sculptAnimal(def) {
  const J = {}
  const put = (name, gear = [], fur = []) => {
    J[name] ??= { gear: [], fur: [] }
    J[name].gear.push(...gear)
    J[name].fur.push(...fur)
  }
  const pelt = (o) => sculpt({ fur: true, surface: UNDER, ...o })
  const sides = [['L', (q) => q], ['R', (q) => q.map(mirror)]]
  let dims

  /* hind legs that walk on their toes: a heavy thigh, a thin shin that runs back to the hock, then the paw */
  const hindLegs = (l1, l2, r, o, paw) => {
    const f = { f: o.fur }
    put('pelvis', [], [pelt({ prims: [ball(0, 0.02, -0.01, dims.hipW + r * 0.8, r * 1.25, r * 1.25, f), ...both(ball(dims.hipW, -0.03, -0.01, r, r * 1.1, r * 1.12, f))], cell: 0.045, color: o.color, paint: o.hips, comb: [0, -0.9, -0.2] })])
    for (const [n, side] of sides) {
      const back = -l2 * o.hock
      put(`thigh${n}`, [], [pelt({ prims: side([ball(0, -l1 * 0.32, -0.015, r * 0.98, l1 * 0.66, r * 1.24, f), limb([0, -l1 * 0.4, 0], [0, -l1, 0.012], r * 0.86, r * 0.6, f)]), cell: 0.04, color: o.color, paint: o.thigh, comb: [0, -1, -0.35] })])
      put(`shin${n}`, [], [pelt({ prims: side([limb([0, 0.01, 0.012], [0, -l2 * 0.64, back], r * 0.62, r * 0.42, f), limb([0, -l2 * 0.64, back], [0, -l2 - 0.05, 0], r * 0.4, r * 0.44, f)]), cell: 0.034, color: o.color, paint: o.shin, comb: [0, -1, -0.3] })])
      put(`boot${n}`, ...paw(side))
    }
  }
  /* four toes with claws under a furry foot */
  const hindPaw = (color, claw, w) => (side) => {
    const toes = [-0.052, -0.018, 0.018, 0.052].map((x, i) => [x * w, i === 0 || i === 3 ? 0.118 : 0.142])
    const f = { f: 0.02 }
    return [
      [sculpt({ prims: side(toes.map(([x, z]) => limb([x * 1.05, 0.036, z + 0.024], [x * 1.12, 0.014, z + 0.062], 0.0095, 0.003))), cell: 0.0085, color: claw, surface: [0.3, 0, 0, 0] })],
      [pelt({ prims: side([limb([0, 0.16, -0.02], [0, 0.07, -0.005], 0.056 * w, 0.058 * w, f), ball(0, 0.05, 0.05, 0.072 * w, 0.046, 0.095, f), ...toes.map(([x, z]) => ball(x, 0.036, z, 0.026 * w, 0.03, 0.04, { ...f, f: 0.014, k: 0.022 }))]), cell: 0.02, color, comb: [0, -0.4, 0.5], paint: (x, y, z, q) => { mix(q, '#1a1412', smooth(0.012, 0.0, y)); if (y < 0.008) q.fur = 0 } })],
    ]
  }
  const fang = (x, y, z, len, r = 0.009) => both(limb([x, y, z], [x * 0.96, y + len, z + 0.004], r, 0.002)).map((q) => sculpt({ prims: [q], cell: 0.007, color: '#f1ead8', surface: [0.25, 0, 0, 0] }))

  if (def.id === 'pip') {
    dims = { hipY: 0.35, hipW: 0.15, l1: 0.15, l2: 0.15, ankle: 0.07, shoulder: [0.35, 1.0], elbow: 0.36, wrist: 0.2, palm: 0.12, thumb: 0.03, girth: 0.42, chestY: 0.52, eye: [0.148, 0.135, 0.13, 0.85], ear: [0.1, 9, 0], tailPts: [[0, 0, 0], [0, -0.05, -0.2]], headY: 1.42, headZ: 0.02, jaw: [0.04, 0.16], head: 0.94, armLen: 0.8, scale: 1.16, tail: [0, 0.02, -0.34], spread: 0.31, side: 0.8 }
    const coat = (x, y, z, s) => {
      const t = z - (0.03 + 1.05 * x * x) + fuzz(x, y, z, 20) * 0.03 - smooth(0.98, 1.3, y) * 0.2
      const white = smooth(-0.015, 0.03, t)
      s.col.lerp(TMP_C.set('#4a5870'), smooth(0.1, -0.25, z) * 0.45)
      mix(s, '#0b0e14', smooth(-0.1, -0.01, t) * 0.85)
      mix(s, '#f3f1ea', white)
      mix(s, '#f0a92b', white * smooth(0.82, 1.12, y) * 0.95)
    }
    const f = { f: 0.017 }
    const trunk = [ball(0, 0.55, 0, 0.42, 0.62, 0.38, f), ball(0, 0.28, 0.05, 0.41, 0.34, 0.38, f), ball(0, 0.93, 0.02, 0.32, 0.33, 0.29, f), limb([0, 1.05, 0], [0, 1.36, 0.02], 0.235, 0.19, f)]
    put('torso', [
      sculpt({ prims: [limb([0, 1.2, 0.01], [0, 1.27, 0.015], 0.215, 0.215)], cell: 0.03, grow: 0.045, color: def.accent, surface: KNIT, disp: (x, y, z) => fuzz(x, y, z, 8) * 0.05 + Math.abs(Math.sin(Math.atan2(x, z) * 2.5 + y * 20)) * 0.018 }),
      sculpt({ prims: [ball(0.13, 1.02, 0.31, 0.075, 0.2, 0.032, { t: [-0.18, 0.2, 0.12] }), ball(0.17, 0.76, 0.375, 0.08, 0.15, 0.03, { t: [-0.1, 0.2, 0.1] })], cell: 0.024, color: def.accent, surface: KNIT, paint: (x, y, z, s) => { if (Math.abs(y - 0.7) < 0.018 || Math.abs(y - 0.76) < 0.018) mix(s, '#ffffff', 1) } }),
    ], [pelt({ prims: trunk, cell: 0.05, color: '#27303f', paint: coat, comb: [0, -1.1, 0] })])
    const skull = [ball(0, 0.1, -0.01, 0.215, 0.215, 0.24, { f: 0.013 }), ball(0, -0.06, 0, 0.19, 0.2, 0.19, { f: 0.015 }), limb([0, 0.07, 0.14], [0, 0.055, 0.25], 0.11, 0.055, { f: 0.009 })]
    put('head', [
      sculpt({ prims: [limb([0, 0.075, 0.2], [0, 0.045, 0.4], 0.062, 0.03), limb([0, 0.045, 0.4], [0, 0.005, 0.5], 0.03, 0.013)], cell: 0.016, color: '#1c1b20', surface: [0.26, 0, 3, 0], paint: (x, y, z, s) => {
        mix(s, '#ef7d3c', smooth(0.045, 0.02, y + (z - 0.3) * 0.18) * smooth(0.5, 0.42, z))
        mix(s, '#050506', smooth(0.012, 0.004, Math.hypot((z - 0.285) * 0.4, y - 0.088)) * smooth(0.012, 0.022, Math.abs(x)))
        mix(s, '#3a3a42', smooth(0.02, 0.0, Math.abs(x)) * smooth(0.06, 0.09, y) * 0.4)
      } }),
      
      ...eyeball(0.148, 0.135, 0.132, 0.04, 0.85, '#5c3516'), ...eyeball(-0.148, 0.135, 0.132, 0.04, -0.85, '#5c3516'),
      sculpt({ prims: skull, cell: 0.03, grow: 0.05, color: def.color, surface: KNIT, clip: (x, y, z) => 0.2 + z * 0.3 - y }),
      bandOn(skull, 0.215, 0.3, 0.042, 0.068, '#f4f6fa'),
      ...goggles(skull.map((q) => ({ ...q })), 0.29, 0.25, 0.17, { y: 0.315, z: 0.22, lean: 0.9 }, '#ff7a1f', '#ff2e88', '#15161d'),
    ], [
      pelt({ prims: skull, cell: 0.03, color: '#2b3342', comb: [0, -0.8, -0.6], paint: (x, y, z, s) => mix(s, '#f29a1f', smooth(0.1, 0.15, Math.abs(x)) * smooth(0.13, 0.05, y) * smooth(-0.2, -0.05, y) * smooth(0.12, 0.04, z) * smooth(-0.15, -0.06, z)) }),
      pelt({ prims: [ball(0, 0.4, -0.03, 0.06, 0.06, 0.06, { f: 0.075 })], cell: 0.024, color: '#ffffff', comb: [0, 0, 0] }),
    ])
    put('jaw', [
      sculpt({ prims: [limb([0, 0.026, 0.17], [0, -0.01, 0.44], 0.046, 0.012)], cell: 0.013, color: '#26222a', surface: [0.3, 0, 3, 0], paint: (x, y, z, q) => { mix(q, '#ef7d3c', smooth(0.012, 0.024, Math.abs(x)) * smooth(0.42, 0.36, z)); mix(q, '#b8495a', smooth(0.045, 0.06, y + (z - 0.17) * 0.13)) } }),
      sculpt({ prims: [limb([0, 0.05, 0.18], [0, 0.018, 0.37], 0.022, 0.008)], cell: 0.011, color: '#d9606c', surface: WET }),
    ])
    for (const [s, side] of sides) {
      const inner = s === 'L' ? -1 : 1
      const fin = side([ball(0.02, -0.36, -0.01, 0.045, 0.43, 0.145, { f: 0.011, t: [0.06, 0, 0.05] })])
      put(`arm${s}`, [sculpt({ prims: fin, cell: 0.022, grow: 0.022, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.52) - 0.03 })],
        [pelt({ prims: fin, cell: 0.032, color: '#2f394b', comb: [0, -1.2, 0], paint: (x, y, z, q) => mix(q, '#eceae4', smooth(0, 0.02, (x - 0.02 * -inner) * inner) * smooth(0.13, 0.08, Math.abs(z)) * smooth(-0.76, -0.68, y)) })])
      put(`thigh${s}`, [], [pelt({ prims: [ball(0, -0.05, 0, 0.12, 0.14, 0.13, f)], cell: 0.04, color: '#1b222e' })])
      put(`shin${s}`, [sculpt({ prims: [limb([0, 0, 0], [0, -0.15, 0], 0.052, 0.045)], cell: 0.024, color: '#d9772a', surface: SKIN })])
      const toes = [limb([0, 0.05, -0.05], [0, 0.04, 0.05], 0.055, 0.045), ...[-0.1, 0, 0.1].map((x) => limb([x * 0.3, 0.04, 0.03], [x, 0.026, 0.21], 0.034, 0.022, { k: 0.075 })), ball(0, 0.016, 0.11, 0.1, 0.012, 0.1, { k: 0.03 })]
      put(`boot${s}`, [
        sculpt({ prims: toes, cell: 0.017, color: '#e8862a', surface: SKIN, clip: (x, y) => 0.004 - y }),
        sculpt({ prims: [-0.1, 0, 0.1].map((x) => limb([x, 0.03, 0.21], [x * 1.06, 0.016, 0.262], 0.013, 0.004)), cell: 0.009, color: '#17120f', surface: [0.3, 0, 0, 0] }),
      ])
    }
    put('tail', [], [pelt({ prims: [ball(0, -0.05, -0.06, 0.09, 0.03, 0.2, { ...f, t: [-0.5, 0, 0] })], cell: 0.03, color: '#141a24', comb: [0, 0, -1] })])
  }

  if (def.id === 'rusty') {
    dims = { hipY: 0.7, hipW: 0.12, l1: 0.3, l2: 0.3, ankle: 0.12, shoulder: [0.235, 0.6], elbow: 0.28, wrist: 0.27, palm: 0.07, thumb: 0.05, girth: 0.1, chestY: 0.3, eye: [0.108, 0.128, 0.205, 0.42], ear: [0.19, 0.25, -0.03], tailPts: [[0, 0, 0], [0, -0.06, -0.24], [0, -0.03, -0.55], [0, 0.1, -0.88], [0, 0.3, -1.16], [0, 0.48, -1.3]], headY: 0.83, headZ: 0.03, jaw: [-0.03, 0.12], head: 0.93, armLen: 0.68, scale: 1.14, tail: [0, 0.04, -0.17], spread: 0.4, side: 0.72 }
    const f = { f: 0.075 }
    const trunk = [ball(0, 0.08, 0, 0.21, 0.2, 0.2, f), ball(0, 0.34, 0, 0.23, 0.3, 0.21, f), ball(0, 0.58, 0, 0.215, 0.17, 0.19, f), limb([0, 0.64, 0], [0, 0.86, 0.02], 0.15, 0.14, f)]
    const pad = Math.PI / 0.115
    put('torso', [
      sculpt({ prims: trunk, cell: 0.023, grow: 0.062, color: '#79d81f', surface: SHELL, soft: 0.02,
        clip: (x, y) => Math.max(0.2 - y, y - 0.66), disp: (x, y, z) => Math.sqrt(Math.abs(Math.sin(y * pad))) * 0.034 + fuzz(x, y, z, 11) * 0.02,
        paint: (x, y, z, s) => { if (z > 0) mix(s, '#14161c', smooth(0.024, 0.013, Math.abs(x))); if (Math.abs(Math.sin(y * pad)) < 0.12) mix(s, '#3f7a10', 0.6) } }),
      sculpt({ prims: trunk, cell: 0.022, grow: 0.112, color: '#14161c', surface: KNIT, clip: (x, y) => Math.abs(y - 0.21) - 0.03 }),
      sculpt({ prims: [limb([0, 0.68, 0], [0, 0.73, 0.01], 0.17, 0.18)], cell: 0.028, grow: 0.045, color: '#14161c', surface: SHELL, clip: (x, y) => Math.abs(y - 0.7) - 0.055 }),
    ], [pelt({ prims: trunk, cell: 0.05, color: '#a2411a', paint: (x, y, z, s) => mix(s, '#1d0f0c', smooth(0.02, 0.1, z)) })])
    const skull = [
      ball(0, 0.13, -0.01, 0.25, 0.215, 0.235, { c: '#a8431a', f: 0.068 }), ...both(ball(0.17, 0.02, 0.05, 0.125, 0.125, 0.13, { c: '#f1e4d3', f: 0.078 })),
      ball(0, 0.012, 0.225, 0.096, 0.066, 0.112, { c: '#f6ece0', f: 0.02 }), limb([0, 0.09, 0.15], [0, 0.055, 0.29], 0.085, 0.05, { c: '#b2532a', f: 0.022 }),
    ]
    const ear = both(ball(0.2, 0.345, -0.03, 0.088, 0.125, 0.04, { c: '#a8431a', f: 0.05, k: 0.05, t: [0, 0.35, -0.4] }))
    put('head', [
      sculpt({ prims: [ball(0, 0.05, 0.335, 0.036, 0.027, 0.026), ball(0, 0.028, 0.333, 0.012, 0.024, 0.014), ...both(ball(0.017, 0.045, 0.361, 0.0075, 0.0065, 0.011, { cut: true, k: 0.005 }))], cell: 0.0088, color: '#0d0a0b', surface: WET }),
      ...fang(0.034, -0.028, 0.288, -0.034, 0.007),
      ...eyeball(0.108, 0.128, 0.207, 0.036, 0.42, '#331c0d'), ...eyeball(-0.108, 0.128, 0.207, 0.036, -0.42, '#331c0d'),
      ...whiskers([[0.05, 0.02, 0.29, 0.86, 0.12, 0.3, 0.26], [0.055, 0.005, 0.285, 0.9, -0.05, 0.25, 0.28], [0.055, -0.012, 0.28, 0.88, -0.2, 0.22, 0.25], [0.05, 0.03, 0.28, 0.8, 0.3, 0.25, 0.2], [0.1, 0.19, 0.2, 0.5, 0.7, 0.3, 0.13]], '#f3ece2'),
      ...goggles(skull, 0.27, 0.35, 0.175, { y: 0.34, z: 0.145, lean: 0.85 }, '#19d3ff', '#7a3cff', '#79d81f', 0.06),
    ], [
      pelt({ prims: skull, cell: 0.026, soft: 0.02, comb: [0, -0.35, -0.9], paint: (x, y, z, s) => {
        const ax = Math.abs(x)
        const n = fuzz(x, y, z, 24) * 0.03
        mix(s, '#5b1d0c', smooth(0.05, 0.022, Math.abs(ax - 0.125 - (0.1 - y) * 0.12) + n) * smooth(0.12, 0.05, y) * smooth(-0.12, -0.05, y) * smooth(0.1, 0.17, z))
        mix(s, '#f6ece0', smooth(0.062, 0.035, Math.hypot(ax - 0.1, (y - 0.215) * 1.25) + n) * smooth(0.05, 0.12, z))
        s.fur *= 1 - 0.75 * smooth(0.1, 0.05, Math.hypot(ax - 0.108, y - 0.128)) * smooth(0.1, 0.18, z)
        const roof = smooth(-0.03, -0.044, y) * smooth(0.17, 0.2, z) * smooth(0.075, 0.06, ax)
        mix(s, '#4a1a1c', roof)
        s.fur *= 1 - roof
      } }),
    ])
    put('ears', [], [
      pelt({ prims: ear, cell: 0.024, comb: [0, 0.6, -0.3], paint: (x, y, z, s) => { mix(s, '#f6ece0', smooth(-0.03, 0.0, z)); mix(s, '#6d2f22', smooth(-0.005, 0.02, z) * smooth(0.06, 0.03, Math.hypot(Math.abs(x) - 0.2, (y - 0.34) * 0.7))) } }),
    ])
    put('jaw', [sculpt({ prims: [limb([0, -0.028, 0.15], [0, -0.032, 0.285], 0.032, 0.022, {}), ball(0, -0.03, 0.29, 0.024, 0.01, 0.022)], cell: 0.011, color: '#d9606c', surface: WET }), ...fang(0.03, -0.048, 0.292, 0.03, 0.0065)], [
      pelt({ prims: [limb([0, -0.05, 0.1], [0, -0.06, 0.275], 0.066, 0.036, { f: 0.018 })], cell: 0.017, color: '#f1e4d3', comb: [0, -0.5, -0.8], paint: (x, y, z, q) => { const rim = smooth(-0.045, -0.034, y) * smooth(0.15, 0.2, z); mix(q, '#2a1411', rim); q.fur *= 1 - rim } }),
    ])
    const ink = (x, y, z, q) => q.col.multiplyScalar(0.8 + fuzz(x, y, z, 18) * 0.5)
    hindLegs(0.3, 0.3, 0.125, { color: '#2c1812', fur: 0.05, hock: 0.24, hips: (x, y, z, q) => mix(q, '#8a3716', smooth(-0.02, -0.1, z) * smooth(-0.08, 0.02, y)), thigh: ink, shin: ink }, hindPaw('#24130f', '#e8dccb', 1.1))
    for (const [s, side] of sides) {
      const dark = { f: 0.055, c: '#331c15' }
      const paw = side([ball(0, -0.31, 0.012, 0.066, 0.075, 0.078, { ...dark, f: 0.03 }), ...[-0.045, -0.015, 0.018, 0.048].map((z) => limb([0, -0.33, z], [0, -0.4, z * 1.15 + 0.012], 0.026, 0.021, { ...dark, f: 0.02, k: 0.02 }))])
      put(`arm${s}`, [], [pelt({ prims: [limb([0, 0, 0], [0, -0.28, 0], 0.1, 0.082, dark)], cell: 0.036, color: '#331c15' })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.19, 0], [0, -0.23, 0], 0.074, 0.074)], cell: 0.024, grow: 0.045, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.21) - 0.03 }),
        sculpt({ prims: side([-0.045, -0.015, 0.018, 0.048].map((z) => limb([0, -0.415, z * 1.15 + 0.014], [-0.012, -0.452, z * 1.2 + 0.022], 0.009, 0.003))), cell: 0.008, color: '#e8dccb', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.26, 0], 0.084, 0.068, dark), ...paw], cell: 0.03, color: '#331c15' })])
    }
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.07, 0.11, 0.14, 0.145, 0.12, 0.06], { f: 0.12 }), cell: 0.05, color: '#a2411a', comb: [0, -0.1, -1], paint: (x, y, z, s) => {
      mix(s, '#dfa56a', smooth(-0.25, 0.35, Math.sin(-z * 23 + fuzz(x, y, z, 9) * 1.2)))
      mix(s, '#2b130d', smooth(-1.18, -1.3, z))
    } })])
  }

  if (def.id === 'blaze') {
    dims = { hipY: 0.86, hipW: 0.13, l1: 0.38, l2: 0.38, ankle: 0.12, shoulder: [0.265, 0.62], elbow: 0.3, wrist: 0.29, palm: 0.08, thumb: 0.04, girth: 0.12, chestY: 0.31, eye: [0.08, 0.135, 0.166, 0.36], ear: [0.12, 0.23, -0.045], tailPts: [[0, 0, 0], [0, 0.12, -0.17], [0, 0.34, -0.27], [0, 0.54, -0.2], [0, 0.6, -0.03], [0, 0.5, 0.07]], headY: 0.95, headZ: 0.05, jaw: [-0.02, 0.1], head: 0.97, armLen: 0.72, scale: 1.04, tail: [0, 0.06, -0.16], spread: 0.4, side: 0.75 }
    const shell = [ball(0, 0.04, 0, 0.225, 0.2, 0.185), ball(0, 0.32, 0, 0.235, 0.3, 0.19), ball(0, 0.58, 0, 0.27, 0.17, 0.2)]
    const folds = (x, y, z) => fuzz(x, y * 1.5, z, 6) * 0.045 + fuzz(x, y, z, 15) * 0.014
    put('torso', [
      sculpt({ prims: shell, cell: 0.021, grow: 0.028, color: '#6a34d6', surface: SHELL, disp: folds, clip: (x, y) => Math.max(0.16 - y, y - 0.69 - Math.abs(x) * 0.1),
        paint: (x, y, z, s) => {
          mix(s, '#1b1730', smooth(-0.008, 0.008, y - 0.5 - Math.abs(x) * 0.25))
          if (z > 0) mix(s, '#0c0d13', smooth(0.022, 0.012, Math.abs(x)))
          if (z > 0 && Math.abs(y - 0.27) < 0.012 && Math.abs(Math.abs(x) - 0.13) < 0.06) mix(s, '#0c0d13', 1)
        } }),
      sculpt({ prims: shell, cell: 0.024, grow: 0.044, color: def.accent, surface: REFLECT, disp: folds, clip: (x, y) => Math.abs(y - 0.4 - Math.abs(x) * 0.25) - 0.02 }),
      sculpt({ prims: shell, cell: 0.026, grow: 0.036, color: '#1b1730', surface: FABRIC, disp: folds, clip: (x, y) => Math.abs(y - 0.175) - 0.026 }),
    ], [
      /* thick white ruff spilling over the vest, and the coat below it */
      pelt({ prims: [ball(0, 0.68, 0.02, 0.21, 0.12, 0.175, { f: 0.09 }), limb([0, 0.68, 0], [0, 0.96, 0.03], 0.165, 0.165, { f: 0.08 })], cell: 0.042, color: '#343a47', comb: [0, -0.9, 0.1], paint: (x, y, z, s) => { mix(s, '#f0efec', smooth(-0.03, 0.05, z + fuzz(x, y, z) * 0.06)); s.fur *= smooth(0.6, 0.68, y) } }),
      pelt({ prims: shell.map((q) => ({ ...q, f: 0.05 })), cell: 0.05, color: '#343a47', comb: [0, -0.9, -0.2], paint: (x, y, z, s) => { mix(s, '#f0efec', smooth(-0.01, 0.07, z + fuzz(x, y, z) * 0.08)); s.fur *= smooth(0.22, 0.14, y) } }),
    ])
    const skull = [
      ball(0, 0.13, -0.02, 0.19, 0.175, 0.205, { f: 0.045 }), ...both(ball(0.118, 0.01, 0.0, 0.108, 0.145, 0.13, { f: 0.072 })),
      limb([0, 0.07, 0.13], [0, 0.035, 0.36], 0.105, 0.062, { f: 0.016 }), ...both(ball(0.035, 0.012, 0.32, 0.036, 0.036, 0.055, { f: 0.012, k: 0.03 })),
    ]
    const ears = both(ball(0.122, 0.3, -0.045, 0.078, 0.12, 0.036, { f: 0.03, k: 0.04, t: [-0.08, 0.3, -0.16] }), limb([0.128, 0.32, -0.05], [0.15, 0.445, -0.058], 0.036, 0.008, { f: 0.02, k: 0.05 }))
    const mask = (x, y, z, s) => {
      const ax = Math.abs(x)
      const n = fuzz(x, y, z, 22) * 0.035
      const edge = 0.152 - 0.075 * Math.exp(-(x * x) / 0.0016) + ax * 0.1 - smooth(0.02, -0.12, z) * 0.18 - smooth(0.15, 0.225, ax) * 0.13
      let dark = smooth(edge - 0.018, edge + 0.018, y + n)
      dark = Math.max(dark, smooth(0.034, 0.016, ax + n * 0.6) * smooth(0.075, 0.095, y) * smooth(0.12, 0.17, z) * 0.75)
      mix(s, '#2c323e', dark)
      mix(s, '#f4f3f0', smooth(0.05, 0.028, Math.hypot(ax - 0.075, (y - 0.208) * 1.3) + n) * smooth(0.04, 0.1, z))
      s.fur *= 1 - 0.52 * smooth(0.085, 0.045, Math.hypot(ax - 0.08, y - 0.135)) * smooth(0.08, 0.14, z)
      const lip = smooth(0.0, -0.018, y + ax * 0.12) * smooth(0.18, 0.23, z)
      mix(s, '#0f0b0c', lip)
      mix(s, '#7a2c34', lip * smooth(0.055, 0.04, ax) * smooth(-0.02, -0.032, y))
      s.fur *= 1 - lip * 0.9
      const dots = z > 0.24 && y > 0.005 && y < 0.05 ? smooth(0.4, 0.8, Math.sin(z * 190) * Math.sin(y * 260)) * smooth(0.03, 0.05, ax) : 0
      mix(s, '#6e6863', dots * 0.6)
    }
    put('head', [
      sculpt({ prims: [ball(0, 0.07, 0.418, 0.036, 0.029, 0.028), ball(0, 0.046, 0.416, 0.012, 0.024, 0.016), ...both(ball(0.018, 0.066, 0.446, 0.008, 0.007, 0.012, { cut: true, k: 0.004 }))], cell: 0.0095, color: '#0b0a0c', surface: WET }),
      ...fang(0.04, -0.012, 0.36, -0.045, 0.0085),
      ...eyeball(0.08, 0.135, 0.167, 0.035, 0.36, '#5fb2ea'), ...eyeball(-0.08, 0.135, 0.167, 0.035, -0.36, '#5fb2ea'),
      ...whiskers([[0.052, 0.035, 0.31, 0.88, 0.1, 0.1, 0.24], [0.055, 0.02, 0.3, 0.92, -0.04, 0.02, 0.26], [0.055, 0.006, 0.31, 0.88, -0.2, 0.08, 0.22], [0.045, 0.04, 0.34, 0.8, 0.28, 0.2, 0.17], [0.075, 0.2, 0.17, 0.45, 0.75, 0.3, 0.12]], '#23232a'),
      ...goggles(skull.filter((q) => !q.cut), 0.245, 0.3, 0.155, { y: 0.288, z: 0.115, lean: 0.95 }, '#ff2e88', '#ffb020', '#ff2e88', 0.042),
    ], [
      pelt({ prims: skull, cell: 0.025, color: '#f2f1ee', comb: [0, -0.35, -1], paint: mask }),
    ])
    put('ears', [], [
      pelt({ prims: ears, cell: 0.022, color: '#2c323e', comb: [0, 0.8, -0.2], paint: (x, y, z, s) => mix(s, '#e6d9d0', smooth(-0.036, -0.018, z + (y - 0.35) * 0.05) * smooth(0.4, 0.33, y) * smooth(0.05, 0.03, Math.abs(Math.abs(x) - 0.125))) }),
    ])
    put('jaw', [
      /* the tongue lies along the jaw and lolls over the teeth */
      sculpt({ prims: [ball(0, -0.018, 0.25, 0.034, 0.014, 0.11), limb([0, -0.016, 0.34], [0.01, -0.04, 0.378], 0.015, 0.014), ball(0.013, -0.068, 0.38, 0.023, 0.034, 0.009, { t: [0.12, 0, 0] })], cell: 0.0115, color: '#dd6672', surface: WET, paint: (x, y, z, q) => mix(q, '#a83c4c', smooth(0.006, 0.001, Math.abs(x - 0.006)) * 0.7) }),
      ...fang(0.031, -0.03, 0.345, 0.036, 0.0075),
    ], [
      pelt({ prims: [limb([0, -0.05, 0.08], [0, -0.052, 0.325], 0.074, 0.036, { f: 0.02 })], cell: 0.018, color: '#f4f3f0', comb: [0, -0.6, -0.8], paint: (x, y, z, q) => { const rim = smooth(-0.038, -0.026, y) * smooth(0.14, 0.2, z); mix(q, '#0f0b0c', rim); q.fur *= 1 - rim } }),
    ])
    hindLegs(0.38, 0.38, 0.13, {
      color: '#343a47', fur: 0.045, hock: 0.26,
      hips: (x, y, z, q) => mix(q, '#f0efec', smooth(0.0, 0.08, z + fuzz(x, y, z) * 0.06)),
      thigh: (x, y, z, q) => mix(q, '#f0efec', Math.max(smooth(0.02, 0.09, z + fuzz(x, y, z) * 0.08), smooth(-0.24, -0.34, y + fuzz(x, y, z, 9) * 0.12))),
      shin: (x, y, z, q) => mix(q, '#efeeea', smooth(0.02, -0.08, y + fuzz(x, y, z, 9) * 0.1)),
    }, hindPaw('#efeeea', '#1c1a1c', 1.12))
    for (const [s, side] of sides) {
      const coat = { f: 0.048 }
      const pads = [-0.044, -0.015, 0.016, 0.045]
      const paw = side([ball(0, -0.335, 0.01, 0.06, 0.07, 0.07, { f: 0.022 }), ...pads.map((z) => limb([0, -0.36, z], [-0.012, -0.44, z * 1.12 + 0.01], 0.026, 0.022, { f: 0.015, k: 0.02 }))])
      const legs = (x, y, z, q) => mix(q, '#efeeea', smooth(0.02, -0.12, y + fuzz(x, y, z, 9) * 0.1 - z * 0.6))
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.03, 0, 0.115, 0.12, 0.115, coat), limb([0, 0, 0], [0, -0.3, 0], 0.104, 0.074, coat)], cell: 0.038, color: '#343a47', comb: [0, -1, -0.2], paint: (x, y, z, q) => mix(q, '#efeeea', smooth(-0.16, -0.3, y + fuzz(x, y, z, 9) * 0.12 - z * 0.5)) })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.2, 0], [0, -0.24, 0], 0.062, 0.062)], cell: 0.022, grow: 0.04, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.22) - 0.024 }),
        sculpt({ prims: side(pads.map((z) => limb([-0.012, -0.452, z * 1.12 + 0.012], [-0.026, -0.486, z * 1.15 + 0.02], 0.009, 0.003))), cell: 0.008, color: '#1c1a1c', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.28, 0], 0.075, 0.056, coat), ...paw], cell: 0.027, color: '#343a47', paint: legs })])
    }
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.05, 0.08, 0.095, 0.095, 0.075, 0.035], { f: 0.12 }), cell: 0.045, color: '#373d4a', comb: [0, 0.35, 0.3], paint: (x, y, z, s) => mix(s, '#f2f1ee', smooth(-0.12, -0.02, z) * smooth(0.36, 0.44, y)) })])
  }

  if (def.id === 'tank') {
    dims = { hipY: 0.68, hipW: 0.19, l1: 0.29, l2: 0.29, ankle: 0.12, shoulder: [0.47, 0.84], elbow: 0.4, wrist: 0.38, palm: 0.13, thumb: 0.06, girth: 0.14, chestY: 0.42, eye: [0.07, 0.058, 0.168, 0.18], ear: [0.2, 9, 0], tailPts: [[0, 0, 0]], headY: 1.12, headZ: 0.13, jaw: [-0.03, 0.02], head: 1, armLen: 1.02, scale: 1.12, tail: [0, 0, -0.3], spread: 0.4, side: 1.12 }
    const f = { f: 0.075 }
    const trunk = [
      ball(0, 0.08, 0.02, 0.34, 0.28, 0.31, f), ball(0, 0.36, 0.05, 0.39, 0.38, 0.35, f), ball(0, 0.76, 0, 0.47, 0.31, 0.32, f), ...both(ball(0.19, 0.78, 0.17, 0.2, 0.15, 0.15, f), ball(0.38, 0.86, -0.02, 0.18, 0.17, 0.19, f)),
      ball(0, 0.96, -0.1, 0.33, 0.24, 0.23, f), limb([0, 0.95, 0.02], [0, 1.16, 0.1], 0.2, 0.19, f),
    ]
    put('torso', [
      sculpt({ prims: trunk, cell: 0.026, grow: 0.072, color: '#f0b400', surface: SHELL, clip: (x, y, z) => Math.max(0.5 - y, y - 1.0 - Math.abs(x) * 0.15, Math.abs(x) - 0.4 - 0.3 * smooth(0.68, 0.58, y), z > 0 ? 0.13 + (0.95 - y) * 0.04 - Math.abs(x) : -1), disp: (x, y, z) => fuzz(x, y * 1.4, z, 6) * 0.04,
        paint: (x, y, z, s) => { mix(s, '#1a1b22', Math.max(smooth(0.552, 0.536, y), smooth(0.852, 0.868, y))) } }),
      sculpt({ prims: trunk, cell: 0.03, grow: 0.086, color: '#ff4326', surface: REFLECT, clip: (x, y, z) => Math.max(Math.abs(y - 0.68) - 0.03, Math.abs(x) - 0.4, z > 0 ? 0.15 - Math.abs(x) : -1), disp: (x, y, z) => fuzz(x, y * 1.4, z, 6) * 0.04 }),
      sculpt({ prims: trunk, cell: 0.021, grow: 0.093, color: '#1a1b22', surface: KNIT, disp: (x, y, z) => fuzz(x, y * 1.4, z, 6) * 0.04, clip: (x, y, z) => {
        const ax = Math.abs(x)
        const arm = Math.abs(ax - 0.4 - 0.3 * smooth(0.68, 0.58, y)) - 0.02
        const front = z > 0 ? Math.abs(ax - 0.13 - (0.95 - y) * 0.04) - 0.013 : 1
        return Math.max(0.5 - y, y - 1.0 - ax * 0.15, Math.min(y > 0.6 ? arm : 1, front, Math.abs(y - 0.515) - 0.018), 0.12 + (0.95 - y) * 0.04 - ax - (z > 0 ? 0 : 1))
      } }),
    ], [pelt({ prims: trunk, cell: 0.055, color: '#1d1c20', surface: [0.6, 0, 3, 0], paint: (x, y, z, s) => {
      const n = fuzz(x, y, z, 9) * 0.12
      mix(s, '#9a9ea6', smooth(0.04, -0.12, z + n) * smooth(0.86, 0.66, y) * 0.92)
      const chest = smooth(0.12, 0.2, z) * smooth(0.36, 0.28, Math.abs(x)) * smooth(0.5, 0.62, y + n * 0.4) * smooth(1.02, 0.92, y)
      mix(s, '#2e2829', chest)
      s.fur *= 1 - chest
    } })])
    const skull = [ball(0, 0.12, -0.06, 0.2, 0.2, 0.22, { f: 0.05 }), ball(0, 0.27, -0.13, 0.11, 0.15, 0.17, { f: 0.055 }), ...both(ball(0.14, 0.0, -0.02, 0.1, 0.15, 0.13, { f: 0.06 })), ball(0, -0.1, 0.02, 0.15, 0.1, 0.13, { f: 0.04 })]
    const face = [
      ball(0, 0.02, 0.07, 0.165, 0.17, 0.13), limb([-0.115, 0.115, 0.145], [0.115, 0.115, 0.145], 0.05, 0.05), ball(0, -0.07, 0.165, 0.128, 0.085, 0.1),
      ...both(ball(0.04, 0.005, 0.23, 0.042, 0.032, 0.034, { k: 0.025 }), ball(0.034, -0.004, 0.262, 0.017, 0.012, 0.024, { cut: true, k: 0.012 }), ball(0.072, 0.055, 0.2, 0.034, 0.024, 0.032, { cut: true, k: 0.03 })),
    ]
    put('head', [
      sculpt({ prims: face, cell: 0.0145, color: '#383231', surface: HIDE, clip: (x, y, z) => Math.min(-0.11 - y, z - 0.05), paint: (x, y, z, s) => {
        const ax = Math.abs(x)
        mix(s, '#5a4e4b', smooth(-0.05, -0.12, y) * smooth(0.12, 0.2, z) * 0.65)
        mix(s, '#4b4240', smooth(0.09, 0.12, y) * smooth(0.12, 0.18, z) * 0.6)
        mix(s, '#1a1616', smooth(0.052, 0.024, Math.hypot(ax - 0.072, y - 0.055)) * 0.75)
        mix(s, '#0c0a0a', smooth(0.02, 0.008, Math.hypot(ax - 0.034, y + 0.004)) * smooth(0.22, 0.24, z))
        mix(s, '#3d1719', smooth(-0.1, -0.107, y) * smooth(0.06, 0.1, z))
        s.col.multiplyScalar(1 + fuzz(x, y, z, 30) * 0.3)
      } }),
      ...both(ball(0.215, 0.05, -0.03, 0.028, 0.052, 0.04, { t: [0, 0.3, 0] })).map((q) => sculpt({ prims: [q, { ...q, p: [q.p[0] * 1.09, q.p[1], q.p[2] + 0.012], r: [0.014, 0.03, 0.02], cut: true, k: 0.012 }], cell: 0.013, color: '#272223', surface: SKIN })),
      ...eyeball(0.07, 0.058, 0.17, 0.028, 0.18, '#6a3b14', '#1b1615', 0.86), ...eyeball(-0.07, 0.058, 0.17, 0.028, -0.18, '#6a3b14', '#1b1615', 0.86),
      ...fang(0.05, -0.1, 0.225, -0.05, 0.012), ...fang(0.018, -0.103, 0.243, -0.016, 0.0095),
      bandOn([...skull, ...face.filter((q) => !q.cut)], 0.185, 0.12, 0.034, 0.036, '#e2321f', FABRIC, 0.022),
      ...goggles(skull, 0.27, 0.3, 0.16, { y: 0.275, z: 0.1, lean: 0.7 }, '#ffb020', '#ff3b20', '#15161d', 0.05),
    ], [pelt({ prims: skull, cell: 0.032, color: '#1f1d21', comb: [0, -0.3, -0.9], paint: (x, y, z, s) => { mix(s, '#3b2318', smooth(0.24, 0.36, y) * 0.8); s.fur *= smooth(0.11, 0.03, z) } })])
    put('jaw', [
      sculpt({ prims: [ball(0, -0.15, 0.115, 0.124, 0.07, 0.105), ball(0, -0.13, 0.165, 0.112, 0.05, 0.092)], cell: 0.0145, color: '#383231', surface: HIDE, clip: (x, y) => y + 0.112, paint: (x, y, z, q) => {
        mix(q, '#5a4e4b', smooth(0.12, 0.2, z) * smooth(-0.19, -0.14, y) * 0.6)
        mix(q, '#4a1c20', smooth(-0.122, -0.115, y))
        q.col.multiplyScalar(1 + fuzz(x, y, z, 30) * 0.3)
      } }),
      sculpt({ prims: [ball(0, -0.112, 0.14, 0.052, 0.016, 0.085)], cell: 0.013, color: '#c25a66', surface: WET }),
      ...fang(0.058, -0.118, 0.212, 0.042, 0.011), ...fang(0.02, -0.116, 0.235, 0.014, 0.009),
    ])
    const hide = (x, y, z, q) => mix(q, '#8f939b', smooth(0.06, -0.08, z + fuzz(x, y, z, 9) * 0.14) * 0.75)
    hindLegs(0.29, 0.29, 0.185, { color: '#1f1e22', fur: 0.075, hock: 0.06, hips: hide, thigh: (x, y, z, q) => { hide(x, y, z, q); mix(q, '#1f1e22', smooth(-0.08, -0.24, y)) }, shin: undefined }, (side) => [
      [sculpt({ prims: side([
        limb([0, 0.16, -0.03], [0, 0.08, -0.03], 0.075, 0.08), ball(0, 0.045, 0.03, 0.09, 0.045, 0.14),
        ...[0.062, 0.028, -0.006, -0.038].map((x, i) => limb([x, 0.04, 0.12], [x * 1.3, 0.026, 0.215 - i * 0.012], 0.028, 0.022, { k: 0.016 })),
        /* the big toe stands apart like a thumb */
        limb([-0.06, 0.045, 0.05], [-0.128, 0.03, 0.135], 0.036, 0.028, { k: 0.03 }),
      ]), cell: 0.0165, color: '#312b2b', surface: HIDE, clip: (x, y) => 0.004 - y })], [],
    ])
    for (const [s, side] of sides) {
      const arm = { f: 0.095 }
      const fingers = [-0.066, -0.022, 0.022, 0.062].flatMap((z, i) => {
        const l = [0.1, 0.125, 0.125, 0.1][i]
        return [limb([0, -0.51, z], [-0.012, -0.51 - l, z * 1.12], 0.031, 0.027, { k: 0.018 }), limb([-0.012, -0.51 - l, z * 1.12], [-0.052, -0.55 - l * 1.15, z * 1.1], 0.027, 0.021, { k: 0.018 })]
      })
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.02, 0, 0.165, 0.17, 0.17, arm), limb([0, -0.05, 0], [0, -0.4, 0], 0.155, 0.125, arm)], cell: 0.045, color: '#1f1e22' })])
      put(`fore${s}`, [
        sculpt({ prims: side([ball(0, -0.455, 0.005, 0.06, 0.1, 0.095), limb([-0.015, -0.42, 0.075], [-0.045, -0.53, 0.13], 0.035, 0.026, { k: 0.03 }), ...fingers]), cell: 0.017, color: '#312b2b', surface: HIDE }),
        sculpt({ prims: [limb([0, -0.3, 0], [0, -0.36, 0], 0.11, 0.1)], cell: 0.026, grow: 0.05, color: '#f0b400', surface: FABRIC, clip: (x, y) => Math.abs(y + 0.33) - 0.038 }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.38, 0], 0.13, 0.095, arm), ball(0, -0.13, -0.02, 0.135, 0.17, 0.14, arm)], cell: 0.042, color: '#1f1e22' })])
    }
  }
  return { dims, J }
}

/* ---------- skeleton: one continuous skin over about thirty bones ---------- */

const BONES = ['hips', 'chest', 'head', 'jaw', ...['L', 'R'].flatMap((s) => ['arm', 'fore', 'hand', 'grip', 'thigh', 'shin', 'boot', 'ear', 'eye', 'lid'].map((n) => n + s)), 'tail0', 'tail1', 'tail2', 'tail3', 'tail4']
const BONE = Object.fromEntries(BONES.map((n, i) => [n, i]))

/* Where every bone sits while the figure hangs straight, in the space the skin is stored in. */
function restPose(d) {
  const at = { hips: [0, d.hipY, 0], chest: [0, d.hipY + d.chestY, 0], head: [0, d.hipY + d.headY, d.headZ] }
  at.jaw = [0, at.head[1] + d.jaw[0], at.head[2] + d.jaw[1]]
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const x = d.shoulder[0] * k
    const y = d.hipY + d.shoulder[1]
    Object.assign(at, {
      [`arm${s}`]: [x, y, 0], [`fore${s}`]: [x, y - d.elbow, 0], [`hand${s}`]: [x, y - d.elbow - d.wrist, 0], [`grip${s}`]: [x, y - d.elbow - d.wrist - d.palm, 0],
      [`thigh${s}`]: [d.hipW * k, d.hipY, 0], [`shin${s}`]: [d.hipW * k, d.hipY - d.l1, 0], [`boot${s}`]: [d.hipW * k, d.hipY - d.l1 - d.l2 - d.ankle, 0],
    })
    for (const n of ['ear', 'eye', 'lid']) {
      const p = n === 'ear' ? d.ear : d.eye
      at[n + s] = [p[0] * k, at.head[1] + p[1], at.head[2] + p[2]]
    }
  }
  for (let i = 0; i < 5; i++) {
    const p = d.tailPts[Math.min(i, d.tailPts.length - 1)]
    at[`tail${i}`] = [d.tail[0] + p[0], d.hipY + d.tail[1] + p[1], d.tail[2] + p[2]]
  }
  return at
}

/* Move a sculpted part into the shared rest pose and tie each vertex to the one or two bones that carry it. */
function rigPart(name, g, d, at) {
  const side = name.at(-1)
  const kind = name.replace(/[LR]$/, '')
  const base = kind === 'torso' || kind === 'pelvis' ? at.hips : kind === 'ears' || kind === 'jaw' ? at.head : at[kind === 'tail' ? 'tail0' : name]
  const p = g.attributes.position
  const index = new Uint8Array(p.count * 4)
  const weight = new Float32Array(p.count * 4)
  const set = (i, a, b = a, w = 0) => {
    index[i * 4] = BONE[a]
    index[i * 4 + 1] = BONE[b]
    weight[i * 4] = 1 - w
    weight[i * 4 + 1] = w
  }
  const r = d.elbow * 0.32
  const arm = [[`arm${side}`, 0], [`fore${side}`, d.elbow, r], [`hand${side}`, d.elbow + d.wrist, 0.035], [`grip${side}`, d.elbow + d.wrist + d.palm, 0.03]]
  const segs = d.tailPts.length - 1
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const s = x > 0 ? 'L' : 'R'
    if (g.userData.bone) set(i, g.userData.bone + s)
    else if (kind === 'pelvis') set(i, 'hips', `thigh${s}`, 0.55 * smooth(0.02, -d.hipW, y) * smooth(0, 0.05, Math.abs(x)))
    else if (kind === 'torso') {
      const neck = smooth(d.headY - 0.16, d.headY + 0.03, y)
      if (neck > 0) set(i, 'chest', 'head', neck * 0.7)
      else set(i, 'hips', 'chest', smooth(0, d.chestY * 1.75, y))
    } else if (kind === 'head') set(i, 'head')
    else if (kind === 'ears') set(i, 'head', `ear${s}`, smooth(d.ear[1], d.ear[1] + 0.13, y))
    else if (kind === 'arm' || kind === 'fore') {
      const down = -y + (kind === 'fore' ? d.elbow : 0)
      if (down < 0.1) set(i, arm[0][0], 'chest', 0.42 * smooth(0.1, -0.12, down))
      else {
        let k = 1
        while (k < 3 && down > arm[k][1] + arm[k][2]) k++
        set(i, arm[k - 1][0], arm[k][0], smooth(arm[k][1] - arm[k][2], arm[k][1] + arm[k][2], down))
      }
    } else if (kind === 'thigh' || kind === 'shin') {
      const down = -y + (kind === 'shin' ? d.l1 : 0)
      const q = d.l1 * 0.34
      if (down < d.l1 - q) set(i, `thigh${side}`, 'hips', 0.5 * smooth(0.1, -0.06, down))
      else if (down < d.l1 + q) set(i, `thigh${side}`, `shin${side}`, smooth(d.l1 - q, d.l1 + q, down))
      else set(i, `shin${side}`, `boot${side}`, 0.6 * smooth(d.l1 + d.l2 - 0.1, d.l1 + d.l2 + 0.02, down))
    } else if (kind === 'tail' && segs) {
      let best = 1e9
      let t = 0
      for (let k = 0; k < segs; k++) {
        const a = d.tailPts[k]
        const b = d.tailPts[k + 1]
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
        const h = clamp(((x - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2]) / (u[0] ** 2 + u[1] ** 2 + u[2] ** 2), 0, 1)
        const e = Math.hypot(x - a[0] - u[0] * h, y - a[1] - u[1] * h, z - a[2] - u[2] * h)
        if (e < best) { best = e; t = k + h }
      }
      const k = Math.min(segs - 1, Math.floor(t))
      const h = t - k
      if (h > 0.5) set(i, `tail${k}`, `tail${Math.min(k + 1, segs - 1)}`, 0.5 * smooth(0.5, 1, h))
      else set(i, `tail${k}`, `tail${Math.max(0, k - 1)}`, 0.5 * smooth(0.5, 0, h))
    } else set(i, kind === 'tail' ? 'tail0' : name)
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 4))
  g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4))
  return g.translate(...base)
}

/* Darken the places that see little sky: under the chin and collar, between the legs, inside folds.
   The figure is rasterised into a coarse grid and every vertex looks around for its neighbours. */
function occlude(solid, coat) {
  const cell = 0.042
  const box = new THREE.Box3()
  for (const g of solid) { g.computeBoundingBox(); box.union(g.boundingBox) }
  box.expandByScalar(cell * 2)
  const [nx, ny, nz] = ['x', 'y', 'z'].map((k) => Math.ceil((box.max[k] - box.min[k]) / cell) + 1)
  const full = new Uint8Array(nx * ny * nz)
  const slot = (x, y, z) => {
    const [i, j, k] = [Math.floor((x - box.min.x) / cell), Math.floor((y - box.min.y) / cell), Math.floor((z - box.min.z) / cell)]
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : i + nx * (j + ny * k)
  }
  for (const g of solid) {
    if (g.userData.thin) continue
    const p = g.attributes.position.array
    for (let i = 0; i < p.length; i += 3) full[slot(p[i], p[i + 1], p[i + 2])] = 1
  }
  const dirs = []
  for (let i = 0; i < 22; i++) {
    const y = 1 - (i + 0.5) / 11
    const r = Math.sqrt(1 - y * y)
    dirs.push([Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r])
  }
  for (const g of [...solid, ...coat]) {
    if (g.userData.thin || g.userData.bone) continue
    const p = g.attributes.position.array
    const n = g.attributes.normal.array
    const c = g.attributes.color.array
    for (let i = 0; i < p.length; i += 3) {
      let sum = 0
      let hit = 0
      for (const d of dirs) {
        const w = d[0] * n[i] + d[1] * n[i + 1] + d[2] * n[i + 2]
        if (w < 0.3) continue
        const sky = w * (1.3 + d[1])
        sum += sky
        for (let q = 1; q <= 5; q++) {
          const l = q * cell * 1.05
          const at = slot(p[i] + n[i] * 0.075 + d[0] * l, p[i + 1] + n[i + 1] * 0.075 + d[1] * l, p[i + 2] + n[i + 2] * 0.075 + d[2] * l)
          if (at >= 0 && full[at]) { hit += sky * (1.1 - q * 0.17); break }
        }
      }
      const k = 1 - 0.62 * smooth(0.08, 0.85, hit / sum)
      c[i] *= k
      c[i + 1] *= k
      c[i + 2] *= Math.pow(k, 0.82)
    }
  }
}

/* Sculpting is done once per animal; the race and the menu share the result. */
const SCULPTED = {}
function animalParts(def) {
  if (SCULPTED[def.id]) return SCULPTED[def.id]
  const { dims, J } = sculptAnimal(def)
  const at = restPose(dims)
  const solid = []
  const coat = []
  for (const [name, { gear, fur }] of Object.entries(J)) {
    for (const g of gear) solid.push(rigPart(name, g, dims, at))
    for (const g of fur) {
      rigPart(name, g, dims, at)
      const under = g.clone()
      under.deleteAttribute('aFur')
      solid.push(under)
      g.deleteAttribute('aMat')
      coat.push(g)
    }
  }
  occlude(solid, coat)
  const z = dims.spread * dims.scale
  const straps = mergeGeometries([...binding(-z, def.accent), ...binding(z, def.accent)])
  return (SCULPTED[def.id] = { dims, at, solid: mergeGeometries(solid), coat: mergeGeometries(coat), straps })
}

function buildAnimal(def) {
  const { dims, at, solid, coat, straps } = animalParts(def)
  const root = new THREE.Group()
  const tilt = grp(root)
  const pivot = grp(tilt, 0, 1.15, 0)
  const inner = grp(pivot, 0, -1.15, 0)
  const board = grp(inner)
  const char = grp(inner, 0, 0.13, 0)
  char.scale.setScalar(dims.scale)

  const bone = {}
  const hang = (name, parent) => {
    const b = (bone[name] = new THREE.Bone())
    const from = parent ? at[parent] : [0, 0, 0]
    b.position.set(at[name][0] - from[0], at[name][1] - from[1], at[name][2] - from[2])
    ;(parent ? bone[parent] : char).add(b)
  }
  hang('hips')
  hang('chest', 'hips')
  hang('head', 'chest')
  hang('jaw', 'head')
  bone.head.scale.setScalar(dims.head)
  for (const s of ['L', 'R']) {
    hang(`arm${s}`, 'chest')
    hang(`fore${s}`, `arm${s}`)
    hang(`hand${s}`, `fore${s}`)
    hang(`grip${s}`, `hand${s}`)
    for (const n of ['thigh', 'shin', 'boot']) hang(n + s)
    for (const n of ['ear', 'eye', 'lid']) hang(n + s, 'head')
  }
  for (let i = 0; i < 5; i++) hang(`tail${i}`, i ? `tail${i - 1}` : 'hips')
  bone.hips.rotation.order = bone.chest.rotation.order = 'YXZ'
  const skeleton = new THREE.Skeleton(BONES.map((n) => bone[n]), BONES.map((n) => new THREE.Matrix4().makeTranslation(-at[n][0], -at[n][1], -at[n][2])))

  const frost = { value: 0 }
  const flex = { value: new THREE.Vector2() }
  const gear = gearMaterial(frost)
  const fur = coatMaterial(frost)
  const skin = (geo, mat) => {
    const m = new THREE.SkinnedMesh(geo, mat)
    m.bind(skeleton, new THREE.Matrix4())
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 3.6)
    root.add(m)
    return m
  }
  const body = skin(solid, gear)
  body.castShadow = body.receiveShadow = true
  const g = new THREE.InstancedBufferGeometry()
  for (const [k, a] of Object.entries(coat.attributes)) g.setAttribute(k, a)
  g.setIndex(coat.index)
  g.setAttribute('aLayer', LAYER_ORDER)
  g.instanceCount = FUR_LAYERS
  const pelt = skin(g, fur)
  pelt.receiveShadow = true
  const coats = [pelt]

  const paint = new THREE.MeshStandardMaterial({ map: boardArt(def), roughness: 0.22, metalness: 0.1, envMap: GEAR.envMap, envMapIntensity: 0.7 })
  paint.onBeforeCompile = (sh) => {
    sh.uniforms.uFlex = flex
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uFlex;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float tip = max(abs(position.z)-.3, 0.); transformed.y += (position.z < 0. ? uFlex.x : uFlex.y)*tip*tip; }')
  }
  const deck = new THREE.Mesh(BOARDS[def.id], paint)
  const buckles = new THREE.Mesh(straps, gear)
  for (const m of [deck, buckles]) {
    m.castShadow = m.receiveShadow = true
    board.add(m)
  }

  const rig = { root, tilt, pivot, inner, char, board, def, dims, coats, bone, frost, flex, now: { ...POSE }, want: { ...POSE }, rate: {}, holdL: 0, holdR: 0, sway: new Float32Array(10), clock: null }
  rig.reach = (dims.hipY + dims.shoulder[1] + dims.elbow + dims.wrist) * dims.scale
  rig.detail = (dist, cap) => {
    const n = dist < 12 ? cap : dist < 42 ? FUR_LAYERS / 2 : 0
    pelt.visible = n > 0
    g.instanceCount = n
  }

  const streaks = [0, Math.PI].map((from) => {
    const g = new THREE.RingGeometry(0.62, 0.86, 26, 1, from, 1.9).rotateX(-Math.PI / 2)
    const p = g.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const age = ((Math.atan2(-p.getZ(i), p.getX(i)) - from + TAU * 2 + 0.01) % TAU) / 1.9
      const k = Math.pow(clamp(1 - age, 0, 1), 1.5)
      col.set([k, k * lerp(0.75, 0.25, clamp(age, 0, 1)), k * 0.12], i * 3)
    }
    return g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  })
  rig.rotor = new THREE.Mesh(mergeGeometries(streaks), glow('#ffffff', 0.8))
  rig.rotor.material.vertexColors = true
  rig.rotor.visible = false
  char.add(rig.rotor)
  rig.vortex = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 0.7, 4.6, 20, 1, true), glow('#d8ccff', 0.55))
  rig.vortex.material.map = canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = '#000'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 16; i++) {
      c.strokeStyle = `rgba(255,255,255,${0.25 + (i % 4) * 0.2})`
      c.lineWidth = 2 + (i % 3) * 2
      c.beginPath()
      c.moveTo(-w, i * 17)
      c.lineTo(w * 2, i * 17 - 130)
      c.stroke()
    }
  })
  rig.vortex.material.map.wrapS = THREE.RepeatWrapping
  rig.vortex.position.y = 1.7
  rig.vortex.visible = false
  inner.add(rig.vortex)
  rig.aura = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.1, 3),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uA: { value: 0 }, uT: { value: 0 } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vY;
        void main(){ vec4 m = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-m.xyz); vY = position.y; gl_Position = projectionMatrix*m; }`,
      fragmentShader: `uniform float uA; uniform float uT; varying vec3 vN; varying vec3 vV; varying float vY;
        void main(){ float f = pow(1.-abs(dot(vN,vV)), 2.4); float band = .65+.35*sin(vY*7.-uT*16.);
        vec3 c = mix(vec3(1.,.35,.05), vec3(1.,.9,.2), band); float a = min(1., f*band*uA*1.3); gl_FragColor = vec4(c*a, a*.85); }`,
    }),
  )
  rig.aura.position.y = 1.2
  rig.aura.visible = false
  root.add(rig.aura)
  return rig
}

/* ---------- posing ----------
   A pose is a flat list of numbers. Layers (riding, tucking, spinning, grabbing...)
   are mixed into the wanted pose and every number then eases toward it at its own
   pace, so hips lead, arms follow and nothing ever snaps.
   Arm targets are measured from the shoulder in arm lengths: x out, y up, z forward. */
const POSE = {
  k: 0.84, hx: -0.04, hz: 0, yaw: STANCE, fold: 0.3, side: 0, twist: 0.35, gaze: Math.PI, nod: 0.08, roll: 0, pole: 0,
  bx: 0, by: 0, bz: 0, tipX: 0, tipY: 0, tipZ: 0, lx: 0.6, ly: -0.5, lz: 0.35, rx: 0.62, ry: -0.5, rz: 0.1, curl: 0.35, free: 0, prop: 0, lift: 0, cork: 0, slide: 0, wipe: 0, lids: 0, jaw: 0, waddle: 0,
}
const PACE = { jaw: 20, k: 17, hx: 14, hz: 14, twist: 11, gaze: 9, nod: 10, lx: 11, ly: 11, lz: 11, rx: 10, ry: 10, rz: 10, free: 18, prop: 12, cork: 7, slide: 10, lift: 12 }

const TUCK = { k: 0.6, hx: -0.17, fold: 1.0, twist: 0.3, lx: 0.62, ly: -0.42, lz: 0.5, rx: 0.3, ry: -0.62, rz: 0.4 }
const LOAD = { k: 0.5, hx: -0.16, fold: 0.95, twist: 0.1, lx: 0.4, ly: -0.7, lz: -0.3, rx: 0.4, ry: -0.65, rz: -0.45 }
const POP = { k: 0.97, hx: 0, fold: 0.05, lx: 0.62, ly: 0.35, lz: 0.5, rx: 0.65, ry: 0.4, rz: 0.2 }
const FLOAT = { k: 0.66, hx: -0.08, fold: 0.5, twist: 0.3, lx: 0.82, ly: -0.05, lz: 0.35, rx: 0.86, ry: 0.12, rz: -0.12 }
const BALL = { k: 0.5, hx: -0.12, fold: 1.15, twist: 0.05, lx: 0.3, ly: -0.62, lz: 0.55, rx: 0.3, ry: -0.62, rz: 0.55, curl: 0.9 }
const SPOT = { k: 0.88, hx: -0.05, fold: 0.38, twist: 0.35, nod: 0.45, lx: 0.8, ly: -0.25, lz: 0.4, rx: 0.8, ry: -0.2, rz: 0.1 }
const TOE = { k: 0.68, hx: 0.12, fold: 0.18, twist: 0.45, lx: 0.75, ly: -0.3, lz: 0.4, rx: 0.55, ry: -0.75, rz: 0.2 }
const HEEL = { k: 0.6, hx: -0.34, fold: 0.85, twist: 0.5, lx: 0.7, ly: -0.2, lz: 0.6, rx: 0.8, ry: -0.05, rz: 0.35 }
const GRIND = { k: 0.66, hx: -0.06, fold: 0.42, twist: 0.3, nod: 0.3, lx: 0.93, ly: 0.02, lz: 0.2, rx: 0.93, ry: 0.06, rz: 0.05 }
const FLAIL = { k: 0.66, hx: 0, fold: 0.45, twist: 0, nod: 0, lx: 0.75, ly: 0.2, lz: 0.2, rx: 0.75, ry: 0.1, rz: 0.1, curl: 0.1 }
const STAND = { k: 1, hx: 0, hz: 0, yaw: 0, fold: 0.02, side: 0, twist: 0, gaze: 0, nod: 0, lx: 0.2, ly: -0.95, lz: 0.12, rx: 0.3, ry: -0.6, rz: 0.3, free: 1, prop: 1, curl: 0.45 }

/* The six grabs in the order of GRABS. `hand` takes the board at [side, along], where side is
   +1 for the toe edge, -1 for the heel edge and 0 for the nose; `pose` shapes the rest of the body. */
const HOLDS = [
  { hand: 'R', at: [1, 0.06], pose: { k: 0.52, hx: -0.16, fold: 1.05, side: 0.06, twist: 0.42, tipZ: 0.34, tipY: -0.16, lx: 0.72, ly: 0.52, lz: -0.3, nod: 0.25 } },
  { hand: 'L', at: [-1, -0.1], pose: { k: 0.5, hx: 0.04, fold: 0.5, side: -0.22, twist: 0.7, tipZ: -0.34, tipY: 0.18, rx: 0.7, ry: 0.5, rz: 0.35, nod: 0.2 } },
  { hand: 'L', at: [-1, -0.16], pose: { k: 0.62, hx: 0.2, fold: -0.22, side: -0.2, twist: 0.75, tipZ: -1.05, tipY: 0.3, bx: -0.52, by: 0.42, rx: 0.62, ry: 0.72, rz: 0.1, nod: -0.05, pole: -0.9 } },
  { hand: 'L', at: [0, -1.52], pose: { k: 0.52, hx: -0.12, hz: -0.22, fold: 0.85, side: -0.55, twist: 0.25, tipX: 0.42, tipZ: 0.12, rx: 0.8, ry: 0.42, rz: -0.25, nod: 0.3 } },
  { hand: 'R', at: [-1, 0.12], pose: { k: 0.5, hx: 0.06, fold: 0.62, side: 0.2, twist: -0.5, tipZ: -0.28, tipY: -0.32, lx: 0.78, ly: 0.45, lz: 0.3, nod: 0.15 } },
  { hand: 'L', at: [1, -0.22], pose: { k: 0.56, hx: 0.12, fold: 0.6, side: -0.2, twist: 0.05, tipZ: -0.62, tipY: 0.12, bx: -0.34, by: 0.3, rx: 0.68, ry: 0.68, rz: -0.2, nod: 0.05, pole: -0.6 } },
]

const V = Array.from({ length: 12 }, () => new THREE.Vector3())
const Q = Array.from({ length: 8 }, () => new THREE.Quaternion())
const M4 = Array.from({ length: 5 }, () => new THREE.Matrix4())
const EUL = new THREE.Euler()
const HALF_X = new THREE.Vector3()
const HANDS = { L: new THREE.Vector3(), R: new THREE.Vector3() }
const turn = (q, x, y, z, order = 'YXZ') => q.setFromEuler(EUL.set(x, y, z, order))

/* Orient a bone that points down its own -y along d, with its +z side turned toward `front`. */
function aim(q, d, front) {
  const y = V[8].copy(d).negate()
  const z = V[9].copy(front).addScaledVector(y, -front.dot(y))
  if (z.lengthSq() < 1e-6) z.set(0, 0, 1).addScaledVector(y, -y.z)
  z.normalize()
  return q.setFromRotationMatrix(M4[4].makeBasis(V[10].crossVectors(y, z), y, z))
}

/* Two-bone solver: returns the middle joint in `mid` and the end that can really be reached in `end`. */
function twoBone(a, target, l1, l2, pole, mid, end, stretch = 1) {
  const d = V[11].copy(target).sub(a)
  const want = Math.max(1e-4, d.length())
  d.multiplyScalar(1 / want)
  const grow = clamp(want / ((l1 + l2) * 0.998), 1, stretch)
  const p = l1 * grow
  const q = l2 * grow
  const len = clamp(want, Math.abs(p - q) + 0.02, (p + q) * 0.998)
  const bend = Math.acos(clamp((p * p + len * len - q * q) / (2 * p * len), -1, 1))
  pole.addScaledVector(d, -pole.dot(d))
  if (pole.lengthSq() < 1e-6) pole.set(0.01, 0, 1)
  pole.normalize()
  mid.copy(a).addScaledVector(d, Math.cos(bend) * p).addScaledVector(pole, Math.sin(bend) * p)
  end.copy(a).addScaledVector(d, len)
  return grow
}

function setLeg(rig, side, ankle, bootQ, face, poleY) {
  const { dims, bone } = rig
  const sg = side === 'L' ? 1 : -1
  const hip = V[0].set(dims.hipW * sg, -0.02, 0).applyMatrix4(bone.hips.matrix)
  const pole = V[1].set(sg * 0.38, poleY, 1).applyAxisAngle(V[2].set(0, 1, 0), face)
  const front = V[3].copy(pole)
  const grow = twoBone(hip, ankle, dims.l1, dims.l2, pole, V[4], V[5], 1.5)
  const thigh = bone[`thigh${side}`]
  const shin = bone[`shin${side}`]
  const boot = bone[`boot${side}`]
  thigh.position.copy(hip)
  aim(thigh.quaternion, V[6].copy(V[4]).sub(hip).normalize(), front)
  shin.position.copy(V[4])
  aim(shin.quaternion, V[6].copy(V[5]).sub(V[4]).normalize(), front)
  thigh.scale.y = shin.scale.y = grow
  boot.quaternion.copy(bootQ)
  boot.position.copy(V[5]).sub(V[7].set(0, dims.ankle, 0).applyQuaternion(bootQ))
}

/* Bend one arm so its wrist meets a point given in chest space; `turnTo` (character space) sets the hand. */
function setArm(rig, side, wrist, handQ, hold, chestQ, curl) {
  const { dims, bone } = rig
  const sg = side === 'L' ? 1 : -1
  const a = V[0].set(dims.shoulder[0] * sg, dims.shoulder[1] - dims.chestY, 0)
  const high = smooth(-0.2, 0.6, (wrist.y - a.y) / dims.wrist)
  const pole = V[1].set(sg * lerp(0.55, 1, high), lerp(-0.45, 0.1, high), lerp(-0.9, -0.35, high))
  const front = V[3].copy(pole).negate()
  twoBone(a, wrist, dims.elbow, dims.wrist, pole, V[4], V[5])
  const up = aim(Q[0], V[6].copy(V[4]).sub(a).normalize(), front)
  const low = aim(Q[1], V[6].copy(V[5]).sub(V[4]).normalize(), front)
  bone[`arm${side}`].quaternion.copy(up)
  bone[`fore${side}`].quaternion.copy(up).invert().multiply(low)
  const hand = bone[`hand${side}`].quaternion
  turn(hand, 0.12, 0, -sg * 0.12)
  if (hold > 0) hand.slerp(Q[2].copy(chestQ).multiply(low).invert().multiply(handQ), hold)
  bone[`grip${side}`].rotation.z = -sg * lerp(curl, 1.25, hold)
}

const mixPose = (want, layer, w) => {
  if (w <= 0) return
  const t = Math.min(1, w)
  for (const k in layer) want[k] += (layer[k] - want[k]) * t
}

/* What each finishing place does on the podium. Shapes the wanted pose and returns how high the hop is. */
const within = (t, a, b, soft = 0.4) => smooth(a, a + soft, t) * (1 - smooth(b - soft, b, t))
function award(want, rank, t) {
  const beat = Math.abs(Math.sin(t * 5))
  if (rank === 1) {
    /* leaps with the cup overhead, spins, then brings it close to admire it */
    const c = t % 7.6
    const admire = within(c, 4.4, 6.6)
    mixPose(want, { lx: 0.24, ly: 0.74 + beat * 0.24, lz: 0.2, curl: 1.3, nod: -0.24, k: 0.86 + beat * 0.14, gaze: Math.sin(t * 1.3) * 0.3, roll: Math.sin(t * 2.5) * 0.08, lids: 0.3 }, 1)
    mixPose(want, { lx: 0.3, ly: 0.02, lz: 0.72, nod: 0.02, gaze: 0.36, roll: 0.12, k: 1, side: Math.sin(t * 2) * 0.06, lids: 0.1 }, admire)
    return Math.pow(beat, 2.2) * 0.36 * (1 - admire) * (1 - within(c, 2.7, 4, 0.2))
  }
  if (rank === 2) {
    /* big waves to the crowd, swaying from foot to foot, with a double fist pump now and then */
    const sway = Math.sin(t * 3.1)
    const pump = within(t % 6, 3.9, 6, 0.3)
    mixPose(want, { lx: 0.42 + Math.sin(t * 7) * 0.34, ly: 0.84, lz: 0.14, curl: 0.15, side: sway * 0.13, hx: sway * 0.06, roll: -sway * 0.14, nod: -0.1, k: 0.95 - Math.abs(sway) * 0.05, gaze: Math.sin(t * 0.9) * 0.4, lids: 0.32 }, 1)
    mixPose(want, { lx: 0.3, ly: -0.1 + beat * 0.95, lz: 0.42, curl: 1.3, side: 0, nod: -0.16, k: 0.86 + beat * 0.14 }, pump)
    return pump * Math.pow(beat, 2.2) * 0.22
  }
  if (rank === 3) {
    /* a little victory dance: hips one way, shoulders the other, the free arm punching along */
    const b = Math.sin(t * 4.4)
    const punch = Math.max(0, Math.sin(t * 8.8))
    mixPose(want, { side: b * 0.17, hx: -b * 0.08, twist: b * 0.34, roll: b * 0.16, k: 0.86 + Math.abs(b) * 0.1, lx: 0.4, ly: -0.3 + punch * 0.7, lz: 0.6, curl: 1.3, gaze: b * 0.16, nod: 0.02 - punch * 0.12, lids: 0.26 }, 1)
    return punch * 0.05
  }
  /* last: sobs with a hanging head, wipes the tears away, then wails at the sky */
  const c = t % 7.4
  const sob = Math.sin(t * 12) * (0.65 + 0.35 * Math.sin(t * 1.9))
  mixPose(want, { fold: 0.26 + sob * 0.05, nod: 0.3 + sob * 0.06, k: 0.93 + sob * 0.02, gaze: Math.sin(t * 0.7) * 0.14, roll: Math.sin(t * 1.2) * 0.1, side: 0.03, lx: 0.1, ly: -0.96, lz: 0.16, curl: 0.7, lids: 0.62 }, 1)
  mixPose(want, { wipe: 1, nod: 0.2 + sob * 0.05, roll: -0.12 }, within(c, 0.1, 3.4))
  mixPose(want, { fold: 0.02 + sob * 0.04, nod: -0.32 + sob * 0.05, roll: sob * 0.05, lx: 0.3, ly: -0.86, lz: 0.3, lids: 1 }, within(c, 4.8, 7.2))
  return 0
}

/* How each animal carries itself when it is simply standing there. */
const BEARING = {
  pip: { k: 1, fold: -0.05, lx: 0.32, ly: -0.92, lz: -0.12, curl: 0 },
  rusty: { k: 0.9, fold: 0.2, lx: 0.24, ly: -0.62, lz: 0.5, curl: 0.7 },
  blaze: { k: 0.9, fold: 0.24, lx: 0.2, ly: -0.8, lz: 0.4, curl: 0.5 },
  tank: { k: 0.84, fold: 0.52, lx: 0.3, ly: -0.94, lz: 0.42, curl: 1.5 },
}
/* The little things animals do on their own, one after the other. */
function idle(want, id, time) {
  const c = time % 10
  if (id === 'pip') {
    /* waddles on the spot, flaps, then throws the head back and trumpets */
    const walk = Math.max(within(c, 0.2, 4.4), within(c, 8.4, 10))
    const call = within(c, 5, 8)
    want.waddle = walk
    want.side += Math.sin(time * 5) * 0.13 * walk
    want.roll -= Math.sin(time * 5) * 0.1 * walk
    mixPose(want, { lx: 0.72, ly: -0.6, lz: -0.05 }, walk)
    mixPose(want, { nod: -0.85, gaze: 0, fold: -0.12, lx: 0.94, ly: -0.12 + Math.sin(time * 15) * 0.26, lz: -0.05, jaw: 0.65 + Math.sin(time * 19) * 0.3 }, call)
  } else if (id === 'rusty') {
    /* rears up with a paw in the air, as red pandas do to look big, sniffs about, then washes its face */
    mixPose(want, { k: 1, fold: -0.08, nod: 0.02, gaze: 0, lx: 0.5, ly: 0.78, lz: 0.32, curl: 0.2, jaw: 0.35 }, within(c, 1, 3.8))
    want.nod += (Math.sin(time * 14) * 0.035 - 0.12) * within(c, 4, 5.8)
    mixPose(want, { wipe: 1, nod: 0.2, fold: 0.26, roll: -0.12, lids: 0.8 }, within(c, 6.2, 9.2))
  } else if (id === 'blaze') {
    /* pants, shakes the snow out of the coat, howls */
    const shake = within(c, 1.4, 2.7, 0.25)
    const howl = within(c, 5, 8.4)
    want.jaw = 0.42 + Math.sin(time * 16) * 0.12
    want.roll += Math.sin(time * 34) * 0.4 * shake + Math.sin(time * 0.8) * 0.12
    want.twist += Math.sin(time * 34 + 1) * 0.26 * shake
    want.side += Math.sin(time * 34 + 2) * 0.1 * shake
    mixPose(want, { nod: -1.05 + Math.sin(time * 5) * 0.03, gaze: 0.12, roll: 0, k: 0.96, fold: 0.02, lx: 0.24, ly: -0.9, lz: 0.2, jaw: 0.62, lids: 0.7 }, howl)
  } else {
    /* leans on its knuckles, then stands up, roars and beats the chest */
    const drum = Math.sin(time * 15)
    want.nod += 0.05
    mixPose(want, { k: 0.98, fold: 0.02, nod: -0.22, gaze: 0, lx: 0.02, ly: -0.3, lz: 0.46 + drum * 0.24, curl: 1.6, side: drum * 0.03, jaw: 0.95 }, within(c, 3, 5.6))
  }
}
/* The same nature shows on the podium. */
function proud(want, id, rank, t) {
  const beat = Math.abs(Math.sin(t * 5))
  if (id === 'pip') {
    mixPose(want, { jaw: 0.5 + beat * 0.5, nod: rank === 1 ? -0.4 : -0.5 }, 0.9)
    if (rank > 1) mixPose(want, { lx: 0.9, ly: 0.1 + Math.sin(t * 15) * 0.32, lz: 0 }, 0.85)
    want.waddle = rank > 1 ? 1 : 0
  } else if (id === 'rusty') mixPose(want, { jaw: 0.3 + beat * 0.35 }, 1)
  else if (id === 'blaze') mixPose(want, { nod: -0.85, jaw: 0.65, lids: 0.6 }, within(t % 6.4, 0.6, 3.4))
  else {
    mixPose(want, { jaw: 0.9 }, within(t % 5, 0.4, 2.8))
    if (rank > 1) mixPose(want, { lx: 0.02, ly: -0.3, lz: 0.46 + Math.sin(t * 15) * 0.24, curl: 1.6, fold: 0, nod: -0.22, k: 1 }, within(t % 5, 0.4, 2.8))
  }
  if (id === 'blaze') want.jaw = Math.max(want.jaw, 0.36 + Math.sin(t * 16) * 0.12)
}

/* where the ankles go during the breakdance, in the body's own space */
const STEPS_AT = { L: new THREE.Vector3(), R: new THREE.Vector3() }
function danceLegs(dims, { mill, spin, freeze, swap }, time) {
  const leg = dims.l1 + dims.l2
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    const v = STEPS_AT[side].set(sg * 0.25, -0.95, 0)
    v.lerp(V[4].set(sg * 0.84, -0.32, 0.4 + sg * Math.sin(time * 9) * 0.2), mill)
    v.lerp(V[4].set(sg * 0.88, -0.42, sg * 0.12), spin)
    /* one leg kicked out, the other knee tucked, trading places at every hop */
    v.lerp(V[4].set(sg * 0.96, -0.2, 0.1).lerp(V[5].set(sg * 0.12, -0.42, 0.42), side === 'L' ? swap : 1 - swap), freeze)
    v.multiplyScalar(leg)
    v.x += sg * dims.hipW
    v.y += dims.hipY - 0.02
  }
  return STEPS_AT
}

/* Rusty's breakdance, with the board as the floor: a windmill on the back, up into a headspin, a dead stop
   in a freeze, then a kick back onto the feet. Angles unwind the short way when the snow cuts it off. */
function breakdance(u, live) {
  const ease = (a) => lerp(Math.ceil(a / TAU - 0.4) * TAU, a, live)
  const p = [0, 1, 2].map((n) => clamp(u - n, 0, 1))
  /* the third set hops from freeze to freeze */
  const beat = p[2] * 2
  const hop = Math.min(2, Math.floor(beat) + smooth(0, 0.6, beat % 1))
  return {
    tip: ease(Math.PI * (0.64 * smooth(0, 0.34, u) + 0.36 * smooth(0.82, 1.16, u))),
    turn: ease(TAU * (p[0] + p[1] + hop / 4)),
    roll: ease(TAU * smooth(0.05, 0.95, u)),
    onHead: smooth(0.82, 1.16, u),
    mill: smooth(0.06, 0.3, u) * (1 - smooth(0.84, 1.12, u)) * live,
    spin: smooth(0.86, 1.12, u) * (1 - smooth(1.86, 2.1, u)) * live,
    freeze: smooth(1.86, 2.1, u) * live,
    swap: 0.5 - 0.5 * Math.cos(hop * Math.PI),
    down: smooth(0, 0.3, u) * live,
  }
}

/* Pose a rig from a plain state object. */
function poseRig(rig, st) {
  let clasp = 0
  const { char, board, pivot, tilt, inner, dims, bone, now, want, rate, def } = rig
  const {
    time, speed = 0, stand = 0, cheer = 0, sad = 0, lean = 0, steer = 0, tuck = 0, charge = 0, pitch = 0, squash = 0,
    air = 0, level = air, airT = 9, pop = 0, ttl = 9, spin = 0, flip = 0, spinV = 0, flipV = 0, rise = 0, grab = -1, hold = 0,
    rail = 0, slide = 0, uber = -1, out = 0, fade = 1, crash = 0, wobble = 0, shove = 0, shoveDir = 1, rank = 0, show = 0,
  } = st
  const id = def.id
  const s = dims.scale
  const gap = rig.clock === null ? 1 : time - rig.clock
  const cut = gap < 0 || gap > 0.25
  const dt = cut ? 0.016 : gap
  rig.clock = time
  FUR_TIME.value = time

  /* uber counts sets: 0-1 the first, 1-2 the second, 2-3 the third; out is the way back onto the board */
  const live = uber >= 0 ? (1 - smooth(0, 1, out)) * fade : 0
  const w = smooth(0, 0.32, uber) * live
  const setA = 1 - smooth(0.86, 1.14, uber)
  const setC = smooth(1.86, 2.14, uber)
  const setB = 1 - setA - setC
  /* turns are whole at the end of every set; one cut short finishes the nearest way round */
  const turns = (n, set) => {
    const p = clamp(uber - set, 0, 1)
    const a = TAU * n * lerp(p, smooth(0, 1, p), 0.55)
    return lerp(Math.ceil(a / TAU - 0.4) * TAU, a, live)
  }
  const over = id === 'tank' ? w * setB : 0
  const dance = id === 'rusty' && w > 0 ? breakdance(uber, live) : null
  const open = air * smooth(0.46, 0.16, ttl) * (1 - w)
  const u = crash > 0 ? 1 - crash : 0
  const down = crash > 0 ? smooth(0, 0.08, u) * (1 - smooth(0.8, 1, u)) : 0

  /* ---- wanted pose, layer by layer ---- */
  Object.assign(want, POSE)
  let hop = cheer ? Math.pow(Math.abs(Math.sin(time * 5)), 2.4) * 0.34 * cheer : 0
  if (stand) {
    mixPose(want, STAND, 1)
    const shift = Math.sin(time * 0.7)
    want.hx = shift * 0.028
    want.side = -shift * 0.05
    want.gaze = Math.sin(time * 0.43) * 0.5 + Math.sin(time * 0.9) * 0.14
    want.nod = Math.sin(time * 0.6) * 0.07
    want.roll = Math.sin(time * 0.53) * 0.05
    if (!sad) mixPose(want, BEARING[id], rank ? 0.35 : 1)
    if (rank) {
      hop = award(want, rank, show)
      if (!sad) proud(want, id, rank, show)
      else want.jaw = 0.18 + 0.3 * within(show % 7.4, 4.8, 7.2)
    } else if (!cheer) idle(want, id, time + def.air * 2.3 + def.shove)
    else if (cheer) {
      const beat = Math.abs(Math.sin(time * 5))
      mixPose(want, { lx: 0.3, ly: 0.72 + beat * 0.2, lz: 0.22, curl: 1.3, nod: -0.2, k: 0.9 + beat * 0.1 }, cheer)
    }
  } else {
    const chatter = Math.sin(time * 37) * 0.012 * speed
    mixPose(want, TUCK, tuck)
    mixPose(want, lean > 0 ? TOE : HEEL, Math.abs(lean) * 0.9)
    want.k += chatter
    want.tipZ -= lean * 0.2
    want.by += Math.abs(lean) * 0.07
    if (id === 'pip') {
      /* flippers swept back, as when sledging on the belly */
      mixPose(want, { lx: 0.42, ly: -0.52, lz: -0.62, rx: 0.42, ry: -0.52, rz: -0.62, curl: 0 }, tuck * 0.85)
      want.side += Math.sin(time * 6) * 0.05 * (1 - speed)
    } else if (id === 'blaze') want.jaw = 0.3 + 0.22 * speed + Math.sin(time * 15) * 0.1
    else if (id === 'tank') {
      /* long arms hang low; a carve drags the knuckles through the snow */
      mixPose(want, { lx: 0.5, ly: -0.86, lz: 0.36, rx: 0.5, ry: -0.86, rz: 0.2, curl: 1.5 }, 0.75 * Math.max(tuck, Math.abs(lean)))
      want.jaw = 0.1 + clamp(squash, 0, 1) * 0.8
    } else want.nod += Math.sin(time * 9) * 0.02
    mixPose(want, LOAD, charge)
    want.twist += steer * 0.55 * charge
    want.gaze -= steer * 0.3 * charge
    if (rail) {
      mixPose(want, GRIND, 1)
      const sway = Math.sin(time * 3.4) + Math.sin(time * 5.9) * 0.4
      want.side = sway * 0.07
      want.ly += sway * 0.14
      want.ry -= sway * 0.14
      want.slide = slide
      want.gaze -= slide
    }
    if (air) {
      const n = clamp(Math.abs(spinV) / 9, 0, 1)
      const f = clamp(Math.abs(flipV) / 8, 0, 1)
      const lead = -Math.sign(spinV) * n
      mixPose(want, FLOAT, 1)
      if (id === 'pip') {
        /* beats its flippers although it will never fly */
        const flap = Math.sin(time * 10) * 0.2
        mixPose(want, { lx: 0.92, ly: 0.12 + flap, lz: -0.1, rx: 0.92, ry: 0.12 + flap, rz: -0.1, curl: 0, jaw: 0.4 }, 0.8)
      } else if (id === 'rusty') mixPose(want, { lx: 0.86, ly: 0.2, lz: 0.3, rx: 0.8, ry: 0.32, rz: -0.05, curl: 0.2, jaw: 0.25 }, 0.8)
      else if (id === 'blaze') {
        /* the front paws still run a stride or two */
        const run = Math.sin(time * 6) * 0.14
        mixPose(want, { lx: 0.72, ly: 0.02 + run, lz: 0.5, rx: 0.78, ry: 0.1 - run, rz: 0, curl: 0.4, jaw: 0.5 }, 0.8)
      } else mixPose(want, { lx: 0.84, ly: 0.06, lz: 0.34, rx: 0.86, ry: 0.2, rz: 0, curl: 1.2, jaw: 0.6 }, 0.8)
      /* shoulders and eyes turn first, the board follows; arms fold in to speed it up */
      mixPose(want, { k: 0.56, fold: 0.62, lx: lead > 0 ? 0.5 : 0.06, ly: lead > 0 ? -0.3 : -0.2, lz: lead > 0 ? -0.16 : 0.62, rx: lead < 0 ? 0.5 : 0.06, ry: lead < 0 ? -0.3 : -0.2, rz: lead < 0 ? -0.16 : 0.62, curl: 0.9 }, n)
      want.twist += lead * (0.7 - open * 0.95)
      want.gaze += lead * (1 - open * 0.7)
      want.side -= lead * 0.12 * (1 - open)
      want.cork = (spinV < 0 ? 0.52 : -0.42) * n * (1 - f) * smooth(0.3, 0.62, ttl)
      const set = f * smooth(0.34, 0.12, airT)
      mixPose(want, BALL, f * (1 - open * 0.7))
      mixPose(want, { k: 0.9, fold: -0.08, lx: 0.34, ly: 0.8, lz: 0.4, rx: 0.34, ry: 0.8, rz: 0.4 }, set)
      want.nod += Math.sign(flipV) * f * (0.75 - open * 0.3)
      if (pop > 0 && airT < 0.42) {
        /* spring off the tail: nose climbs, back leg drives, then the knees come up */
        const p = Math.sin(clamp(airT / 0.42, 0, 1) * Math.PI) * pop
        mixPose(want, POP, smooth(0.22, 0.02, airT) * pop)
        want.tipX += 0.42 * p
        want.hz += 0.1 * p
      }
      mixPose(want, SPOT, open * 0.85)
      want.lift = (1 - want.k) * dims.hipY * s * 0.8 * (1 - open)
    }
    if (!air && squash > 0.02) mixPose(want, { fold: 0.72, hx: -0.12, lx: 0.84, ly: -0.34, lz: 0.42, rx: 0.86, ry: -0.3, rz: 0.12, nod: 0.18, curl: 0.3 }, clamp(squash * 1.7, 0, 0.9))
    if (grab >= 0 && hold > 0) {
      mixPose(want, HOLDS[grab].pose, hold)
      /* poked out a little further at the top of the jump, then held still */
      const breathe = (0.05 * smooth(0.5, 0, Math.abs(rise) / 9) + Math.sin(time * 2.2) * 0.012) * hold * Math.sign(HOLDS[grab].pose.tipZ)
      want.tipZ += breathe
      want.tipY += breathe * 0.8
      want.lift = Math.max(want.lift, 0.3 * hold)
      want.cork *= 1 - hold * 0.6
    }
    if (shove > 0) {
      const p = Math.sin(clamp(shove, 0, 1) * Math.PI)
      mixPose(want, shoveDir > 0
        ? { fold: 0.55, hx: 0.16, lx: 0.12, ly: 0.02, lz: 0.98, rx: 0.12, ry: 0.0, rz: 0.96, curl: -0.1 }
        : { hx: -0.3, twist: -0.35, side: 0.1, rx: 0.55, ry: 0.05, rz: -0.82, lx: 0.5, ly: -0.2, lz: 0.5, curl: 1.3 }, p)
      want.tipZ += shoveDir * -0.1 * p
    }
    if (wobble > 0) {
      const a = time * 17
      mixPose(want, { k: 0.7, fold: 0.25 + Math.sin(time * 11) * 0.35, side: Math.sin(time * 9) * 0.35, lx: 0.72, ly: Math.sin(a) * 0.62, lz: Math.cos(a) * 0.62, rx: 0.72, ry: Math.sin(a + 2.4) * 0.62, rz: Math.cos(a + 2.4) * 0.62, curl: 0.1 }, wobble)
    }
    if (crash > 0) {
      const loose = Math.sin(clamp(u / 0.8, 0, 1) * Math.PI)
      mixPose(want, FLAIL, down)
      want.fold += loose * (0.55 + Math.sin(time * 13) * 0.25)
      want.side += Math.sin(time * 10) * 0.3 * loose
      want.lx += Math.sin(time * 21) * 0.25 * loose
      want.ly += Math.sin(time * 17) * 0.6 * loose
      want.lz += Math.cos(time * 15) * 0.5 * loose
      want.ry += Math.sin(time * 19 + 1) * 0.6 * loose
      want.rz += Math.cos(time * 16 + 2) * 0.5 * loose
      want.nod += Math.sin(time * 14) * 0.35 * loose
    }
    if (w > 0) {
      want.cork = want.lift = 0
      if (id === 'pip') {
        const lie = { k: 1, hx: 0, yaw: Math.PI, fold: 0, twist: 0, side: 0, gaze: Math.PI, nod: -1.35, lx: 0.42, ly: -0.88, lz: -0.12, rx: 0.42, ry: -0.88, rz: -0.12, tipX: 0, tipY: 0, tipZ: 0, free: 1, curl: 0 }
        mixPose(want, lie, w)
        mixPose(want, { lx: 0.95, ly: 0.05 + Math.sin(time * 15) * 0.3, lz: 0.1, rx: 0.95, ry: 0.05 + Math.sin(time * 15) * 0.3, rz: 0.1, nod: -0.9, jaw: 0.7 }, w * setB)
        mixPose(want, { ...BALL, yaw: STANCE, gaze: STANCE + 0.6, nod: 0.45, fold: 0.95, lx: 0.5, ly: -0.5, lz: 0.5, rx: 0.5, ry: -0.5, rz: 0.5, free: 0 }, w * setC)
      }
      else if (dance) {
        mixPose(want, { k: 1, hx: 0, hz: 0, yaw: 0, fold: 0, side: 0, twist: 0, gaze: 0, nod: 0, roll: 0, tipX: 0, tipY: 0, tipZ: 0, lx: 0.8, ly: 0.1, lz: 0.3, rx: 0.8, ry: 0.1, rz: 0.3, free: 1, curl: 0.1 }, w)
        mixPose(want, { fold: 0.3, nod: 0.3, lx: 0.5, ly: -0.3, lz: 0.6, rx: 0.9, ry: -0.1, rz: 0.1 }, dance.mill)
        mixPose(want, { lx: 0.9, ly: 0.3, lz: 0.1, rx: 0.9, ry: 0.3, rz: 0.1 }, dance.spin)
        mixPose(want, { side: 0.42, twist: 0.25, fold: -0.1, rx: 0.62, ry: -0.78, rz: 0.1, curl: 0.2 }, dance.freeze)
      }
      else if (id === 'blaze') {
        mixPose(want, { k: 1, hx: 0, yaw: STANCE, fold: -0.12, side: 0, twist: 0, gaze: STANCE, nod: -0.6, lx: 0.04, ly: -0.24, lz: 0.44, rx: 0.04, ry: -0.3, rz: 0.4, free: 1, curl: 0.9, jaw: 0.75, lids: 0.6 }, w)
        mixPose(want, { fold: -0.42, nod: -0.75, lx: 0.94, ly: 0.2, lz: -0.05, rx: 0.94, ry: 0.2, rz: -0.05, curl: 0.1 }, w * setB)
        mixPose(want, { jaw: 0.4, lids: 0, fold: 0.5, k: 0.92, twist: 0.2, lx: 0.88, ly: 0.12, lz: 0.3, rx: 0.88, ry: 0.22, rz: 0.05, nod: 0.5, curl: 0.2 }, w * setC)
      } else if (over < w) {
        /* fists drum on the chest, then everything curls up for the flip */
        const drum = Math.sin(time * 17)
        mixPose(want, { k: 0.92, fold: -0.16, twist: 0.42, side: drum * 0.06, nod: -0.38, lx: 0.1, ly: -0.26, lz: 0.5 + drum * 0.26, rx: 0.1, ry: -0.26, rz: 0.5 - drum * 0.26, curl: 1.5, jaw: 1 }, w * setA)
        mixPose(want, { ...BALL, k: 0.56, fold: 0.95, curl: 1.4 }, w * setC)
      }
      if (id === 'tank') mixPose(want, { k: 0.92, hx: 0, fold: -0.2, side: 0, twist: 0.42, nod: -0.25, lx: 0.3, ly: 0.93, lz: 0.1, rx: 0.3, ry: 0.93, rz: 0.1, free: 1, curl: 1.1, jaw: 0.7 }, over)
    }
  }
  for (const k in now) {
    if (cut) {
      now[k] = want[k]
      rate[k] = 0
      continue
    }
    const q = 1.9 * (PACE[k] || 13) * (1 + w * 0.35 + down * 0.6)
    const x = q * dt
    const fall = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
    const off = now[k] - want[k]
    const push = (rate[k] + q * off) * dt
    rate[k] = (rate[k] - q * push) * fall
    now[k] = want[k] + (off + push) * fall
  }

  /* ---- whole-body motion ---- */
  const theta = crash > 0 ? Math.PI * (0.5 * smooth(0, 0.2, u) + smooth(0.16, 0.74, u) + 0.5 * smooth(0.68, 1, u)) : 0
  const lay = crash > 0 ? lerp(0.4, 1.15, Math.max(0, Math.cos(theta))) + 0.18 * Math.max(0, -Math.cos(theta)) : 1.15
  pivot.position.y = lerp(1.15, lay, down)
  pivot.rotation.set(-flip - theta, -spin + now.slide + down * STANCE * 0.9, now.cork)
  tilt.rotation.set(pitch, -steer * 0.34 * (1 - level), -lean * 0.42 + (wobble > 0 ? Math.sin(time * 12) * 0.2 * wobble : 0))
  inner.position.y = -1.15 + now.lift
  rig.flex.value.set(squash * 0.12 + (pop > 0 && airT < 0.3 ? 0.05 : 0), squash * 0.12 + (pop > 0 && airT < 0.2 ? 0.1 * pop : 0) + charge * 0.03)

  /* ---- board ---- */
  const breath = Math.sin(time * 2.4)
  board.position.set(now.bx, now.by, now.bz)
  turn(board.quaternion, now.tipX, now.tipY, now.tipZ)
  if (now.prop > 0.001) {
    board.position.lerp(V[0].set(-dims.side * s, 1.6 + hop * 0.9, -0.12), now.prop)
    board.quaternion.slerp(turn(Q[0], STANCE, Math.PI, 0), now.prop)
  }
  char.rotation.set(0, 0, 0)
  char.position.set(0, 0.13 - now.prop * 0.11 + hop, 0)

  /* ---- spine ---- */
  const { hips, chest, head } = bone
  hips.position.set(now.hx, dims.hipY * clamp(now.k - squash * 0.34, 0.36, 1), now.hz)
  hips.rotation.set(now.fold * 0.46, now.yaw, now.side * 0.45)
  chest.rotation.set(now.fold * 0.54 + breath * 0.012 + squash * 0.25, now.twist, now.side * 0.55)
  chest.scale.set(1 + breath * 0.007, 1 + breath * 0.004, 1 + breath * 0.014)

  rig.rotor.visible = rig.vortex.visible = false
  if (w > 0 && id === 'tank') {
    pivot.rotation.y -= turns(1, 0)
    pivot.rotation.x -= turns(1, 2)
    inner.position.y += 0.3 * w * setC
  }
  if (w > 0 && id === 'pip') {
    /* belly on the deck like a penguin on ice: the whole craft rifles, then whirls flat, then somersaults */
    const flat = w * (1 - setC)
    char.rotation.x = -STANCE * flat
    char.position.set(0, lerp(0.13, 0.6, flat), 0.95 * flat)
    pivot.rotation.z = turns(1, 0)
    pivot.rotation.y -= turns(1, 1)
    pivot.rotation.x -= turns(1, 2)
    inner.position.y += 0.62 * flat + 0.35 * w * setC
  } else if (dance) {
    turn(char.quaternion, -dance.tip, dance.turn, dance.freeze * lerp(-0.4, 0.3, dance.swap)).multiply(turn(Q[0], 0, dance.roll, 0))
  } else if (w > 0 && id === 'blaze') {
    /* above the board: it orbits, then slides round beneath a backflip, then rolls over and over */
    const middle = dims.hipY * s
    const flip = turns(1, 1)
    char.rotation.set(-flip, -turns(1, 0), 0)
    char.position.set(0, 0.13 + (1.35 - 0.45 * setC) * w + middle, 0).sub(V[0].set(0, middle, 0).applyQuaternion(char.quaternion))
    const a = turns(1, 0)
    const orbit = w * setA
    board.position.set(Math.sin(a) * 2 * orbit, (1.3 + Math.sin(a * 0.5) * 0.7) * orbit, (1 - Math.cos(a)) * 0.4 * orbit + Math.cos(a) * 1.6 * orbit)
    turn(board.quaternion, 0, turns(1, 1), turns(2, 2)).slerp(turn(Q[0], Math.sin(a) * 0.5, a + STANCE, 0.75, 'XYZ'), orbit)
    rig.vortex.visible = true
    rig.vortex.material.opacity = 0.2 * w
    rig.vortex.rotation.y = -time * 7
  } else if (over > 0) {
    board.position.set(0.1 * over, lerp(0, rig.reach * 0.97 + 0.1, over), 0)
    /* whirled overhead like rotor blades */
    turn(board.quaternion, 0, 0.42 * over + turns(1, 1), Math.sin(over * Math.PI) * -0.6 + Math.sin(time * 14) * 0.03 * over)
  }

  hips.updateMatrix()
  chest.updateMatrix()
  const chestM = M4[0].multiplyMatrices(hips.matrix, chest.matrix)
  const chestQ = Q[3].copy(hips.quaternion).multiply(chest.quaternion)
  const reach = dims.elbow + dims.wrist

  const step = dance ? danceLegs(dims, dance, time) : null
  if (dance) {
    /* whatever is lowest touches the board; the back carries the windmill, the crown of the head the rest */
    const put = (v) => v.multiplyScalar(s).applyQuaternion(char.quaternion)
    const crown = put(V[0].set(0, 0.36, 0).applyQuaternion(head.quaternion).add(head.position).applyMatrix4(chestM))
    const back = put(V[1].set(0, 0.3, -0.24).applyMatrix4(chestM))
    let low = Math.min(crown.y, back.y, put(V[4].set(0, 0, -0.22).applyMatrix4(hips.matrix)).y, put(V[4].set(0, 0.3, 0.24).applyMatrix4(chestM)).y)
    for (const f of [step.L, step.R]) low = Math.min(low, put(V[4].copy(f)).y - 0.12 * s)
    back.lerp(crown, dance.onHead)
    char.position.lerp(V[4].set(-back.x, 0.1 - low, -back.z), dance.down)
  }
  char.updateMatrix()
  board.updateMatrix()
  const toChar = M4[1].copy(char.matrix).invert()
  const deck = M4[2].multiplyMatrices(toChar, board.matrix)
  const deckQ = Q[4].copy(char.quaternion).invert().multiply(board.quaternion)

  /* ---- hands: find what each one should hold ---- */
  if (grab >= 0 && !stand) clasp = hold
  else if (id === 'tank' && w > 0) clasp = smooth(2.12, 2.32, uber) * (1 - smooth(2.7, 2.9, uber)) * live
  const cling = grab >= 0 && !stand ? HOLDS[grab] : clasp > 0 ? HOLDS[0] : null
  const grip = { L: cling?.hand === 'L' ? clasp : 0, R: cling?.hand === 'R' ? clasp : 0 }
  if (dance) grip.L = dance.freeze
  for (const side of ['L', 'R']) {
    const key = `hold${side}`
    rig[key] = cut ? grip[side] : rig[key] + clamp(grip[side] - rig[key], -dt * 7, dt * 9)
  }
  const spot = { L: V[2], R: V[3] }
  const palm = { L: Q[5], R: Q[6] }
  if (cling) {
    const [sg, along] = cling.at
    const flat = cling.hand === 'L' ? 1 : -1
    const p = spot[cling.hand]
    if (sg) p.set(sg * (HALF_W[id] - WAIST[id] + 0.03 + dims.thumb * s), 0.05 + dims.palm * s, along * s)
    else p.set(0, 0.3 + dims.palm * s, along + (id === 'pip' ? 0.1 : 0) - dims.thumb * s)
    p.applyMatrix4(deck)
    /* palm against the edge, fingers over it and hooked under the base */
    turn(palm[cling.hand], 0, sg ? (sg * flat > 0 ? 0 : Math.PI) : flat * STANCE, 0).premultiply(deckQ)
    /* still short? lean from the hips first, then sink a little, as a rider would */
    const from = V[0]
    const away = V[1]
    const short = () => {
      hips.updateMatrix()
      chestM.multiplyMatrices(hips.matrix, chest.matrix)
      from.set(dims.shoulder[0] * flat, dims.shoulder[1] - dims.chestY, 0).applyMatrix4(chestM)
      return away.copy(p).sub(from).length() - reach * 0.985
    }
    let bent = 0
    const most = clamp(1.55 - now.fold, 0.4, 1)
    for (let n = 0; n < 5 && bent < most; n++) {
      const miss = short()
      if (miss <= 0.004) break
      const arm = V[6].copy(from).sub(hips.position)
      const step = Math.min(most - bent, miss / arm.length()) * clasp
      bent += step
      hips.quaternion.premultiply(Q[0].setFromAxisAngle(V[7].crossVectors(arm, away).normalize(), step))
    }
    const miss = short()
    if (miss > 0) {
      hips.position.addScaledVector(away.normalize(), miss * clasp)
      hips.position.y = Math.max(hips.position.y, Math.min(dims.hipY * 0.46, now.k * dims.hipY))
      short()
    }
    chestQ.copy(hips.quaternion).multiply(chest.quaternion)
  } else if (dance) {
    /* the freeze leans on one palm, planted beside the head */
    const arm = spot.L.set(dims.shoulder[0] + 0.2, dims.shoulder[1] - dims.chestY, 0.12).applyMatrix4(chestM).applyMatrix4(char.matrix)
    arm.y = 0.12 + dims.palm * s
    arm.applyMatrix4(toChar)
    palm.L.setFromRotationMatrix(M4[3].makeBasis(V[0].set(0, 1, 0), V[1].set(0, 0, 1), V[4].set(1, 0, 0))).premultiply(deckQ)
  }
  const toChest = M4[3].copy(chestM).invert()
  const rest = V[6].set(0, 0, 0)
  const handAt = HANDS
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    const [x, y, z] = side === 'L' ? [now.lx, now.ly, now.lz] : [now.rx, now.ry, now.rz]
    const len = Math.hypot(x, y, z)
    const fit = (reach * Math.min(1, 0.985 / len))
    rest.set(sg * (dims.shoulder[0] + Math.max(x, y > 0.6 ? 0.1 : dims.girth) * fit), dims.shoulder[1] - dims.chestY + (y - squash * 0.5) * fit, z * fit)
    const h = smooth(0, 1, rig[`hold${side}`])
    if (h > 0 && grip[side] > 0) rest.lerp(V[7].copy(spot[side]).applyMatrix4(toChest), h)
    else if (side === 'R' && now.prop > 0.01) rest.lerp(V[7].set(0.04 - HALF_W[id], 0.35 / s, 0.1).applyMatrix4(deck).applyMatrix4(toChest), now.prop * 0.9)
    if (side === 'L' && now.wipe > 0.01) {
      /* the back of the hand rubs from the eye to the cheek and back */
      const [ex, ey, ez] = dims.eye
      V[7].set(ex + dims.palm * 0.8, ey - dims.palm * 0.75 + Math.sin(time * 9) * 0.03, ez + 0.09).applyQuaternion(head.quaternion).add(head.position)
      rest.lerp(V[7], now.wipe)
    }
    handAt[side].copy(rest)
  }
  for (const side of ['L', 'R']) setArm(rig, side, handAt[side], palm[side], grip[side] > 0 ? smooth(0, 1, rig[`hold${side}`]) : 0, chestQ, side === 'R' ? lerp(now.curl, 0.8, now.prop) : now.curl)

  /* ---- legs: boots stay locked in the bindings unless the trick frees them ---- */
  const kick = Math.sin(time * 9) * 0.05
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    const ankle = HALF_X.set(0, 0.125 + dims.ankle * s, -sg * dims.spread * s).applyMatrix4(deck)
    const bootQ = turn(Q[7], 0, STANCE + sg * 0.2, 0).premultiply(deckQ)
    if (now.free > 0.001) {
      const f = V[0].set(sg * (dims.hipW + 0.02), dims.ankle, 0)
      let toe = 0
      if (!stand && id === 'pip') { f.set(sg * dims.hipW * 0.72, dims.ankle - 0.05, -0.06); toe = 1.25 }
      else if (dance) { f.copy(step[side]); toe = 0.9 }
      else if (!stand && id === 'rusty') { f.set(sg * 0.3, dims.ankle + 0.1, 0.08); toe = 0.4 }
      else if (!stand && id === 'blaze') {
        const [a, b, c] = [setA + 1 - w, setB, setC]
        f.set(sg * (0.1 * (a + b) + 0.27 * c), dims.ankle + 0.03 * a + 0.06 * b + 0.36 * c, sg * 0.02 * a - 0.2 * b + 0.16 * c)
        toe = 0.95 * (a + b) + 0.15 * c
      }
      else if (!stand) { f.set(sg * 0.25, dims.ankle + 0.24, -0.2); toe = 0.9 }
      if (stand && now.waddle > 0.01) f.y += Math.max(0, sg * Math.sin(time * 5)) * 0.06 * now.waddle
      if (!stand) f.applyAxisAngle(V[1].set(0, 1, 0), now.yaw)
      ankle.lerp(f, now.free)
      bootQ.slerp(turn(Q[0], toe, now.yaw + sg * 0.16, 0), now.free)
    }
    setLeg(rig, side, ankle, bootQ, now.yaw, now.pole)
  }

  /* ---- head keeps its own horizon, eyes run ahead of it ---- */
  const look = turn(Q[0], now.nod, now.gaze, now.roll)
  const neck = Q[1].copy(chestQ).invert().multiply(look)
  if (neck.w < 0) neck.set(-neck.x, -neck.y, -neck.z, -neck.w)
  const angle = 2 * Math.acos(clamp(neck.w, -1, 1))
  head.quaternion.identity().slerp(neck, angle > 0.01 ? Math.min(1, 1.3 / angle) : 1)
  bone.jaw.rotation.x = now.jaw * (id === 'pip' ? 0.3 : id === 'tank' ? 0.62 : 0.55)
  const dart = Math.sin(Math.floor(time * 0.9 + def.speed) * 12.9898) * 0.2
  const blink = smooth(0.05, 0.02, Math.abs(((time * 0.27 + def.air * 0.31) % 1) - 0.5)) * (1 - down) + down
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    bone[`eye${side}`].rotation.set(0.04, clamp(dart + (now.gaze - want.gaze) * -0.25, -0.3, 0.3), 0)
    bone[`lid${side}`].quaternion.setFromAxisAngle(V[0].set(Math.cos(dims.eye[3]), 0, -Math.sin(dims.eye[3]) * sg), Math.max(blink, now.lids) * 1.05)
    const flick = Math.pow(Math.max(0, Math.sin(time * 1.7 + sg * 2.3)), 40) * Math.sin(time * 38) * 0.35
    bone[`ear${side}`].rotation.set(flick - 0.42 * speed + clamp(rise * 0.02, -0.3, 0.3) + Math.sin(time * 15 + sg) * 0.05 * speed, 0, sg * (0.1 * speed + Math.sin(time * 2.1 + sg * 2) * 0.03) + sad * -sg * 0.35)
  }

  /* ---- tail: each link chases the one before it ---- */
  const sway = rig.sway
  const wag = stand ? (sad ? 0.06 : cheer ? 0.6 : id === 'blaze' ? 0.42 : 0.22) : 0.12
  const pushY = clamp(spinV * 0.1, -1, 1) + 0.75 * speed + lean * 0.35
  const pushX = clamp(rise * -0.03 + flipV * 0.09, -0.8, 0.8) - now.fold * 0.4 * (1 - stand)
  for (let i = 0; i < 5; i++) {
    const k = 1 - Math.exp(-(13 - i * 1.6) * dt)
    sway[i] += ((i ? sway[i - 1] : pushY) - sway[i]) * k
    sway[i + 5] += ((i ? sway[i + 4] : pushX) - sway[i + 5]) * k
    bone[`tail${i}`].rotation.set(sway[i + 5] * (i ? 0.2 : 0.6) + Math.sin(time * 4.1 - i * 0.9) * 0.05, sway[i] * (i ? 0.22 : 0.5) + Math.sin(time * (cheer || (stand && !sad && id === 'blaze') ? 10 : 3.4) - i * 0.8) * wag * (i ? 0.7 : 1), 0)
  }
  if (id === 'rusty') bone.tail0.rotation.x += stand ? -0.4 : 0.25
  if (dance) {
    /* the tail trails the spin, and the boots draw rings of light */
    const whip = Math.max(dance.mill, dance.spin)
    bone.tail0.rotation.set(-0.5 * w, 0.5 * whip, 0)
    for (let i = 1; i < 5; i++) bone[`tail${i}`].rotation.set(0.12 * w, 0.42 * whip, 0)
    rig.rotor.visible = whip > 0.02
    rig.rotor.material.opacity = 0.45 * whip
    rig.rotor.position.copy(V[0].addVectors(step.L, step.R).multiplyScalar(0.5)).setX(0)
  }
}

/* ============================================================================
   SPECTATORS
   Sculpted people in winter clothes. One set of meshes is shared by everyone;
   clothing, skin and hair colours plus the cheering motion vary per person.
============================================================================ */

const CROWD_TIME = { value: 0 }
/* colour slots; the last four are things only some people have */
const FOLK_KINDS = 5
const P = { jacket: 0, trousers: 1, skin: 2, hat: 3, hair: 4, fixed: 5, beard: 6, shades: 7, phone: 8, flag: 9 }

/* aRig = [arm side, forearm weight, head weight, colour slot] */
function dress(geo, slot, rigOf) {
  const p = geo.attributes.position
  const a = new Float32Array(p.count * 4)
  for (let i = 0; i < p.count; i++) {
    const [side, fore, head] = rigOf ? rigOf(p.getX(i), p.getY(i), p.getZ(i)) : [0, 0, 0]
    a.set([side, fore, head, slot], i * 4)
  }
  geo.setAttribute('aRig', new THREE.BufferAttribute(a, 4))
  return geo
}

/* 0 puffer and beanie, 1 long parka, scarf and long hair, 2 helmet and goggles, 3 ski shell and short hair, 4 ponytail and headband */
function sculptPerson(kind, fine) {
  const out = []
  const onHead = () => [0, 0, 1]
  const onArm = (x, y) => [Math.sign(x), smooth(1.18, 1.07, y), 0]
  const piece = (slot, cell, far, o, rigOf) => out.push(dress(sculpt({ ...o, cell: fine ? cell : far }), slot, rigOf))
  const woman = kind === 1 || kind === 4
  const parka = kind === 1
  const w = woman ? 0.9 : 1
  const hem = parka ? 0.66 : 0.8
  const pad = Math.PI / (kind === 0 ? 0.07 : 0.055)
  const puffy = kind === 0 || kind === 4
  /* down jackets are quilted, shells crease round the waist and elbows */
  const cloth = puffy
    ? (x, y, z) => Math.sqrt(Math.abs(Math.sin(y * pad))) * 0.0085 + fuzz(x, y, z, 15) * 0.016
    : (x, y, z) => fuzz(x * 0.7, y * 2.2, z * 0.7, 9) * 0.026 + fuzz(x, y, z, 24) * 0.008
  const seam = (y) => (puffy ? 0.8 + 0.2 * Math.sqrt(Math.abs(Math.sin(y * pad))) : 1)

  piece(P.jacket, 0.022, 0.036, {
    prims: [
      ball(0, 1.0, -0.004, 0.17 * w, 0.17, 0.122), ball(0, 1.2, 0, (woman ? 0.172 : 0.186), 0.17, 0.126), ball(0, 1.325, -0.006, 0.186 * w, 0.1, 0.112),
      ...both(ball(0.168 * w, 1.392, -0.008, 0.068, 0.054, 0.068), limb([0.05, 1.475, -0.022], [0.16 * w, 1.425, -0.014], 0.04, 0.046)),
      limb([0, 1.42, -0.006], [0, 1.5, -0.002], 0.072, 0.066, { k: 0.04 }),
      ...(parka ? [ball(0, 0.84, 0, 0.176, 0.24, 0.142)] : []),
      /* hood folded down behind the neck */
      ...(kind === 2 ? [] : [ball(0, 1.465, -0.1, 0.105, 0.066, 0.05, { k: 0.02 }), ...both(limb([0.075, 1.49, -0.075], [0.082, 1.43, 0.03], 0.03, 0.022, { k: 0.02 }))]),
    ],
    grow: 0.01, color: '#ffffff', surface: puffy ? SHELL : FABRIC, disp: cloth, clip: (x, y) => hem - y,
    paint: (x, y, z, q) => {
      q.col.multiplyScalar(seam(y))
      if (z > 0) {
        mix(q, '#17181d', smooth(0.022, 0.01, Math.abs(x)) * 0.8)
        const pocket = Math.abs(Math.abs(x) - 0.105 * w - (y - 1) * 0.25)
        if (y > 0.93 && y < 1.07) mix(q, '#17181d', smooth(0.024, 0.01, pocket) * 0.6)
      }
      if (y < hem + 0.035) q.col.multiplyScalar(0.6)
      if (parka && z < -0.05 && y > 1.45) mix(q, '#cdbb9f', 0.85)
    },
  })
  piece(P.jacket, 0.023, 0.036, {
    prims: both(limb([0.198 * w, 1.388, -0.002], [0.235, 1.12, -0.006], 0.062, 0.051, { k: 0.025 }), limb([0.235, 1.12, -0.006], [0.245, 0.875, 0.012], 0.051, 0.041, { k: 0.025 })),
    grow: 0.007, color: '#ffffff', surface: puffy ? SHELL : FABRIC, disp: cloth,
    paint: (x, y, z, q) => { q.col.multiplyScalar(seam(y)); if (y < 0.9) q.col.multiplyScalar(0.5) },
  }, onArm)
  /* legs stand a little apart, cloth gathers over the knees and boots */
  piece(P.trousers, 0.026, 0.04, {
    prims: [ball(0, 0.88, -0.004, 0.156, 0.1, 0.116, { k: 0.02 }), ...both(limb([0.084, 0.86, 0], [0.104, 0.49, 0.018], 0.09, 0.062, { k: 0.012 }), limb([0.104, 0.49, 0.018], [0.122, 0.15, -0.012], 0.062, 0.07, { k: 0.012 }), ball(0.112, 0.35, -0.018, 0.064, 0.12, 0.064, { k: 0.02 }))],
    color: '#ffffff', surface: FABRIC,
    disp: (x, y, z) => fuzz(x, y * 2, z, 10) * 0.026 + Math.sin(y * 105 + x * 22 + z * 16) * 0.005 * (smooth(0.32, 0.18, y) + smooth(0.09, 0.02, Math.abs(y - 0.5))),
    paint: (x, y, z, q) => { q.col.multiplyScalar(0.86 + 0.14 * smooth(0.02, 0.08, Math.abs(x))) },
  })
  piece(P.fixed, 0.021, 0.036, {
    prims: both(limb([0.122, 0.17, -0.018], [0.124, 0.07, -0.02], 0.06, 0.06), limb([0.124, 0.055, -0.045], [0.14, 0.048, 0.115], 0.054, 0.046), ball(0.141, 0.05, 0.12, 0.047, 0.044, 0.05)),
    color: ['#5a412f', '#6b5640', '#26272d', '#2b3440', '#4b4a4d'][kind], surface: [0.6, 0, 3, 0], clip: (x, y) => 0.002 - y,
    paint: (x, y, z, q) => {
      if (y < 0.03) mix(q, '#111216', 1)
      else if (z > 0.02 && Math.abs(Math.abs(x) - 0.13) < 0.018) mix(q, '#c9c2b4', Math.sin(z * 190 + y * 120) > 0.2 ? 0.6 : 0)
    },
  })
  const hand = [ball(0.247, 0.795, 0.014, 0.027, 0.048, 0.041), limb([0.243, 0.81, 0.045], [0.232, 0.765, 0.068], 0.0155, 0.013)]
  hand.push(...[-0.02, 0, 0.02, 0.039].map((z) => limb([0.247, 0.757, z], [0.234, 0.712, z * 1.05], 0.0135, 0.0115, { k: 0.01 })))
  piece(P.fixed, 0.0155, 0.026, { prims: both(...hand), color: ['#1d1e25', '#7d2f42', '#23407a', '#2b2c31', '#4a4038'][kind], surface: KNIT }, onArm)

  /* ---- head ---- */
  const jaw = woman ? 0.9 : 1
  const head = [
    ball(0, 1.715, -0.014, 0.0765, 0.096, 0.093), ball(0, 1.65, 0.016, 0.056 * jaw, 0.058, 0.062), ball(0, 1.603, 0.05, 0.023 * jaw, 0.017, 0.02, { k: 0.04 }), limb([0, 1.48, -0.012], [0, 1.63, -0.01], 0.05 * jaw, 0.047 * jaw),
    ...both(ball(0.037, 1.664, 0.052, 0.024, 0.02, 0.021, { k: 0.04 }), ball(0.077, 1.68, -0.008, 0.009, 0.027, 0.017, { k: 0.01 })),
  ]
  const features = [
    limb([0, 1.704, 0.076], [0, 1.669, 0.098], 0.0085, 0.0112, { k: 0.018 }), ...both(ball(0.01, 1.665, 0.088, 0.008, 0.0068, 0.009, { k: 0.01 })),
    limb([-0.03, 1.724, 0.07], [0.03, 1.724, 0.07], 0.0095, 0.0095, { k: 0.03 }),
    ...both(ball(0.031, 1.698, 0.088, 0.0165, 0.0095, 0.014, { cut: true, k: 0.014 })),
    /* a wide open smile */
    ...both(limb([0, 1.6345, 0.0835], [0.031, 1.644, 0.063], 0.0045, 0.0035, { k: 0.007 }), limb([0, 1.613, 0.0795], [0.03, 1.639, 0.063], 0.0065, 0.0035, { k: 0.007 })),
    ball(0, 1.6255, 0.093, 0.022, 0.0075, 0.016, { cut: true, k: 0.004 }), ...both(ball(0.018, 1.631, 0.082, 0.009, 0.0055, 0.013, { cut: true, k: 0.004 })),
  ]
  const curve = (x) => 1.6245 + x * x * 15
  piece(P.skin, 0.0105, 0.0155, {
    prims: fine ? [...head, ...features] : [...head, features[0]], color: '#ffffff', surface: [0.55, 0, 3, 0],
    paint: (x, y, z, q) => {
      const ax = Math.abs(x)
      const front = smooth(0.045, 0.07, z)
      mix(q, '#c4625a', smooth(0.0165, 0.01, Math.abs(y - curve(x))) * smooth(0.036, 0.027, ax) * front * 0.75)
      const cold = Math.max(smooth(0.026, 0.008, Math.hypot(ax - 0.041, y - 1.666)), smooth(0.02, 0.01, Math.hypot(x, y - 1.669)) * smooth(0.085, 0.098, z))
      mix(q, '#f08d7c', cold * 0.3)
      mix(q, '#a37a6c', smooth(0.022, 0.012, Math.hypot((ax - 0.031) * 0.85, (y - 1.698) * 1.4)) * front * 0.35)
      if (Math.abs(y - curve(x)) < (fine ? 0.0072 : 0.0075) && ax < 0.027 && front > 0.3) mix(q, y > curve(x) - 0.002 ? '#f3ece2' : '#5a1f1f', 0.92)
      if (!fine) {
        /* from a few metres away eyes and brows are just dark marks */
        mix(q, '#2a1d18', smooth(0.0145, 0.007, Math.hypot(ax - 0.031, (y - 1.699) * 1.35)) * front)
        mix(q, '#4a3428', smooth(0.009, 0.004, Math.abs(y - 1.7235)) * smooth(0.054, 0.046, ax) * smooth(0.01, 0.016, ax) * front * 0.8)
      }
      if (y < 1.6) q.col.multiplyScalar(0.8)
    },
  }, onHead)
  if (fine) {
    for (const sx of [-1, 1]) {
      const eye = new THREE.SphereGeometry(0.0125, 14, 14).rotateX(Math.PI / 2)
      out.push(dress(stock(eye, '#efe9e4', [0.08, 0, 0, 0], (x, y, z, c) => {
        const t = Math.acos(clamp(z / 0.0125, -1, 1))
        if (t < 0.32) c.set('#050505')
        else if (t < 0.7) c.set(['#4a2f1b', '#3f6b86', '#5a4a24', '#33241a', '#5b7350'][kind]).multiplyScalar(t > 0.6 ? 0.4 : 1)
        else c.multiplyScalar(0.86)
      }).translate(sx * 0.031, 1.698, 0.0745), P.fixed, onHead))
      /* eyelids with a dark lash line, narrowed by the smile */
      for (const [cover, turn, lash] of [[1.08, 0.02, woman ? 0.06 : 0.14], [1.1, Math.PI, 0.6]]) {
        const lid = new THREE.SphereGeometry(0.0141, 18, 12, 0, TAU, 0, cover)
        const edge = Math.cos(cover - 0.16) * 0.0141
        out.push(dress(stock(lid, '#f3dcd2', [0.5, 0, 0, 0], (x, y, z, c) => { if (y < edge) c.multiplyScalar(lash) }).rotateX(turn).rotateZ(sx * -0.1).translate(sx * 0.031, 1.698, 0.0745), P.skin, onHead))
      }
    }
    const brow = woman ? 0.0038 : 0.0052
    piece(P.hair, 0.0052, 0.01, { prims: both(limb([0.015, 1.7235, 0.0893], [0.033, 1.7295, 0.0852], brow, brow, { k: 0.004 }), limb([0.033, 1.7295, 0.0852], [0.051, 1.7225, 0.073], brow, 0.0028, { k: 0.004 })), color: '#ffffff', surface: UNDER }, onHead)
  }
  const strands = (x, y, z, q) => q.col.multiplyScalar(0.7 + 0.5 * hash3(Math.round(x * 150), 2, Math.round(z * 90)))
  if (woman) {
    const tail = parka
      ? [...both(limb([0.074, 1.7, -0.022], [0.084, 1.52, 0.022], 0.026, 0.03), limb([0.084, 1.52, 0.022], [0.092, 1.33, 0.098], 0.03, 0.013)), limb([0, 1.64, -0.085], [0, 1.4, -0.135], 0.064, 0.042)]
      : [limb([0, 1.76, -0.105], [0, 1.72, -0.15], 0.024, 0.032, { k: 0.02 }), limb([0, 1.72, -0.15], [0.015, 1.5, -0.165], 0.034, 0.016)]
    piece(P.hair, 0.0155, 0.026, {
      prims: [ball(0, 1.722, -0.036, 0.083, 0.098, 0.084), ...tail], color: '#ffffff', surface: UNDER,
      clip: (x, y, z) => (y > 1.62 ? z - 0.034 - (y - 1.7) * 0.45 : -1),
      disp: (x, y) => Math.sin(x * 240 + Math.sin(y * 24) * 3) * 0.0028, paint: strands,
    }, onHead)
  } else {
    /* a lower hairline without a hat, sideburns with one */
    const top = kind === 3
    piece(P.hair, 0.0125, 0.024, {
      prims: head.slice(0, 2), grow: top ? 0.011 : 0.006, color: '#ffffff', surface: UNDER, paint: strands,
      disp: top ? (x, y, z) => fuzz(x * 1.6, y, z * 0.4, 42) * 0.007 : undefined,
      clip: (x, y, z) => Math.max(z - 0.026 - Math.max(0, y - 1.7) * (top ? 0.9 : 0.1), 1.64 - y),
    }, onHead)
    piece(P.beard, 0.011, 0.021, { prims: head.slice(0, 3), grow: 0.0055, color: '#ffffff', surface: UNDER, paint: strands, clip: (x, y, z) => Math.max(y - 1.654 + Math.abs(x) * -0.4, 0.012 - z, 0.025 - Math.hypot(x * 0.62, y - 1.629)) }, onHead)
  }
  if (kind === 2) {
    piece(P.hat, 0.0165, 0.028, { prims: [ball(0, 1.742, -0.012, 0.094, 0.096, 0.112)], grow: 0.011, color: '#ffffff', surface: [0.22, 0, 0, 0], clip: (x, y, z) => 1.742 - Math.max(0, -z) * 0.7 - y,
      paint: (x, y, z, q) => { if (Math.abs(x) < 0.01 || Math.abs(Math.abs(x) - 0.05) < 0.006) mix(q, '#17181d', 0.85) } }, onHead)
    piece(P.fixed, 0.0115, 0.02, { prims: [ball(0, 1.777, 0.083, 0.074, 0.033, 0.034, { t: [-0.3, 0, 0] })], color: '#3b6fd6', surface: [0.06, 0.9, 0, 0], paint: (x, y, z, q) => { mix(q, '#d9713a', smooth(-0.06, 0.06, x)); if (Math.abs(y - 1.777) > 0.025 || z < 0.09) mix(q, '#15161c', 1) } }, onHead)
    piece(P.fixed, 0.0165, 0.03, { prims: [limb([0, 1.485, 0], [0, 1.525, 0.004], 0.07, 0.066)], grow: 0.014, color: '#33353d', surface: KNIT })
  } else if (kind === 0 || kind === 1) {
    /* ribbed beanie with a turned-up edge */
    piece(P.hat, 0.014, 0.025, { prims: [ball(0, 1.727, -0.016, 0.077, 0.097, 0.095)], grow: 0.012, color: '#ffffff', surface: KNIT, clip: (x, y, z) => 1.739 + z * 0.14 - y, disp: (x, y, z) => smooth(1.78, 1.772, y - z * 0.14) * 0.007,
      paint: (x, y, z, q) => { if (y - z * 0.14 < 1.776) q.col.multiplyScalar(0.68) } }, onHead)
    if (parka) piece(P.hat, 0.012, 0.022, { prims: [ball(0, 1.852, -0.02, 0.03, 0.03, 0.03)], color: '#ffffff', surface: UNDER, disp: (x, y, z) => fuzz(x, y, z, 90) * 0.016 }, onHead)
  } else if (kind === 4) piece(P.hat, 0.0125, 0.022, { prims: [ball(0, 1.72, -0.016, 0.079, 0.097, 0.095)], grow: 0.013, color: '#ffffff', surface: KNIT, clip: (x, y, z) => Math.abs(y - 1.733 - z * 0.22) - 0.027 }, onHead)
  if (parka) {
    /* a scarf wound round the neck, one end hanging */
    const wool = { color: '#e3dac9', surface: KNIT, disp: (x, y, z) => fuzz(x, y * 1.5, z, 18) * 0.022 }
    piece(P.fixed, 0.017, 0.03, { prims: [ball(0, 1.51, 0.006, 0.1, 0.04, 0.096), ball(0.01, 1.545, 0.01, 0.086, 0.03, 0.084), limb([0.045, 1.5, 0.1], [0.06, 1.26, 0.135], 0.036, 0.032, { k: 0.02 })], ...wool })
  }
  /* sunglasses */
  if (kind !== 2) piece(P.shades, 0.0075, 0.015, {
    prims: [...both(ball(0.031, 1.698, 0.084, 0.0225, 0.0165, 0.01, { k: 0.004 }), limb([0.052, 1.703, 0.078], [0.079, 1.7, -0.005], 0.0042, 0.0042, { k: 0.004 })), limb([-0.012, 1.703, 0.092], [0.012, 1.703, 0.092], 0.004, 0.004, { k: 0.004 })],
    color: '#131419', surface: [0.08, 0.5, 0, 0],
  }, onHead)

  /* things in the right hand, drawn only for those who hold them */
  const inHand = () => [1, 1, 0]
  const phone = mergeGeometries([
    stock(new THREE.BoxGeometry(0.078, 0.155, 0.009), '#17181c', [0.25, 0.3, 0, 0]),
    stock(new THREE.BoxGeometry(0.07, 0.144, 0.002).translate(0, 0, -0.0055), '#9cc4e8', [0.1, 0, 0, 0]),
  ]).rotateX(2.35).translate(0.2, 0.735, 0.035)
  out.push(dress(phone, P.phone, inHand))
  const flag = new THREE.BoxGeometry(0.008, 0.2, 0.32, 1, 3, 8).translate(0, 0.42, 0.18)
  const fp = flag.attributes.position
  for (let i = 0; i < fp.count; i++) fp.setX(i, fp.getX(i) + Math.sin(fp.getZ(i) * 17) * 0.025)
  flag.computeVertexNormals()
  out.push(dress(mergeGeometries([
    stock(new THREE.CylinderGeometry(0.006, 0.006, 0.54, 6).translate(0, 0.57, 0.02), '#8a6a45', [0.7, 0, 0, 0]),
    stock(flag, '#ffffff', [0.8, 0, 0, 0]),
  ]).translate(0.243, 0, 0), P.flag, inHand))
  return mergeGeometries(out)
}

const CROWD_GLSL = `
  attribute vec4 aRig; attribute vec4 iMood; uniform float uCrowd;
  vec3 turnX(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(p.x,c*p.y-s*p.z,s*p.y+c*p.z); }
  vec3 turnY(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(c*p.x+s*p.z,p.y,-s*p.x+c*p.z); }
  vec3 turnZ(vec3 p,float a){ float c=cos(a),s=sin(a); return vec3(c*p.x-s*p.y,s*p.x+c*p.y,p.z); }
  float some(float k){ return fract(iMood.x*k); }
  vec3 cheerPose(vec3 p, float pt){
    float slot = aRig.w, style = iMood.y, side = aRig.x, y = position.y;
    if ((slot > 5.5 && slot < 6.5 && some(13.7) > .45) || (slot > 6.5 && slot < 7.5 && some(7.3) > .4) || (slot > 7.5 && slot < 8.5 && abs(style-3.) > .5) || (slot > 8.5 && (abs(style-2.) > .5 || some(5.1) > .6))) return vec3(0.);
    float t = uCrowd*(3.6+iMood.w*1.8)+iMood.x*30.;
    /* nobody cheers without a pause: arms go up in bursts, then rest */
    float burst = smoothstep(-.55, .25, sin(uCrowd*(.45+iMood.w*.3)+iMood.x*40.));
    float slow = sin(uCrowd*(.35+iMood.w*.3)+iMood.x*50.);
    if (aRig.z > 0.) {
      vec3 K = vec3(0.,1.56,0.)*pt;
      p = (p-K)*(length(instanceMatrix[1].xyz) < .97 ? 1.17 : 1.);
      p = K + turnX(turnY(turnZ(p, slow*.07), sin(uCrowd*(.4+iMood.w*.3)+iMood.x*20.)*.42), style < 2.5 ? -.1*burst+.05*sin(t) : .05);
    }
    if (side != 0.) {
      float raise = .1, fwd = .1+.04*sin(t*.4+side), elbow = .3, yaw = 0.;
      if (style < .5) { raise = mix(raise, 2.5+.16*sin(t+side*.6), burst); elbow = mix(.35, .42+.25*sin(t*1.1+side), burst); }
      else if (style < 1.5) { raise = -.04; yaw = .2+.25*(.5+.5*sin(t*2.6))*(.35+.65*burst); fwd = .82+.06*slow; elbow = 1.12; }
      else if (style < 2.5) { if (side > 0.) { raise = .25+.22*sin(t*1.1)*burst; fwd = mix(.6, 2.6, burst); elbow = mix(1.1, .35, burst); } else { raise = .16; fwd = .2; elbow = .85; } }
      else if (style < 3.5) { raise = -.06; yaw = .38; fwd = 1.3+.03*slow; elbow = 1.05; }
      else if (style < 4.5) { raise = .16; fwd = -.12; elbow = .62; }
      else if (side < 0.) { raise = .2; fwd = mix(.3, 2.35+.3*sin(t*1.3), burst); elbow = mix(.9, 1.0-.7*sin(t*1.3), burst); }
      vec3 S = vec3(side*.2,1.4,0.)*pt, E = vec3(side*.235,1.12,0.)*pt;
      p = E + turnX(p-E, -elbow*aRig.y);
      p = S + turnZ(turnY(turnX(p-S, -fwd), -side*yaw), side*raise);
    }
    /* the chest follows the eyes, the weight moves from leg to leg, knees give before every hop */
    p = turnY(p, slow*.16*smoothstep(.85, 1.3, y));
    p = turnZ(p, (.03*sin(t*.5)*burst - .035*slow)*smoothstep(.7, 1.1, y));
    float hop = iMood.z*burst, dip = .25+.2*slow+hop*max(0., -sin(t));
    p.x += pt*slow*.045*smoothstep(0., .85, y);
    p.z += pt*dip*.075*sin(3.1416*clamp(y/.92, 0., 1.));
    p.y += pt*(hop*max(0., sin(t))*.13 - dip*.035*min(y/.9, 1.));
    return p; }`
const patchCrowd = (sh) => {
  sh.uniforms.uCrowd = CROWD_TIME
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>\n${CROWD_GLSL}`)
    .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = cheerPose(objectNormal, 0.);')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = cheerPose(transformed, 1.);')
}
const PEOPLE = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.8 })
PEOPLE.onBeforeCompile = (sh) => {
  patchSurface(sh)
  patchCrowd(sh)
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute vec3 iJacket; attribute vec3 iTrousers; attribute vec3 iSkin; attribute vec3 iHat; attribute vec3 iHair;')
    .replace('#include <color_vertex>', '#include <color_vertex>\nfloat slot = aRig.w, cut = fract(iMood.x*9.7); vec3 coat = cut < .28 && position.y > 1.25 ? iHat : cut > .8 && position.y < 1.06 && aRig.x == 0. ? iJacket*.3 : iJacket; vColor.rgb *= slot < .5 ? coat : slot < 1.5 ? iTrousers : slot < 2.5 ? iSkin : slot < 3.5 ? iHat : slot < 4.5 ? iHair : slot < 5.5 ? vec3(1.) : slot < 6.5 ? iHair : slot < 8.5 ? vec3(1.) : iHat;')
}
const PEOPLE_SHADOW = new THREE.MeshDepthMaterial()
PEOPLE_SHADOW.onBeforeCompile = patchCrowd

/* Merge vertices that share a small cell and a colour: a light stand-in for people far away. */
function simplify(src, cell) {
  const { position: p, normal: n, color: c, aRig: a, aMat: m } = src.attributes
  const cells = new Map()
  const remap = new Uint32Array(p.count)
  const sums = []
  for (let i = 0; i < p.count; i++) {
    const key = [p.getX(i), p.getY(i), p.getZ(i)].map((q) => Math.round(q / cell)).join() + ':' + a.getW(i) + (c.getX(i) > 0.4 ? 'l' : 'd')
    if (!cells.has(key)) {
      cells.set(key, sums.length)
      sums.push({ n: 0, v: new Float64Array(9), first: i })
    }
    const s = sums[(remap[i] = cells.get(key))]
    s.n++
    ;[p, n, c].forEach((q, k) => { s.v[k * 3] += q.getX(i); s.v[k * 3 + 1] += q.getY(i); s.v[k * 3 + 2] += q.getZ(i) })
  }
  const g = new THREE.BufferGeometry()
  const pack = (size, read) => new THREE.BufferAttribute(new Float32Array(sums.flatMap(read)), size)
  g.setAttribute('position', pack(3, (s) => [0, 1, 2].map((k) => s.v[k] / s.n)))
  g.setAttribute('normal', pack(3, (s) => { const l = Math.hypot(s.v[3], s.v[4], s.v[5]) || 1; return [3, 4, 5].map((k) => s.v[k] / l) }))
  g.setAttribute('color', pack(3, (s) => [6, 7, 8].map((k) => s.v[k] / s.n)))
  g.setAttribute('aRig', pack(4, (s) => [a.getX(s.first), a.getY(s.first), a.getZ(s.first), a.getW(s.first)]))
  g.setAttribute('aMat', pack(4, (s) => [m.getX(s.first), m.getY(s.first), m.getZ(s.first), m.getW(s.first)]))
  const idx = []
  const seen = new Set()
  for (let i = 0; i < src.index.count; i += 3) {
    const [x, y, z] = [0, 1, 2].map((k) => remap[src.index.getX(i + k)])
    if (x === y || y === z || x === z) continue
    const key = [x, y, z].sort((q, r) => q - r).join()
    if (seen.has(key)) continue
    seen.add(key)
    idx.push(x, y, z)
  }
  g.setIndex(idx)
  return g
}

const PERSON_CACHE = []
/* level 0 is the full figure, 1 a lighter one, 2 the distant stand-in */
const personMesh = (kind, level) => (PERSON_CACHE[kind * 3 + level] ??= level === 2 ? simplify(personMesh(kind, 1), 0.05) : sculptPerson(kind, level === 0))

const JACKETS = ['#a3262b', '#24528f', '#c9962e', '#2a5f4c', '#23252b', '#b9bdc4', '#b9552b', '#573f7a', '#1d2b48', '#94405f', '#5a6640', '#3d7f94', '#7d6a55', '#2f3338']
const TROUSERS = ['#1b1c22', '#2a3142', '#33323a', '#4a4236', '#22304c', '#55585f', '#3a4a5e']
const SKINS = ['#f6d3bb', '#eec3a3', '#dfab86', '#c68d66', '#a37049', '#7d523a']
const HATS = ['#d4d6da', '#a3262b', '#1c2f55', '#c9962e', '#2b2c32', '#3d7f94', '#6d3240', '#b9552b', '#8d8577']
const HAIRS = ['#1d1512', '#33221a', '#5a3d28', '#80603f', '#a88758', '#3f2c20', '#6b3520']

/* spots: [{ position, turn, group }] ; people in one group share draw calls and level of detail */
function buildCrowd(parent, spots, rnd) {
  const sets = new Map()
  for (const s of spots) {
    const key = `${s.group}:${s.kind}`
    if (!sets.has(key)) sets.set(key, [])
    sets.get(key).push(s)
  }
  const groups = []
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const up = new THREE.Vector3(0, 1, 0)
  const size = new THREE.Vector3()
  for (const list of sets.values()) {
    const n = list.length
    const data = {}
    for (const k of ['iJacket', 'iTrousers', 'iSkin', 'iHat', 'iHair']) data[k] = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)
    data.iMood = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)
    const pick = (a) => TMP_C.set(a[Math.floor(rnd() * a.length)]).offsetHSL((rnd() - 0.5) * 0.03, 0, (rnd() - 0.5) * 0.05)
    list.forEach((s, i) => {
      pick(JACKETS).toArray(data.iJacket.array, i * 3)
      pick(TROUSERS).toArray(data.iTrousers.array, i * 3)
      pick(SKINS).toArray(data.iSkin.array, i * 3)
      pick(HATS).toArray(data.iHat.array, i * 3)
      pick(HAIRS).toArray(data.iHair.array, i * 3)
      const style = Math.floor(rnd() * 6)
      data.iMood.array.set([rnd(), style, style === 3 || style === 4 ? 0 : rnd() > 0.45 ? 0.4 + rnd() * 0.6 : 0, rnd()], i * 4)
    })
    const levels = [0, 1, 2].map((level) => {
      const src = personMesh(list[0].kind, level)
      const g = new THREE.BufferGeometry()
      for (const [k, a] of Object.entries(src.attributes)) g.setAttribute(k, a)
      for (const [k, a] of Object.entries(data)) g.setAttribute(k, a)
      g.setIndex(src.index)
      const mesh = new THREE.InstancedMesh(g, PEOPLE, n)
      list.forEach((s, i) => mesh.setMatrixAt(i, m.compose(s.position, q.setFromAxisAngle(up, s.turn), size.set(s.size * s.girth, s.size, s.size * s.girth))))
      mesh.customDepthMaterial = PEOPLE_SHADOW
      mesh.castShadow = mesh.receiveShadow = true
      mesh.computeBoundingSphere()
      mesh.boundingSphere.radius += 1.5
      parent.add(mesh)
      return mesh
    })
    groups.push({ list, levels })
  }
  return (time, eye) => {
    CROWD_TIME.value = time
    for (const c of groups) {
      let d = 1e9
      for (const p of c.list) d = Math.min(d, p.position.distanceToSquared(eye))
      d = Math.sqrt(d)
      const level = d < 5 ? 0 : d < 10 ? 1 : 2
      c.levels.forEach((m, i) => { m.visible = i === level && d < 230 })
      c.levels[2].castShadow = d < 16
    }
  }
}

/* ============================================================================
   PODIUM STAGE (local axes: x across, y up, -z towards the camera)
============================================================================ */

const STEPS = [
  { x: 0, top: 2.6, metal: ['#fffbd0', '#ffd021', '#c27a06'] },
  { x: 3.6, top: 1.95, metal: ['#ffffff', '#c9d6ee', '#7888ad'] },
  { x: -3.6, top: 1.5, metal: ['#ffe2c4', '#e08a48', '#8a4418'] },
  { x: -6.5, top: 0.5 },
]
const DISPLAY = 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'

/* spectator stands left and right of the stage */
const STANDS = { x: 9.9, rows: 4, deep: 0.85, rise: 0.42, base: 0.3, from: -5.5, to: 2.6 }

function buildStage(parent, track) {
  const stage = grp(parent)
  track.point(PODIUM_S, 0, 0, stage.position)
  track.quat(PODIUM_S, stage.quaternion)
  const dark = solid('#241a5e')
  const deep = solid('#171043')
  const snow = solid('#f1f5ff')

  /* round deck with a lit rim */
  const deck = (r0, r1, h, y, mat) => add(stage, new THREE.CylinderGeometry(r0, r1, h, 44), mat, [0, y, 0.4], [1, 1, 0.6])
  deck(9.3, 9.7, 0.5, 0.22, dark)
  deck(9.42, 9.42, 0.1, 0.4, neon('#ff2e88', 0.8))
  add(stage, GEO.box, neon('#ff2e88', 0.12), [0, 0.51, -3.4], [3.1, 0.05, 3.5])

  /* steps: dark bodies with a polished metal face carrying the number and the name */
  const faces = STEPS.slice(0, 3).map(({ x, top, metal }, i) => {
    const h = top - 0.5
    const z = i ? 0.15 : 0
    add(stage, GEO.box, deep, [x, 0.5 + h / 2, z], [3.4, h, 3])
    add(stage, GEO.box, neon(metal[1], 0.35), [x, top - 0.09, z], [3.54, 0.2, 3.16])
    add(stage, GEO.box, neon(metal[1], 0.35), [x, 0.56, z], [3.54, 0.12, 3.16])
    const w = 512
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = Math.round((w * (h - 0.36)) / 3.2)
    const map = new THREE.CanvasTexture(canvas)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = 4
    const face = new THREE.Mesh(new THREE.PlaneGeometry(3.2, h - 0.36), new THREE.MeshBasicMaterial({ map }))
    face.position.set(x, 0.6 + (h - 0.24) / 2, z - 1.52)
    face.rotation.y = Math.PI
    stage.add(face)
    return { canvas, map, metal, place: i + 1 }
  })

  /* curved screen behind the riders */
  const R = 14.5
  const half = 0.58
  const screen = document.createElement('canvas')
  screen.width = 1280
  screen.height = 640
  const screenMap = new THREE.CanvasTexture(screen)
  screenMap.colorSpace = THREE.SRGBColorSpace
  screenMap.wrapS = THREE.RepeatWrapping
  screenMap.repeat.x = -1
  screenMap.anisotropy = 4
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 9.2, 40, 1, true, -half, half * 2), new THREE.MeshBasicMaterial({ map: screenMap, side: THREE.BackSide }))
  wall.position.set(0, 6, 4.4 - R)
  stage.add(wall)
  const rear = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.35, R + 0.35, 9.6, 24, 1, true, -half - 0.01, half * 2 + 0.02), deep)
  rear.position.copy(wall.position)
  stage.add(rear)
  /* frame, lamps and settled snow along the top */
  const lamps = []
  const n = 12
  for (let i = 0; i <= n; i++) {
    const a = lerp(-half, half, i / n)
    const at = (r, y) => [Math.sin(a) * r, y, 4.4 - R + Math.cos(a) * r]
    if (i < n) {
      const b = a + half / n
      const mid = (r, y) => [Math.sin(b) * r, y, 4.4 - R + Math.cos(b) * r]
      const len = (2 * half * R) / n + 0.05
      add(stage, GEO.box, dark, mid(R, 10.8), [len, 0.5, 0.6], [0, b, 0])
      add(stage, GEO.box, neon(i % 2 ? '#19d3ff' : '#ff2e88', 0.8), mid(R - 0.33, 10.66), [len, 0.12, 0.08], [0, b, 0])
      add(stage, GEO.box, dark, mid(R, 1.2), [len, 0.44, 0.6], [0, b, 0])
      add(stage, GEO.bit, snow, mid(R, 11.02), [len * 0.62, 0.2 + (i % 3) * 0.06, 0.42], [0, b, 0])
    }
    if (i === 0 || i === n) {
      add(stage, GEO.box, dark, at(R, 5.8), [0.6, 10.5, 0.7], [0, a, 0])
      add(stage, GEO.box, neon('#ffe11a', 0.8), at(R - 0.38, 5.8), [0.14, 10, 0.08], [0, a, 0])
    }
    if (i % 3 === 0) lamps.push(at(R - 0.7, 10.4))
  }

  /* light beams fade along their length */
  const cone = new THREE.CylinderGeometry(0.16, 1.5, 11, 20, 6, true).translate(0, -5.5, 0)
  const fade = new Float32Array(cone.attributes.position.count * 3)
  for (let i = 0; i < fade.length / 3; i++) fade.fill(Math.pow(1 + cone.attributes.position.getY(i) / 11, 1.6), i * 3, i * 3 + 3)
  cone.setAttribute('color', new THREE.BufferAttribute(fade, 3))
  const beams = lamps.map((p, i) => {
    add(stage, GEO.tube, deep, p, [0.24, 0.42, 0.24], [0.5, 0, 0])
    add(stage, GEO.bit, neon('#ffffff', 1), [p[0], p[1] - 0.24, p[2] - 0.12], 0.17)
    const material = glow(['#ffe9a8', '#ff8fc4', '#ffffff', '#8fe6ff', '#ffe9a8'][i], 0.2)
    material.vertexColors = true
    const beam = new THREE.Mesh(cone, material)
    beam.position.set(...p)
    beam.renderOrder = 3
    stage.add(beam)
    return beam
  })

  /* stands with a padded rail in front */
  const step = solid('#8f97b8')
  const length = STANDS.to - STANDS.from
  const mid = -(STANDS.from + STANDS.to) / 2
  for (const side of [-1, 1]) {
    for (let r = 0; r < STANDS.rows; r++) {
      const h = STANDS.base + r * STANDS.rise
      add(stage, GEO.box, r % 2 ? step : dark, [side * (STANDS.x + (r + 0.2) * STANDS.deep), h / 2 - 0.3, mid], [STANDS.deep, h + 0.6, length])
    }
    for (let i = 0; i < 4; i++) {
      const z = mid + (i - 1.5) * (length / 4)
      add(stage, GEO.box, solid(i % 2 ? '#19b4e6' : '#ff2e88'), [side * (STANDS.x - 0.42), 0.7, z], [0.1, 0.8, length / 4 - 0.12])
      add(stage, GEO.box, snow, [side * (STANDS.x - 0.42), 1.13, z], [0.18, 0.1, length / 4 - 0.06])
    }
  }

  /* the cup, held by its stem */
  const cup = grp(stage)
  const gold = new THREE.MeshPhongMaterial({ color: '#ffbf1f', specular: '#fff3b8', shininess: 70, emissive: '#7a4300', emissiveIntensity: 0.55, side: THREE.DoubleSide })
  const outline = [[0.02, -0.34], [0.2, -0.34], [0.2, -0.28], [0.1, -0.23], [0.045, -0.14], [0.045, 0.06], [0.09, 0.1], [0.2, 0.2], [0.27, 0.36], [0.29, 0.56], [0.32, 0.6], [0.28, 0.6], [0.24, 0.38], [0.02, 0.2]]
  cup.add(new THREE.Mesh(new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), 28), gold))
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 8, 18, Math.PI * 1.15), gold)
    handle.position.set(side * 0.27, 0.4, 0)
    handle.rotation.z = side > 0 ? -Math.PI * 0.6 : Math.PI * 0.45
    cup.add(handle)
  }
  cup.children.forEach((m) => { m.castShadow = true })
  cup.scale.setScalar(1.35)

  /* paper confetti: one draw call, moved entirely by the graphics card */
  const paper = new THREE.InstancedBufferGeometry()
  const quad = new THREE.PlaneGeometry(0.15, 0.24)
  paper.setIndex(quad.index)
  paper.setAttribute('position', quad.attributes.position)
  const count = 300
  const seed = new Float32Array(count * 4)
  const tint = new Float32Array(count * 3)
  const tints = ['#ff2e88', '#19d3ff', '#ffe11a', '#9dff2e', '#ff6a1a', '#ffffff'].map((c) => new THREE.Color(c))
  for (let i = 0; i < count; i++) {
    seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4)
    tints[i % 6].toArray(tint, i * 3)
  }
  paper.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4))
  paper.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3))
  const clock = { value: 0 }
  const confetti = new THREE.Mesh(paper, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uT: clock },
    vertexShader: `attribute vec4 aSeed; attribute vec3 aTint; uniform float uT; varying vec3 vC;
      void main(){
        float fall = 1.3 + aSeed.w*1.1, t = uT*fall + aSeed.y*12.;
        float a = uT*(2.+aSeed.x*4.) + aSeed.z*6.28, b = uT*(1.5+aSeed.z*3.) + aSeed.x*6.28;
        vec3 p = position;
        p = vec3(p.x*cos(b)-p.y*sin(b), p.x*sin(b)+p.y*cos(b), 0.);
        vec3 n = vec3(0., -sin(a), cos(a));
        p = vec3(p.x, p.y*cos(a), p.y*sin(a));
        p += vec3((aSeed.x-.5)*19. + sin(uT*1.3+aSeed.w*20.)*.5, 11.5 - mod(t, 12.), -4.2 + aSeed.z*7.4);
        vC = aTint*(.62 + .5*abs(n.y));
        gl_Position = uT > (12. - mod(aSeed.y*12., 12.))/40. ? projectionMatrix*modelViewMatrix*vec4(p,1.) : vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.);
      #include <colorspace_fragment>
    }`,
  }))
  confetti.frustumCulled = false
  stage.add(confetti)

  const ink = (c, text, x, y, size, width, fill, line = 0) => {
    c.font = `italic ${size}px ${DISPLAY}`
    if (line) {
      c.lineWidth = line
      c.strokeText(text, x, y, width)
    }
    c.fillStyle = fill
    c.fillText(text, x, y, width)
  }
  const paint = (list) => {
    faces.forEach(({ canvas, map, metal, place }) => {
      const c = canvas.getContext('2d')
      const { width: w, height: h } = canvas
      const g = c.createLinearGradient(0, 0, w * 0.25, h)
      metal.forEach((m, i) => g.addColorStop([0, 0.42, 1][i], m))
      c.fillStyle = g
      c.fillRect(0, 0, w, h)
      c.fillStyle = 'rgba(255,255,255,0.28)'
      for (const [x, d] of [[0.62, 0.16], [0.83, 0.04]]) {
        c.beginPath()
        c.moveTo(w * x, 0)
        c.lineTo(w * (x + d), 0)
        c.lineTo(w * (x + d) - h * 0.5, h)
        c.lineTo(w * x - h * 0.5, h)
        c.fill()
      }
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      const who = list?.[place - 1]
      const tall = place === 1
      if (who && !tall) {
        c.textAlign = 'left'
        ink(c, String(place), w * 0.08, h * 0.54, h * 0.92, w * 0.3, '#170f3d')
        ink(c, who.def.name.toUpperCase(), w * 0.37, h * 0.55, h * 0.52, w * 0.56, '#170f3d')
      } else {
        ink(c, String(place), w / 2, h * (who ? 0.38 : 0.53), h * (who ? 0.68 : 0.86), w, '#170f3d')
        if (who) ink(c, who.def.name.toUpperCase(), w / 2, h * 0.83, h * 0.25, w * 0.9, '#170f3d')
      }
      map.needsUpdate = true
    })
    const c = screen.getContext('2d')
    const { width: w, height: h } = screen
    const champion = list?.[0].def
    const main = champion ? champion.color : '#ff2e88'
    const g = c.createRadialGradient(w / 2, h * 0.62, 40, w / 2, h * 0.62, w * 0.62)
    g.addColorStop(0, main)
    g.addColorStop(0.45, '#4a2ba8')
    g.addColorStop(1, '#170f3d')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.fillStyle = 'rgba(255,255,255,0.09)'
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU
      c.beginPath()
      c.moveTo(w / 2, h * 0.62)
      c.lineTo(w / 2 + Math.cos(a) * w, h * 0.62 + Math.sin(a) * w)
      c.lineTo(w / 2 + Math.cos(a + 0.13) * w, h * 0.62 + Math.sin(a + 0.13) * w)
      c.fill()
    }
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.strokeStyle = '#170f3d'
    if (champion) {
      ink(c, champion.name.toUpperCase(), w / 2, h * 0.27, 178, w * 0.8, '#ffe11a', 24)
      ink(c, 'MOUNTAIN CHAMPION', w / 2, h * 0.085, 56, w * 0.8, '#ffffff', 14)
    } else {
      ink(c, 'WILDBEAST', w / 2, h * 0.33, 210, w * 0.86, '#ffe11a', 26)
      ink(c, 'TRICKY', w / 2, h * 0.68, 210, w * 0.86, '#ffffff', 26)
    }
    screenMap.needsUpdate = true
  }
  paint()
  /* the fourth cries a puddle */
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(1, 26).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: '#4fb6ff', specular: '#ffffff', shininess: 90, transparent: true, opacity: 0.72 }))
  puddle.position.set(STEPS[3].x, 0.515, -0.75)
  stage.add(puddle)
  const water = new THREE.MeshPhongMaterial({ color: '#9fe2ff', emissive: '#2aa2f5', emissiveIntensity: 0.75, specular: '#ffffff', shininess: 120, transparent: true, opacity: 0.9 })
  const drop = new THREE.LatheGeometry([[0, -0.5], [0.24, -0.44], [0.36, -0.26], [0.36, -0.08], [0.24, 0.16], [0.1, 0.5], [0, 0.86]].map(([x, y]) => new THREE.Vector2(x, y)), 10)
  const drops = new THREE.InstancedMesh(drop, water, 26)
  drops.frustumCulled = false
  stage.add(drops)
  const dropAt = new THREE.Object3D()
  const party = [confetti, cup, puddle, drops, ...beams]
  party.forEach((m) => { m.visible = false; m.userData.live = true })
  cup.children.forEach((m) => { m.userData.live = true })

  return {
    group: stage,
    /* list of riders in finishing order, or nothing to clear the stage */
    show(list) {
      paint(list)
      party.forEach((m) => { m.visible = Boolean(list) })
    },
    /* tears spring from both eyes; the harder the wail, the wider they fly */
    cry(t, left, right, wail) {
      stage.worldToLocal(left)
      stage.worldToLocal(right)
      for (let i = 0; i < drops.count; i++) {
        const side = i % 2 ? 1 : -1
        const eye = left.x * side > right.x * side ? left : right
        const turn = t * 1.35 + (i * 0.618) % 1
        const age = (turn % 1) / 1.35
        const odd = (Math.sin((Math.floor(turn) + i * 7.3) * 12.9898) * 43758.5453) % 1
        const out = 0.1 + Math.abs(odd) * 0.3 + wail * (0.35 + Math.abs(odd) * 0.9)
        const up = 0.1 + wail * (1.1 + odd * 0.7)
        dropAt.position.set(eye.x + side * (0.03 + out * age), eye.y - 0.09 + up * age - 4.6 * age * age, eye.z - 0.05 - (0.45 + Math.abs(odd) * 0.4) * age)
        dropAt.rotation.set(0, 0, side * out * Math.max(0, 0.5 - age) * 1.2)
        dropAt.scale.setScalar(dropAt.position.y < 0.56 ? 0 : 0.15 * smooth(0, 0.12, age) * (0.75 + Math.abs(odd) * 0.45))
        dropAt.updateMatrix()
        drops.setMatrixAt(i, dropAt.matrix)
      }
      drops.instanceMatrix.needsUpdate = true
    },
    update(t, champion) {
      clock.value = t
      const wet = 0.25 + 0.85 * smooth(0, 16, t)
      puddle.scale.set(wet * 1.15, 1, wet * 0.75)
      beams.forEach((b, i) => b.rotation.set(0.62 + Math.sin(t * 0.7 + i * 1.7) * 0.26, 0, (i - 2) * -0.12 + Math.sin(t * 0.9 + i * 2.1) * 0.34))
      const hand = champion.rig.bone.gripL
      champion.rig.root.updateMatrixWorld(true)
      stage.worldToLocal(hand.getWorldPosition(cup.position))
      cup.position.y += 0.1
      cup.rotation.set(0, Math.sin(t * 0.8) * 0.5, Math.sin(t * 5) * 0.06)
    },
  }
}

/* ============================================================================
   PARTICLES, TRAILS, SKY
============================================================================ */

class Particles {
  constructor(max, additive) {
    this.max = max
    this.i = 0
    this.pos = new Float32Array(max * 3)
    this.vel = new Float32Array(max * 3)
    this.col = new Float32Array(max * 4)
    this.size = new Float32Array(max)
    this.life = new Float32Array(max)
    this.span = new Float32Array(max)
    this.grav = new Float32Array(max)
    this.base = new Float32Array(max)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4))
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1))
    this.uniforms = { uScale: { value: 600 } }
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      defines: { COVER: additive ? '0.8' : '1.0' },
      vertexShader: `attribute vec4 aColor; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main(){ vC = aColor; vec4 m = modelViewMatrix*vec4(position,1.); gl_PointSize = min(aSize*uScale/max(.1,-m.z), 220.); gl_Position = projectionMatrix*m; }`,
      fragmentShader: `varying vec4 vC; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,.12,d)*vC.a; if(a<.01) discard; gl_FragColor = vec4(vC.rgb,1.);
        #include <colorspace_fragment>
        gl_FragColor = vec4(gl_FragColor.rgb*a, a*COVER); }`,
    })
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
  }
  emit(x, y, z, vx, vy, vz, color, size, life, grav = 0, alpha = 1) {
    const i = this.i
    this.i = (i + 1) % this.max
    this.pos.set([x, y, z], i * 3)
    this.vel.set([vx, vy, vz], i * 3)
    this.col[i * 4] = color.r
    this.col[i * 4 + 1] = color.g
    this.col[i * 4 + 2] = color.b
    this.col[i * 4 + 3] = alpha
    this.base[i] = alpha
    this.size[i] = size
    this.life[i] = this.span[i] = life
    this.grav[i] = grav
  }
  update(dt) {
    const drag = Math.exp(-1.4 * dt)
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.size[i] = 0
        continue
      }
      const j = i * 3
      this.vel[j] *= drag
      this.vel[j + 1] = this.vel[j + 1] * drag - this.grav[i] * dt
      this.vel[j + 2] *= drag
      this.pos[j] += this.vel[j] * dt
      this.pos[j + 1] += this.vel[j + 1] * dt
      this.pos[j + 2] += this.vel[j + 2] * dt
      this.col[i * 4 + 3] = this.base[i] * Math.min(1, (this.life[i] / this.span[i]) * 1.6)
    }
    const a = this.points.geometry.attributes
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = true
  }
  clear() {
    this.life.fill(0)
    this.size.fill(0)
  }
}

class Trail {
  constructor(n = 80) {
    this.n = n
    this.pos = new Float32Array(n * 6)
    const idx = []
    for (let i = 0; i < n - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setIndex(idx)
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#7d8fd6', transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }))
    this.mesh.frustumCulled = false
    this.last = -1e9
  }
  reset(p) {
    for (let i = 0; i < this.n * 2; i++) p.toArray(this.pos, i * 3)
    this.mesh.geometry.attributes.position.needsUpdate = true
    this.last = -1e9
  }
  push(s, p, right, up, width) {
    const fresh = s - this.last > 0.9
    if (fresh) {
      this.pos.copyWithin(6, 0, (this.n - 1) * 6)
      this.last = s
    }
    for (const [k, sgn] of [[0, -1], [3, 1]]) {
      this.pos[k] = p.x + right.x * width * sgn + up.x * 0.06
      this.pos[k + 1] = p.y + right.y * width * sgn + up.y * 0.06
      this.pos[k + 2] = p.z + right.z * width * sgn + up.z * 0.06
    }
    this.mesh.geometry.attributes.position.needsUpdate = true
  }
}

/* ============================================================================
   NATURE
   Heavy detail (mountain range, snow relief, distant trees) is rendered once
   into textures when the game starts, so it costs almost nothing per frame.
============================================================================ */

const FOG = '#d3b4e6'

const FIELD_GLSL = `
  float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  vec3 noised(vec2 x){ vec2 i = floor(x), f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
    float a = hash21(i), b = hash21(i+vec2(1,0)), c = hash21(i+vec2(0,1)), d = hash21(i+vec2(1,1));
    return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx)); }`

/* Draw something once and keep the result as a mip-mapped texture. */
function bakeTexture(renderer, w, h, scene, camera, { srgb = false, repeat = false, samples = 0, clear = '#000000', anisotropy = 4 } = {}) {
  const colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  const first = new THREE.WebGLRenderTarget(w, h, { samples, colorSpace, generateMipmaps: !samples, minFilter: samples ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter })
  const oldColor = renderer.getClearColor(new THREE.Color())
  const oldAlpha = renderer.getClearAlpha()
  const draw = (target, sc, cam) => {
    target.texture.wrapS = target.texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
    target.texture.anisotropy = anisotropy
    renderer.setRenderTarget(target)
    renderer.setClearColor(clear, 0)
    renderer.clear()
    renderer.render(sc, cam)
  }
  draw(first, scene, camera)
  let out = first
  if (samples) {
    /* copy to a plain texture so the large multisample buffer can be freed */
    out = new THREE.WebGLRenderTarget(w, h, { colorSpace, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
    const copy = screenPass('uniform sampler2D uMap; varying vec2 vP; void main(){ gl_FragColor = texture2D(uMap, vP); }', { uMap: { value: first.texture } })
    draw(out, copy.scene, copy.camera)
    copy.dispose()
    first.dispose()
  }
  renderer.setRenderTarget(null)
  renderer.setClearColor(oldColor, oldAlpha)
  return out
}

function screenPass(fragmentShader, uniforms = {}) {
  const scene = new THREE.Scene()
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({ uniforms, fragmentShader, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 vP; void main(){ vP = uv; gl_Position = vec4(position.xy,0.,1.); }' }),
  )
  mesh.frustumCulled = false
  scene.add(mesh)
  return { scene, camera: new THREE.Camera(), dispose: () => { mesh.geometry.dispose(); mesh.material.dispose() } }
}

/* ---------- mountains: an eroded range, lit and shadowed, unrolled into a panorama ---------- */

const PEAK_LOW = -0.25
const PEAK_HIGH = 0.42

function bakePeaks(renderer) {
  const around = 1440
  const deep = 120
  const pos = new Float32Array((around + 1) * (deep + 1) * 3)
  const idx = new Uint32Array(around * deep * 6)
  let k = 0
  for (let j = 0; j <= deep; j++) for (let i = 0; i <= around; i++) {
    pos[k++] = (i / around) * 2 - 1
    pos[k++] = j / deep
    pos[k++] = 0
  }
  k = 0
  for (let j = 0; j < deep; j++) for (let i = 0; i < around; i++) {
    const a = j * (around + 1) + i
    idx.set([a, a + 1, a + around + 1, a + 1, a + around + 2, a + around + 1], k)
    k += 6
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  const land = `
    const mat2 TURN = mat2(.8,.6,-.6,.8);
    float land(vec2 w, int octaves){
      vec2 p = w*.0052+vec2(11.3,4.7), d = vec2(0.); float a = 0., b = 1.;
      for (int i = 0; i < 10; i++) { if (i >= octaves) break; vec3 n = noised(p); d += n.yz; a += b*n.x/(1.+dot(d,d)); b *= .5; p = TURN*p*2.; }
      float r = length(w), swell = noised(w*.0021+7.).x;
      float rise = smoothstep(400.,820.,r)*(1.-.45*smoothstep(860.,1000.,r));
      return -96. + rise*(38.+300.*swell*swell+pow(max(a,0.),1.5)*(62.+70.*swell)); }`
  const mat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uFog: { value: new THREE.Color(FOG) } },
    vertexShader: `${FIELD_GLSL}${land} varying vec3 vW;
      void main(){ float az = position.x*${Math.PI.toFixed(7)}, r = mix(400., 1000., position.y);
        vec2 w = vec2(cos(az), sin(az))*r; float h = land(w, 9); vW = vec3(w.x, h, w.y);
        float el = atan(h, r); gl_Position = vec4(position.x, (el-(${PEAK_LOW}))/${(PEAK_HIGH - PEAK_LOW).toFixed(3)}*2.-1., position.y*1.8-.9, 1.); }`,
    fragmentShader: `${FIELD_GLSL}${land} uniform vec3 uFog; varying vec3 vW;
      void main(){ vec2 w = vW.xz; float e = .8, h = land(w, 10);
        vec3 n = normalize(vec3(h-land(w+vec2(e,0.),10), e, h-land(w+vec2(0.,e),10)));
        vec3 L = normalize(vec3(-.72,.46,.34)); float shade = 1.;
        for (int i = 1; i < 11; i++) { float t = float(i*i)*1.9; shade = min(shade, 1.-smoothstep(-2., 9., land(w+L.xz*t, 6)-(h+L.y*t))); }
        float grain = noised(w*.21).x, fine = noised(w*.9+h*.3).x;
        float strata = noised(vec2(h*.16+grain*1.5, dot(w,vec2(.012,.009)))).x;
        vec3 rock = mix(vec3(.13,.115,.13), vec3(.33,.28,.27), strata*.65+fine*.35);
        float snow = smoothstep(.52,.68, n.y+(grain-.5)*.24+(fine-.5)*.12+smoothstep(60.,260.,h)*.06);
        vec3 col = mix(rock, vec3(.88,.9,.97), snow);
        float wood = smoothstep(18.,-22., h+(grain-.5)*50.)*smoothstep(.42,.6,n.y)*smoothstep(.3,.62,noised(w*1.3).x+noised(w*.05).x*.35);
        col = mix(col, vec3(.045,.075,.075), wood*.85);
        float sun = max(dot(n,L),0.)*shade;
        vec3 lit = col*(vec3(2.05,1.34,.92)*sun + mix(vec3(.2,.17,.34),vec3(.4,.4,.72),n.y*.5+.5)*.92);
        float r = length(w);
        float haze = 1.-exp(-max(r-330.,0.)*.0011); haze = mix(haze, 1., smoothstep(70.,-55.,h)*.96);
        gl_FragColor = vec4(mix(lit, uFog, clamp(haze,0.,1.)), 1.); }`,
  })
  const scene = new THREE.Scene()
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  scene.add(mesh)
  const w = Math.min(6144, renderer.capabilities.maxTextureSize)
  const out = bakeTexture(renderer, w, Math.round(w * 0.125), scene, new THREE.Camera(), { srgb: true, samples: 4, clear: '#b79bcf' })
  geo.dispose()
  mat.dispose()
  return out
}

/* ---------- snow: normals for groomed corduroy (rg) and wind-packed powder (ba) ---------- */

const SNOW_TILE = 12

function bakeSnow(renderer) {
  const pass = screenPass(`varying vec2 vP;
    float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float tn(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      float a = hash21(mod(i,per)), b = hash21(mod(i+vec2(1,0),per)), c = hash21(mod(i+vec2(0,1),per)), d = hash21(mod(i+vec2(1,1),per));
      return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
    float n(vec2 p, float x, float y){ return tn(p*vec2(x,y), vec2(x,y)); }
    float track(vec2 p, float at, float phase){ float x = at+.055*sin(6.28318*(p.y+phase))+.02*sin(6.28318*(2.*p.y+phase*3.));
      float d = abs(fract(p.x-x+.5)-.5)*${SNOW_TILE}.; return -smoothstep(.17,.1,d)*.075+smoothstep(.1,0.,abs(d-.2))*.04; }
    float groomed(vec2 p){ float worn = smoothstep(.42,.68, n(p,5.,3.)*.6+n(p+.37,13.,9.)*.4);
      float comb = pow(.5+.5*sin(6.28318*(p.x*72.+n(p,6.,4.)*.7)), .7);
      return comb*.034*(1.-worn*.85) + n(p,60.,44.)*.03*(.35+worn) + n(p,170.,150.)*.011 + n(p,11.,7.)*.09 + track(p,.22,.1)+track(p,.61,.55)+track(p,.83,.3); }
    float powder(vec2 p){ vec2 q = p+vec2(n(p,4.,4.),n(p+.5,4.,4.))*.05;
      float ripple = 1.-abs(2.*n(q,9.,34.)-1.);
      return n(p,5.,5.)*.34 + ripple*ripple*.085 + n(p,34.,46.)*.05 + n(p,120.,130.)*.018 + n(p,260.,260.)*.006; }
    void main(){ float e = 1./1024.; vec2 x = vec2(e,0.), y = vec2(0.,e); float k = 1./(2.*e*${SNOW_TILE}.);
      vec2 a = vec2(groomed(vP+x)-groomed(vP-x), groomed(vP+y)-groomed(vP-y))*k;
      vec2 b = vec2(powder(vP+x)-powder(vP-x), powder(vP+y)-powder(vP-y))*k;
      gl_FragColor = vec4(clamp(a*.5,-.5,.5)+.5, clamp(b*.5,-.5,.5)+.5); }`)
  const out = bakeTexture(renderer, 1024, 1024, pass.scene, pass.camera, { repeat: true, anisotropy: 4 })
  pass.dispose()
  return out
}

function snowMaterial(relief) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRelief = { value: relief }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSide; attribute float aGroom; varying vec3 vSide; varying vec3 vPlace; varying vec2 vSnow; varying float vGroom;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = normalMatrix*aSide; vPlace = position; vSnow = uv; vGroom = aGroom;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uRelief; varying vec3 vSide; varying vec3 vPlace; varying vec2 vSnow; varying float vGroom;
        float spark(vec3 p){ p = fract(p*.1031); p += dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }`)
      .replace('#include <normal_fragment_maps>', `
        vec4 near = texture2D(uRelief, vSnow), wide = texture2D(uRelief, vSnow*.173+.31);
        vec2 slope = (mix(near.zw, near.xy, vGroom)-.5)*2. + (wide.zw-.5)*mix(1.5,.8,vGroom);
        vec3 side = normalize(vSide-normal*dot(vSide,normal)), along = cross(normal, side);
        normal = normalize(normal - side*slope.x*.8 - along*slope.y*.8);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        vec3 ray = normalize(vPlace-cameraPosition), up = inverseTransformDirection(normal, viewMatrix);
        float graze = pow(1.-max(dot(-ray,up),0.),4.), ahead = max(dot(ray,vec3(.302,.16,-.94)),0.);
        totalEmissiveRadiance += vec3(1.,.55,.36)*graze*ahead*ahead*.2;
        float close = smoothstep(26.,5.,vViewPosition.z);
        if (close > 0.) { float g = spark(floor(vPlace*34.));
          totalEmissiveRadiance += vec3(1.,.96,.9)*step(.986,g)*pow(max(0.,sin(g*4000.+dot(ray,vec3(61.,83.,47.)))),10.)*close*.9; }`)
  }
  return m
}

/* ---------- conifers ---------- */

const TREE_H = 7.4
const TREE_W = 5.4

/* One snowy spruce bough seen from above, with a strip of bark along the bottom edge. */
function boughTexture() {
  return canvasTexture(512, 512, (c, w) => {
    const r = seeded(515)
    const mid = 224
    const twigs = []
    const twig = (x, y, a, len) => {
      twigs.push([x, y, a, len])
      c.strokeStyle = '#3a2a20'
      c.lineWidth = 3
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
      c.stroke()
    }
    c.lineCap = 'round'
    twig(0, mid, 0, 490)
    for (let i = 0; i < 34; i++) {
      const t = (i + 0.3) / 34
      const side = i % 2 ? 1 : -1
      const len = 205 * Math.pow(1 - t, 0.62) * smooth(-0.12, 0.16, t) * (0.8 + r() * 0.3)
      const a = side * (0.95 - t * 0.35 + (r() - 0.5) * 0.2)
      twig(t * 480, mid, a, len)
      for (let j = 1; j < 4; j++) if (len > 60) twig(t * 480 + Math.cos(a) * len * j * 0.24, mid + Math.sin(a) * len * j * 0.24, a - side * 0.62 * (j % 2 ? 1 : -1), len * 0.34 * (1.15 - j * 0.2))
    }
    for (const [x, y, a, len] of twigs) {
      for (let d = 4; d < len; d += 3.2) {
        for (const side of [-1, 1]) {
          const b = a + side * (0.55 + r() * 0.5)
          const n = 13 + r() * 9
          const px = x + Math.cos(a) * d
          const py = y + Math.sin(a) * d
          const g = 34 + r() * 46
          c.strokeStyle = `rgb(${g * 0.5 | 0},${g | 0},${g * 0.72 | 0})`
          c.lineWidth = 1.7 + r()
          c.beginPath()
          c.moveTo(px, py)
          c.lineTo(px + Math.cos(b) * n, py + Math.sin(b) * n)
          c.stroke()
        }
      }
    }
    for (const [x, y, a, len] of twigs) {
      if (r() < 0.12) continue
      const reach = len * (0.65 + r() * 0.32)
      for (let d = 0; d < reach; d += 4) {
        const px = x + Math.cos(a) * d + (r() - 0.5) * 9
        const py = y + Math.sin(a) * d + (r() - 0.5) * 9
        const size = (4 + r() * 8) * (1 - (d / len) * 0.4)
        c.fillStyle = r() < 0.35 ? '#c6d2ec' : r() < 0.5 ? '#e4eaf8' : '#fafcff'
        c.beginPath()
        c.ellipse(px, py, size, size * 0.72, a, 0, TAU)
        c.fill()
      }
    }
    c.clearRect(0, 456, w, 56)
    c.fillStyle = '#4b3a30'
    c.fillRect(0, 464, w, 48)
    for (let i = 0; i < 420; i++) {
      c.fillStyle = ['#2c211b', '#6a5546', '#3a2c24', '#8d7a6c'][i % 4]
      c.globalAlpha = 0.6
      c.fillRect(r() * w, 464 + r() * 48, 6 + r() * 26, 1 + r() * 2.4)
    }
    c.globalAlpha = 1
  })
}

function spruceGeometry(seed, spread) {
  const r = seeded(seed)
  const pos = []
  const nor = []
  const uv = []
  const col = []
  const idx = []
  const put = (x, y, z, u, v, shade, nx, ny, nz) => {
    pos.push(x, y, z)
    const l = Math.hypot(nx, ny, nz)
    nor.push(nx / l, ny / l, nz / l)
    uv.push(u, v)
    col.push(shade, shade, shade)
    return pos.length / 3 - 1
  }
  for (let j = 0; j <= 4; j++) for (let i = 0; i <= 7; i++) {
    const a = (i / 7) * TAU
    const t = j / 4
    const rad = lerp(0.2, 0.012, Math.sqrt(t)) * (j ? 1 : 1.35)
    put(Math.cos(a) * rad, t * TREE_H * 0.96 - 0.3, Math.sin(a) * rad, t * 0.98 + 0.01, 0.015 + (i / 7) * 0.06, 0.75, Math.cos(a), 0.1, Math.sin(a))
    if (j < 4 && i < 7) {
      const k = j * 8 + i
      idx.push(k, k + 8, k + 1, k + 1, k + 8, k + 9)
    }
  }
  const whorls = 20
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1)
    const n = Math.round(lerp(7, 5, t))
    const turn = r() * TAU
    for (let b = 0; b < n; b++) {
      const a = turn + ((b + (r() - 0.5) * 0.5) / n) * TAU
      const len = (spread * Math.pow(1 - t, 0.74) + 0.3) * (0.78 + r() * 0.36)
      const y0 = lerp(0.95, TREE_H - 0.3, Math.pow(t, 0.9)) + (r() - 0.5) * 0.16
      const lift = lerp(-0.12, 0.62, t * t) + (r() - 0.5) * 0.16
      const sag = lerp(0.42, 0.1, t)
      const ca = Math.cos(a)
      const sa = Math.sin(a)
      const wide = len * 0.4 + 0.1
      const first = pos.length / 3
      for (let i = 0; i <= 2; i++) {
        const u = i / 2
        const d = u * len
        const y = y0 + d * lift - u * u * sag * len
        const half = wide * [0.75, 1.05, 0.7][i]
        for (const side of [-1, 0, 1]) {
          const x = ca * d - sa * side * half
          const z = sa * d + ca * side * half
          put(x, y - Math.abs(side) * half * 0.42, z, 0.02 + u * 0.95, 0.5625 + side * 0.41, lerp(0.55, 1.25, u) * lerp(0.9, 1.06, t), ca * 0.75 - sa * side * 0.35, 0.72, sa * 0.75 + ca * side * 0.35)
        }
      }
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        const k = first + i * 3 + j
        idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3)
      }
    }
  }
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI
    const [x, z] = [Math.cos(a) * 0.1, Math.sin(a) * 0.1]
    const k = put(-x, TREE_H - 0.62, -z, 0.45, 0.4, 0.95, -x, 0.2, -z)
    put(x, TREE_H - 0.62, z, 0.45, 0.72, 0.95, x, 0.2, z)
    put(-x * 0.2, TREE_H + 0.12, -z * 0.2, 0.97, 0.54, 1, -x, 0.4, -z)
    put(x * 0.2, TREE_H + 0.12, z * 0.2, 0.97, 0.58, 1, x, 0.4, z)
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}

const UNDERSIDE = 'if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.018,.032,.028), .82);'
const DITHER = 'float dither = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));'
const FOLIAGE_NORMAL = 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'

/* Two sculpted spruces up close; beyond that, camera-facing pictures of the same trees, lit with stored normals. */
function treeKit(renderer) {
  const map = boughTexture()
  const shapes = [spruceGeometry(21, 2.25), spruceGeometry(88, 1.75)]
  const near = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true })
  near.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = FUR_TIME
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float iGone; varying float vGone; uniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGone = iGone; float bend = length(position.xz)*.012+position.y*.004;
        transformed.y += sin(uTime*1.7+position.x*2.+position.z*3.)*bend; transformed.x += sin(uTime*1.1+position.y*.6)*bend;`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGone;')
      .replace('#include <map_fragment>', `${DITHER} if (dither < vGone) discard;\n#include <map_fragment>\n${UNDERSIDE}`)
      .replace('#include <normal_fragment_begin>', FOLIAGE_NORMAL)
  }

  const scene = new THREE.Scene()
  const mode = { value: 0 }
  const paint = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uMap: { value: map }, uMode: mode },
    vertexShader: 'attribute vec3 color; varying vec2 vP; varying vec3 vN; varying vec3 vC; void main(){ vP = uv; vC = color; vN = mat3(modelMatrix)*normal; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D uMap; uniform float uMode; varying vec2 vP; varying vec3 vN; varying vec3 vC;
      void main(){ vec4 diffuseColor = texture2D(uMap, vP); if (diffuseColor.a < .45) discard; ${UNDERSIDE}
        gl_FragColor = vec4(uMode < .5 ? diffuseColor.rgb*vC : normalize(vN)*.5+.5, 1.); }`,
  })
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(shapes[i % 2], paint)
    m.position.x = (i + 0.5) * TREE_W
    m.rotation.y = i * 1.9
    scene.add(m)
  }
  const cam = new THREE.OrthographicCamera(0, TREE_W * 4, TREE_H + 0.2, -0.3, 0.1, 40)
  cam.position.z = 20
  const looks = bakeTexture(renderer, 1024, 512, scene, cam, { srgb: true, samples: 4, clear: '#4c5f5c' })
  mode.value = 1
  const normals = bakeTexture(renderer, 1024, 512, scene, cam, { samples: 4, clear: '#80c0c0' })
  paint.dispose()

  const far = new THREE.MeshLambertMaterial({ map: looks.texture, alphaTest: 0.34, alphaToCoverage: true })
  far.onBeforeCompile = (sh) => {
    sh.uniforms.uNormals = { value: normals.texture }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 iSpot; attribute vec3 iLook; varying float vGone; varying vec3 vAcross; varying vec3 vToward;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vec2((uv.x+iLook.y)*.25, uv.y);')
      .replace('#include <begin_vertex>', `vGone = iLook.z; vToward = normalize(vec3(cameraPosition.x-iSpot.x, 0., cameraPosition.z-iSpot.z)); vAcross = vec3(vToward.z, 0., -vToward.x);
        vec3 transformed = iSpot.xyz + vAcross*position.x*iSpot.w + vec3(0., position.y*iLook.x, 0.);`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNormals; varying float vGone; varying vec3 vAcross; varying vec3 vToward;')
      .replace('#include <map_fragment>', `${DITHER} if (dither >= vGone) discard;\n#include <map_fragment>`)
      .replace('#include <normal_fragment_begin>', `float faceDirection = 1.; vec3 leaf = texture2D(uNormals, vMapUv).xyz*2.-1.;
        vec3 normal = normalize((viewMatrix*vec4(vAcross*leaf.x+vec3(0.,leaf.y,0.)+vToward*leaf.z, 0.)).xyz); vec3 nonPerturbedNormal = normal;`)
  }
  return { shapes, near, far, looks, normals }
}

/* trees: [{ p, k, tall, turn, kind }]. Each frame the closest are drawn in full, the rest as pictures. */
function plantForest(parent, kit, trees, near0, near1, reach) {
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const v = new THREE.Vector3()
  for (const t of trees) t.m = m.compose(t.p, q.setFromEuler(e.set(t.leanX || 0, t.turn, t.leanZ || 0)), v.set(t.k, t.k * t.tall, t.k)).toArray()
  const full = kit.shapes.map((shape, kind) => {
    const n = trees.filter((t) => t.kind === kind).length
    const g = new THREE.BufferGeometry()
    for (const [name, a] of Object.entries(shape.attributes)) g.setAttribute(name, a)
    g.setIndex(shape.index)
    const gone = new THREE.InstancedBufferAttribute(new Float32Array(n), 1)
    g.setAttribute('iGone', gone)
    const mesh = new THREE.InstancedMesh(g, kit.near, n)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = false
    parent.add(mesh)
    return { mesh, gone, n: 0 }
  })
  const fg = new THREE.InstancedBufferGeometry()
  const plane = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0)
  for (const [name, a] of Object.entries(plane.attributes)) fg.setAttribute(name, a)
  fg.setIndex(plane.index)
  const spot = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 4), 4)
  const look = new THREE.InstancedBufferAttribute(new Float32Array(trees.length * 3), 3)
  fg.setAttribute('iSpot', spot)
  fg.setAttribute('iLook', look)
  const pictures = new THREE.Mesh(fg, kit.far)
  pictures.renderOrder = 1
  pictures.frustumCulled = false
  parent.add(pictures)
  const eye0 = new THREE.Vector3(1e9, 0, 0)
  const dir0 = new THREE.Vector3()
  return (camera) => {
    const eye = camera.position
    camera.getWorldDirection(v).setY(0).normalize()
    if (eye.distanceToSquared(eye0) < 0.6 && v.dot(dir0) > 0.9996) return
    eye0.copy(eye)
    dir0.copy(v)
    let f = 0
    full.forEach((s) => { s.n = 0 })
    for (const t of trees) {
      const dx = t.p.x - eye.x
      const dz = t.p.z - eye.z
      const d = Math.hypot(dx, dz)
      if (d > reach) continue
      const front = dx * v.x + dz * v.z
      const gone = smooth(near0, near1, d)
      if (gone < 1 && front > -34) {
        const s = full[t.kind]
        s.mesh.instanceMatrix.array.set(t.m, s.n * 16)
        s.gone.array[s.n++] = gone
      }
      if (gone > 0 && front > d * 0.3) {
        spot.array.set([t.p.x, t.p.y - 0.3 * t.k * t.tall, t.p.z, TREE_W * t.k], f * 4)
        look.array.set([(TREE_H + 0.5) * t.k * t.tall, t.look, gone], f * 3)
        f++
      }
    }
    for (const s of full) {
      s.mesh.count = s.n
      s.mesh.instanceMatrix.needsUpdate = s.gone.needsUpdate = true
    }
    fg.instanceCount = f
    spot.needsUpdate = look.needsUpdate = true
  }
}

/* ---------- boulders: a rounded polyhedron with weathered faces; grain, cracks and snow come from the shader ---------- */

function boulderGeometry(seed) {
  const r = seeded(seed)
  const planes = Array.from({ length: 17 }, () => {
    const n = new THREE.Vector3(r() * 2 - 1, r() * 1.7 - 0.7, r() * 2 - 1).normalize()
    return { n, d: 0.72 + r() * 0.3 }
  })
  const src = new THREE.IcosahedronGeometry(1, 6)
  src.deleteAttribute('uv')
  src.deleteAttribute('normal')
  const g = mergeVertices(src, 1e-4)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize()
    let d = 1.18
    for (const { n, d: at } of planes) {
      const c = v.dot(n)
      if (c < 0.15) continue
      const h = at / c
      const k = Math.max(0.07 - Math.abs(d - h), 0) / 0.07
      d = Math.min(d, h) - k * k * 0.0175
    }
    d += (noise3(v.x * 2.3 + seed, v.y * 2.3, v.z * 2.3) - 0.5) * 0.2 + (noise3(v.x * 6 + seed, v.y * 6, v.z * 6) - 0.5) * 0.09
    p.setXYZ(i, v.x * d * 2, v.y * d * 1.62 + 0.72, v.z * d * 1.75)
  }
  g.computeVertexNormals()
  return g
}

const STONE = new THREE.MeshLambertMaterial({ color: '#ffffff' })
STONE.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vRock; varying float vTop;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vRock = position*length(instanceMatrix[0].xyz)+instanceMatrix[3].xyz*.37; vTop = normalize(mat3(instanceMatrix)*normal).y;
      #else
        vRock = position; vTop = normalize(mat3(modelMatrix)*normal).y;
      #endif`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vRock; varying float vTop;\n${NOISE_GLSL}${RELIEF_GLSL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      float broad = n31(vRock*.9), mid = n31(vRock*3.7), grit = n31(vRock*21.);
      float seam = abs(n31(vRock*vec3(1.1,2.6,1.1)+broad*2.)-.5), crack = smoothstep(.035,0.,seam)*.8;
      float cover = smoothstep(.4,.56, vTop+(mid-.5)*.42+(grit-.5)*.14);
      vec3 stone = mix(vec3(.12,.11,.125), vec3(.36,.33,.33), broad*.55+mid*.45)*(.7+.6*grit)*(1.-crack*.7);
      stone = mix(stone, vec3(.3,.27,.17), smoothstep(.62,.78,n31(vRock*2.1+9.))*.45);
      diffuseColor.rgb = mix(stone, vec3(.86,.89,.97), cover);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = bumped(normal, -vViewPosition, (mix(mid*.16+grit*.035-crack*.09, .13+mid*.03, cover))*smoothstep(75.,30.,vViewPosition.z));`)
}

function buildNature(renderer) {
  const peaks = bakePeaks(renderer)
  const relief = bakeSnow(renderer)
  const trees = treeKit(renderer)
  return {
    peaks: peaks.texture, snow: snowMaterial(relief.texture), trees, boulders: [3, 14, 59].map(boulderGeometry),
    dispose: () => [peaks, relief, trees.looks, trees.normals].forEach((t) => t.dispose()),
  }
}

function buildSky(peaks) {
  const g = new THREE.Group()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        a: { value: new THREE.Color('#241a78') }, b: { value: new THREE.Color('#7a45c9') },
        c: { value: new THREE.Color('#ff9a7a') }, d: { value: new THREE.Color(FOG) },
      },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform vec3 a,b,c,d; varying vec3 vD;
        float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        void main(){ vec3 v = normalize(vD); float y = v.y;
          vec3 k = mix(d, c, smoothstep(-.02,.09,y)); k = mix(k, b, smoothstep(.08,.34,y)); k = mix(k, a, smoothstep(.3,.75,y));
          float sun = max(0., dot(v, normalize(vec3(.32,.17,-1.))));
          k += vec3(1.,.62,.3)*pow(sun,24.)*.45; k = mix(k, vec3(1.,.95,.78), smoothstep(.9965,.9975,sun));
          vec2 cell = floor(vec2(atan(v.z,v.x)*90., y*120.)); k += step(.993,hash(cell))*smoothstep(.35,.7,y)*.8;
          gl_FragColor = vec4(k,1.);
          #include <colorspace_fragment>
        }`,
    }),
  )
  dome.renderOrder = -10
  g.add(dome)

  const across = 96
  const pos = []
  const uv = []
  const idx = []
  for (let j = 0; j <= 8; j++) for (let i = 0; i <= across; i++) {
    const az = (i / across) * TAU - Math.PI
    const el = lerp(PEAK_LOW, PEAK_HIGH, j / 8)
    pos.push(Math.cos(az) * Math.cos(el) * 900, Math.sin(el) * 900, Math.sin(az) * Math.cos(el) * 900)
    uv.push(i / across, j / 8)
    const a = j * (across + 1) + i
    if (i < across && j < 8) idx.push(a, a + 1, a + across + 1, a + 1, a + across + 2, a + across + 1)
  }
  const band = new THREE.BufferGeometry()
  band.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  band.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  band.setIndex(idx)
  const range = new THREE.Mesh(band, new THREE.MeshBasicMaterial({ map: peaks, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide }))
  range.frustumCulled = false
  range.renderOrder = -9
  g.add(range)
  return g
}

function buildSnowfall() {
  const n = 700
  const p = new Float32Array(n * 3)
  for (let i = 0; i < p.length; i++) p[i] = Math.random() * 70
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 600 } },
    vertexShader: `uniform float uT; uniform vec3 uCam; uniform float uScale; varying float vA;
      void main(){ vec3 q = position + vec3(sin(uT*.6+position.y)*1.5, -uT*5., cos(uT*.5+position.x)*1.5);
      q = mod(q-uCam, 70.) - 35. + uCam; vec4 m = viewMatrix*vec4(q,1.); vA = smoothstep(36.,20.,length(q-uCam))*smoothstep(1.,4.,-m.z);
      gl_PointSize = .16*uScale/max(.5,-m.z); gl_Position = projectionMatrix*m; }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord-.5); gl_FragColor = vec4(1.,1.,1., smoothstep(.5,.1,d)*vA*.85); }',
  })
  const pts = new THREE.Points(g, m)
  pts.frustumCulled = false
  return pts
}

/* ============================================================================
   COURSE BUILDER
============================================================================ */

function buildCourse(track, nature) {
  const g = new THREE.Group()
  const v = new THREE.Vector3()
  const rnd = seeded(4242)

  /* one continuous snow surface: groomed run in the middle, wind-shaped powder on both sides */
  const half = [0, 3, 6, 9, 11.5, 13.5, 15, 16.5, 18, 19.5, 21, 23, 25.5, 28.5, 32, 36, 40.5, 45.5, 51, 57, 63.5, 70, 77, 84]
  const xs = [...half.slice(1).reverse().map((x) => -x), ...half]
  const rows = Math.floor((S1 - S0) / 3)
  const across = xs.length
  const pos = []
  const uv = []
  const col = []
  const side = []
  const groom = []
  const idx = []
  const white = new THREE.Color('#f4f6ff')
  const blue = new THREE.Color('#dbe2ff')
  for (let i = 0; i <= rows; i++) {
    const s = Math.min(S1 - 0.1, S0 + i * 3)
    const { R } = track.frame(s, TMP_FRAME)
    const [rx, ry, rz] = [R.x, R.y, R.z]
    xs.forEach((x, j) => {
      track.point(s, x, profile(s, x), v)
      pos.push(v.x, v.y, v.z)
      uv.push(x / SNOW_TILE, s / SNOW_TILE)
      side.push(rx, ry, rz)
      const a = Math.abs(x)
      groom.push(1 - smooth(16, 19.5, a))
      TMP_C.copy(white).lerp(blue, clamp(noise3(s * 0.05, x * 0.07, 3) * 1.1 - 0.2 + smooth(14, 18, a) * (1 - smooth(18, 26, a)) * 0.5, 0, 1))
      col.push(TMP_C.r, TMP_C.g, TMP_C.b)
      if (i < rows && j < across - 1) {
        const k = i * across + j
        idx.push(k, k + 1, k + across, k + 1, k + across + 1, k + across)
      }
    })
  }
  const land = new THREE.BufferGeometry()
  for (const [name, list, n] of [['position', pos, 3], ['uv', uv, 2], ['color', col, 3], ['aSide', side, 3], ['aGroom', groom, 1]]) land.setAttribute(name, new THREE.Float32BufferAttribute(list, n))
  land.setIndex(idx)
  land.computeVertexNormals()
  const stretch = 50
  for (let from = 0; from < rows; from += stretch) {
    const to = Math.min(rows, from + stretch)
    const piece = new THREE.BufferGeometry()
    for (const [name, a] of Object.entries(land.attributes)) piece.setAttribute(name, a)
    piece.setIndex(idx.slice(from * (across - 1) * 6, to * (across - 1) * 6))
    const c = track.point(S0 + ((from + to) / 2) * 3, 0, 20)
    piece.boundingSphere = new THREE.Sphere(c, 0)
    for (let i = from * across; i < (to + 1) * across; i++) piece.boundingSphere.radius = Math.max(piece.boundingSphere.radius, c.distanceTo(v.fromBufferAttribute(land.attributes.position, i)))
    const mesh = new THREE.Mesh(piece, nature.snow)
    mesh.receiveShadow = true
    g.add(mesh)
  }

  /* forest and boulders */
  const mat4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const sc = new THREE.Vector3()
  const trees = []
  for (let tries = 0; trees.length < 2690 && tries < 12800; tries++) {
    const s = S0 + 10 + rnd() * (S1 - S0 - 40)
    const x = (rnd() > 0.5 ? 1 : -1) * (25.5 + Math.pow(rnd(), 1.25) * 56)
    if (noise3(s * 0.03 + 5, x * 0.045, 9) < 0.3 + rnd() * 0.2) continue
    const p = track.point(s, x, profile(s, x) - 0.12)
    trees.push({ p, s, k: 0.8 + rnd() * rnd() * 1.25, tall: 0.95 + rnd() * 0.4, turn: rnd() * TAU, kind: rnd() > 0.55 ? 1 : 0, leanX: (rnd() - 0.5) * 0.07, leanZ: (rnd() - 0.5) * 0.07 })
  }
  /* in riding order, so near trees are drawn first and hide the ones behind them cheaply */
  trees.sort((a, b) => a.s - b.s).forEach((t, i) => { t.look = t.kind + (i % 2) * 2 })
  const forest = plantForest(g, nature.trees, trees, 42, 54, 420)
  for (let from = S0 + 10, n = 0; from < S1 - 30; from += 200, n++) {
    const rocks = new THREE.InstancedMesh(nature.boulders[n % 3], STONE, 14)
    for (let i = 0; i < 14; i++) {
      const s = from + rnd() * 196
      const out = rnd()
      const x = (rnd() > 0.5 ? 1 : -1) * (23.5 + out * 44)
      const k = 0.45 + rnd() * (0.9 + out * 2.1)
      track.point(s, x, profile(s, x) - 0.75 * k, v)
      mat4.compose(v, q.setFromEuler(e.set((rnd() - 0.5) * 0.5, rnd() * TAU, (rnd() - 0.5) * 0.5)), sc.set(k * (0.85 + rnd() * 0.4), k * (0.8 + rnd() * 0.5), k))
      rocks.setMatrixAt(i, mat4)
    }
    rocks.castShadow = rocks.receiveShadow = true
    rocks.computeBoundingSphere()
    g.add(rocks)
  }

  /* neon edge markers */
  const count = Math.floor((FINISH + 40) / 16)
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.12, 2, 6).translate(0, 1, 0), solid('#2b2160'), count * 2)
  const bulb = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.27, 1).translate(0, 2.1, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), count * 2)
  for (let i = 0; i < count; i++) {
    for (const side of [0, 1]) {
      const s = i * 16 + 4
      const x = side ? 18.7 : -18.7
      mat4.compose(track.point(s, x, profile(s, x) - 0.1, v), track.quat(s, q), sc.set(1, 1, 1))
      const k = i * 2 + side
      post.setMatrixAt(k, mat4)
      bulb.setMatrixAt(k, mat4)
      bulb.setColorAt(k, TMP_C.set(side ? '#19d3ff' : '#ff2e88'))
    }
  }
  post.frustumCulled = bulb.frustumCulled = false
  g.add(post, bulb)

  /* a surface patch that hugs the slope */
  const patch = (s, x, w, len, lift, material, rows = 6, into = null) => {
    const pos = []
    const uv = []
    const idx = []
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= 4; j++) {
        const ps = s + (len * i) / rows
        const px = x + w * (j / 4 - 0.5)
        track.point(ps, px, profile(ps, px) + lift(i / rows), v)
        pos.push(v.x, v.y, v.z)
        uv.push(j / 4, i / rows)
        if (i < rows && j < 4) {
          const a = i * 5 + j
          idx.push(a, a + 1, a + 5, a + 1, a + 6, a + 5)
        }
      }
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    if (into) return into.push(geo)
    const m = new THREE.Mesh(geo, material)
    g.add(m)
    return m
  }

  const chevrons = (bg, fg, n) => canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = bg
    c.fillRect(0, 0, w, h)
    c.strokeStyle = fg
    c.lineWidth = 24
    c.lineJoin = 'miter'
    for (let i = -1; i <= n; i++) {
      const y = (i * h) / n
      c.beginPath()
      c.moveTo(w * 0.14, y + 84)
      c.lineTo(w * 0.5, y + 18)
      c.lineTo(w * 0.86, y + 84)
      c.stroke()
    }
  })

  /* ramps */
  const deckOf = (bg, fg) => {
    const map = chevrons(bg, fg, 2)
    map.wrapT = THREE.RepeatWrapping
    return new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.28, side: THREE.DoubleSide })
  }
  const decks = { kicker: deckOf('#4a63e8', '#ffe11a'), table: deckOf('#7a3cff', '#19d3ff'), hip: deckOf('#1f9e5a', '#f4ff8a') }
  const wallMat = solid('#2f2a8c', { side: THREE.DoubleSide })
  const lipMat = neon('#ffe11a', 0.8)
  for (const r of RAMPS) {
    const top = patch(r.s, r.x, r.w, r.len, (t) => rampHeight(r, r.s + t * r.len) + 0.05, decks[r.kind || 'kicker'], r.up ? 36 : 14)
    if (r.up) for (let i = 0, a = top.geometry.attributes.uv; i < a.count; i++) a.setY(i, a.getY(i) * 3)
    top.castShadow = top.receiveShadow = true
    const pos = []
    const quad = (a, b, c, d) => [a, b, c, b, d, c].forEach((p) => pos.push(p.x, p.y, p.z))
    const at = (s, x, h) => track.point(s, x, profile(s, x) + h)
    for (const sx of [-1, 1]) {
      const x = r.x + (sx * r.w) / 2
      const cuts = r.up ? 36 : 14
      for (let i = 0; i < cuts; i++) {
        const a = r.s + (r.len * i) / cuts
        const b = r.s + (r.len * (i + 1)) / cuts
        quad(at(a, x, -0.3), at(b, x, -0.3), at(a, x, rampHeight(r, a) + 0.05), at(b, x, rampHeight(r, b) + 0.05))
      }
    }
    const end = r.s + r.len
    for (let i = 0; i < 4; i++) {
      const x0 = r.x + r.w * (i / 4 - 0.5)
      const x1 = r.x + r.w * ((i + 1) / 4 - 0.5)
      quad(at(end, x0, -0.3), at(end, x1, -0.3), at(end, x0, rampHeight(r, end) + 0.05), at(end, x1, rampHeight(r, end) + 0.05))
    }
    const wg = new THREE.BufferGeometry()
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    wg.computeVertexNormals()
    const wall = new THREE.Mesh(wg, wallMat)
    wall.castShadow = true
    g.add(wall)
    const lip = new THREE.Mesh(new THREE.BoxGeometry(r.w, 0.22, 0.3), lipMat)
    track.point(lipOf(r), r.x, r.h + 0.1 + profile(end, r.x), lip.position)
    track.quat(lipOf(r), lip.quaternion)
    g.add(lip)
    for (const sx of [-1, 1]) {
      const flag = grp(g)
      const fx = r.x + sx * (r.w / 2 + 0.6)
      track.point(lipOf(r), fx, profile(r.s, fx), flag.position)
      track.quat(r.s, flag.quaternion)
      add(flag, GEO.tube, solid('#edf4ff'), [0, r.h * 0.5 + 1.4, 0], [0.08, r.h + 2.8, 0.08])
      add(flag, GEO.box, neon(sx < 0 ? '#ff2e88' : '#19d3ff', 0.7), [sx * 0.75, r.h + 2.1, 0], [1.4, 1.1, 0.06])
    }
  }

  /* speed pads */
  const padTex = chevrons('#ff2e88', '#fff3a8', 2)
  padTex.wrapT = THREE.RepeatWrapping
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, polygonOffset: true, polygonOffsetFactor: -4 })
  const padHalo = glow('#ff2e88', 0.3)
  const padGeos = []
  const haloGeos = []
  for (const p of PADS) {
    patch(p.s - 4, p.x, 5, 8, () => 0.1, padMat, 6, padGeos)
    patch(p.s - 5, p.x, 7, 10, () => 0.06, padHalo, 6, haloGeos)
  }
  g.add(new THREE.Mesh(mergeGeometries(haloGeos), padHalo), new THREE.Mesh(mergeGeometries(padGeos), padMat))

  /* boost rings */
  const ringGeo = new THREE.TorusGeometry(3.3, 0.24, 8, 30)
  const haloGeo = new THREE.TorusGeometry(3.3, 0.75, 8, 30)
  const rings = RINGS.map((r, i) => {
    const holder = grp(g)
    track.point(r.s, r.x, r.h, holder.position)
    track.quat(r.s, holder.quaternion)
    const c = i % 2 ? '#19d3ff' : '#ffe11a'
    holder.add(new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: c, transparent: true })))
    holder.add(new THREE.Mesh(haloGeo, glow(c, 0.24)))
    return { ...r, mesh: holder, taken: 0 }
  })

  /* rails */
  const railMat = neon('#5fe4ff', 0.6)
  const legMat = solid('#2b2160')
  const tube = (r, from, to, radius, material, lift = 0, sides = 6) => {
    const pts = []
    for (let i = 0; i <= 12; i++) {
      const s = lerp(from, to, i / 12)
      pts.push(track.point(s, railX(r, s), railH(r, s) + lift))
    }
    const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, radius, sides), material)
    m.castShadow = true
    g.add(m)
    return m
  }
  const bow = ['#ff2e88', '#ff6a1a', '#ffe11a', '#9dff2e', '#19d3ff', '#c58bff'].map((c) => neon(c, 0.65))
  const bark = solid('#6b4a34')
  const wood = solid('#d9b483')
  const drift = solid('#f1f5ff')
  for (const r of RAILS) {
    if (r.kind === 'log') {
      tube(r, r.a, r.b, 0.62, bark, -0.62, 9)
      tube(r, r.a + 2, r.b - 2, 0.4, drift, -0.36, 7)
      for (const [s, turn] of [[r.a, 0], [r.b, Math.PI]]) {
        const cap = new THREE.Mesh(new THREE.CircleGeometry(0.62, 12), wood)
        track.point(s, railX(r, s), r.h - 0.62, cap.position)
        track.quat(s, cap.quaternion).multiply(q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn))
        g.add(cap)
      }
      /* broken branches */
      for (let s = r.a + 6; s < r.b - 4; s += 7.5) {
        const k = Math.round(s) % 2 ? 1 : -1
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.13, 1.3, 5).translate(0, 0.65, 0), bark)
        track.point(s, railX(r, s) + k * 0.45, r.h - 0.75, twig.position)
        track.quat(s, twig.quaternion).multiply(q.setFromEuler(e.set(0.4, 0, -k * 1.15)))
        g.add(twig)
      }
      continue
    }
    if (r.kind === 'box') {
      const len = r.b - r.a
      const mid = (r.a + r.b) / 2
      for (let i = 0; i < 8; i++) {
        const s = r.a + (len * (i + 0.5)) / 8
        for (const [w, h, y, x, m] of [[2.5, r.h - 0.12, (r.h - 0.12) / 2, 0, i % 2 ? legMat : solid('#3a2790')], [2.7, 0.12, r.h - 0.06, 0, drift], [0.14, 0.16, r.h - 0.05, 1.36, railMat], [0.14, 0.16, r.h - 0.05, -1.36, railMat]]) {
          const part = new THREE.Mesh(new THREE.BoxGeometry(w, h, len / 8 + 0.25), m)
          track.point(s, r.x0 + x, y, part.position)
          track.quat(s, part.quaternion)
          g.add(part)
        }
      }
      patch(mid - len / 2 - 2.6, r.x0, 2.5, 2.7, (t) => t * r.h, decks.kicker, 3)
      continue
    }
    if (r.kind === 'rainbow') {
      for (let i = 0; i < 6; i++) tube(r, lerp(r.a, r.b, i / 6), lerp(r.a, r.b, (i + 1) / 6), 0.2, bow[i], -0.14)
    } else tube(r, r.a, r.b, 0.17, railMat, -0.14)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 2.2), r.kind === 'rainbow' ? bow[0] : railMat)
    track.point(r.a - 0.8, r.x0, r.h * 0.5, foot.position)
    track.quat(r.a, foot.quaternion).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.75))
    g.add(foot)
    for (let s = r.a + 1; s < r.b; s += 9) {
      const h = railH(r, s)
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.18), legMat)
      track.point(s, railX(r, s), h / 2 - 0.2, leg.position)
      track.quat(s, leg.quaternion)
      g.add(leg)
    }
  }

  /* half-pipe coping: a bright line along each rim, and flags where the wall is tall enough to launch from */
  for (const p of PIPES) {
    for (const side of [-1, 1]) {
      const pts = []
      for (let s = p.a; s <= p.b; s += 6) pts.push(track.point(s, side * 16.4, profile(s, side * 16.4) + 0.1))
      const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.13, 5), neon(side < 0 ? '#ff2e88' : '#19d3ff', 0.8))
      g.add(line)
    }
  }

  /* rollers are white on white, so the crew sprays a dye line over every crest */
  const dye = ['#ff2e88', '#19d3ff'].map((color) => new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -3 }))
  for (const r of ROLLERS) {
    for (let i = 0; i < r.n; i++) {
      const crest = r.s + (i + 0.5) * r.gap
      patch(crest - 0.4, 0, 26, 0.8, () => 0.06, dye[i % 2])
      for (const side of [-1, 1]) patch(crest - 3.4, side * 12.6, 0.8, 6.8, () => 0.06, dye[i % 2])
    }
  }

  /* things standing on the run: each is one mesh, so it can burst, roll or vanish on its own */
  const craft = new THREE.MeshLambertMaterial({ vertexColors: true })
  const single = (parts) => {
    const m = bakeMeshes(parts.map(([geo, color, x, y, z, rx = 0, ry = 0, rz = 0]) => {
      const p = new THREE.Mesh(geo, solid(color))
      p.position.set(x, y, z)
      p.rotation.set(rx, ry, rz)
      return p
    }), false)
    m.material = craft
    return m
  }
  const orb = (r, squash = 1) => new THREE.SphereGeometry(r, 20, 14).scale(1, squash, 1)
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d)
  const make = {
    rock: (o) => new THREE.Mesh(nature.boulders[Math.round(o.s) % 3], STONE),
    tree: () => new THREE.Mesh(nature.trees.shapes[0], nature.trees.near),
    fence: () => single([
      ...[-4, -1.35, 1.35, 4].map((x) => [box(0.24, 1.75, 0.24), '#5a3d28', x, 0.75, -0.14]),
      ...[0.4, 0.85, 1.3].flatMap((y, i) => [-2.7, 0, 2.7].map((x, k) => [box(2.66, 0.32, 0.1), (i + k) % 2 ? '#f4f6ff' : '#e2321f', x, y, 0.02, 0, 0, (k - 1) * 0.012 * (i - 1)])),
      ...[-4, -1.35, 1.35, 4].map((x) => [orb(0.2, 0.55), '#ffffff', x, 1.66, -0.14]),
    ]),
    snowman: (o) => single([
      [orb(0.78, 0.9), '#f3f6ff', 0, 0.62, 0], [orb(0.56, 0.93), '#f7f9ff', 0, 1.62, 0], [orb(0.39), '#ffffff', 0, 2.38, 0],
      [new THREE.ConeGeometry(0.075, 0.46, 9), '#ff7a1f', 0, 2.36, 0.56, Math.PI / 2],
      ...[-0.14, 0.14].map((x) => [orb(0.05), '#15161d', x, 2.5, 0.35]), ...[1.4, 1.62, 1.84].map((y) => [orb(0.055), '#15161d', 0, y, 0.53]),
      [new THREE.TorusGeometry(0.4, 0.1, 8, 18), ['#ff2e88', '#19d3ff', '#9dff2e'][Math.round(o.s) % 3], 0, 2.06, 0, Math.PI / 2],
      [new THREE.CylinderGeometry(0.3, 0.32, 0.42, 14), '#1d1f2b', 0, 2.88, -0.03, -0.08], [new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), '#1d1f2b', 0, 2.68, -0.01, -0.08],
      [new THREE.CylinderGeometry(0.025, 0.045, 1.1, 5), '#5a3d28', 0.92, 1.9, 0, 0, 0, -1.1], [new THREE.CylinderGeometry(0.025, 0.045, 1.1, 5), '#5a3d28', -0.92, 1.9, 0, 0, 0, 1.1],
    ]),
    ball: () => {
      const geo = new THREE.IcosahedronGeometry(2, 9)
      const p = geo.attributes.position
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i)
        v.multiplyScalar(1 + (noise3(v.x * 1.3 + 9, v.y * 1.3 + 9, v.z * 1.3 + 9) - 0.5) * 0.16 + (noise3(v.x * 4 + 9, v.y * 4 + 9, v.z * 4 + 9) - 0.5) * 0.07)
        p.setXYZ(i, v.x, v.y, v.z)
      }
      const round = mergeVertices(geo.deleteAttribute('normal').deleteAttribute('uv'), 0.001)
      round.computeVertexNormals()
      const m = single([[round, '#ffffff', 0, 0, 0]])
      const c = m.geometry.attributes.color
      const at = m.geometry.attributes.position
      for (let i = 0; i < c.count; i++) {
        const k = 0.8 + noise3(at.getX(i) * 2.2 + 9, at.getY(i) * 2.2 + 9, at.getZ(i) * 2.2 + 9) * 0.22
        c.setXYZ(i, k * 0.97, k * 0.985, 1.02 * Math.sqrt(k))
      }
      return m
    },
    gate: (o) => single([-1, 1].flatMap((side) => {
      const c = o.s % 36 < 18 ? '#ff2e88' : '#19d3ff'
      return [
        [new THREE.CylinderGeometry(0.07, 0.07, 3.1, 7), '#f1f3f6', side * 3.2, 1.4, 0],
        [box(1.1, 1.25, 0.05), c, side * 3.8, 2.1, 0], [box(1.1, 0.16, 0.06), '#ffffff', side * 3.8, 2.1, 0], [orb(0.13), c, side * 3.2, 3, 0],
      ]
    })),
  }
  const hazards = OBSTACLES.map((o) => {
    const m = make[o.kind](o)
    if (o.kind === 'fence' || o.kind === 'snowman' || o.kind === 'gate') track.quat(o.s, m.quaternion)
    else m.rotation.y = o.s
    track.point(o.s, o.x, profile(o.s, o.x) + ({ ball: 1.85, rock: -0.2, tree: -0.2 }[o.kind] || 0), m.position)
    if (o.kind === 'tree') m.scale.setScalar(0.72)
    m.castShadow = m.receiveShadow = m.userData.live = true
    g.add(m)
    return { ...o, mesh: m, spin: new THREE.Quaternion(), passed: false }
  })

  /* arches and banners */
  const banner = (text, bg, fg, checker) => new THREE.MeshBasicMaterial({
    map: canvasTexture(1024, 160, (c, w, h) => {
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
      if (checker) {
        for (let x = 0; x < 32; x++) for (let y = 0; y < 5; y++) {
          c.fillStyle = (x + y) % 2 ? '#ffffff' : '#170f3d'
          c.fillRect(x * 32, y * 32, 32, 32)
        }
        c.fillStyle = bg
        c.fillRect(250, 0, 524, h)
      }
      c.fillStyle = fg
      c.font = 'italic 124px Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, w / 2, h / 2 + 8, checker ? 480 : 960)
    }),
  })
  const arch = (s, material, color) => {
    const a = grp(g)
    track.point(s, 0, 0, a.position)
    track.quat(s, a.quaternion)
    for (const sx of [-1, 1]) {
      add(a, GEO.box, solid('#2b2160'), [sx * 18.5, 9, 0], [1.6, 23, 1.6])
      add(a, GEO.box, neon(color, 0.9), [sx * 18.5, 9, 0.75], [0.5, 22, 0.3])
    }
    add(a, GEO.box, solid('#2b2160'), [0, 18.5, 0], [38.6, 5.2, 1])
    const face = new THREE.Mesh(new THREE.PlaneGeometry(36, 4.6), material)
    face.position.set(0, 18.5, 0.56)
    a.add(face)
    const rear = face.clone()
    rear.rotation.y = Math.PI
    rear.position.z = -0.56
    a.add(rear)
    return a
  }
  arch(6, banner('WILDBEAST TRICKY', '#ff2e88', '#ffe11a'), '#ffe11a')
  arch(650, banner('GO BIG', '#19d3ff', '#170f3d'), '#19d3ff')
  arch(1050, banner('GET WILD', '#9dff2e', '#170f3d'), '#9dff2e')
  arch(1432, banner('HALFWAY', '#ffe11a', '#170f3d'), '#ffe11a')
  arch(1980, banner('HALF-PIPE', '#c58bff', '#170f3d'), '#c58bff')
  arch(2378, banner('GO BIG', '#19d3ff', '#170f3d'), '#19d3ff')
  arch(2838, banner('LAST JUMP', '#ff2e88', '#ffe11a'), '#ff2e88')
  arch(FINISH, banner('FINISH', '#ff6a1a', '#ffffff', true), '#ff6a1a')
  const check = canvasTexture(256, 64, (c) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      c.fillStyle = (x + y) % 2 ? '#ffffff' : '#170f3d'
      c.fillRect(x * 16, y * 16, 16, 16)
    }
  })
  patch(FINISH - 3, 0, 34, 6, () => 0.09, new THREE.MeshBasicMaterial({ map: check, polygonOffset: true, polygonOffsetFactor: -4 }))

  /* start gate */
  const gate = grp(g)
  track.point(2.6, 0, 0, gate.position)
  track.quat(2.6, gate.quaternion)
  for (const x of [-7.5, -2.5, 2.5, 7.5]) add(gate, GEO.box, neon('#ff6a1a', 0.7), [x, 0.7, 0], [3.6, 0.35, 0.2])

  /* crowd: rows of people facing the course at the start and the finish */
  const spots = []
  for (const [from, to] of [[-16, 34], [FINISH - 74, FINISH + 58]]) {
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        for (let s = from + row * 0.7; s < to; s += 1.7) {
          if (rnd() < 0.3 + row * 0.08 || Math.abs(s - FINISH) < 1.6 || Math.abs(s - 6) < 1.6) continue
          const x = side * (20.2 + row * 1.5 + rnd() * 0.5)
          const f = track.frame(s, TMP_FRAME).R
          const face = Math.atan2(-side * f.x, -side * f.z)
          const child = rnd() < 0.1
          spots.push({
            position: track.point(s + rnd() * 0.5, x, profile(s, x) - 0.05), turn: face + (rnd() - 0.5) * 0.7, kind: (Math.floor(rnd() * 3) * 2 + Math.floor(s / 24) + (side > 0 ? 7 : 5) + 100) % FOLK_KINDS,
            group: `${side}:${Math.floor(s / 24)}`, size: (child ? 0.78 : 1.06) + rnd() * 0.14, girth: 0.95 + rnd() * 0.17,
          })
        }
      }
    }
  }
  /* and around the podium */
  const watch = (toward, x, y, group) => {
    const position = track.point(PODIUM_S + toward, x, Math.max(y, y > 0 ? 0 : profile(PODIUM_S + toward, x)) - 0.05)
    track.point(PODIUM_S + 1, x * 0.12, 1, v)
    spots.push({
      position, turn: Math.atan2(v.x - position.x, v.z - position.z) + (rnd() - 0.5) * 0.5, kind: Math.floor(rnd() * FOLK_KINDS),
      group, size: 1.04 + rnd() * 0.16, girth: 0.95 + rnd() * 0.17,
    })
  }
  for (const side of [-1, 1]) {
    for (let row = 0; row < STANDS.rows; row++) for (let at = STANDS.from + 0.4; at < STANDS.to; at += 0.78) {
      if (rnd() > 0.1) watch(at + rnd() * 0.25, side * (STANDS.x + row * STANDS.deep + 0.1 + rnd() * 0.2), STANDS.base + row * STANDS.rise, `stand${side}`)
    }
    /* the nearer to the camera, the closer to the middle they may stand without hiding anyone */
    for (let at = 6.4; at < 11.4; at += 0.95) for (let n = 0; n < 2; n++) {
      if (rnd() > 0.14) watch(at + rnd() * 0.5, side * (7.4 - at * 0.27 + n * 0.8 + rnd() * 0.25), 0, `front${side}`)
    }
  }
  const cheer = buildCrowd(g, spots, rnd)

  const stage = buildStage(g, track)

  gate.children.forEach((m) => { m.userData.live = true })
  g.updateMatrixWorld(true)
  const buckets = new Map()
  g.traverse((o) => {
    if (!bakeable(o)) return
    o.geometry.computeBoundingSphere()
    const z = v.copy(o.geometry.boundingSphere.center).applyMatrix4(o.matrixWorld).z
    const key = Math.floor(z / 170)
    if (!buckets.has(key)) buckets.set(key, [])
    buckets.get(key).push(o)
  })
  for (const list of buckets.values()) {
    g.add(bakeMeshes(list, true))
    list.forEach((m) => m.removeFromParent())
  }

  /* anything past the fog is skipped entirely */
  const cull = []
  g.updateMatrixWorld(true)
  g.traverse((o) => {
    if (!o.isMesh || o.frustumCulled === false || o.material === PEOPLE) return
    if (o.isInstancedMesh) cull.push({ o, c: o.boundingSphere.center.clone(), r: o.boundingSphere.radius })
    else {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
      const b = o.geometry.boundingSphere
      if (b.radius < 400) cull.push({ o, c: b.center.clone().applyMatrix4(o.matrixWorld), r: b.radius })
    }
  })
  const layerCull = (eye) => { for (const k of cull) k.o.layers.set(k.c.distanceTo(eye) - k.r > 400 ? 1 : 0) }
  return { group: g, rings, hazards, gate, stage, padTex, cheer, layerCull, forest }
}

function nameTag(def) {
  const t = canvasTexture(256, 64, (c, w, h) => {
    c.font = 'italic 46px Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineWidth = 9
    c.strokeStyle = '#170f3d'
    c.lineJoin = 'round'
    c.strokeText(def.name.toUpperCase(), w / 2, h / 2)
    c.fillStyle = def.color
    c.fillText(def.name.toUpperCase(), w / 2, h / 2)
  })
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }))
  s.scale.set(3.6, 0.9, 1)
  s.position.y = 3.9
  return s
}

/* ============================================================================
   GAME ENGINE
============================================================================ */

const NO_INPUT = { steer: 0, tuck: false, brake: false, jump: false, boost: false, wild: false, spin: 0, flip: 0, jumpHit: false, boostHit: false }

/* Tricks are always filmed from behind, so the run ahead stays in view. The camera steps in and a little
   to one side (radians from straight behind), looking past the rider down the hill.
   face turns the body out of its sideways stance towards the camera during a signature trick. */
const LOOK_AHEAD = 6
const FLAIR = { from: 0.2, to: 0.42, dist: 6.2, rise: 2.9, look: 0.3 }
const SHOTS = {
  pip: { from: 0.3, to: 0.5, dist: 5.8, rise: 2.9, look: 0.3, face: 0 },
  rusty: { from: 0.25, to: 0.45, dist: 6, rise: 2.9, look: 0.4, face: -0.9 },
  blaze: { from: 0.25, to: 0.45, dist: 6.8, rise: 3.2, look: 0.9, face: -0.9 },
  tank: { from: 0.25, to: 0.45, dist: 6.6, rise: 3.1, look: 0.8, face: -0.9 },
}

class Game {
  constructor(host, cb) {
    this.host = host
    this.cb = cb
    this.mode = 'menu'
    this.phase = 'menu'
    this.time = 0
    this.paused = false
    this.held = {}
    this.hits = {}
    this.stick = { x: 0, y: 0 }
    this.cruise = false
    this.selected = 0
    this.selectT = 0
    this.riders = []
    this.shake = 0
    this.hudT = 0
    this.fpsAcc = 0
    this.fpsN = 0
    this.furCap = FUR_LAYERS

    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' })
    this.renderer = r
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75)
    r.setPixelRatio(this.pixelRatio)
    r.shadowMap.enabled = true
    r.shadowMap.type = THREE.PCFShadowMap
    r.toneMapping = THREE.NeutralToneMapping
    r.toneMappingExposure = 1
    r.domElement.style.cssText = 'display:block;width:100%;height:100%'
    host.appendChild(r.domElement)

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1600)
    this.cam = { x: 0, h: 0, dist: 9, fov: 62, look: 0 }
    this.track = new Track()
    this.nature = buildNature(r)
    this.buildReflections()
    this.buildRaceScene()
    this.buildMenuScene()

    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    this.last = performance.now()
    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)
  }

  /* the sky, blurred into an environment map, lights eyes, goggles, boards and fabric */
  buildReflections() {
    const sc = new THREE.Scene()
    sc.add(buildSky(this.nature.peaks))
    const pm = new THREE.PMREMGenerator(this.renderer)
    this.env = pm.fromScene(sc, 0.015, 1, 2000)
    pm.dispose()
    GEAR.envMap = PEOPLE.envMap = this.env.texture
    PEOPLE.needsUpdate = true
  }

  lights(scene) {
    scene.add(new THREE.HemisphereLight('#e2e4ff', '#bda6ea', 2.1))
    const sun = new THREE.DirectionalLight('#ffe2bf', 2.3)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    const c = sun.shadow.camera
    c.left = c.bottom = -46
    c.right = c.top = 46
    c.near = 1
    c.far = 190
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.06
    scene.add(sun, sun.target)
    return sun
  }

  buildRaceScene() {
    const sc = new THREE.Scene()
    this.scene = sc
    sc.fog = new THREE.Fog(FOG, 90, 430)
    this.sky = buildSky(this.nature.peaks)
    this.snowfall = buildSnowfall()
    this.sun = this.lights(sc)
    this.course = buildCourse(this.track, this.nature)
    this.snow = new Particles(1500, false)
    this.spark = new Particles(2200, true)
    sc.add(this.sky, this.snowfall, this.course.group, this.snow.points, this.spark.points)

    this.waves = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.72, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffb300', transparent: true, depthWrite: false, side: THREE.DoubleSide }))
      m.visible = false
      m.userData.t = 1
      sc.add(m)
      return m
    })

    const blobGeo = new THREE.CircleGeometry(1.1, 18).rotateX(-Math.PI / 2)
    this.riders = ANIMALS.map((def, id) => {
      const rig = buildAnimal(def)
      sc.add(rig.root)
      const tag = nameTag(def)
      rig.root.add(tag)
      const blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ color: '#2a1f6a', transparent: true, opacity: 0.4, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }))
      const trail = new Trail()
      sc.add(blob, trail.mesh)
      return { id, def, rig, tag, blob, trail, fx: def.fx.map((c) => new THREE.Color(c)), frame: newFrame() }
    })
    this.goldSpark = new THREE.Color('#ffc63a')
    this.white = new THREE.Color('#ffffff')
    this.fire = ['#ffe11a', '#ff8a1f', '#ff4a1a'].map((c) => new THREE.Color(c))
    this.cyan = ['#19d3ff', '#9df3ff', '#ffffff'].map((c) => new THREE.Color(c))
  }

  buildMenuScene() {
    const sc = new THREE.Scene()
    this.menuScene = sc
    sc.fog = new THREE.Fog(FOG, 40, 230)
    this.menuSky = buildSky(this.nature.peaks)
    sc.add(this.menuSky)
    const sun = this.lights(sc)
    sun.position.set(-26, 46, 40)
    /* a snowy clearing with forested hills behind it */
    const rise = (x, z) => {
      const back = smooth(9, 70, Math.hypot(x * 0.45, Math.min(0, z + 2)))
      return back * (3 + 11 * noise3(x * 0.021 + 3, z * 0.021, 2)) + (noise3(x * 0.16, z * 0.16, 5) - 0.5) * 0.7 * smooth(5, 14, -z)
    }
    const ground = new THREE.PlaneGeometry(300, 250, 110, 92).rotateX(-Math.PI / 2).translate(0, 0, -65)
    const gp = ground.attributes.position
    const tone = new Float32Array(gp.count * 3)
    const shade = new THREE.Color('#dbe2ff')
    for (let i = 0; i < gp.count; i++) {
      const [x, z] = [gp.getX(i), gp.getZ(i)]
      gp.setY(i, rise(x, z))
      ground.attributes.uv.setXY(i, x / SNOW_TILE, z / SNOW_TILE)
      TMP_C.set('#f4f6ff').lerp(shade, noise3(x * 0.06, z * 0.06, 4)).toArray(tone, i * 3)
    }
    ground.setAttribute('color', new THREE.BufferAttribute(tone, 3))
    ground.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(gp.count * 3).map((_, i) => (i % 3 ? 0 : 1)), 3))
    ground.setAttribute('aGroom', new THREE.BufferAttribute(new Float32Array(gp.count), 1))
    ground.computeVertexNormals()
    const snow = new THREE.Mesh(ground, this.nature.snow)
    snow.receiveShadow = true
    sc.add(snow)
    const rnd = seeded(31)
    const trees = []
    for (let i = 0; i < 170; i++) {
      const x = (rnd() - 0.5) * 170
      const z = -13 - Math.pow(rnd(), 1.4) * 100 - Math.abs(x) * 0.05
      const kind = rnd() > 0.55 ? 1 : 0
      trees.push({ p: new THREE.Vector3(x, rise(x, z) - 0.1, z), k: 0.85 + rnd() * 0.85, tall: 1 + rnd() * 0.35, turn: rnd() * TAU, kind, look: kind + (i % 2) * 2 })
    }
    trees.sort((a, b) => b.p.z - a.p.z)
    this.menuForest = plantForest(sc, this.nature.trees, trees, 33, 39, 260)
    ;[[-10.5, -5, 1.1], [-12.6, -7.5, 0.6], [11.5, -6, 0.9], [15, -11, 1.7]].forEach(([x, z, k], i) => {
      const b = new THREE.Mesh(this.nature.boulders[i % 3], STONE)
      b.position.set(x, rise(x, z) - 0.4 * k, z)
      b.rotation.y = i * 2.1
      b.scale.setScalar(k)
      b.castShadow = b.receiveShadow = true
      sc.add(b)
    })
    this.menuSpark = new Particles(700, true)
    sc.add(this.menuSpark.points)
    this.menuRigs = ANIMALS.map((def, i) => {
      const rig = buildAnimal(def)
      const x = (i - 1.5) * 4.1
      const stage = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.4, 10), solid('#2f2478'))
      stage.position.set(x, 0.2, 0)
      stage.receiveShadow = true
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.74, 1.74, 0.1, 10), neon(def.color, 0.8))
      rim.position.set(x, 0.42, 0)
      sc.add(rig.root, stage, rim)
      return { rig, x, z: 0, stage, rim, sel: 0, fx: def.fx.map((c) => new THREE.Color(c)) }
    })
  }

  /* ---------- public API used by React ---------- */

  select(i) {
    this.selected = i
    this.selectT = 0
  }

  toMenu() {
    this.mode = this.phase = 'menu'
    this.paused = false
    sound.stopRace()
    sound.ride({})
  }

  startRace(i) {
    this.selected = i
    this.mode = 'race'
    this.phase = 'countdown'
    this.paused = false
    this.count = 4.1
    this.lastBeep = 4
    this.raceTime = 0
    this.endT = 0
    this.held = {}
    this.hits = {}
    this.shake = 0
    this.results = null
    this.course.stage.show(null)
    this.riders.forEach((r) => r.rig.root.scale.setScalar(1))
    this.snow.clear()
    this.spark.clear()
    const others = [0, 1, 2, 3].filter((k) => k !== i)
    for (let k = others.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1))
      ;[others[k], others[j]] = [others[j], others[k]]
    }
    const lanes = { [i]: -2.5, [others[0]]: -7.5, [others[1]]: 2.5, [others[2]]: 7.5 }
    const pace = { [i]: 0, [others[0]]: 4, [others[1]]: 2.6, [others[2]]: 1.2 }
    this.riders.forEach((r) => {
      Object.assign(r, {
        isPlayer: r.id === i, s: 0, x: lanes[r.id], v: 0, vx: 0, h: 0, vy: 0, state: 'ground', charge: 0, charging: false,
        spin: 0, flip: 0, spinRate: 0, flipRate: 0, grabT: 0, grabN: 0, uberT: -1, uberOut: -1, uberSet: 0, slam: false, tricks: [], rail: null, railD: 0, ramp: null,
        letters: 0, wildT: 0, boost: 40, boosting: false, padT: 0, score: 0, bestTrick: 0, crashT: 0, safeT: 0, slowT: 0, pushV: 0, wobT: 0,
        shoveCd: 0, chain: 0, chainT: 0, finished: false, finishTime: 0, lean: 0, steer: 0, pitch: 0, tuckV: 0, visH: 0,
        chargeV: 0, squash: 0, squashV: 0, pop: 0, spinV: 0, flipV: 0, lastSpin: 0, lastFlip: 0, grabKind: -1, grabAge: 9, grabV: 0, slide: 0, hitT: 0, hitDir: 1, frost: 0, revert: 0, tumble: 0, airV: 0, uberV: -1, uberC: -1, uberO: 0, uberHeld: false, uberFade: 0,
        pace: pace[r.id], lane: lanes[r.id], bank: 0, lastS: 0, mood: Math.random() * 10, railWish: null, airT: 0, sprayT: 0,
      })
      r.tag.visible = false
      r.rig.aura.visible = false
      this.place(r, 0)
      r.trail.reset(r.rig.root.position)
    })
    this.player = this.riders[i]
    this.course.rings.forEach((g) => { g.taken = 0; g.mesh.visible = true; g.mesh.scale.setScalar(1) })
    this.course.hazards.forEach((h) => { h.mesh.visible = true; h.passed = false })
    this.gates = 0
    this.waves.forEach((w) => { w.visible = false; w.userData.t = 1 })
    this.course.gate.visible = true
    Object.assign(this.cam, { x: this.player.x, h: 0, dist: 9, fov: 62, look: this.player.x, show: 0, star: 0, flair: 0, orbit: 0, side: 1 })
    sound.startRace()
    this.cb.onPhase('countdown')
  }

  setPaused(p) {
    if (this.mode !== 'race' || this.phase === 'podium') return
    this.paused = p
    this.held = {}
    this.hits = {}
    sound.hold(p)
  }

  press(name, down) {
    if (down && !this.held[name]) this.hits[name] = true
    if (name === 'boost' && down !== !!this.held.boost) {
      /* one tap keeps the boost running, a long press lasts as long as it is held */
      const now = performance.now()
      if (down) {
        this.cruise = !this.cruise
        this.boostAt = now
      } else if (now - this.boostAt > 350) this.cruise = false
    }
    this.held[name] = down
  }

  /* thumb stick, both axes from -1 to 1 */
  steer(x, y) {
    this.stick.x = x
    this.stick.y = y
  }
  releaseAll() {
    this.held = {}
    this.hits = {}
    this.cruise = false
    this.steer(0, 0)
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    this.ro.disconnect()
    sound.ride({})
    for (const sc of [this.scene, this.menuScene]) {
      sc.traverse((o) => {
        if (o.geometry && !Object.values(GEO).includes(o.geometry) && !Object.values(BOARDS).includes(o.geometry)) o.geometry.dispose()
        if (o.material) {
          o.material.map?.dispose()
          o.material.dispose()
        }
        o.skeleton?.dispose()
      })
    }
    this.env.dispose()
    this.nature.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    this.w = w
    this.h = h
    this.renderer.setPixelRatio(this.pixelRatio)
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
  }

  /* ---------- main loop ---------- */

  tick(now) {
    this.raf = requestAnimationFrame(this.tick)
    const raw = (now - this.last) / 1000
    this.last = now
    this.adaptQuality(raw)
    this.advance(clamp(raw, 0, 0.1))
    this.render()
  }

  adaptQuality(raw) {
    if (raw > 0.2) return
    this.fpsAcc += raw
    if (++this.fpsN < 90) return
    const avg = this.fpsAcc / this.fpsN
    this.fpsAcc = this.fpsN = 0
    if (this.qualityLocked) return
    if (this.lastDrop && avg > this.lastDrop.avg * 0.92) {
      /* fewer pixels did not help, so the limit is elsewhere: restore sharpness and stop */
      this.pixelRatio = this.lastDrop.ratio
      this.furCap = FUR_LAYERS
      this.qualityLocked = true
      this.resize()
      return
    }
    this.lastDrop = null
    if (avg > 0.021 && this.pixelRatio > 0.75) {
      this.lastDrop = { avg, ratio: this.pixelRatio }
      this.pixelRatio = Math.max(0.75, this.pixelRatio * 0.82)
      this.furCap = FUR_LAYERS / 2
      this.resize()
    }
  }

  advance(dt) {
    if (this.paused) return
    if (this.mode !== 'menu') {
      /* the signature trick takes over the camera */
      const p = this.player
      const on = this.phase === 'race' && p.uberT >= 0 && p.uberOut < 0
      this.cam.star = damp(this.cam.star, on ? 1 : 0, on ? 9.5 : 7, dt)
      if (!on && this.cam.star < 0.004) this.cam.star = 0
    }
    this.time += dt
    if (this.mode === 'menu') {
      this.updateMenu(dt)
      return
    }
    const n = Math.max(1, Math.ceil(dt / (1 / 60)))
    for (let i = 0; i < n; i++) this.step(dt / n)
    this.updateVisuals(dt)
    this.updateCamera(dt)
    this.hudT -= dt
    if (this.hudT <= 0) {
      this.hudT = 0.07
      this.cb.onHud(this.hud())
    }
  }

  render() {
    const menu = this.mode === 'menu'
    const px = this.h * this.pixelRatio * 0.5 / Math.tan((this.camera.fov * Math.PI) / 360)
    this.snow.uniforms.uScale.value = this.spark.uniforms.uScale.value = this.menuSpark.uniforms.uScale.value = px
    this.snowfall.material.uniforms.uScale.value = px
    ;(menu ? this.menuSky : this.sky).position.copy(this.camera.position)
    ;(menu ? this.menuForest : this.course.forest)(this.camera)
    this.renderer.render(menu ? this.menuScene : this.scene, this.camera)
  }

  /* ---------- simulation ---------- */

  step(dt) {
    if (this.phase === 'countdown') {
      this.count -= dt
      const c = Math.ceil(this.count - 0.1)
      if (c < this.lastBeep && c >= 1) {
        this.lastBeep = c
        sound.beep(false)
      }
      if (this.count <= 0.1) {
        this.phase = 'race'
        this.course.gate.visible = false
        sound.beep(true)
        this.cb.onPhase('race')
        this.riders.forEach((r) => { r.tag.visible = !r.isPlayer })
        this.riders.forEach((r) => { r.v = r.isPlayer ? 20 : 15 })
      }
      return
    }
    if (this.phase === 'podium') {
      this.podT += dt
      this.fireworks(dt)
      this.fountains(dt)
      this.tears(dt)
      if (Math.floor(this.podT / 5) > Math.floor((this.podT - dt) / 5)) sound.cheer(0.6, 2.4)
      return
    }
    this.raceTime += dt
    this.rollBalls()
    for (const r of this.riders) this.stepRider(r, r.isPlayer ? this.readPlayer() : this.think(r), dt)
    this.hits = {}
    this.contacts(dt)
    if (this.player.s > FINISH - 120) this.fireworks(dt)

    for (const r of this.riders) {
      if (!r.finished && r.s >= FINISH) {
        r.finished = true
        r.finishTime = this.raceTime - (r.s - FINISH) / Math.max(10, r.v)
        if (r.isPlayer) {
          this.phase = 'finish'
          this.endT = 0
          r.wildT = 0
          sound.wild = false
          if (r.state !== 'ground' && r.tricks.length + Math.abs(r.spin) + Math.abs(r.flip) > 1) this.bank(r)
          sound.finish()
          this.cb.onPhase('finish')
          this.pop(`${ordinal(this.rank(r))} PLACE!`, fmtTime(r.finishTime), 'wild')
        }
      }
    }
    if (this.phase === 'finish') {
      this.endT += dt
      if (this.endT > 4.2) this.showPodium()
    }
  }

  /* the great snowballs trundle back and forth across the run */
  rollBalls() {
    for (const o of this.course.hazards) {
      if (!o.roam || Math.abs(o.s - this.player.s) > 460) continue
      const a = this.raceTime * 0.9 + o.s
      const x = o.home + o.roam * Math.sin(a)
      const f = this.track.frame(o.s, TMP_FRAME)
      o.mesh.quaternion.premultiply(o.spin.setFromAxisAngle(TMP_V.copy(f.F), (x - o.x) / 1.9))
      o.x = x
      o.mesh.position.copy(f.P).addScaledVector(f.R, x).addScaledVector(f.N, profile(o.s, x) + 1.85)
    }
  }

  readPlayer() {
    if (this.player.finished) return NO_INPUT
    const h = this.held
    const p = this.player
    const air = p.state === 'air'
    const wild = p.wildT > 0
    const { x, y } = this.stick
    const keyX = (h.right ? 1 : 0) - (h.left ? 1 : 0)
    const keyY = (h.up ? 1 : 0) - (h.down ? 1 : 0)
    /* a thumb still carving, or a key still boosting, when the board leaves the snow must come back first,
       so nothing spins or flips by accident */
    if (!air) this.armX = this.armY = false
    else {
      if (Math.abs(x) < 0.45) this.armX = true
      if (Math.abs(y) < 0.45 && !keyY) this.armY = true
    }
    if (p.boost < 1 && !wild) this.cruise = false
    /* pressed just before touchdown, a button is meant for the next jump */
    const time = !air || p.ttl > 0.5
    const big = air && wild
    return {
      steer: keyX || clamp(x + this.guide(p, x), -1, 1),
      spin: keyX || (this.armX && Math.abs(x) > 0.6 ? Math.sign(x) : 0),
      flip: !this.armY ? 0 : keyY || (Math.abs(y) > 0.6 && Math.abs(y) > Math.abs(x) ? -Math.sign(y) : 0),
      tuck: !air && !h.down,
      brake: !air && (!!h.down || (y > 0.8 && Math.abs(x) < 0.5)),
      jump: !!h.jump,
      boost: !!h.boost || (!air && (!!h.up || wild || this.cruise)),
      wild: !!h.boost || !!h.jump,
      jumpHit: !!this.hits.jump && !big && (!air || p.ttl > 0.25), boostHit: time && (!!this.hits.boost || (big && !!this.hits.jump)),
    }
  }

  /* not steering, but aimed almost right: the rider is eased onto the ramp or rail ahead */
  guide(p, x) {
    if (p.state !== 'ground' || Math.abs(x) > 0.4) return 0
    let to = null
    let near = 48
    for (const k of RAMPS) {
      const d = k.s - p.s
      if (d < 2 || d > near || Math.abs(k.x - p.x) > k.w / 2 + 3) continue
      near = d
      to = clamp(p.x, k.x - k.w / 2 + 2, k.x + k.w / 2 - 2)
    }
    for (const k of RAILS) {
      const d = k.a - p.s
      if (d < 0 || d > Math.min(near, 34) || Math.abs(k.x0 - p.x) > 3.4) continue
      near = d
      to = k.x0
    }
    return to === null ? 0 : clamp((to - p.x) * 0.3 - p.vx * 0.03, -0.6, 0.6)
  }

  think(r) {
    const inp = { ...NO_INPUT, tuck: true }
    if (r.finished) return { ...NO_INPUT, steer: clamp((r.lane - r.x) * 0.2, -1, 1) }
    let target = r.lane * 0.8 + Math.sin(r.s / 60 + r.mood) * 4
    let best = 1e9
    for (const k of RAMPS) {
      const d = k.s - r.s
      if (d > 4 && d < 85 && d < best && (!k.push || k.x * (r.lane || 1) > 0)) { best = d; target = k.x + clamp(r.lane, -k.w / 2 + 2, k.w / 2 - 2) }
      if (d <= 4 && d > -k.len - 2 && Math.abs(r.x - k.x) < k.w / 2) { best = 0; target = r.x }
    }
    for (const k of PADS) {
      const d = k.s - r.s
      if (d > 4 && d < 55 && d < best && Math.abs(k.x - r.x) < 9) { best = d; target = k.x }
    }
    for (const k of RAILS) {
      const d = k.a - r.s
      if (d > 2 && d < 60 && Math.abs(k.x0 - r.x) < 8 && (Math.round(k.a / 2) + r.id) % 3 < 2) {
        target = k.x0
        if (d < 15 && Math.abs(r.x - k.x0) < 2 && r.state === 'ground') this.launch(r, 11)
      }
    }
    const pipe = pipeAt(r.s)
    if (pipe > 0.4) target = 17 * Math.sign(Math.sin(r.s / 21 + r.mood))
    for (const o of this.course.hazards) {
      const d = o.s - r.s
      if (d <= 0 || d > 40 || o.kind === 'snowman') continue
      if (o.kind === 'gate') {
        if (d < 26 && Math.abs(o.x - r.x) < 9 && best > 40) target = o.x
      } else if (o.kind === 'fence') {
        if (d < 11 && Math.abs(o.x - r.x) < o.hx + 0.8 && r.state === 'ground' && r.crashT <= 0) this.launch(r, 11)
      } else if (d < 34 && Math.abs(o.x - target) < 4 && Math.abs(o.x - r.x) < 5) target = o.x + (r.x >= o.x ? 4.6 : -4.6)
    }
    const reach = pipe > 0.4 ? 17 : 14
    inp.steer = clamp((clamp(target, -reach, reach) - r.x) * 0.28 - r.vx * 0.02, -1, 1)
    return inp
  }

  stepRider(r, inp, dt) {
    const f = this.track.frame(r.s, r.frame)
    const wild = r.wildT > 0
    for (const k of ['crashT', 'safeT', 'slowT', 'wobT', 'shoveCd', 'padT', 'grabT', 'hitT']) r[k] = Math.max(0, r[k] - dt)
    if (r.chainT > 0 && r.state === 'ground') {
      r.chainT -= dt
      if (r.chainT <= 0) r.chain = 0
    }
    if (wild) {
      r.wildT -= dt
      r.boost = 100
      if (r.wildT <= 0) {
        r.wildT = 0
        r.letters = 0
        if (r.isPlayer) sound.wild = false
      }
    }

    /* speed */
    let top = 24 + r.def.speed * 0.8
    const down = r.crashT > 0
    if (inp.tuck && r.state === 'ground') top += 4.5
    if (inp.brake && r.state === 'ground') top *= 0.5
    if (r.isPlayer) {
      r.boosting = inp.boost && !down && !r.finished && r.v > 5 && (wild || r.boost > 0.5)
      if (r.boosting) {
        top += wild ? 14.5 : 11
        if (!wild) r.boost = Math.max(0, r.boost - 21 * dt)
      }
    } else if (!r.finished) {
      const gap = r.s - this.player.s
      top += r.pace + Math.sin(this.raceTime * 0.45 + r.mood) * 1.4
      /* rivals fight for every metre when they are behind and only ease off once clearly ahead */
      top += gap > 0 ? -Math.min(9, Math.max(0, gap - 20) * 0.16) : Math.min(15, -gap * 0.36)
      r.boosting = gap < -8 && Math.sin(this.raceTime * 1.3 + r.mood) > -0.5
    }
    if (r.padT > 0) top += 11
    if (r.slowT > 0) top *= 0.55
    if (down) top = 9
    if (r.finished) top = Math.max(0, 30 * (1 - (r.s - FINISH) / (60 + r.id * 9)))
    const up = top > r.v
    const rate = up ? (r.boosting || r.padT > 0 ? 2.4 : 0.95) : r.finished ? 3 : r.slowT > 0 || down || inp.brake ? 2.4 : 0.6
    if (r.state !== 'air' || up) r.v = damp(r.v, top, rate, dt)
    r.lastS = r.s
    r.s = Math.min(S1 - 40, r.s + (r.v * dt) / (1 - f.k * r.x))

    /* lateral */
    const steer = down ? 0 : inp.steer
    r.steer = damp(r.steer, steer, 9, dt)
    r.pushV = damp(r.pushV, 0, 3, dt)
    if (r.state === 'ground') {
      r.vx = damp(r.vx, steer * (12 + r.v * 0.12), 6.5, dt) - f.k * r.v * r.v * 0.35 * dt
      /* the walls of a half-pipe always pull you back to the middle */
      if (Math.abs(r.x) > 4 && pipeAt(r.s) > 0.3) r.vx -= (profile(r.s, r.x + 0.4) - profile(r.s, r.x - 0.4)) * 20 * dt
    } else if (r.state === 'air') {
      r.vx = damp(r.vx, pipeAt(r.s) > 0.5 && steer * r.x > 0 ? 0 : steer * 5.5, 1.8, dt)
    }
    if (r.state !== 'rail') r.x += (r.vx + r.pushV) * dt
    if (Math.abs(r.x) > EDGE) {
      const sg = Math.sign(r.x)
      r.x = sg * EDGE
      r.vx = Math.min(r.vx * sg, -3) * sg
      r.pushV = 0
    }
    r.lean = damp(r.lean, r.state === 'ground' ? r.steer : 0, 8, dt)

    if (r.state === 'ground') this.onGround(r, inp, dt, down)
    else if (r.state === 'air') this.inAir(r, inp, dt)
    else this.onRail(r, inp, dt)

    this.pickups(r)
  }

  onGround(r, inp, dt, down) {
    const ramp = rampAt(r.s, r.x)
    const g = ground(r.s, r.x)
    if (r.ramp && !ramp) {
      const k = r.ramp
      r.ramp = null
      if (r.s > k.s + k.len && !k.up) {
        const extra = r.charging ? 1.5 + r.charge * 5 : 0
        r.h = profile(r.s, r.x) + k.h
        this.launch(r, k.vy * clamp(0.6 + r.v / 85, 0.65, 1.12) + extra)
        if (k.push) r.vx = k.push
        return
      }
      if (r.h - g > 0.7) {
        this.launch(r, 0)
        return
      }
    }
    r.ramp = ramp
    r.h = g
    r.vy = 0
    if (!down) {
      const boost = r.charging ? 1.5 + r.charge * 5 : 0
      if (ramp?.up && r.lastS < lipOf(ramp) && r.s >= lipOf(ramp)) {
        this.launch(r, ramp.vy * clamp(0.6 + r.v / 85, 0.65, 1.12) + boost)
        return
      }
      /* crest of a roller: fast riders float to the next one */
      const wave = rollerAt(r.s)
      if (wave && r.v > 26) {
        const at = (s) => Math.floor((s - wave.s) / wave.gap + 0.5)
        if (at(r.s) > at(r.lastS)) {
          this.launch(r, 6.5 + boost)
          return
        }
      }
      /* lip of the half-pipe: straight up, then back down the same wall */
      const out = r.vx * Math.sign(r.x)
      if (Math.abs(r.x) > 14.4 && out > 3 && pipeAt(r.s) > 0.7) {
        const side = Math.sign(r.x)
        this.launch(r, 12.5 + out * 0.32 + boost)
        r.vx = -side * 2.6
        r.tricks.push({ n: 'PIPE AIR', p: 200 })
        return
      }
    }
    r.spin = damp(r.spin, 0, 9, dt)
    r.flip = damp(r.flip, 0, 9, dt)

    if (down) {
      r.charging = false
      r.charge = 0
      return
    }
    if (r.isPlayer) {
      if (inp.jump) {
        r.charging = true
        r.charge = Math.min(1, r.charge + dt / 0.42)
      } else if (r.charging || inp.jumpHit) {
        this.launch(r, 10.5 + Math.max(r.charge, 0.4) * 8 + (r.wildT > 0 ? 2.5 : 0))
        return
      }
    }
    for (const k of RAILS) {
      if (r.s >= k.a - 1 && r.s < k.a + 5 && Math.abs(r.x - k.x0) < (k.kind === 'box' ? 2 : 1.2)) {
        this.mount(r, k)
        return
      }
    }
  }

  launch(r, vy) {
    r.state = 'air'
    r.vy = vy + (vy > 0 ? r.def.air * 0.55 : 0)
    r.airT = 0
    r.charging = false
    r.charge = 0
    r.ramp = null
    r.spinRate = r.flipRate = 0
    r.pop = clamp((vy - 4) / 10, 0, 1)
    r.grabKind = -1
    r.grabAge = 9
    if (vy > 0 && r.isPlayer) {
      sound.jump(vy / 24)
      this.burst(r, 14)
    }
    if (!r.isPlayer) {
      const g = 26 - r.def.air * 1.2
      const T = (r.vy + Math.sqrt(r.vy * r.vy + 2 * g * Math.max(0, r.h))) / g
      if (r.letters >= 4 && T > 1.1) {
        this.startUber(r)
        r.letters = 0
      } else if (T > 0.95) {
        const n = Math.max(1, Math.floor((T - 0.15) / 0.64))
        const dir = Math.random() > 0.5 ? 1 : -1
        if (Math.random() < 0.55) r.spinRate = (dir * TAU * n) / (T * 0.88)
        else r.flipRate = (TAU * Math.max(1, n - 1)) / (T * 0.88)
        if (Math.random() < 0.8) this.addGrab(r)
      }
    }
  }

  addGrab(r) {
    r.grabT = 0.5
    r.grabKind = (r.grabN++ + r.id) % GRABS.length
    r.grabAge = 0
    r.tricks.push({ n: GRABS[r.grabKind], p: 250 })
  }

  startUber(r) {
    this.bankRotation(r)
    r.uberT = 0
    r.uberOut = -1
    r.uberSet = 0
    r.grabT = 0
    r.spinRate = r.flipRate = 0
    this.callSet(r)
  }

  callSet(r) {
    if (!r.isPlayer) return
    sound.uber(r.def.id, r.uberSet)
    this.pop(r.def.sets[r.uberSet].toUpperCase(), `SET ${r.uberSet + 1} OF 3`, 'uber')
  }

  /* uberT counts in sets. Held: on to the next one. Let go, or all three done: back onto the board. */
  runUber(r, inp, dt) {
    if (r.uberOut >= 0) {
      r.uberOut += dt / OUT_TIME
      if (r.uberOut >= 1) this.endUber(r)
      return
    }
    const fall = 26 - r.def.air * 1.2
    const left = (r.vy + Math.sqrt(r.vy * r.vy + 2 * fall * Math.max(0, r.h - ground(r.s, r.x)))) / fall
    r.uberHeld = r.isPlayer ? inp.wild : left > OUT_TIME + 0.14
    r.uberT = Math.min(3, r.uberT + dt / SET_TIME)
    if (r.uberT >= 3 || (!r.uberHeld && r.uberT >= 0.5)) r.uberOut = 0
    else if (Math.floor(r.uberT) > r.uberSet) {
      r.uberSet++
      this.callSet(r)
    }
  }

  inAir(r, inp, dt) {
    r.airT += dt
    const inUber = r.uberT >= 0
    r.vy -= (26 - r.def.air * 1.2) * dt
    r.h += r.vy * dt
    const g = ground(r.s, r.x)

    if (inUber) {
      this.runUber(r, inp, dt)
    } else if (r.isPlayer) {
      const agile = 1 + (r.def.air - 3) * 0.08
      if (inp.boostHit && r.wildT > 0) {
        this.startUber(r)
      } else {
        const spinMax = (TAU / 0.6) * agile
        const flipMax = (TAU / 0.72) * agile
        if (inp.spin && r.ttl > 0.2) r.spin += (r.spinRate = damp(r.spinRate, inp.spin * spinMax, 14, dt)) * dt
        else {
          r.spinRate = 0
          const to = Math.round(r.spin / Math.PI) * Math.PI
          r.spin += clamp(to - r.spin, -spinMax * dt, spinMax * dt)
        }
        const fl = r.ttl > 0.46 ? inp.flip : 0
        if (fl) r.flip += (r.flipRate = damp(r.flipRate, fl * flipMax, 14, dt)) * dt
        else {
          const dir = Math.sign(r.flipRate) || 1
          const turns = (r.flip / TAU) * dir
          const to = Math.floor(turns + 0.7) * TAU * dir
          r.flip += clamp(to - r.flip, -flipMax * dt, flipMax * dt)
        }
        if (inp.jumpHit && r.grabT < 0.2 && r.airT > 0.05) {
          this.addGrab(r)
          sound.grab()
        }
      }
    } else {
      r.spin += r.spinRate * dt
      r.flip += r.flipRate * dt
    }

    if (r.vy < 5 && !inUber) {
      for (const k of RAILS) {
        const above = r.h - railH(k, r.s)
        if (r.s > k.a - 1 && r.s < k.b - 6 && Math.abs(r.x - railX(k, r.s)) < 3.2 && above > -1 && above < 2.4) {
          this.mount(r, k)
          return
        }
      }
    }
    if (r.h <= g && r.vy <= 0) this.land(r, inp, g)
  }

  /* a set counts once it is more than half done; one still running at touchdown does not */
  endUber(r, late = false) {
    const sets = Math.min(3, Math.floor(r.uberT + (late ? 0 : 0.5)))
    r.uberT = -1
    if (!sets) return
    r.tricks.push({ n: `${r.def.uber.toUpperCase()} ${sets === 3 ? 'FULL COMBO' : `${sets} ${sets > 1 ? 'SETS' : 'SET'}`}`, p: SET_POINTS[sets] })
    if (r.def.id === 'tank') r.slam = true
  }

  bankRotation(r) {
    const half = Math.round(Math.abs(r.spin) / Math.PI)
    if (half >= 1) {
      const deg = half * 180
      r.tricks.push({ n: `${deg} SPIN`, p: Math.round(deg * 1.1 + Math.max(0, deg - 360) * 0.6) })
      const dir = Math.sign(r.spin)
      r.spin -= dir * half * Math.PI
      if (half % 2) r.revert = wrap(r.revert - dir * Math.PI * 0.999)
    }
    const n = Math.round(Math.abs(r.flip) / TAU)
    if (n >= 1) {
      r.tricks.push({ n: `${['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '][Math.min(4, n)]}${r.flip > 0 ? 'FRONTFLIP' : 'BACKFLIP'}`, p: Math.round(n * 500 * (1 + (n - 1) * 0.3)) })
      r.flip -= Math.sign(r.flip) * n * TAU
    }
  }

  mount(r, rail) {
    this.bankRotation(r)
    r.state = 'rail'
    r.rail = rail
    r.railD = 0
    r.slide = [0, 1.4, -1.4][RAILS.indexOf(rail) % 3]
    r.squashV += 6
    r.vy = r.vx = r.pushV = 0
    r.charging = false
    r.charge = 0
    if (r.isPlayer) sound.rail()
  }

  onRail(r, inp, dt) {
    const k = r.rail
    r.railD += r.v * dt
    r.x = damp(r.x, railX(k, r.s), 16, dt)
    r.h = damp(r.h, railH(k, r.s), 22, dt)
    r.spin = damp(r.spin, 0, 10, dt)
    r.flip = damp(r.flip, 0, 10, dt)
    if (r.v < 31 && !r.finished) r.v = damp(r.v, 31, 2, dt)
    const hop = r.isPlayer && inp.jumpHit
    if (r.s < k.b && !hop) return
    if (r.railD > 6) r.tricks.push({ n: (r.railD > 55 ? 'EPIC ' : '') + ({ rainbow: 'RAINBOW RAIL', box: 'BOX SLIDE', log: 'LOG SLIDE' }[k.kind] || (r.slide ? 'BOARDSLIDE' : '50-50 GRIND')), p: Math.round(r.railD * 11) })
    r.rail = null
    this.launch(r, hop ? 14 : 9)
  }

  land(r, inp, g) {
    r.h = g
    r.squashV += clamp(-r.vy * 0.95, 0, 21)
    r.vy = 0
    r.state = 'ground'
    if (r.uberT >= 0) {
      /* still in the middle of a set: a shaky landing */
      const late = r.uberOut < 0 && r.uberHeld
      this.endUber(r, late)
      if (late) {
        r.wobT = 0.9
        r.v *= 0.8
        if (r.isPlayer) this.pop('HELD TOO LONG!', 'Let go just before you land', 'bad')
      }
    }
    const off = Math.abs(wrap(r.flip))
    const flipping = r.isPlayer && inp.flip
    if (off > (flipping ? 1.75 : 2.6)) {
      r.tumble = wrap(r.flip)
      r.revert = wrap(r.spin + r.revert)
      r.flip = r.spin = 0
      this.crash(r, 'BAILED!')
      return
    }
    const hard = r.airT > 0.7
    if (hard) this.burst(r, 26)
    if (r.isPlayer) {
      if (r.airT > 0.25) sound.land(clamp(r.airT / 2, 0, 1))
      if (hard) this.shake = Math.max(this.shake, 0.3)
    }
    this.bankRotation(r)
    this.bank(r)
    if (r.slam) {
      r.slam = false
      this.kong(r)
    }
  }

  bank(r) {
    const list = r.tricks
    r.tricks = []
    r.grabT = 0
    if (!list.length) return
    r.chain = r.chainT > 0 ? Math.min(3, r.chain + 1) : 1
    r.chainT = 5
    const mult = Math.min(6, list.length + r.chain - 1)
    const base = list.reduce((a, t) => a + t.p, 0)
    const total = Math.round((base * mult) / 10) * 10
    r.score += r.isPlayer ? total : Math.round(total * 0.08) * 10
    r.bestTrick = Math.max(r.bestTrick, total)
    r.boost = Math.min(100, r.boost + clamp(total / 40, 10, 55))
    const gain = total >= 4000 ? 2 : total >= 240 ? 1 : 0
    if (r.isPlayer) {
      this.pop(`+${total.toLocaleString('en-US')}`, list.map((t) => t.n).join(' + ') + (mult > 1 ? `  x${mult}` : ''), 'trick')
      sound.trick(Math.floor(Math.log2(total / 120 + 1)))
      if (r.wildT <= 0 && gain) {
        const before = r.letters
        r.letters = Math.min(4, r.letters + gain)
        for (let i = before; i < r.letters; i++) sound.letter(i)
        if (r.letters === 4 && this.phase === 'race') {
          r.wildT = WILD_TIME
          r.boost = 100
          sound.wild = true
          sound.wildStart()
          this.shake = 0.5
          this.pop('MAX WILD BOOST', 'Hold Jump in the air for a 3-set combo', 'wild')
        }
      }
    } else r.letters = Math.min(4, r.letters + (gain ? 1 : 0))
  }

  crash(r, text) {
    r.frost = 1
    r.grabKind = -1
    r.crashT = 0.95
    r.safeT = 2.4
    r.v *= 0.4
    r.tricks = []
    r.chain = 0
    r.charging = false
    r.charge = 0
    this.burst(r, 40)
    if (r.isPlayer) {
      sound.crash()
      this.shake = 0.7
      this.pop(text, 'Combo lost', 'bad')
    }
  }

  kong(r) {
    this.waves.forEach((w, i) => {
      w.visible = true
      w.userData.t = -i * 0.16
      w.position.copy(this.track.point(r.s, r.x, ground(r.s, r.x) + 0.4))
      this.track.quat(r.s, w.quaternion)
    })
    if (Math.abs(r.s - this.player.s) < 90) {
      sound.slam()
      this.shake = 1
    }
    let hit = 0
    for (const o of this.riders) {
      if (o === r || o.finished || Math.abs(o.s - r.s) > 80) continue
      o.slowT = o.isPlayer ? 1.1 : 2.6
      o.wobT = 1
      o.pushV = (Math.sign(o.x - r.x) || 1) * 8
      hit++
    }
    if (r.isPlayer) this.pop('SHOCKWAVE!', hit ? `${hit} rival${hit > 1 ? 's' : ''} slowed` : 'Nobody in range', 'shove')
  }

  pickups(r) {
    if (r.finished) return
    if (r.state === 'ground') {
      for (const p of PADS) {
        if (r.padT < 0.8 && Math.abs(p.s - r.s) < 4.2 && Math.abs(p.x - r.x) < 3.2) {
          r.padT = 1.3
          r.v = Math.max(r.v, r.isPlayer ? 42 : 37)
          if (r.isPlayer) {
            sound.pad()
            r.boost = Math.min(100, r.boost + 6)
          }
        }
      }
    }
    if (r.isPlayer) {
      for (const g of this.course.rings) {
        if (g.taken || Math.abs(g.s - r.s) > 1.8 || Math.hypot(g.x - r.x, g.h - r.h - 1) > 4.6) continue
        g.taken = 0.001
        r.boost = Math.min(100, r.boost + 14)
        r.score += 200
        r.v = Math.min(48, r.v + 4)
        sound.ring()
        this.pop('RING +200', '', 'ring')
      }
    }
    if (r.safeT > 0) return
    for (const o of this.course.hazards) {
      if (o.kind === 'gate') {
        if (!r.isPlayer || o.passed || r.lastS >= o.s || r.s < o.s || Math.abs(o.x - r.x) > o.hx || r.h > o.top) continue
        o.passed = true
        this.gates++
        const worth = 100 + Math.min(5, this.gates) * 50
        r.score += worth
        r.boost = Math.min(100, r.boost + 8)
        sound.ring()
        this.pop(`GATE +${worth}`, '', 'ring')
        continue
      }
      if (!o.mesh.visible || Math.abs(o.s - r.s) > o.hz || Math.abs(o.x - r.x) > o.hx + 0.35 || r.h - profile(o.s, o.x) > o.top) continue
      if (o.kind === 'snowman') {
        o.mesh.visible = false
        this.puff(o.mesh.position)
        r.v *= 0.94
        r.squashV += 5
        if (r.isPlayer) {
          r.score += 150
          sound.shove()
          this.shake = Math.max(this.shake, 0.3)
          this.pop('SNOWMAN! +150', '', 'shove')
        }
        continue
      }
      if (r.wildT > 0) {
        o.mesh.visible = false
        r.score += 500
        this.burst(r, 40)
        sound.shove()
        this.shake = 0.4
        this.pop('SMASH! +500', '', 'shove')
      } else {
        r.pushV = (r.x >= o.x ? 1 : -1) * 9
        if (r.state !== 'ground') {
          r.state = 'ground'
          r.rail = null
          r.uberT = -1
          r.slam = false
          r.tumble = wrap(r.flip)
          r.revert = wrap(r.spin + r.revert)
          r.spin = r.flip = 0
          r.h = ground(r.s, r.x)
        }
        this.crash(r, 'WIPEOUT!')
      }
      return
    }
  }

  puff(at) {
    for (let i = 0; i < 46; i++) {
      this.snow.emit(at.x + rand(-0.7, 0.7), at.y + rand(0, 2.6), at.z + rand(-0.7, 0.7), rand(-5, 5), rand(1, 8), rand(-9, 3), this.white, rand(0.4, 1.1), rand(0.5, 1), 13)
    }
  }

  contacts(dt) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const a = this.riders[i]
        const b = this.riders[j]
        const dx = b.x - a.x
        if (Math.abs(b.s - a.s) > 2.6 || Math.abs(dx) > 2.1 || Math.abs(b.h - a.h) > 2.2) continue
        const dir = Math.sign(dx) || 1
        const me = a.isPlayer ? a : b.isPlayer ? b : null
        if (!me || me.finished) {
          a.pushV -= dir * 26 * dt
          b.pushV += dir * 26 * dt
          continue
        }
        const o = me === a ? b : a
        if (o.shoveCd > 0 || me.crashT > 0 || this.raceTime < 0.6) continue
        const away = Math.sign(o.x - me.x) || 1
        const force = (10 + me.def.shove * 2.6) * (1.25 - o.def.shove * 0.07)
        me.hitT = 0.42
        me.hitDir = away
        o.pushV = away * force
        o.wobT = 0.9
        o.slowT = 0.5 + me.def.shove * 0.1
        o.shoveCd = 1.6
        if (o.state === 'rail') {
          o.state = 'air'
          o.rail = null
          o.tricks = []
        }
        me.pushV -= away * (5 - me.def.shove * 0.7)
        me.score += 250
        me.boost = Math.min(100, me.boost + 10)
        sound.shove()
        this.shake = Math.max(this.shake, 0.3)
        this.pop('SHOVE! +250', `${o.def.name} knocked aside`, 'shove')
        const c = o.rig.root.position
        for (let k = 0; k < 16; k++) this.spark.emit(c.x, c.y + 1, c.z, rand(-7, 7), rand(1, 8), rand(-7, 7), this.fire[k % 3], 0.5, 0.45, 12)
      }
    }
  }

  rank(r) {
    return this.order().indexOf(r) + 1
  }
  order() {
    return [...this.riders].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime
      if (a.finished !== b.finished) return a.finished ? -1 : 1
      return b.s - a.s || (b.isPlayer ? 1 : 0) - (a.isPlayer ? 1 : 0)
    })
  }

  showPodium() {
    for (const r of this.riders) {
      if (!r.finished) {
        r.finished = true
        r.finishTime = this.raceTime + (FINISH - r.s) / clamp(r.v, 24, 34)
      }
    }
    const list = this.order()
    this.phase = 'podium'
    this.results = list
    this.podT = 0
    this.cam.fov = 40
    this.course.stage.show(list)
    this.riders.forEach((r) => r.rig.root.scale.setScalar(1.22))
    sound.cheer(1, 2.8)
    sound.stopRace()
    sound.ride({})
    this.snow.clear()
    this.cb.onPhase('podium')
    this.cb.onResults(list.map((r, i) => ({ place: i + 1, id: r.id, name: r.def.name, species: r.def.species, color: r.def.color, time: r.finishTime, score: r.score, best: r.bestTrick, me: r.isPlayer })))
  }

  /* ---------- presentation ---------- */

  pop(text, sub, kind) {
    this.cb.onPop({ text, sub, kind })
  }

  hud() {
    const p = this.player
    const live = p.tricks.map((t) => t.n)
    const deg = Math.round(Math.abs(p.spin) / Math.PI) * 180
    if (p.state === 'air' && deg >= 180) live.push(`${deg} SPIN`)
    if (p.state === 'air' && Math.abs(p.flip) > Math.PI) live.push(p.flip > 0 ? 'FRONTFLIP' : 'BACKFLIP')
    if (p.state === 'rail') live.push('GRINDING')
    if (p.uberT >= 0) live.push(p.def.sets[p.uberSet].toUpperCase())
    return {
      time: p.finished ? p.finishTime : this.raceTime,
      count: this.phase === 'countdown' ? Math.min(3, Math.ceil(this.count - 0.1)) : 0,
      letters: p.wildT > 0 ? 4 : p.letters, wildT: p.wildT, score: p.score, live: live.slice(-4),
      kmh: Math.round(p.v * 3.6), boost: p.boost, boosting: p.boosting, charge: p.charging ? p.charge : 0,
      air: p.state === 'air', star: p.uberT >= 0, cruise: this.cruise || p.wildT > 0, letGo: p.uberT >= 0 && p.uberOut < 0 && p.uberHeld && p.ttl < OUT_TIME + 0.34 && (3 - p.uberT) * SET_TIME > p.ttl - 0.1, ready: p.wildT > 0 && p.uberT < 0 && !p.finished ? p.def.uber : '', pos: this.rank(p),
      racers: this.riders.map((r) => ({ id: r.id, color: r.def.color, me: r.isPlayer, p: clamp(r.s / FINISH, 0, 1) })),
    }
  }

  burst(r, n) {
    const p = this.track.point(r.s, r.x, r.h + 0.2, TMP_V.clone())
    const f = r.frame.F
    for (let i = 0; i < n; i++) {
      this.snow.emit(p.x + rand(-0.7, 0.7), p.y, p.z + rand(-0.7, 0.7), f.x * r.v * 0.4 + rand(-6, 6), rand(1, 7) + f.y * r.v * 0.4, f.z * r.v * 0.4 + rand(-6, 6), this.white, rand(0.35, 0.95), rand(0.35, 0.8), 13, 0.9)
    }
  }

  /* the fourth cries, with a whimper now and then */
  tears(dt) {
    const r = this.results[3]
    const show = this.podT + 4.4
    const { bone } = r.rig
    r.rig.root.updateMatrixWorld(true)
    this.course.stage.cry(show, bone.eyeL.getWorldPosition(V[0]), bone.eyeR.getWorldPosition(V[1]), within(show % 7.4, 4.8, 7.2))
    if (Math.floor(show / 3.7) > Math.floor((show - dt) / 3.7)) sound.sob(r.def.id, 0.6)
  }

  /* gold sparks from the corners of the stage */
  fountains(dt) {
    this.founT = (this.founT || 0) + dt * (this.podT < 6 || this.podT % 7 < 2.4 ? 110 : 0)
    const { F, R } = this.track.frame(PODIUM_S, TMP_FRAME)
    for (; this.founT > 1; this.founT--) {
      const side = Math.random() > 0.5 ? 1 : -1
      const p = this.track.point(PODIUM_S + 2.6, side * 7.9, 0.7)
      const out = rand(-0.9, 0.9) - side * 0.5
      const front = rand(-0.9, 0.9)
      this.spark.emit(p.x, p.y, p.z, R.x * out + F.x * front, rand(6.5, 10.5), R.z * out + F.z * front, Math.random() > 0.35 ? this.goldSpark : this.white, rand(0.08, 0.24), rand(0.7, 1.2), 11)
    }
  }

  fireworks(dt) {
    this.fwT = (this.fwT || 0) - dt
    if (this.fwT > 0) return
    this.fwT = rand(0.22, 0.6)
    const c = this.track.point(rand(FINISH - 5, FINISH + 70), rand(-46, 46), rand(24, 52))
    const col = new THREE.Color(['#ff2e88', '#19d3ff', '#ffe11a', '#9dff2e', '#ff6a1a', '#c58bff'][Math.floor(Math.random() * 6)])
    const n = 90
    for (let i = 0; i < n; i++) {
      const u = Math.random() * 2 - 1
      const a = Math.random() * TAU
      const k = Math.sqrt(1 - u * u)
      const sp = rand(17, 21)
      this.spark.emit(c.x, c.y, c.z, Math.cos(a) * k * sp, u * sp, Math.sin(a) * k * sp, i % 5 ? col : this.white, rand(1, 1.7), rand(1, 1.7), 6)
    }
    sound.firework()
  }

  place(r, dt) {
    const f = this.track.frame(r.s, r.frame)
    const root = r.rig.root
    if (r.state === 'ground') {
      const jumpy = r.h - r.visH
      r.visH = Math.abs(jumpy) > 0.02 ? damp(r.visH, r.h, 26, dt) : r.h
      if (r.visH < r.h - 0.3) r.visH = r.h - 0.3
    } else r.visH = r.h
    root.position.copy(f.P).addScaledVector(f.R, r.x).addScaledVector(f.N, r.visH)
    TMP_M.makeBasis(f.R, f.N, TMP_V.copy(f.F).negate())
    root.quaternion.setFromRotationMatrix(TMP_M)

    let pitch = 0
    let bank = 0
    if (r.state === 'ground') {
      const ramp = rampAt(r.s, r.x)
      const slope = ramp ? (s) => rampHeight(ramp, s) : (s) => profile(s, r.x)
      pitch = Math.atan2(slope(r.s + 0.7) - slope(r.s - 0.7), 1.4)
      bank = Math.atan2(profile(r.s, r.x + 0.5) - profile(r.s, r.x - 0.5), 1) * 0.8
    } else if (r.rail) pitch = Math.atan2(railH(r.rail, r.s + 1) - railH(r.rail, r.s - 1), 2)
    else if (r.state === 'air') pitch = clamp(r.vy * 0.014, -0.22, 0.3)
    r.pitch = damp(r.pitch, pitch, 12, dt)
    r.bank = damp(r.bank, bank, r.state === 'air' ? 4.5 : 16, dt)

    const player = r.isPlayer && this.phase === 'race'
    const flying = r.state === 'air'
    r.tuckV = damp(r.tuckV, r.state === 'ground' && !r.finished && (player ? !this.held.down : true) ? 1 : 0, 8, dt)
    r.chargeV = damp(r.chargeV, r.charging ? 0.35 + r.charge * 0.65 : 0, 14, dt)
    r.frost = Math.max(0, r.frost - dt * 0.16)
    /* knees are a damped spring that every landing kicks */
    r.squashV += (-190 * r.squash - 17 * r.squashV) * dt
    r.squash = clamp(r.squash + r.squashV * dt, -0.2, 1)
    /* how fast the body is really turning, and how long until the snow arrives */
    if (dt > 0) {
      const turning = (now, last) => (flying && r.uberT < 0 ? clamp((now - last) / dt, -13, 13) : 0)
      r.spinV = damp(r.spinV, turning(r.spin, r.lastSpin), 11, dt)
      r.flipV = damp(r.flipV, turning(r.flip, r.lastFlip), 11, dt)
    }
    if (dt > 0) {
      r.revert = damp(r.revert, 0, flying ? 3 : 6.5, dt)
      r.tumble = damp(r.tumble, 0, 9, dt)
      if (r.uberT >= 0) {
        r.uberV = r.uberT / 3
        r.uberC = r.uberT
        r.uberO = Math.max(0, r.uberOut)
        r.uberFade = 1
      } else r.uberFade = r.uberO > 0.9 ? 0 : Math.max(0, r.uberFade - dt / 0.2)
      r.airV = damp(r.airV, flying ? 1 : 0, 14, dt)
    }
    r.lastSpin = r.spin
    r.lastFlip = r.flip
    const fall = 26 - r.def.air * 1.2
    const ttl = flying ? (r.vy + Math.sqrt(r.vy * r.vy + 2 * fall * Math.max(0, r.h - ground(r.s, r.x)))) / fall : 9
    r.grabAge += dt
    r.ttl = ttl
    const holding = flying && r.uberT < 0 && r.grabKind >= 0 && ttl > 0.16 && (r.grabAge < 0.5 || (r.grabAge < 1.15 && ttl > 0.42))
    r.grabV = clamp(r.grabV + (holding ? 7 : -6) * dt, 0, 1)
    const toFront = SHOTS[r.def.id].face * smooth(0, 0.35, r.uberC) * (1 - smooth(0, 1, r.uberO)) * r.uberFade
    r.rig.frost.value = r.frost * 0.52
    poseRig(r.rig, {
      time: this.time + r.id, speed: clamp(r.v / 48, 0, 1), lean: r.lean, steer: r.steer, tuck: r.tuckV, charge: r.chargeV, pitch: r.pitch, squash: r.squash,
      air: flying ? 1 : 0, airT: r.airT, pop: flying ? r.pop : 0, ttl, level: r.airV, spin: r.spin + r.revert - toFront, flip: r.flip + r.tumble, spinV: r.spinV, flipV: r.flipV, rise: flying ? r.vy : 0,
      grab: r.grabKind, hold: smooth(0, 1, r.grabV), rail: r.state === 'rail' ? 1 : 0, slide: r.slide, uber: r.uberFade > 0 ? r.uberC : -1, out: r.uberO, fade: r.uberFade,
      crash: r.crashT / 0.95, wobble: Math.min(1, r.wobT * 1.4), shove: r.hitT / 0.42, shoveDir: r.hitDir,
    })
    r.rig.tilt.rotation.z += r.bank
    r.rig.detail(root.position.distanceTo(this.camera.position), r.isPlayer ? this.furCap : Math.min(this.furCap, 8))

    const g = ground(r.s, r.x)
    r.blob.visible = r.h - g > 0.8
    if (r.blob.visible) {
      r.blob.position.copy(f.P).addScaledVector(f.R, r.x).addScaledVector(f.N, g + 0.1)
      r.blob.quaternion.copy(root.quaternion)
      r.blob.scale.setScalar(clamp(1.35 - (r.h - g) * 0.04, 0.6, 1.3))
    }
    TMP_V.copy(f.P).addScaledVector(f.R, r.x).addScaledVector(f.N, g)
    r.trail.push(r.s, TMP_V, f.R, f.N, r.state === 'ground' ? 0.26 + Math.abs(r.lean) * 0.2 : 0)
  }

  updateVisuals(dt) {
    const t = this.time
    if (this.phase === 'podium') {
      this.results.forEach((r, i) => {
        const { x, top: h } = STEPS[i]
        const root = r.rig.root
        this.track.point(PODIUM_S, x, h, root.position)
        this.track.quat(PODIUM_S, root.quaternion).multiply(FLIP_Y)
        /* the fourth starts to wipe the tears just as the camera arrives */
        const show = this.podT + [0, 1.4, 0.7, 4.4][i]
        if (i === 0) {
          const spin = clamp(((show % 7.6) - 2.8) / 1.05, 0, 1)
          root.position.y += Math.sin(spin * Math.PI) * 0.75
          root.quaternion.multiply(Q[0].setFromAxisAngle(V[0].set(0, 1, 0), smooth(0, 1, spin) * TAU))
        }
        poseRig(r.rig, { time: t + i * 1.3, stand: 1, rank: i + 1, show, cheer: i < 3 ? 1 : 0, sad: i === 3 ? 1 : 0 })
        r.rig.detail(0, Math.min(this.furCap, Math.round(FUR_LAYERS * 0.5)))
        r.blob.visible = r.rig.aura.visible = r.tag.visible = false
      })
      this.course.stage.update(this.podT, this.results[0])
    } else for (const r of this.riders) this.place(r, dt)

    if (this.phase !== 'podium') for (const r of this.riders) this.riderFx(r, dt)
    this.snow.update(dt)
    this.spark.update(dt)
    this.course.padTex.offset.y = -((t * 1.6) % 1)
    for (const g of this.course.rings) {
      if (g.taken) {
        g.taken += dt
        g.mesh.scale.setScalar(1 + g.taken * 3)
        g.mesh.visible = g.taken < 0.12 && this.cam.star < 0.1
      } else {
        g.mesh.scale.setScalar(1 + Math.sin(t * 4 + g.s) * 0.05)
        g.mesh.visible = g.s > this.player.s || (this.cam.star < 0.2 && this.cam.flair < 0.3)
      }
    }
    for (const w of this.waves) {
      if (!w.visible) continue
      w.userData.t += dt
      const k = clamp(w.userData.t / 0.85, 0, 1)
      w.scale.setScalar(0.5 + k * 42)
      w.material.opacity = (1 - k) * 0.95
      if (k >= 1) w.visible = false
    }
    this.course.cheer(t, this.camera.position)
    FUR_WIND.value = damp(FUR_WIND.value, this.phase === 'podium' ? 0.08 : clamp(this.player.v / 45, 0, 1), 4, dt)
    this.snowfall.material.uniforms.uT.value = t

    const p = this.player
    const focus = this.phase === 'podium' ? this.track.point(PODIUM_S, 0, 0) : p.rig.root.position
    /* on the podium the light comes from the front, onto the faces */
    this.sun.position.copy(focus).add(this.phase === 'podium' ? TMP_V.set(-30, 46, -48) : TMP_V.set(-34, 74, 42))
    this.sun.target.position.copy(focus)

    if (this.phase === 'race' || this.phase === 'finish') {
      sound.ride({
        speed: clamp(p.v / 48, 0, 1), carve: p.state === 'ground' ? Math.abs(p.lean) * clamp(p.v / 30, 0, 1) : 0,
        boost: p.boosting ? (p.wildT > 0 ? 1 : 0.75) : 0, grind: p.rail ? (p.rail.kind === 'log' ? 0.25 : 1) : 0, snow: p.state === 'ground' || p.rail?.kind === 'log' ? 1 : 0,
        whirl: p.state === 'air' ? clamp((Math.abs(p.spinV) + Math.abs(p.flipV)) / 9, 0, 1) : 0, air: this.cam.show * (1 - this.cam.star),
      })
    }
  }

  riderFx(r, dt) {
    const c = r.rig.root.position
    const { F, R, N } = r.frame
    const near = Math.abs(r.s - this.player.s) < 110
    const aura = r.rig.aura
    aura.visible = r.wildT > 0
    if (aura.visible) {
      aura.material.uniforms.uT.value = this.time
      aura.material.uniforms.uA.value = Math.min(1, r.wildT) * 1.1 * (r.isPlayer ? (1 - this.cam.star) * (1 - this.cam.flair * 0.8) : 1)
      aura.scale.setScalar(1 + Math.sin(this.time * 14) * 0.05)
    }
    if (!near) return
    const emit = (pool, back, side, up, spread, rise, color, size, life, grav, carry = 0.55) => pool.emit(
      c.x - F.x * back + R.x * side + N.x * up, c.y - F.y * back + R.y * side + N.y * up, c.z - F.z * back + R.z * side + N.z * up,
      F.x * r.v * carry + rand(-spread, spread), F.y * r.v * carry + rand(0, rise), F.z * r.v * carry + rand(-spread, spread), color, size, life, grav,
    )
    const times = (rate) => {
      const k = rate * dt
      return Math.floor(k) + (Math.random() < k % 1 ? 1 : 0)
    }
    if (r.state === 'ground' && r.v > 8) {
      const carve = Math.abs(r.lean)
      for (let i = times(18 + carve * 110); i > 0; i--) emit(this.snow, rand(0.4, 1.4), -Math.sign(r.lean) * carve * 0.5, 0.15, 1.5 + carve * 3, 2.5 + carve * 5, this.white, rand(0.25, 0.6 + carve * 0.4), rand(0.3, 0.6), 11)
    }
    if (r.crashT > 0) for (let i = times(70); i > 0; i--) emit(this.snow, rand(0, 1.6), rand(-1.1, 1.1), rand(0, 0.3), 4, 4, this.white, rand(0.2, 0.6), rand(0.3, 0.6), 12)
    if (r.state === 'rail') for (let i = times(110); i > 0; i--) emit(this.spark, rand(-0.6, 1.2), 0, 0, 4, 6, this.fire[i % 2], rand(0.15, 0.34), rand(0.2, 0.45), 18)
    if (r.boosting && r.uberT < 0) for (let i = times(r.wildT > 0 ? 130 : 80); i > 0; i--) emit(this.spark, rand(1, 1.8), rand(-0.3, 0.3), rand(0.1, 0.5), 1, 1.6, (r.wildT > 0 ? this.fire : this.cyan)[i % 3], rand(0.5, 1.1), rand(0.18, 0.4), 0, 0.35)
    if (r.wildT > 0 && r.uberT < 0) for (let i = times(40); i > 0; i--) emit(this.spark, rand(-0.8, 0.8), rand(-1.1, 1.1), rand(0, 2.6), 1, 4, this.fire[i % 3], rand(0.3, 0.6), rand(0.3, 0.6), -4, 0.9)
    if (r.uberT >= 0) {
      const id = r.def.id
      for (let i = times(260); i > 0; i--) {
        const a = this.time * (id === 'blaze' ? 7 : 10) + i * 2.1 + Math.random()
        const col = r.fx[i % 3]
        const size = rand(0.1, 0.3)
        if (id === 'pip') emit(this.spark, rand(0.4, 2.6), Math.cos(a) * 1.7, 1.15 + Math.sin(a) * 1.7, 0.5, 0.5, col, size, rand(0.3, 0.6), 1, 0.8)
        else if (id === 'rusty') emit(this.spark, Math.cos(a) * 1.15, Math.sin(a) * 1.15, rand(1.6, 2.1), 0.8, 0.8, col, size * 0.6, rand(0.15, 0.32), -2, 0.97)
        else if (id === 'blaze') { const y = Math.random() * 4; emit(this.spark, Math.cos(a) * (1.7 + y * 0.25), Math.sin(a) * (1.7 + y * 0.25), y - 0.3, 0.6, 1, col, size, rand(0.2, 0.45), 0, 0.95) }
        else emit(this.spark, (i % 2 ? 1 : -1) * rand(1.4, 1.8), rand(-0.4, 0.4), rand(3, 3.5), 0.8, 0.5, col, size, rand(0.25, 0.5), 9, 0.9)
      }
    }
  }

  updateCamera(dt) {
    const cam = this.camera
    const c = this.cam
    const p = this.player
    const tall = clamp(1.25 / cam.aspect, 1, 2)
    const up = TMP_V.set(0, 1, 0).clone()
    let fov = 62
    this.viewShift(0, 0)

    if (this.phase === 'podium') {
      /* one steady shot of all four together: it eases in, then only breathes; the results stay beside (or below) */
      const wide = this.w > 860 || this.w > this.h * 1.3
      const panel = Math.min(500, this.h < 520 ? 372 : 500)
      const room = wide ? 1 - panel / this.w : 1
      fov = 40
      const reach = Math.tan((fov * Math.PI) / 360)
      const fit = Math.max((wide ? 9.4 : 8.5) / (reach * cam.aspect * room), wide ? 4.2 / reach : 4 / (reach * 0.5))
      const d = fit * (1.16 - 0.16 * smooth(0, 3.2, this.podT))
      const angle = Math.sin(this.podT * 0.3) * 0.1
      const x = 0.05
      this.track.point(PODIUM_S + Math.cos(angle) * d, (x * 9) / d + Math.sin(angle) * d, wide ? 3.4 : 4.2, cam.position)
      cam.up.set(0, 1, 0)
      cam.lookAt(this.track.point(PODIUM_S, x, wide ? 3.7 : 3.6))
      const slide = smooth(1.4, 3.4, this.podT)
      this.viewShift(wide ? (slide * panel) / 2 / this.w : 0, wide ? 0 : slide * 0.27)
    } else {
      let angle = 0
      if (this.phase === 'countdown') angle = 2.75 * smooth(1, 3.9, this.count)
      if (this.phase === 'finish') angle = Math.min(2.7, this.endT * 1.1)
      const boost = p.boosting ? 1 : 0
      c.show = damp(c.show, this.phase === 'race' && p.state === 'air' && p.airT > 0.12 && p.vy + p.h > 9 ? 1 : 0, p.state === 'air' ? 2.6 : 4, dt)
      angle += c.show * 0.25
      const star = smooth(0, 1, c.star)
      const film = SHOTS[p.def.id]
      this.riders.forEach((r) => { r.tag.visible = !r.isPlayer && this.phase !== 'countdown' && star < 0.2 })
      const busy = this.phase === 'race' && p.state === 'air' && p.uberT < 0 && p.airT > 0.1 && p.ttl > 0.5 && p.airT + p.ttl > 1.05 && (Math.abs(p.spinV) + Math.abs(p.flipV) > 2 || p.grabV > 0.2)
      c.flair = damp(c.flair, busy ? 1 : 0, busy ? 6 : 5.5, dt)
      if (!busy && c.flair < 0.004) c.flair = 0
      c.orbit = c.flair > 0 ? Math.min(1, c.orbit + dt / 1.3) : 0
      const flair = smooth(0, 1, c.flair)
      if (star < 0.02 && flair < 0.02) c.side = p.x > 13 ? -1 : 1
      /* how far the camera has left its place behind the rider, and how much of that is the signature trick */
      const away = 1 - (1 - star) * (1 - flair)
      const big = away > 0 ? star / away : 0
      const shot = (name) => lerp(FLAIR[name], film[name], big)
      const swing = lerp(lerp(FLAIR.from, FLAIR.to, smooth(0, 1, c.orbit)), lerp(film.from, film.to, smooth(0, 1, p.uberV)), big)
      if (away > 0) angle = lerp(angle, (c.side * swing) / tall, away)
      const lift = p.h - profile(p.s, p.x)
      c.x = damp(c.x, p.x * 0.86, 7, dt)
      c.look = damp(c.look, p.x, 10, dt)
      c.h = damp(c.h, p.h, p.state === 'air' ? 16 : 9, dt)
      c.dist = damp(c.dist, p.uberT >= 0 ? 8.6 : 8.4 + boost * 1.6 + clamp(lift, 0, 14) * 0.06 - c.show * 2.2, 5, dt)
      const d = lerp(c.dist * lerp(1, 0.82, Math.sin(Math.abs(angle) / 2)) * (0.6 + tall * 0.4), shot('dist') * lerp(1, lerp(1.1, 0.95, smooth(0, 0.8, p.uberV)), big) * tall, away)
      const cs = p.s - Math.cos(angle) * d
      const cx = lerp(c.x, p.x, away) + Math.sin(angle) * d
      const floor = Math.max(ground(cs, cx), profile(cs, cx)) + 1.7
      const high = c.h * 0.96 + lerp(3.9, 2.4, Math.abs(angle) / 2.75) + (this.phase === 'countdown' ? Math.sin(angle) * 5.5 : 0)
      this.track.point(cs, cx, Math.max(lerp(high, p.h + shot('rise'), away), floor), cam.position)
      const f = this.track.frame(p.s, TMP_FRAME)
      up.lerp(f.N, 0.55).normalize()
      cam.up.copy(up)
      const ahead = lerp(9, 0, smooth(0, 1.2, Math.abs(angle)))
      const look = this.track.point(p.s + ahead, lerp(c.look, c.x, 0.4), c.h + 1.5)
      if (away > 0) look.lerp(this.track.point(p.s + LOOK_AHEAD, p.x, p.h + shot('look'), TMP_V), away)
      cam.lookAt(look)
      fov = lerp(62 + clamp((p.v - 28) * 0.75, 0, 18) + (tall - 1) * 10 - c.show * 13, 58, away)
      if (this.shake > 0) {
        this.shake = Math.max(0, this.shake - dt * 1.7)
        const k = this.shake * this.shake * 0.55
        cam.position.x += rand(-k, k)
        cam.position.y += rand(-k, k)
        cam.rotateZ(rand(-k, k) * 0.06)
      }
    }
    c.fov = damp(c.fov, fov, 5, dt)
    cam.fov = c.fov
    cam.updateProjectionMatrix()
    this.snowfall.material.uniforms.uCam.value.copy(cam.position)
    for (const r of this.riders) r.rig.root.visible = r.isPlayer || this.phase !== 'race' || r.rig.root.position.distanceTo(cam.position) > 4
    this.course.layerCull(cam.position)
  }

  viewShift(x, y) {
    if (!x && !y) this.camera.clearViewOffset()
    else this.camera.setViewOffset(this.w, this.h, x * this.w, y * this.h, this.w, this.h)
  }

  updateMenu(dt) {
    const t = this.time
    this.selectT += dt
    const cam = this.camera
    const narrow = this.w < 760
    const sel = this.menuRigs[this.selected]
    this.menuRigs.forEach((m, i) => {
      const on = i === this.selected
      m.sel = damp(m.sel, on ? 1 : 0, 7, dt)
      m.rig.detail(0, on ? this.furCap : Math.min(this.furCap, 10))
      m.z = m.sel * 2.2
      const loop = this.selectT % 5.4
      const act = Math.floor(this.selectT / 5.4) % 3
      const long = act ? 1.9 : SET_TIME * 3 + OUT_TIME + 0.1
      const show = on && loop > 1.6 && loop < 1.6 + long
      const u = show ? (loop - 1.6) / long : -1
      const sets = (loop - 1.65) / SET_TIME
      const hop = show ? Math.sin(u * Math.PI) * 1.5 : 0
      m.rig.root.position.set(m.x, 0.47 + hop, m.z)
      m.stage.position.z = m.rim.position.z = m.z
      m.rig.root.rotation.y = show ? Math.PI + 0.75 : Math.sin(t * 0.7 + i) * 0.28
      m.rig.root.scale.setScalar(0.92 + m.sel * 0.16)
      const clock = t + i * 1.7
      if (!show) poseRig(m.rig, { time: clock, stand: 1, cheer: on && loop < 0.7 ? 1 : 0 })
      else if (act === 0) poseRig(m.rig, { time: clock, uber: clamp(sets, 0, 3), out: clamp(((sets - 3) * SET_TIME) / OUT_TIME, 0, 1), air: 1 })
      else poseRig(m.rig, {
        time: clock, air: 1, airT: u * 1.9, ttl: (1 - u) * 1.9, pop: 1, grab: act === 1 ? 2 : i, hold: smooth(0.16, 0.34, u) * smooth(0.82, 0.68, u),
        spin: act === 2 ? smooth(0.08, 0.9, u) * TAU : 0, spinV: act === 2 ? Math.sin(u * Math.PI) * 6 : 0,
      })
      if (show && act === 0 && u > 0.08 && u < 0.92) {
        const p = m.rig.root.position
        for (let k = 0; k < 3; k++) {
          const a = t * 18 + k * 2.1
          const y = m.rig.def.id === 'blaze' ? Math.random() * 4 : m.rig.def.id === 'rusty' ? 1.9 : m.rig.def.id === 'tank' ? 3.4 : 1.2 + Math.sin(a) * 1.1
          this.menuSpark.emit(p.x + Math.cos(a) * 1.5, p.y + y, p.z + Math.sin(a) * 1.5, rand(-1, 1), rand(-0.5, 2), rand(-1, 1), m.fx[k], rand(0.2, 0.5), rand(0.3, 0.7), 2)
        }
      }
    })
    this.menuSpark.update(dt)
    this.cam.look = damp(this.cam.look, narrow ? sel.x : sel.x * 0.16, 6, dt)
    const dist = narrow ? 13.5 : clamp(23 / this.camera.aspect, 12.8, 20)
    cam.up.set(0, 1, 0)
    cam.position.set(this.cam.look * (narrow ? 1 : 0.6) + Math.sin(t * 0.3) * 0.5, 3.4, dist + 2.2)
    cam.lookAt(this.cam.look, 2, 0)
    cam.fov = this.cam.fov = 44
    this.viewShift(0, narrow ? 0.2 : 0.07)
    cam.updateProjectionMatrix()
  }
}

/* ============================================================================
   REACT UI
============================================================================ */

const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  Space: 'jump', ShiftLeft: 'boost', ShiftRight: 'boost', KeyE: 'boost',
}

const CONTROLS = [
  { keys: ['←', '→'], alt: 'A D', snow: 'Steer', air: 'Spin 360°' },
  { keys: ['↑'], alt: 'W', snow: 'Hold to boost', air: 'Flip (↓ backflip)' },
  { keys: ['Space'], alt: '', snow: 'Hold, let go to jump', air: 'Tap: grab. W-I-L-D full: hold for 3 sets' },
]
const TOUCH_CONTROLS = [
  { keys: ['Drag left side'], snow: 'Steer', air: 'Sideways: spin. Up or down: flip' },
  { keys: ['Jump'], snow: 'Hold, let go to jump', air: 'Tap: grab. W-I-L-D full: hold for 3 sets' },
  { keys: ['Boost'], snow: 'Tap once for speed', air: '' },
]

const EMPTY_HUD = { time: 0, count: 3, letters: 0, wildT: 0, score: 0, live: [], kmh: 0, boost: 40, boosting: false, charge: 0, air: false, star: false, cruise: false, letGo: false, ready: '', pos: 1, racers: [] }

function Key({ children }) {
  return <kbd className="inline-block min-w-7 rounded-md border-b-[3px] border-[#9fb0e6] bg-ice px-1.5 py-0.5 text-center text-sm font-bold text-night">{children}</kbd>
}

function ControlsGuide({ touch = false }) {
  return (
    <table className="text-left text-sm">
      <thead>
        <tr className="text-[#b9c6f5]">
          <th className="pb-1.5 pr-4 font-normal">{touch ? 'Do this' : 'Key'}</th>
          <th className="pb-1.5 pr-4 font-normal">On snow</th>
          <th className="pb-1.5 font-normal">In the air</th>
        </tr>
      </thead>
      <tbody>
        {(touch ? TOUCH_CONTROLS : CONTROLS).map((c) => (
          <tr key={c.keys[0]}>
            <td className="whitespace-nowrap py-1 pr-4">
              <span className="inline-flex items-center gap-1">
                {c.keys.map((k) => <Key key={k}>{k}</Key>)}
                {c.alt && <span className="ml-1 text-xs text-[#b9c6f5]">or {c.alt}</span>}
              </span>
            </td>
            <td className="py-1 pr-4">{c.snow}</td>
            <td className="py-1 text-sun">{c.air}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Stat({ label, value, color }) {
  return (
    <div className="flex items-center gap-2 text-xs sm:text-sm">
      <span className="w-11 shrink-0 text-[#c9d3ff]">{label}</span>
      <span className="flex flex-1 gap-1" role="img" aria-label={`${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="h-2 flex-1 -skew-x-12" style={{ background: i <= value ? color : 'rgba(237,244,255,.16)' }} />
        ))}
      </span>
    </div>
  )
}

function IconButton({ onClick, label, off = false, children }) {
  return (
    <button
      type="button" aria-label={label} title={label}
      onClick={(e) => { e.currentTarget.blur(); onClick() }}
      className="pointer-events-auto relative grid size-11 place-items-center rounded-full bg-night/80 text-ice transition-colors hover:bg-sun hover:text-night"
    >
      {children}
      {off && <span className="absolute h-0.5 w-7 rotate-45 rounded bg-hot" />}
    </button>
  )
}

function Volume({ label, value, onChange }) {
  return (
    <label className="flex items-center gap-3 text-lg">
      <span className="w-16">{label}</span>
      <input
        type="range" min="0" max="1" step="0.05" value={value} className="h-6 w-44 accent-sun"
        onChange={(e) => onChange(Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()}
      />
    </label>
  )
}

function SelectScreen({ selected, onSelect, onStart, muted, onMute, music, onMusic }) {
  const a = ANIMALS[selected]
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      <header className="safe-l safe-r flex items-start justify-between p-4 sm:p-6 short:p-3">
        <div>
          <h1 className="display title-ink text-5xl uppercase text-sun sm:text-7xl lg:text-8xl short:text-4xl">
            Wildbeast<br /><span className="ml-[0.5em] text-ice">Tricky</span>
          </h1>
        </div>
        <div className="flex items-start gap-3">
          <div className="slab hidden px-7 py-4 lg:block"><ControlsGuide /></div>
          <IconButton onClick={onMusic} label={music ? 'Turn music off (N)' : 'Turn music on (N)'} off={!music}><Music size={22} /></IconButton>
          <IconButton onClick={onMute} label={muted ? 'Unmute' : 'Mute'}>{muted ? <VolumeX size={22} /> : <Volume2 size={22} />}</IconButton>
        </div>
      </header>

      <div className="pointer-events-auto bg-linear-to-t from-night via-night/85 to-transparent px-3 pb-4 pt-12 sm:px-6 sm:pb-6 short:pb-3 short:pt-6">
        <div className="safe-b mx-auto flex max-w-6xl flex-col gap-3 short:gap-2">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 short:flex-nowrap">
            <div className="min-w-0" key={a.id}>
              <p className="display rise text-3xl uppercase sm:text-4xl short:text-2xl" style={{ color: a.color }}>{a.name} the {a.species}</p>
              <p className="mt-1 text-sm sm:text-base short:text-xs"><strong>{a.uber}.</strong> {a.blurb}</p>
            </div>
            <p className="ink hidden text-sm font-bold text-sun pointer-coarse:portrait:block">Turn your phone sideways to see more of the run.</p>
            <button type="button" onClick={onStart} className="cta display flex items-center gap-3 shrink-0 bg-flare px-9 py-3 text-3xl uppercase text-white hover:bg-hot short:py-2.5 short:text-2xl">
              <Flag size={26} /> Drop in
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-4 short:grid-cols-4 short:gap-2" role="radiogroup" aria-label="Choose your animal">
            {ANIMALS.map((n, i) => {
              const on = i === selected
              return (
                <button
                  key={n.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(i)} onDoubleClick={onStart}
                  className="rounded-lg border-[3px] bg-dusk/90 p-2.5 text-left transition-transform hover:-translate-y-1 sm:p-3.5 short:px-2.5 short:py-1.5"
                  style={{ borderColor: on ? n.color : 'transparent', background: on ? '#3a2790' : undefined }}
                >
                  <span className="display block text-xl uppercase sm:text-2xl short:text-lg" style={{ color: on ? n.color : '#edf4ff' }}>{n.name}</span>
                  <span className="mt-1.5 block space-y-1 short:mt-0.5 short:space-y-0">
                    <Stat label="Speed" value={n.speed} color={n.color} />
                    <Stat label="Air" value={n.air} color={n.color} />
                    <Stat label="Shove" value={n.shove} color={n.color} />
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}

function WildMeter({ letters, wildT }) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex gap-1.5">
        {LETTERS.map((l, i) => {
          const on = i < letters
          return (
            <span
              key={`${l.ch}${on}`}
              className={`display grid h-11 w-10 -skew-x-6 place-items-center text-3xl sm:h-14 sm:w-13 sm:text-5xl short:h-9 short:w-9 short:text-2xl ${on ? 'lit' : ''}`}
              style={on ? { background: l.color, color: '#170f3d', boxShadow: `0 0 22px ${l.color}` } : { background: 'rgba(23,15,61,.72)', color: 'rgba(237,244,255,.4)' }}
            >
              {l.ch}
            </span>
          )
        })}
      </div>
      {wildT > 0 && (
        <div className="mt-1.5 h-2.5 w-full overflow-hidden bg-night/80">
          <div className="h-full bg-linear-to-r from-flare to-sun" style={{ width: `${(wildT / WILD_TIME) * 100}%` }} />
        </div>
      )}
    </div>
  )
}

const POP_STYLE = {
  shove: 'text-flare text-4xl sm:text-5xl',
  wild: 'text-sun text-5xl sm:text-6xl',
  uber: 'text-hot text-4xl sm:text-6xl [@media(max-height:500px)]:text-2xl',
  bad: 'text-[#ff5d5d] text-4xl sm:text-5xl',
  ring: 'text-volt text-2xl sm:text-3xl',
}

function Hud({ hud, pops, phase, touch }) {
  const trick = pops.filter((p) => p.kind === 'trick').slice(-1)[0]
  const late = pops.filter((p) => p.kind !== 'trick').at(-1)?.kind === 'bad'
  const uber = !late && pops.some((p) => p.kind === 'uber')
  const centre = pops.filter((p) => (uber ? p.kind === 'uber' : p.kind !== 'trick' && p.kind !== 'uber')).slice(uber ? -1 : -2)
  const wild = hud.wildT > 0
  const dim = `transition-opacity duration-300 ${hud.star ? 'opacity-0' : ''}`
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="speedlines" style={{ opacity: hud.boosting && !hud.star ? (wild ? 0.7 : 0.45) : 0 }} />
      {wild && !hud.star && <div className="wildframe" />}
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{ opacity: hud.star ? 1 : 0, background: 'radial-gradient(ellipse at 50% 48%, rgba(23,15,61,0) 42%, rgba(23,15,61,.62) 100%)' }}
      />
      {hud.ready && !uber && (
        <div className={`absolute inset-x-0 flex justify-center px-4 ${touch ? 'bottom-[25%] [@media(max-height:500px)]:bottom-[5%]' : 'bottom-[17%] sm:bottom-[9%]'}`}>
          <p className="display ink flex -skew-x-6 items-center gap-3 bg-night/80 px-4 py-2 text-lg uppercase text-sun sm:text-2xl [@media(max-height:500px)]:text-xs">
            <span className="bg-sun px-2.5 py-0.5 text-night" style={{ textShadow: 'none' }}>{hud.air ? (touch ? 'Hold Wild' : 'Hold Space') : 'Jump'}</span>
            {hud.air ? hud.ready : `then hold ${touch ? 'Wild' : 'Space'}: ${hud.ready}`}
          </p>
        </div>
      )}

      {hud.letGo && <p className="display title-ink pop absolute inset-x-0 top-[24%] text-center text-6xl uppercase text-volt sm:text-8xl short:top-[27%] short:text-4xl" role="status">Let go!</p>}

      <div className="absolute left-1/2 top-3 -translate-x-1/2 sm:top-5">
        <WildMeter letters={hud.letters} wildT={hud.wildT} />
        <p className="display ink num mt-1.5 text-center text-2xl sm:text-3xl">{fmtTime(hud.time)}</p>
      </div>

      <div className="safe-r absolute right-3 top-16 max-w-[42vw] text-right sm:right-6 sm:top-5 sm:max-w-sm">
        <p className="display ink num text-3xl text-ice sm:text-5xl">{hud.score.toLocaleString('en-US')}</p>
        <p className="ink text-xs sm:text-sm">Score</p>
        {trick && hud.live.length === 0 && (
          <div key={trick.key} className="pop mt-2">
            <p className="display ink num text-3xl text-sun sm:text-5xl">{trick.text}</p>
            <p className="ink mt-1 text-sm font-bold sm:text-base">{trick.sub}</p>
          </div>
        )}
        {hud.live.length > 0 && !hud.star && <p className="display ink mt-2 text-xl text-volt sm:text-3xl">{hud.live.join(' + ')}</p>}
      </div>

      <div className={`absolute inset-x-0 flex flex-col items-center gap-1 px-4 text-center ${uber ? (touch ? 'bottom-[21%] [@media(max-height:500px)]:bottom-[4%]' : 'bottom-[5%]') : 'top-[21%]'}`}>
        {phase === 'countdown' && hud.count > 0 && <p key={hud.count} className="display title-ink pop text-[9rem] text-sun sm:text-[13rem] short:text-[7rem]">{hud.count}</p>}
        {centre.map((p) => (
          <div key={p.key} className="pop">
            <p className={`display ink uppercase ${POP_STYLE[p.kind]}`}>{p.text}</p>
            {p.sub && <p className="ink text-sm font-bold sm:text-lg">{p.sub}</p>}
          </div>
        ))}
      </div>

      {hud.charge > 0 && (
        <div className="absolute bottom-[24%] left-1/2 h-3 w-44 -translate-x-1/2 -skew-x-12 bg-night/75 p-0.5">
          <div className="h-full" style={{ width: `${hud.charge * 100}%`, background: hud.charge >= 1 ? '#ffe11a' : '#19d3ff' }} />
        </div>
      )}

      <div className={`absolute ${touch ? 'safe-l left-3 top-[10.5rem] w-32 sm:left-6 sm:top-[4.5rem] sm:w-40' : 'bottom-4 left-3 w-40 sm:bottom-6 sm:left-6 sm:w-64'} ${dim}`}>
        <p className={`display ink num ${touch ? 'text-3xl' : 'text-5xl sm:text-7xl'}`}>{hud.kmh}<span className={`ml-1.5 ${touch ? 'text-base' : 'text-lg sm:text-2xl'}`}>KM/H</span></p>
        <div className="mt-1 flex items-center gap-2">
          <Zap size={20} className={hud.boosting ? 'text-sun' : 'text-volt'} fill="currentColor" />
          <div className="h-4 flex-1 -skew-x-12 bg-night/75 p-0.5 sm:h-5" role="meter" aria-label="Boost" aria-valuenow={Math.round(hud.boost)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full" style={{ width: `${hud.boost}%`, background: wild ? 'linear-gradient(90deg,#ff6a1a,#ffe11a)' : 'linear-gradient(90deg,#1577ff,#19d3ff)' }} />
          </div>
        </div>
      </div>

      <div className={`absolute ${touch ? 'safe-l left-3 top-[14.5rem] w-32 sm:left-6 sm:top-[8.5rem] sm:w-40' : 'bottom-4 right-3 w-40 text-right sm:bottom-6 sm:right-6 sm:w-64'} ${dim}`}>
        <p className={`display ink ${touch ? 'text-3xl' : 'text-5xl sm:text-7xl'}`}>{ordinal(hud.pos)}<span className={touch ? 'ml-1 text-lg' : 'ml-1 text-2xl sm:text-3xl'}> / 4</span></p>
        <div className="relative mt-2 h-3 bg-night/75">
          <div className="absolute inset-y-0 right-0 w-1.5 bg-ice" />
          {hud.racers.map((r) => (
            <span
              key={r.id} className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
              style={{ left: `${r.p * 100}%`, width: r.me ? 22 : 14, height: r.me ? 22 : 14, background: r.color, borderColor: r.me ? '#fff' : '#170f3d', zIndex: r.me ? 2 : 1 }}
            />
          ))}
        </div>
      </div>
    </div>
  )
}

function TouchButton({ name, onPress, className = '', label, on = false, children }) {
  const [down, setDown] = useState(false)
  const set = (v) => { setDown(v); onPress(name, v) }
  return (
    <button
      type="button" aria-label={label} data-down={down || on} tabIndex={-1}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); set(true) }}
      onPointerUp={() => set(false)} onPointerCancel={() => set(false)} onContextMenu={(e) => e.preventDefault()}
      className={`touch pointer-events-auto grid place-items-center rounded-full ${className}`}
    >
      {children}
    </button>
  )
}

/* Drag anywhere on the left half of the screen: the stick appears under the thumb and follows it. */
const STICK = 50

function ThumbStick({ onSteer, hint }) {
  const base = useRef(null)
  const knob = useRef(null)
  const from = useRef(null)
  const [on, setOn] = useState(false)
  const move = (e) => {
    const f = from.current
    if (f?.id !== e.pointerId) return
    const reach = (v) => Math.max(-STICK, Math.min(STICK, v))
    const dx = reach(e.clientX - f.x)
    const dy = reach(e.clientY - f.y)
    /* pulled past the rim, the stick comes along, so turning back is instant */
    f.x = e.clientX - dx
    f.y = e.clientY - dy
    base.current.style.transform = `translate(${f.x - f.left}px, ${f.y - f.top}px)`
    knob.current.style.transform = `translate(${dx}px, ${dy}px)`
    const soft = (v) => (Math.abs(v) < 6 ? 0 : (v - Math.sign(v) * 6) / (STICK - 6))
    onSteer(soft(dx), soft(dy))
  }
  const end = (e) => {
    if (from.current?.id !== e.pointerId) return
    from.current = null
    base.current.style.transform = knob.current.style.transform = ''
    setOn(false)
    onSteer(0, 0)
  }
  return (
    <div
      role="presentation" className="pointer-events-auto absolute inset-y-0 left-0 w-1/2 touch-none"
      onPointerDown={(e) => {
        if (from.current) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        const box = base.current.getBoundingClientRect()
        from.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: box.left + box.width / 2, top: box.top + box.height / 2 }
        setOn(true)
        move(e)
      }}
      onPointerMove={move} onPointerUp={end} onPointerCancel={end} onContextMenu={(e) => e.preventDefault()}
    >
      <div ref={base} className="stick safe-l safe-b absolute bottom-6 left-8 grid size-32 place-items-center rounded-full short:bottom-4 short:size-28" data-on={on}>
        <ArrowLeft size={24} className="absolute left-2" /><ArrowRight size={24} className="absolute right-2" />
        <div ref={knob} className="knob size-14 rounded-full" />
        {hint && !on && <p className="ink absolute -top-8 whitespace-nowrap text-sm font-bold">Drag to steer</p>}
      </div>
    </div>
  )
}

function TouchControls({ hud, phase, onPress, onSteer }) {
  const hint = phase === 'countdown' || (phase === 'race' && hud.time < 5)
  const act = hud.letGo ? 'Let go' : hud.star ? 'Hold' : hud.air ? (hud.ready ? 'Wild' : 'Grab') : 'Jump'
  useEffect(() => {
    if (hud.letGo) navigator.vibrate?.(40)
  }, [hud.letGo])
  return (
    <div className="pointer-events-none absolute inset-0">
      <ThumbStick onSteer={onSteer} hint={hint} />
      <div className="safe-r safe-b absolute bottom-6 right-5 flex items-end gap-4 short:bottom-4">
        <TouchButton name="boost" label="Boost" on={hud.cruise} onPress={onPress} className="display size-20 text-base uppercase"><span className="grid place-items-center gap-0.5"><Zap size={26} fill="currentColor" />Boost</span></TouchButton>
        <div className="relative">
          {hint && <p className="ink absolute -top-8 right-0 whitespace-nowrap text-sm font-bold">Hold, let go to jump</p>}
          <TouchButton name="jump" label="Jump, grab or Wild trick" onPress={onPress} className={`display size-30 text-2xl uppercase ${hud.ready && hud.air ? 'touch-wild' : ''}`}>
            <span className="grid place-items-center gap-0.5">{hud.air ? <Sparkles size={30} /> : <ArrowBigUp size={34} fill="currentColor" />}{act}</span>
          </TouchButton>
        </div>
      </div>
    </div>
  )
}

const MEDALS = ['linear-gradient(160deg,#fffbd0,#ffd021 45%,#c27a06)', 'linear-gradient(160deg,#ffffff,#c9d6ee 45%,#7888ad)', 'linear-gradient(160deg,#ffe2c4,#e08a48 45%,#8a4418)', 'linear-gradient(160deg,#5b48b8,#3a2790)']

function Podium({ results, onAgain, onMenu }) {
  const me = results.find((r) => r.me)
  const head = ['You won the mountain!', 'So close! Second place.', 'Third, on the podium.', 'Fourth. Shake it off.'][me.place - 1]
  return (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-center p-3 beside:items-center beside:justify-end beside:p-8">
      <section className="results pointer-events-auto max-h-full w-full max-w-md short:max-w-[21rem] overflow-y-auto rounded-xl bg-night/90" aria-label="Race results">
        <div className="h-1.5" style={{ background: MEDALS[me.place - 1] }} />
        <div className="p-4 sm:p-6 short:p-3">
          <h2 className="display text-3xl uppercase text-sun sm:text-[2.75rem] short:text-2xl">{head}</h2>
          <ol className="num mt-3 grid gap-1.5 sm:mt-5 sm:gap-2 short:mt-2 short:gap-1">
            {results.map((r, i) => (
              <li key={r.id} className={`result flex items-center gap-3 rounded-lg p-1.5 pr-3 sm:p-2 sm:pr-4 short:p-1 short:pr-3 ${r.me ? 'bg-[#3f2ba0] ring-2 ring-sun' : 'bg-dusk/70'}`} style={{ animationDelay: `${2.6 + i * 0.12}s` }}>
                <span className={`display grid size-9 shrink-0 place-items-center rounded-md text-2xl sm:size-12 sm:text-3xl short:size-9 short:text-2xl ${r.place < 4 ? 'text-night' : 'text-ice'}`} style={{ background: MEDALS[r.place - 1] }}>
                  <span className="sr-only">{ordinal(r.place)}</span><span aria-hidden="true">{r.place}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="display flex items-center gap-2 text-xl uppercase sm:text-2xl short:text-lg" style={{ color: r.color }}>
                    {r.name}{r.place === 1 && <Trophy size={18} className="text-sun" aria-hidden="true" />}{r.me && <span className="font-body text-sm not-italic normal-case text-ice">you</span>}
                  </span>
                  <span className="block text-sm text-[#c9d3ff] short:text-xs">{r.score.toLocaleString('en-US')} trick points</span>
                </span>
                <span className="text-right text-lg font-bold sm:text-xl">{i ? `+${Math.max(0, r.time - results[0].time).toFixed(2)}` : fmtTime(r.time)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex justify-between text-sm text-[#c9d3ff] sm:mt-4 sm:text-base short:mt-2 short:text-sm"><span>Your best combo</span><strong className="num text-ice">{me.best.toLocaleString('en-US')}</strong></p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-5 short:mt-2">
            <button type="button" onClick={onAgain} className="cta display flex items-center justify-center gap-2 bg-flare py-3 text-xl uppercase text-white hover:bg-hot sm:text-2xl short:py-2 short:text-lg"><RotateCcw size={20} />Race again</button>
            <button type="button" onClick={onMenu} className="cta display flex items-center justify-center gap-2 bg-[#3a2790] py-3 text-xl uppercase text-ice hover:bg-[#4c36b5] sm:text-2xl short:py-2 short:text-lg"><Users size={20} />New animal</button>
          </div>
        </div>
      </section>
    </div>
  )
}

/* phones: the whole screen, held sideways. Browsers that cannot do this (iPhone) simply stay as they are. */
async function wideScreen() {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    await screen.orientation.lock('landscape')
  } catch {
    /* not supported here */
  }
}

export default function App() {
  const host = useRef(null)
  const game = useRef(null)
  const popKey = useRef(0)
  const [ready, setReady] = useState(false)
  const [phase, setPhase] = useState('menu')
  const [selected, setSelected] = useState(0)
  const [hud, setHud] = useState(EMPTY_HUD)
  const [pops, setPops] = useState([])
  const [results, setResults] = useState(null)
  const [muted, setMuted] = useState(false)
  const [music, setMusic] = useState(true)
  const [level, setLevel] = useState(sound.level)
  const [paused, setPaused] = useState(false)
  const [guide, setGuide] = useState(false)
  const [error, setError] = useState('')
  const [touch, setTouch] = useState(() => window.matchMedia('(pointer: coarse)').matches)

  useEffect(() => {
    const timers = new Set()
    const cb = {
      onPhase: setPhase,
      onHud: setHud,
      onResults: setResults,
      onPop: (p) => {
        const key = ++popKey.current
        setPops((list) => [...list.slice(-4), { ...p, key }])
        const id = setTimeout(() => {
          timers.delete(id)
          setPops((list) => list.filter((q) => q.key !== key))
        }, { trick: 2400, wild: 2600, uber: 1700, ring: 900 }[p.kind] || 1400)
        timers.add(id)
      },
    }
    /* let the loading message paint before the characters are sculpted */
    const boot = setTimeout(() => {
      try {
        game.current = new Game(host.current, cb)
        setReady(true)
      } catch (e) {
        console.error(e)
        setError('This game needs WebGL. Turn on hardware acceleration in your browser settings, then reload.')
      }
    }, 50)
    return () => {
      clearTimeout(boot)
      timers.forEach(clearTimeout)
      game.current?.dispose()
      game.current = null
    }
  }, [])

  const choose = useCallback((i) => {
    sound.init()
    sound.click()
    setSelected(i)
    game.current?.select(i)
  }, [])

  const start = useCallback(() => {
    sound.init()
    sound.click()
    document.activeElement?.blur?.()
    if (touch) wideScreen()
    setPops([])
    setResults(null)
    setPaused(false)
    setGuide(false)
    setHud(EMPTY_HUD)
    game.current?.startRace(selected)
  }, [selected, touch])

  const menu = useCallback(() => {
    sound.click()
    setPops([])
    setResults(null)
    setPaused(false)
    setPhase('menu')
    game.current?.toMenu()
    game.current?.select(selected)
  }, [selected])

  const pause = useCallback((p) => {
    setPaused(p)
    game.current?.setPaused(p)
  }, [])

  const mute = useCallback(() => {
    sound.init()
    setMuted((m) => {
      sound.setMuted(!m)
      return !m
    })
  }, [])

  const toggleMusic = useCallback(() => {
    sound.init()
    setMusic((m) => {
      sound.setMusic(!m)
      return !m
    })
  }, [])

  const volume = useCallback((name, v) => {
    sound.setLevel(name, v)
    setLevel((l) => ({ ...l, [name]: v }))
    if (name === 'sfx') sound.click()
  }, [])

  const racing = phase === 'countdown' || phase === 'race' || phase === 'finish'

  useEffect(() => {
    const onDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.code === 'KeyM' && !e.repeat) return mute()
      if (e.code === 'KeyN' && !e.repeat) return toggleMusic()
      if (phase === 'menu') {
        const step = { ArrowLeft: -1, KeyA: -1, ArrowRight: 1, KeyD: 1 }[e.code]
        if (step) {
          e.preventDefault()
          choose((selected + step + ANIMALS.length) % ANIMALS.length)
        } else if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat && (document.activeElement?.tagName !== 'BUTTON' || document.activeElement.getAttribute('role') === 'radio')) {
          e.preventDefault()
          start()
        }
        return
      }
      if (!racing) return
      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) return pause(!paused)
      const k = KEYMAP[e.code]
      if (k && !paused) {
        e.preventDefault()
        if (!e.repeat) game.current?.press(k, true)
      }
    }
    const onUp = (e) => {
      const k = KEYMAP[e.code]
      if (!k || !racing) return
      if (!paused) e.preventDefault()
      game.current?.press(k, false)
    }
    const onBlur = () => game.current?.releaseAll()
    const onHide = () => {
      sound.suspend(document.hidden)
      if (document.hidden && racing) pause(true)
    }
    window.addEventListener('keydown', onDown)
    window.addEventListener('keyup', onUp)
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('keydown', onDown)
      window.removeEventListener('keyup', onUp)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [phase, racing, paused, selected, choose, start, pause, mute, toggleMusic])

  const press = useCallback((name, down) => game.current?.press(name, down), [])
  const steer = useCallback((x, y) => game.current?.steer(x, y), [])

  /* the first finger on the screen brings up the touch controls */
  useEffect(() => {
    const onTouch = (e) => { if (e.pointerType === 'touch') setTouch(true) }
    window.addEventListener('pointerdown', onTouch, true)
    return () => window.removeEventListener('pointerdown', onTouch, true)
  }, [])

  return (
    <main className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />

      {!ready && !error && <p role="status" className="display absolute inset-0 grid place-items-center text-3xl text-ice">Waxing the boards...</p>}

      {ready && phase === 'menu' && !error && <SelectScreen selected={selected} onSelect={choose} onStart={start} muted={muted} onMute={mute} music={music} onMusic={toggleMusic} />}

      {racing && (
        <>
          <Hud hud={hud} pops={pops} phase={phase} touch={touch} />
          {touch && <TouchControls hud={hud} phase={phase} onPress={press} onSteer={steer} />}
          <div className="safe-l pointer-events-none absolute left-3 top-3 flex flex-col gap-2 sm:flex-row sm:left-6 sm:top-5">
            <IconButton onClick={() => pause(!paused)} label="Pause">{paused ? <Play size={20} /> : <Pause size={20} />}</IconButton>
            <IconButton onClick={toggleMusic} label={music ? 'Turn music off (N)' : 'Turn music on (N)'} off={!music}><Music size={20} /></IconButton>
            <IconButton onClick={mute} label={muted ? 'Unmute' : 'Mute'}>{muted ? <VolumeX size={20} /> : <Volume2 size={20} />}</IconButton>
            <span className={`hidden gap-2 ${touch ? 'lg:flex' : 'sm:flex'}`}>
              <IconButton onClick={() => setGuide((g) => !g)} label="Show controls"><HelpCircle size={20} /></IconButton>
              <IconButton onClick={() => setTouch((t) => !t)} label="Toggle touch buttons"><Gamepad2 size={20} /></IconButton>
            </span>
          </div>
          {((phase === 'countdown' && !touch) || guide) && !paused && (
            <div className={`slab absolute left-1/2 hidden -translate-x-1/2 px-8 py-4 sm:block ${touch ? 'bottom-52' : 'bottom-6'}`}><ControlsGuide touch={touch} /></div>
          )}
          {paused && (
            <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-night/75 p-4 short:p-2">
              <div className="flex flex-col items-center gap-6 short:gap-3">
                <h2 className="display text-6xl uppercase text-sun short:text-3xl">Paused</h2>
                <ControlsGuide touch={touch} />
                <div className="flex flex-wrap justify-center gap-x-8 gap-y-3">
                  <Volume label="Music" value={level.music} onChange={(v) => volume('music', v)} />
                  <Volume label="Sounds" value={level.sfx} onChange={(v) => volume('sfx', v)} />
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <button type="button" onClick={() => pause(false)} className="cta display flex items-center gap-2.5 bg-flare px-8 py-2.5 text-2xl uppercase text-white hover:bg-hot"><Play size={22} />Resume</button>
                  <button type="button" onClick={start} className="cta display flex items-center gap-2.5 bg-[#3a2790] px-8 py-2.5 text-2xl uppercase hover:bg-[#4c36b5]"><RotateCcw size={22} />Restart</button>
                  <button type="button" onClick={menu} className="cta display flex items-center gap-2.5 bg-[#3a2790] px-8 py-2.5 text-2xl uppercase hover:bg-[#4c36b5]"><Users size={22} />Change animal</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {phase === 'podium' && results && <Podium results={results} onAgain={start} onMenu={menu} />}

      {error && <p className="absolute inset-0 grid place-items-center p-8 text-center text-xl">{error}</p>}
    </main>
  )
}
