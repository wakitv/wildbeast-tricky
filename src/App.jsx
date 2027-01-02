import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  ArrowBigUp, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Clock, CloudDrizzle, CloudLightning, Flag, Gamepad2, HelpCircle, Lock, Music, Pause, Play,
  RotateCcw, Sparkles, Store, Sun, Trophy, Users, Video, Volume2, VolumeX, X, Zap,
} from 'lucide-react'
import { PORTAL, adState, hasBreaks, loadAds, onAdState, takeBreak, tellPlaying, testAd, watchAd } from './ads.js'
import { inFrame } from './wide.js'

/* ============================================================================
   GRAPHICS LEVEL
   0 computers, 1 phones, 2 weak phones. Graphics chips in phones have little
   memory: too much geometry or too many large pictures and the chip gives up,
   which leaves an empty white screen. When that happens the game notices, goes
   one level down and starts again by itself. ?graphics=0, 1 or 2 forces one.
============================================================================ */
const LEVEL_KEY = 'wildbeast-tricky-graphics'
const LEVEL_DAYS = 3
const SAVED_LEVEL = (() => {
  let text = ''
  try { text = localStorage.getItem(LEVEL_KEY) || '' } catch { /* storage is blocked */ }
  if (!text && window.name.startsWith(LEVEL_KEY)) text = window.name.slice(LEVEL_KEY.length)
  try {
    const v = JSON.parse(text)
    if (Date.now() - v.at < LEVEL_DAYS * 864e5) return { level: Number(v.level) || 0, tries: Number(v.tries) || 0 }
  } catch { /* nothing saved */ }
  return { level: 0, tries: 0 }
})()
function saveLevel(level, tries) {
  const text = JSON.stringify({ level, tries, at: Date.now() })
  try { localStorage.setItem(LEVEL_KEY, text) } catch { window.name = LEVEL_KEY + text }
}
const CHIP = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch {
    return ''
  }
})()
const LEVEL = (() => {
  const asked = new URLSearchParams(window.location.search).get('graphics')
  if (/^[012]$/.test(asked || '')) return Number(asked)
  const weak = /Mali-(4\d\d|T\d|G3\d|G5[12])|Adreno \(TM\) ([345]\d\d|61\d)|PowerVR|Vivante|VideoCore|SwiftShader|llvmpipe|Basic Render/i.test(CHIP)
  const phone = window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  const small = /CrOS/.test(navigator.userAgent) && navigator.deviceMemory <= 4
  const fits = weak || (phone && navigator.deviceMemory <= 2) ? 2 : phone || small ? 1 : 0
  return Math.max(fits, Math.min(2, SAVED_LEVEL.level))
})()
const pick = (computer, phone, weak) => [computer, phone, weak][LEVEL]
/* start again one level lower; false when that has been tried often enough */
function lowerGraphics() {
  if (SAVED_LEVEL.tries >= 3) return false
  saveLevel(Math.min(2, LEVEL + 1), SAVED_LEVEL.tries + 1)
  window.location.reload()
  return true
}

/* ============================================================================
   ROSTER + SHARED CONSTANTS
============================================================================ */

/* Four signature tricks each, in the order up, down, left, right. time is the length of one set in seconds,
   face how far the body turns out of its sideways stance towards the camera. */
const ANIMALS = [
  {
    id: 'dash', name: 'Dash', species: 'Cheetah', speed: 5, air: 4, shove: 3,
    blurb: 'The fastest rider on the mountain, with the balance to hold any line.',
    tricks: [
      { name: 'Turbo Torpedo', time: 0.75, face: 0 }, { name: 'Cheetah Double Flip', time: 1, face: -0.5 },
      { name: 'Breakdance Spin', time: 0.95, face: 0 }, { name: 'Paw Handstand', time: 0.9, face: 0 },
    ],
    color: '#19d3ff', accent: '#ff2e88', fx: ['#e2bf8a', '#cda468', '#f0dcb6'], bits: ['#d9b95a', '#b8923c', '#ead79a', '#8f8a3a'],
  },
  {
    id: 'rusty', name: 'Rusty', species: 'Panda', speed: 4, air: 5, shove: 3,
    blurb: 'A heavyweight breakdancer with big air and a bamboo pole.',
    tricks: [
      { name: 'Headspin Helicopter', time: 0.9, face: -0.4 }, { name: 'Panda Cannonball', time: 0.75, face: -0.6 },
      { name: 'Bamboo Whip', time: 0.85, face: 0 }, { name: 'Acrobat Wheel-Grab', time: 0.85, face: -0.7 },
    ],
    color: '#ff7a1f', accent: '#9dff2e', fx: ['#ffb02e', '#ff5a14', '#ffe98a'], bits: ['#7f9c2c', '#a9b23a', '#c98a2a', '#b4531e'],
  },
  {
    id: 'blaze', name: 'Blaze', species: 'Wolf', speed: 4, air: 4, shove: 4,
    blurb: 'Leader of the pack. Balanced in speed, air and strength.',
    tricks: [
      { name: 'Howling Tornado', time: 0.8, face: -0.9 }, { name: 'Wolf Kickflip', time: 0.8, face: -0.7 },
      { name: 'Wolf Whirlwind', time: 0.95, face: 0 }, { name: 'Paw Tap Rodeo', time: 0.95, face: -0.6 },
    ],
    color: '#a45bff', accent: '#19d3ff', fx: ['#eef3fa', '#cfdaea', '#b3c2d8'], bits: ['#ffffff', '#dfeafa', '#bcd0ea'],
  },
  {
    id: 'tank', name: 'Tank', species: 'Gorilla', speed: 3, air: 4, shove: 5,
    blurb: 'Pure strength. The Jungle Slam slows every rival nearby.',
    tricks: [
      { name: 'Jungle Slam', time: 0.8, face: -0.9 }, { name: 'Barrel Drop', time: 0.8, face: -0.5 },
      { name: 'Silverback Swing', time: 1, face: 0 }, { name: 'Mid-Air Chest Beat', time: 0.8, face: -0.9 },
    ],
    color: '#ffd21a', accent: '#ff3b30', fx: ['#b98f62', '#98714a', '#cdaa7e'], bits: ['#6e5b49', '#4b392b', '#8d7763', '#5a3218'],
  },
  {
    id: 'coby', name: 'Coby', species: 'Jack Russell Terrier', speed: 5, air: 3, shove: 4,
    blurb: 'Small, fast and fearless, with a strong shove for the size.',
    tricks: [
      { name: 'Tail Chase', time: 0.9, face: -0.4 }, { name: 'Barrel Roll', time: 0.85, face: -0.5 },
      { name: 'Super Coby', time: 0.95, face: 0 }, { name: 'Shake a Paw', time: 0.95, face: -0.7 },
    ],
    color: '#ff5a6a', accent: '#ffd21a', fx: ['#f0b51f', '#d8423c', '#3a7fd0'], bits: ['#f2f8ff', '#cfe4f4', '#e4d3b4'], price: 7999,
  },
  {
    id: 'chameleon', name: 'Pixel', species: 'Chameleon', speed: 3, air: 5, shove: 4,
    blurb: 'A master of the air who changes color and vanishes mid-trick.',
    tricks: [
      { name: 'Tongue Snap', time: 1, face: 0 }, { name: 'Color Swirl', time: 0.9, face: -0.4 },
      { name: 'Tail Hang', time: 1, face: 0 }, { name: 'Vanish', time: 1, face: -0.4 },
    ],
    color: '#5be04a', accent: '#ff4fb0', fx: ['#ff5fa8', '#ffd23a', '#28c8e0', '#6fe05a', '#a06bff'], bits: ['#ff4fb0', '#ffe036', '#19d3ff', '#7dff5a'], price: 9999,
  },
  {
    id: 'croc', name: 'Snapper', species: 'Saltwater Crocodile', speed: 4, air: 3, shove: 5,
    blurb: 'The heavyweight of the river, famous for the Death Roll.',
    tricks: [
      { name: 'Death Roll', time: 0.95, face: 0 }, { name: 'Tail Whip', time: 0.9, face: -0.4 },
      { name: 'Croc Bite', time: 1, face: 0 }, { name: 'Swamp Dive', time: 0.9, face: -0.4 },
    ],
    color: '#9ad13a', accent: '#ff7a1a', fx: ['#8fb7a8', '#b9d2c2', '#6f9483'], bits: ['#e6f6f2', '#b7dcd2', '#8fc0b0'], price: 12999,
  },
  {
    id: 'tamaraw', name: 'Mindo', species: 'Tamaraw', speed: 5, air: 2, shove: 5,
    blurb: 'The wild buffalo of Mindoro. Fast, strong and hard to move.',
    tricks: [
      { name: 'Horn Spin', time: 1, face: 0 }, { name: 'Buffalo Roll', time: 0.85, face: -0.5 },
      { name: 'Rodeo Kick', time: 0.95, face: 0 }, { name: 'Thunder Stomp', time: 0.9, face: -0.6 },
    ],
    color: '#ffb84a', accent: '#19c46a', fx: ['#a9794c', '#8a5d38', '#c59a68'], bits: ['#6f8f2a', '#93ad3c', '#6b4526', '#4d3018'], price: 15999,
  },
  {
    id: 'eagle', name: 'Talon', species: 'Philippine Eagle', speed: 5, air: 5, shove: 2,
    blurb: 'King of the forest sky. Top speed and air, but easy to shove.',
    tricks: [
      { name: 'Sky Dive', time: 0.95, face: 0 }, { name: 'Wing Over', time: 0.9, face: -0.4 },
      { name: 'Talon Lift', time: 1, face: 0 }, { name: 'Feather Storm', time: 1, face: -0.4 },
    ],
    color: '#ffe9b0', accent: '#d3142a', fx: ['#eef4fa', '#d4e2ee', '#bccfe0'], bits: ['#6b4526', '#f4e8d0', '#8a5f38', '#d9b98a'], price: 19999,
  },
]
/* the wide boards and heavy feet of the mountain: who is free from the start */
const DIRS = ['up', 'down', 'left', 'right']

const LETTERS = [
  { ch: 'W', color: '#19d3ff' },
  { ch: 'I', color: '#9dff2e' },
  { ch: 'L', color: '#ffe11a' },
  { ch: 'D', color: '#ff2e88' },
]

/* how many metres one unit across the trail measures */
const WIDER = 1.35
const FINISH = 6000
const PODIUM_S = FINISH + 130
const S0 = -100
const S1 = FINISH + 300
const DS = 2
const EDGE = 17.4
const TAU = Math.PI * 2
const STANCE = Math.PI / 2
const WILD_TIME = 10
/* Signature tricks run in sets, up to three in one jump, for as long as the button is held. Each set is the trick of
   the direction held when it starts; letting go brings the rider back onto the board in OUT_TIME. */
const MAX_SETS = 3
const OUT_TIME = 0.32
const NEW_POINTS = 1000
const REPEAT_POINTS = 600
/* how high the deck rides above the ground, and the size of the tyres */
const RIDE = 0.36
const TYRE = 0.285
const AXLE_Z = 1.16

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
  { s: 3290, x: 0, w: 24, len: 19, h: 5.6, vy: 22 },
  { s: 4052, x: 0, w: 26, len: 20, h: 6.6, vy: 25 },
  { s: 4470, x: 0, w: 25, len: 19, h: 5.8, vy: 22.5 },
  { s: 4706, x: -7, w: 11, len: 13, h: 3.8, vy: 18 },
  { s: 4706, x: 7, w: 11, len: 13, h: 3.8, vy: 18 },
  { s: 5040, x: 0, w: 24, len: 48, h: 5, vy: 20.5, kind: 'table', up: 16, deck: 17 },
  { s: 5852, x: 0, w: 26, len: 20, h: 6.8, vy: 25.5 },
]

/* kind: steel (default, a rusty canyon guardrail), arch (the same, bent up and over), log (a fallen palm)
   or giant (a huge one sawn flat along the top: wide and forgiving) */
const RAILS = [
  { a: 212, b: 278, x0: -7, x1: -7 },
  { a: 222, b: 292, x0: 8, x1: 8 },
  { a: 400, b: 458, x0: -1, x1: -1, kind: 'giant' },
  { a: 566, b: 642, x0: -9, x1: -3 },
  { a: 782, b: 862, x0: 6, x1: 3, kind: 'arch', rise: 3.4 },
  { a: 982, b: 1040, x0: -3, x1: -3 },
  { a: 1142, b: 1212, x0: -10, x1: -4, kind: 'log' },
  { a: 1150, b: 1208, x0: 9, x1: 9 },
  { a: 1354, b: 1422, x0: 0, x1: 6 },
  { a: 1526, b: 1586, x0: -8, x1: -8, kind: 'giant' },
  { a: 1694, b: 1772, x0: 4, x1: -4 },
  { a: 1702, b: 1762, x0: -11, x1: -11, kind: 'log' },
  { a: 2290, b: 2362, x0: -6, x1: -6, kind: 'arch', rise: 4 },
  { a: 2296, b: 2354, x0: 7, x1: 7, kind: 'giant' },
  { a: 2648, b: 2716, x0: -5, x1: 1, kind: 'log' },
  { a: 2652, b: 2720, x0: 9, x1: 9 },
  { a: 3440, b: 3506, x0: -5, x1: -5, kind: 'giant' },
  { a: 3446, b: 3512, x0: 8, x1: 4, kind: 'log' },
  { a: 4304, b: 4376, x0: -8, x1: -8 },
  { a: 4304, b: 4376, x0: 8, x1: 8, kind: 'arch', rise: 3 },
  { a: 4792, b: 4862, x0: 6, x1: 6, kind: 'giant' },
  { a: 4796, b: 4866, x0: -9, x1: -3, kind: 'log' },
  { a: 5604, b: 5664, x0: 0, x1: 0 },
].map((r) => ({ kind: 'steel', ...r, h: { arch: 1.1, giant: 1.2, log: 1.45 }[r.kind] || 1.55 }))

/* shapes dug out of the trail itself: half-pipes and rows of rollers */
const PIPES = [{ a: 1985, b: 2168 }, { a: 3735, b: 3865 }, { a: 5130, b: 5330 }]
const PIPE_H = 5.4
const ROLLERS = [{ s: 2200, n: 4 }, { s: 2738, n: 3 }, { s: 4910, n: 5 }].map((r) => ({ ...r, gap: 17, h: 2.1, len: r.n * 17 }))

const PADS = [
  [72, 0], [186, -7], [192, 8], [312, 4], [382, -8], [540, 5], [652, 0], [764, 8], [880, 0],
  [958, 9], [1112, -9], [1128, 8], [1224, 0], [1336, 1], [1424, -6], [1514, -8], [1584, 6],
  [1670, 4], [1784, 0], [1930, -6], [1936, 6], [1974, 0], [2074, 0], [2184, 0], [2278, -6], [2370, 0],
  [2456, 0], [2574, -11], [2574, 11], [2636, -5], [2726, 5], [2834, 0],
  [3050, 0], [3084, 0], [3120, 0], [3272, 0], [3424, -5], [3526, 0], [3726, 0], [3800, 0], [3876, 0], [4032, 0],
  [4196, -6], [4196, 6], [4268, 0], [4340, 0], [4416, 0], [4452, 0], [4590, -7], [4590, 7], [4688, -7], [4688, 7], [4778, 6], [4780, -9],
  [4896, 0], [5018, 0], [5114, 0], [5204, 0], [5262, 0], [5344, 0], [5384, 0], [5504, 0], [5544, 0], [5586, 0], [5676, 0], [5742, 0], [5832, 0],
].map(([s, x]) => ({ s, x }))

const RINGS = [
  [166, 0, 9.5], [184, 0, 8], [362, -7, 9.5], [380, -7, 8], [512, 5, 9.5], [530, 5, 8],
  [716, 0, 15], [738, -5, 16], [738, 5, 16], [762, 0, 11], [930, -5, 10], [930, 5, 10],
  [1092, 6, 10], [1110, 6, 8.5], [1280, 0, 15], [1302, 0, 17], [1326, 0, 11], [1478, -5, 10],
  [1496, -5, 8.5], [1636, 6, 10], [1654, 6, 8.5], [1842, 0, 17], [1866, -5, 19], [1866, 5, 19], [1892, 0, 13],
  [2032, 14, 12], [2076, -14, 12], [2120, 14, 12], [2326, -6, 8.5], [2424, 0, 12], [2446, 0, 11], [2624, -5, 10], [2624, 5, 10],
  [2896, 0, 17], [2920, -5, 19], [2920, 5, 19], [2946, 0, 13],
  [3330, 0, 15], [3352, -5, 16], [3352, 5, 16], [3376, 0, 11], [3664, -6, 10], [3664, 6, 10], [3780, 14, 12], [3822, -14, 12],
  [4096, 0, 17], [4120, -5, 19], [4120, 5, 19], [4146, 0, 13],
  [4390, -8, 8.5], [4390, 8, 8.5], [4512, 0, 16], [4534, 0, 17], [4558, 0, 11], [4736, -7, 10], [4736, 7, 10], [4754, -7, 8.5], [4754, 7, 8.5],
  [5082, 0, 13], [5104, 0, 11], [5180, 14, 12], [5228, -14, 12], [5276, 14, 12], [5678, 0, 8], [5896, 0, 17], [5920, -5, 19], [5920, 5, 19], [5946, 0, 13],
].map(([s, x, h]) => ({ s, x, h }))

/* What stands on the run. hx and hz are half its width and depth, top is how high you must be to clear it.
   Hay bales burst, gates reward riding between the poles, boulders roll from side to side. */
const KINDS = {
  rock: { hx: 1.7, hz: 1.7, top: 2.3 },
  tree: { hx: 1.3, hz: 1.3, top: 4.6 },
  fence: { hx: 4.2, hz: 0.8, top: 1.5 },
  ball: { hx: 1.9, hz: 1.9, top: 4 },
  hay: { hx: 1.3, hz: 1.2, top: 2.4 },
  gate: { hx: 2.9, hz: 0, top: 4 },
  slide: { hx: 1.8, hz: 1.8, top: 3.6 },
  fell: { hx: 10.4, hz: 1.1, top: 1.8 },
  geyser: { hx: 2.2, hz: 2.4, top: 0.9 },
  swing: { hx: 3.4, hz: 0.9, top: 99 },
  weed: { hx: 1.1, hz: 1.2, top: 2.2 },
  crate: { hx: 1.5, hz: 1.6, top: 3.4 },
  jeep: { hx: 1.5, hz: 3.3, top: 3.2 },
  carabao: { hx: 1.9, hz: 0.8, top: 2.2 },
}
/* Surprises. They wake up as the player comes near, always in plain sight and with seconds to react:
   boulders that break loose from the canyon wall (side they come from, seconds they wait), a coconut palm that
   topples across the trail, geysers that throw you into the sky, a battering log on ropes, huge coconuts rolling
   across, and balikbayan boxes with who knows what inside. */
const SURPRISES = [
  [1950, 1, 'slide', 0], [1964, -1, 'slide', 0.8],
  [3222, 1, 'fell'], [3984, -1, 'fell'],
  [3552, 1, 'slide', 0], [3566, -1, 'slide', 0.7], [3582, 1, 'slide', 1.5],
  [860, 0, 'geyser'], [3640, -6, 'geyser'], [3640, 6, 'geyser'],
  [3890, 0, 'swing'], [3920, 0, 'swing'],
  [374, 0, 'weed', 7], [1022, 0, 'weed', -8], [1580, 0, 'weed', 8], [2562, 0, 'weed', -7], [3474, 0, 'weed', 8], [3518, 0, 'weed', -9],
  [788, -4, 'crate'], [1932, 0, 'crate'], [2262, 0, 'crate'], [3170, -6, 'crate'], [3170, 0, 'crate'], [3170, 6, 'crate'], [4012, -6, 'crate'], [4012, 0, 'crate'], [4012, 6, 'crate'],
  [4400, 0, 'crate'], [4226, 0, 'weed', 8], [4622, 0, 'crate'], [4878, -7, 'geyser'], [4878, 7, 'geyser'], [5236, 0, 'crate'], [5372, 0, 'weed', -8], [5394, 0, 'weed', 9],
  [5706, 1, 'slide', 0], [5720, -1, 'slide', 0.7], [5734, 1, 'slide', 1.5], [5768, 0, 'swing'], [5794, 0, 'swing'],
  [5816, -6, 'crate'], [5816, 0, 'crate'], [5816, 6, 'crate'],
]
/* how the palm lies: from its stump beside the trail to the far lane, which stays open */
const FELL = { from: 17.4, long: 21.5, true: 28.6 }
const SWING = { top: 13.4, rope: 11.2, arc: 1.12 }
const TUNNELS = [{ a: 3072, b: 3150 }, { a: 5490, b: 5562 }]
const inTunnel = (s, room) => TUNNELS.some((t) => s > t.a - room && s < t.b + room)
/* bamboo bridges: the hill drops away to a river on both sides */
const BRIDGES = [{ a: 4284, b: 4404 }, { a: 5592, b: 5682 }]
const bridgeAt = (s) => {
  for (const b of BRIDGES) if (s > b.a && s < b.b) return smooth(b.a, b.a + 9, s) * (1 - smooth(b.b - 9, b.b, s))
  return 0
}
/* the trail runs almost level over a river */
const levelAt = (s) => Math.max(...BRIDGES.map((b) => smooth(b.a - 40, b.a, s) * (1 - smooth(b.b, b.b + 40, s))))
const OBSTACLES = [
  [40, -5, 'gate'], [62, 5, 'gate'], [84, -4, 'gate'], [106, 3, 'gate'],
  [256, 0.5, 'hay'], [261, 2.4, 'hay'], [300, -12, 'tree'], [440, 10, 'fence'], [462, -11, 'rock'], [596, 9, 'rock'], [622, 12, 'tree'], [836, -9, 'tree'],
  [846, -5, 'hay'], [852, 12, 'rock'], [970, 0, 'ball', 7], [1026, 9, 'tree'], [1176, 2.5, 'fence'], [1390, -10, 'tree'], [1408, 12, 'rock'],
  [1508, 8, 'fence'], [1556, 2, 'hay'], [1561, 0, 'hay'], [1566, 3.4, 'hay'], [1674, -7, 'ball', 6], [1738, 11, 'rock'], [1748, -5, 'tree'], 
  [2316, 0, 'hay'], [2322, 1.7, 'hay'], [2322, -1.7, 'hay'], [2342, 13, 'tree'],
  [2474, -7, 'gate'], [2492, 5, 'gate'], [2510, -5, 'gate'], [2528, 7, 'gate'], [2546, 0, 'gate'], [2520, 0, 'ball', 11],
  [4216, -10, 'rock'], [4244, 9, 'fence'], [4322, 0, 'hay'], [4327, 1.8, 'hay'], [4327, -1.8, 'hay'], [4362, 0, 'fence'],
  [4503, -9.6, 'jeep'], [4504, -4.8, 'jeep'], [4503, 0, 'jeep'], [4504, 4.8, 'jeep'], [4503, 9.6, 'jeep'],
  [4648, 0, 'carabao', 10], [4672, 0, 'carabao', -11], [4826, 0, 'hay'], [4831, 1.8, 'hay'], [4838, 0, 'fence'], [4850, 12.5, 'rock'],
  [5408, -7, 'gate'], [5426, 6, 'gate'], [5444, -5, 'gate'], [5462, 7, 'gate'], [5480, 0, 'gate'], [5436, 0, 'carabao', 12],
  [5612, -7, 'hay'], [5617, -8.6, 'hay'], [5617, -5.4, 'hay'], [5640, 8, 'fence'], [5656, -9, 'fence'], [5690, 0, 'ball', 10],
  [2600, 0, 'fence'], [2684, -11, 'fence'], [2700, 4.5, 'hay'], [2806, 0, 'ball', 10], [2822, 0, 'ball', -10],
].map(([s, x, kind, roam = 0]) => ({ s, x, home: x, kind, roam, ...KINDS[kind], hx: KINDS[kind].hx / WIDER })).concat(SURPRISES.map(([s, x, kind, arg = 0]) => (
  { s, x, home: x, kind, roam: 0, arg, wakes: true, ...KINDS[kind], hx: KINDS[kind].hx / (kind === 'fell' ? 1 : WIDER) })))

const GRABS = ['Indy Grab', 'Melon Grab', 'Method Air', 'Nose Grab', 'Stalefish', 'Japan Air']

/* Lanes are measured in x, from -17 to 17. On the hill they lie WIDER apart than a metre; past the edge everything
   just moves outwards. By the podium the ground is back to true size. */
const wideAt = (s) => 1 + (WIDER - 1) * (1 - smooth(FINISH + 20, FINISH + 80, s))
const spread = (s, x) => {
  const a = Math.abs(x)
  return x + Math.sign(x) * (wideAt(s) - 1) * Math.min(a, 16) * (a > 50 ? 1 - 0.7 * smooth(50, 84, a) : 1)
}

const pipeAt = (s) => {
  for (const p of PIPES) if (s > p.a && s < p.b) return smooth(p.a, p.a + 26, s) * (1 - smooth(p.b - 26, p.b, s))
  return 0
}
const rollerAt = (s) => ROLLERS.find((r) => s > r.s && s < r.s + r.len)

/* red rock walls close in on the run here and there, in two ledges */
/* where people live: [middle, side]. The hillside is levelled there. */
const BARRIOS = [[128, 1], [566, -1], [748, 1], [1118, 1], [1484, -1], [1846, 1], [2290, -1], [2716, 1], [3366, 1], [3676, -1], [4100, 1], [4526, 1], [4526, -1], [4602, 1], [4602, -1], [5376, -1], [5790, 1], [5900, -1]].map(([s, side], i) => ({ s, side, i }))
const PADDIES = [[270, 505, 1], [690, 930, -1], [1216, 1425, 1], [1566, 1790, -1], [2392, 2640, 1], [2790, 2960, -1], [3250, 3470, -1], [4690, 4890, 1], [4700, 4990, -1], [5010, 5120, 1], [5390, 5480, 1]].map(([a, b, side]) => ({ a, b, side }))
const barrioAt = (s, x) => {
  for (const b of BARRIOS) if (x * b.side > 0 && Math.abs(s - b.s) < 36) return 1 - smooth(22, 36, Math.abs(s - b.s))
  return 0
}
const paddyAt = (s, x) => {
  for (const p of PADDIES) if (x * p.side > 0 && s > p.a && s < p.b) return smooth(p.a, p.a + 16, s) * (1 - smooth(p.b - 16, p.b, s))
  return 0
}
/* each step of a rice terrace: how wide, how high, and where the first one starts */
const STEP = { from: 26.5, run: 3.5, rise: 2.15, base: 6.6, levels: 11 }
function cliffs(s, x, a) {
  const side = x > 0 ? 3 : 61
  const there = smooth(0.4, 0.56, noise3(s * 0.0105 + side, side, 4)) * (1 - smooth(FINISH - 40, FINISH + 20, s))
  if (!there) return 0
  const from = 27 + 7 * noise3(s * 0.027, side, 11) + 2.2 * noise3(s * 0.16, side, 5)
  const high = 9 + 15 * noise3(s * 0.017, side, 23)
  return there * high * (0.58 * smooth(from, from + 2.6, a) + 0.42 * smooth(from + 5.4, from + 8, a)) * (0.86 + 0.28 * noise3(s * 0.21, a * 0.3, side))
}

function profile(s, x) {
  const over = bridgeAt(s)
  if (!over) return hill(s, x)
  const a = Math.abs(x)
  return lerp(hill(s, x), a > 18.3 ? -15 * smooth(18.3, 21, a) : 0, over)
}
function hill(s, x) {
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
  const lumps = a > 22 ? ((noise3(s * 0.075, x * 0.085, 1) - 0.5) * 6 + (noise3(s * 0.23, x * 0.26, 7) - 0.5) * 1.7) * Math.min(1, (a - 22) / 16) : 0
  const wild = 2.45 + (a - 20) * 0.6 + bumps * Math.min(1, (a - 20) / 14) + lumps + (a > 26 ? cliffs(s, x, a) : 0)
  const town = barrioAt(s, x)
  if (town > 0) return form + lerp(wild, 2.45 + (a - 20) * 0.05 + Math.max(0, a - 35) * 0.75, town)
  const wet = paddyAt(s, x)
  /* the earth stays just under the terraces that are laid over it */
  if (wet > 0) return form + lerp(wild, a < STEP.from ? 2.45 + (a - 20) * 0.27 : STEP.base - 2.4 + ((a - STEP.from) * STEP.rise) / STEP.run, wet)
  return form + wild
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

/* ---------- gold ---------- */

/* what a race pays: the place, every coin picked up, and a little for good tricks */
const PRIZES = [180, 120, 72, 36]
const STYLE = { each: 2500, most: 90 }

/* How special something is. Rare things are only sold in their own month of the year. */
const RANKS = {
  common: { name: 'Common', color: '#dbe4ea' }, epic: { name: 'Epic', color: '#c79bff' }, legendary: { name: 'Legendary', color: '#ffb52e' }, rare: { name: 'Rare', color: '#4fe3ff' },
}
/* what can be worn: one thing of each kind at a time */
const WORN = ['board', 'hat', 'fit', 'wheels', 'trail']
/* Everything in the Gold Shop besides the animals themselves. */
const GOODS = [
  { id: 'deck-banig', kind: 'board', rank: 'common', name: 'Banig Weave', price: 5600, color: '#ffb84a', text: 'Woven mat deck with bamboo ends and a long fringe.' },
  { id: 'deck-surf', kind: 'board', rank: 'common', name: 'Siargao Swell', price: 5900, color: '#2fd0e8', text: 'Surfboard deck with three fins and a curling wave.' },
  { id: 'deck-jeep', kind: 'board', rank: 'epic', name: 'Jeepney Art', price: 6499, color: '#ff5a5a', text: 'Chrome grille, headlamps, horns and mud flaps.' },
  { id: 'deck-neon', kind: 'board', rank: 'epic', name: 'Neon City', price: 6999, color: '#ff4fd0', text: 'City skyline with light tubes and twin rear jets.' },
  { id: 'deck-lava', kind: 'board', rank: 'legendary', name: 'Eruption', price: 8999, color: '#ff6a1a', text: 'Volcanic rock with a crater and glowing lava.' },
  { id: 'deck-bird', kind: 'board', rank: 'legendary', name: 'Sarimanok', price: 9999, color: '#ffc21a', text: 'The legendary bird, with wings and golden plumes.' },
  { id: 'hat-snap', kind: 'hat', rank: 'common', name: 'Snapback', price: 450, color: '#ff5a4a', text: 'Flat-brim cap with the W logo.' },
  { id: 'hat-bucket', kind: 'hat', rank: 'common', name: 'Bucket Hat', price: 550, color: '#8fd14f', text: 'Classic bucket hat with a full brim.' },
  { id: 'hat-salakot', kind: 'hat', rank: 'epic', name: 'Salakot', price: 1900, color: '#e8b860', text: 'Traditional split rattan hat with a brass point.' },
  { id: 'hat-prop', kind: 'hat', rank: 'epic', name: 'Propeller Cap', price: 2100, color: '#4fb0ff', text: 'Striped cap with a spinning propeller.' },
  { id: 'hat-sun', kind: 'hat', rank: 'legendary', name: 'Sun Halo', price: 4999, color: '#ffd21a', text: 'Eight golden rays that turn slowly behind the head.' },
  { id: 'hat-crown', kind: 'hat', rank: 'legendary', name: 'Royal Crown', price: 5999, color: '#ffc21a', text: 'Solid gold set with three kinds of jewels.' },
  { id: 'fit-camo', kind: 'fit', rank: 'common', name: 'Jungle Camo', price: 650, color: '#9dbb5a', text: 'Camouflage in deep forest greens.' },
  { id: 'fit-banig', kind: 'fit', rank: 'common', name: 'Fiesta Weave', price: 750, color: '#ff8a4a', text: 'Bright woven squares from collar to hem.' },
  { id: 'fit-race', kind: 'fit', rank: 'epic', name: 'Checkered Racer', price: 2200, color: '#ff5a5a', text: 'Racing suit in the finish line pattern.' },
  { id: 'fit-barong', kind: 'fit', rank: 'epic', name: 'Barong', price: 2400, color: '#f4e4bc', text: 'Fine cream cloth with hand embroidery.' },
  { id: 'fit-star', kind: 'fit', rank: 'legendary', name: 'Night Sky', price: 5499, color: '#8f8aff', text: 'Suit and cape covered in twinkling stars.' },
  { id: 'fit-gold', kind: 'fit', rank: 'legendary', name: 'Champion', price: 6499, color: '#ffc21a', text: 'Golden armor with a long red cape.' },
  { id: 'rims-lava', kind: 'wheels', rank: 'common', name: 'Flame Spokes', price: 250, color: '#ff4a1a', text: 'Six flame-shaped spokes in every wheel.' },
  { id: 'rims-sea', kind: 'wheels', rank: 'common', name: 'Ship Helm', price: 250, color: '#2fe0ff', text: 'Ship helm rims with a rope sidewall.' },
  { id: 'rims-ube', kind: 'wheels', rank: 'common', name: 'Ube Donut', price: 300, color: '#a45bff', text: 'Donut wheels with ube icing and sprinkles.' },
  { id: 'rims-gold', kind: 'wheels', rank: 'common', name: 'Gold Wires', price: 400, color: '#ffc21a', text: 'Golden wire rims with a white sidewall.' },
  { id: 'tire-candy', kind: 'wheels', rank: 'epic', name: 'Lollipop', price: 1900, color: '#ff7ac0', text: 'Swirled candy wheels with gumball grips.' },
  { id: 'tire-claw', kind: 'wheels', rank: 'epic', name: 'Claw Tires', price: 2200, color: '#c8d2dc', text: 'Hooked talons around the full tread.' },
  { id: 'tire-neon', kind: 'wheels', rank: 'legendary', name: 'Neon Rings', price: 4999, color: '#3affd0', text: 'Hollow wheels drawn in pure light.' },
  { id: 'tire-lava', kind: 'wheels', rank: 'legendary', name: 'Magma Tires', price: 5499, color: '#ff7a1a', text: 'Cracked rock with fire glowing inside.' },
  { id: 'trail-fire', kind: 'trail', rank: 'common', name: 'Fire Trail', price: 450, color: '#ff7a1f', text: 'Two walls of flame behind the rear wheels.' },
  { id: 'trail-fiesta', kind: 'trail', rank: 'common', name: 'Fiesta Trail', price: 500, color: '#ff5aa8', text: 'Paper streamers and a shower of small banners.' },
  { id: 'trail-gold', kind: 'trail', rank: 'common', name: 'Gold Dust', price: 700, color: '#ffc21a', text: 'A trail of gold leaf and spilling coins.' },
  { id: 'trail-storm', kind: 'trail', rank: 'epic', name: 'Storm Trail', price: 2400, color: '#7ab8ff', text: 'Forked lightning that follows every turn.' },
  { id: 'trail-rainbow', kind: 'trail', rank: 'legendary', name: 'Rainbow', price: 4999, color: '#ff7ad8', text: 'A waving ribbon of seven colors and stars.' },
  /* the pieces of the four bundles; each is also sold by itself */
  { id: 'deck-dragon', kind: 'board', rank: 'legendary', name: 'Moon Eater', price: 14999, color: '#8ad8ff', text: 'A horned dragon with the moon in its jaws.' },
  { id: 'deck-frost', kind: 'board', rank: 'legendary', name: 'Glacier', price: 13999, color: '#9adcff', text: 'A shard of ice covered in sharp crystals.' },
  { id: 'deck-pirate', kind: 'board', rank: 'epic', name: 'Pirate Ship', price: 7899, color: '#ffb84a', text: 'Six cannons, a black sail and a full treasure chest.' },
  { id: 'deck-bee', kind: 'board', rank: 'epic', name: 'Honeycomb', price: 7499, color: '#ffc21a', text: 'A big bee with glassy wings and dripping honey.' },
  { id: 'hat-dragon', kind: 'hat', rank: 'legendary', name: 'Dragon Helm', price: 8999, color: '#8ad8ff', text: 'Scaled helm with golden horns and a moon gem.' },
  { id: 'hat-frost', kind: 'hat', rank: 'legendary', name: 'Ice Crown', price: 7999, color: '#9adcff', text: 'Tall ice crystals on a ring of white fur.' },
  { id: 'hat-pirate', kind: 'hat', rank: 'epic', name: 'Captain Hat', price: 4899, color: '#ffb84a', text: 'Three corners, gold trim, a skull and a red plume.' },
  { id: 'hat-bee', kind: 'hat', rank: 'epic', name: 'Bee Cap', price: 4599, color: '#ffc21a', text: 'Striped cap with a little bee that circles around it.' },
  { id: 'fit-dragon', kind: 'fit', rank: 'legendary', name: 'Dragon Scales', price: 9999, color: '#8ad8ff', text: 'Shining scales, a golden chest and wings for a cape.' },
  { id: 'fit-frost', kind: 'fit', rank: 'legendary', name: 'Winter Royal', price: 8999, color: '#9adcff', text: 'Snowflake coat and a long cape with white fur.' },
  { id: 'fit-pirate', kind: 'fit', rank: 'epic', name: 'Captain Coat', price: 5399, color: '#ffb84a', text: 'Navy coat with gold braid and a skull on the cape.' },
  { id: 'fit-bee', kind: 'fit', rank: 'epic', name: 'Bee Suit', price: 4999, color: '#ffc21a', text: 'Soft and fuzzy, in yellow and black stripes.' },
  { id: 'tire-dragon', kind: 'wheels', rank: 'legendary', name: 'Dragon Eye', price: 7999, color: '#8ad8ff', text: 'A glowing eye in a tire made of scales.' },
  { id: 'tire-frost', kind: 'wheels', rank: 'legendary', name: 'Snowflake', price: 6999, color: '#9adcff', text: 'Snowflake spokes in a ring of ice crystals.' },
  { id: 'tire-pirate', kind: 'wheels', rank: 'epic', name: 'Cannon Wheels', price: 4899, color: '#ffb84a', text: 'Oak spokes, iron bands and a cannonball hub.' },
  { id: 'tire-bee', kind: 'wheels', rank: 'epic', name: 'Honey Cells', price: 4599, color: '#ffc21a', text: 'Open honeycomb inside a furry striped tire.' },
  { id: 'trail-dragon', kind: 'trail', rank: 'legendary', name: 'Spirit Dragon', price: 7999, color: '#8ad8ff', text: 'A dragon of moonlight that swims behind you.' },
  { id: 'trail-frost', kind: 'trail', rank: 'legendary', name: 'Ice Spikes', price: 6999, color: '#9adcff', text: 'Walls of ice that shoot up behind your wheels.' },
  { id: 'trail-pirate', kind: 'trail', rank: 'epic', name: 'Treasure Tide', price: 4899, color: '#ffb84a', text: 'A breaking wave full of gold coins.' },
  { id: 'trail-bee', kind: 'trail', rank: 'epic', name: 'Honey Swarm', price: 4599, color: '#ffc21a', text: 'A river of honey with a swarm of bees.' },
  { id: 'hat-lava', kind: 'hat', rank: 'legendary', name: 'Volcano Hat', price: 7499, color: '#ff6a1a', text: 'A small volcano that never stops erupting.' },
  { id: 'hat-bird', kind: 'hat', rank: 'legendary', name: 'Sarimanok Crest', price: 7999, color: '#ffc21a', text: 'Golden beak, red comb and a fan of plumes.' },
  { id: 'hat-jeep', kind: 'hat', rank: 'epic', name: 'Jeepney Cap', price: 4799, color: '#ff5a5a', text: 'A cap with a whole jeepney parked on top.' },
  { id: 'hat-surf', kind: 'hat', rank: 'epic', name: 'Big Wave', price: 4799, color: '#2fd0e8', text: 'A breaking wave with a surfboard in it.' },
  { id: 'hat-neon', kind: 'hat', rank: 'epic', name: 'Neon Visor', price: 4899, color: '#ff4fd0', text: 'Glowing visor, headphones and a crest of light.' },
  { id: 'hat-banig', kind: 'hat', rank: 'epic', name: 'Woven Sun', price: 4699, color: '#ffb84a', text: 'A woven hat shaped like the sun, with tassels.' },
  { id: 'fit-lava', kind: 'fit', rank: 'legendary', name: 'Magma Armor', price: 8499, color: '#ff6a1a', text: 'Cracked rock over lava, with a burning cape.' },
  { id: 'fit-bird', kind: 'fit', rank: 'legendary', name: 'Royal Plumage', price: 8999, color: '#ffc21a', text: 'Bright feathers and a cape of long tail plumes.' },
  { id: 'fit-jeep', kind: 'fit', rank: 'epic', name: 'Painted Vest', price: 5199, color: '#ff5a5a', text: 'Chevrons and rosettes with chrome trim.' },
  { id: 'fit-surf', kind: 'fit', rank: 'epic', name: 'Beach Shirt', price: 4999, color: '#2fd0e8', text: 'Hibiscus flowers and palm leaves.' },
  { id: 'fit-neon', kind: 'fit', rank: 'epic', name: 'Circuit Suit', price: 5299, color: '#ff4fd0', text: 'Lines of light that run around the body.' },
  { id: 'fit-weave', kind: 'fit', rank: 'epic', name: 'Woven Cape', price: 4999, color: '#ffb84a', text: 'Mat diamonds and a cape with a long fringe.' },
  { id: 'tire-bird', kind: 'wheels', rank: 'legendary', name: 'Sun Wheels', price: 6999, color: '#ffc21a', text: 'A golden sun with feathers for a tread.' },
  { id: 'tire-jeep', kind: 'wheels', rank: 'epic', name: 'Chrome Star', price: 4799, color: '#ff5a5a', text: 'Chrome dish, painted star and little lamps.' },
  { id: 'tire-surf', kind: 'wheels', rank: 'epic', name: 'Life Rings', price: 4699, color: '#2fd0e8', text: 'Life rings held by three paddles.' },
  { id: 'tire-banig', kind: 'wheels', rank: 'epic', name: 'Basket Wheels', price: 4599, color: '#ffb84a', text: 'Woven strips on bamboo rims.' },
  { id: 'trail-lava', kind: 'trail', rank: 'legendary', name: 'Lava River', price: 6999, color: '#ff6a1a', text: 'A river of lava that throws rocks.' },
  { id: 'trail-jeep', kind: 'trail', rank: 'epic', name: 'Party Flags', price: 4899, color: '#ff5a5a', text: 'Two strings of fiesta flags.' },
  { id: 'trail-surf', kind: 'trail', rank: 'epic', name: 'Barrel Wave', price: 4899, color: '#2fd0e8', text: 'Curling waves with leaping fish.' },
  { id: 'trail-neon', kind: 'trail', rank: 'epic', name: 'Light Walls', price: 4899, color: '#ff4fd0', text: 'Two walls of neon light.' },
  { id: 'trail-banig', kind: 'trail', rank: 'epic', name: 'Flying Mat', price: 4799, color: '#ffb84a', text: 'A mat that unrolls behind you.' },
  /* two rare things for every month: a board and something for the head */
  ...[
    ['Fireworks', '#ffd23a', 'Rocket deck with fins and two boosters.', 'Fiesta Feathers', '#ff5a4a', 'A tall fan of festival feathers.'],
    ['Heartbreaker', '#ff5a8a', 'Heart-shaped deck with a golden arrow.', 'Lovestruck', '#ff7aa8', 'Two hearts on springs.'],
    ['Summer Sunset', '#ff9a4a', 'Outrigger boat deck with a palm tree.', 'Graduation Cap', '#8a9aff', 'A square cap with a golden tassel.'],
    ['Halo-Halo', '#c08aff', 'Three scoops, a cherry, wafers and a long spoon.', 'Beach Hat', '#f0d08a', 'Woven straw with an extra wide brim.'],
    ['Flower Parade', '#ff8ac8', 'Petals, a large sunflower and a butterfly.', 'Flower Crown', '#ff9ad0', 'Fresh blossoms for the May parade.'],
    ['Freedom', '#5a8aff', 'Banner deck with a golden sun and two flags.', 'Parade Hat', '#ff5a5a', 'A tall hat for Independence Day.'],
    ['Monsoon', '#5ab0ff', 'Lightning bolt deck under a storm cloud.', 'Umbrella Hat', '#4fc8ff', 'Hands-free cover for the rainy season.'],
    ['Fruit Stand', '#ffd23a', 'Pineapple deck stacked with fresh fruit.', 'Pineapple', '#ffc83a', 'A whole pineapple, leaves included.'],
    ['Harvest Moon', '#ffe08a', 'Full moon deck with horns and ripe rice.', 'Golden Laurel', '#ffd23a', 'The golden leaves of a champion.'],
    ['Haunted Ride', '#ff8a2a', 'Coffin deck with bat wings, candles and a lantern.', 'Witch Hat', '#b07aff', 'Tall, pointed and crooked.'],
    ['Meteor Shower', '#8ac8ff', 'Falling star deck with a planet in tow.', 'Star Wizard', '#7a8aff', 'Wizard hat with glowing stars.'],
    ['Parol Lights', '#ffd23a', 'Star lantern deck with tassels and lights.', 'Santa Hat', '#ff5a5a', 'Classic red hat with a white trim.'],
  ].flatMap(([a, ca, ta, b, cb, tb], month) => [
    { id: `deck-m${month + 1}`, kind: 'board', rank: 'rare', month, name: a, price: 7999, color: ca, text: ta },
    { id: `hat-m${month + 1}`, kind: 'hat', rank: 'rare', month, name: b, price: 3499, color: cb, text: tb },
  ]),
]
/* Five things of one kind of look, cheaper together. What the player already has is taken off the price. */
const BUNDLES = [
  ['dragon', 'legendary', 'Moon Dragon', 40999, '#8ad8ff', 'The dragon that swallows the moon.'],
  ['frost', 'legendary', 'Frost King', 36999, '#9adcff', 'Ruler of the ice, from crown to wheels.'],
  ['pirate', 'epic', 'Pirate Captain', 23999, '#ffb84a', 'Everything a captain needs, treasure included.'],
  ['bee', 'epic', 'Honey Bee', 21999, '#ffc21a', 'Stripes, wings and a lot of honey.'],
  ['lava', 'legendary', 'Lava Lord', 31999, '#ff6a1a', 'The Eruption board and everything that burns.'],
  ['bird', 'legendary', 'Royal Bird', 33999, '#ffc21a', 'Sarimanok from beak to tail.', { trail: 'trail-rainbow' }],
  ['jeep', 'epic', 'Road King', 22999, '#ff5a5a', 'Jeepney Art from cap to wheels.'],
  ['surf', 'epic', 'Siargao Surfer', 22499, '#2fd0e8', 'Everything you need to ride the swell.'],
  ['neon', 'epic', 'Neon Rider', 23499, '#ff4fd0', 'Light up Neon City from head to wheels.'],
  ['banig', 'epic', 'Banig Fiesta', 21999, '#ffb84a', 'Banig Weave, with a full woven outfit.', { fit: 'fit-weave' }],
].map(([key, rank, name, price, color, text, own = {}]) => ({ id: `set-${key}`, kind: 'bundle', rank, name, price, color, text, items: ['deck', 'hat', 'fit', 'tire', 'trail'].map((k) => GOODS.find((g) => g.id === (own[k] || `${k}-${key}`))) })).sort((a, b) => a.price - b.price)
const missing = (set, owned) => set.items.filter((g) => !owned.includes(g.id))
const worth = (list) => list.reduce((sum, g) => sum + g.price, 0)
/* the last missing piece costs what it costs by itself */
function bundlePrice(set, owned) {
  const left = missing(set, owned)
  return left.length < 2 ? worth(left) : Math.floor((set.price * worth(left)) / worth(set.items))
}
const bundleLook = (set) => Object.fromEntries(set.items.map((g) => [g.kind, g.id]))
/* not sold for now; whoever bought one gets the gold back */
const SHELVED = { 'up-magnet': 700, 'up-tough': 800, 'up-tank': 900 }
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
/* the calendar of the player decides which rare things are out */
const onSale = (g) => g.month === undefined || g.month === new Date().getMonth()
function lastChance() {
  const d = new Date()
  const left = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate()
  return left ? `${left} day${left > 1 ? 's' : ''} left` : 'Last day'
}
/* The daily wheel. chance = how many times out of 100; the better the prize, the rarer it is. Not shown to players. */
const WHEEL = [
  { id: 'g100', name: '100 Gold', chance: 35, gold: 100, color: '#6b3a1c', ink: '#fff5e4', big: '100' },
  { id: 'g200', name: '200 Gold', chance: 25, gold: 200, color: '#f6e4c0', ink: '#3a1f0c', big: '200' },
  { id: 'g500', name: '500 Gold', chance: 14, gold: 500, color: '#f0861a', ink: '#ffffff', big: '500' },
  { id: 'g1000', name: '1,000 Gold', chance: 7, gold: 1000, color: '#ffc928', ink: '#3a1f0c', big: '1,000' },
  { id: 'item', name: 'Common Item', chance: 12, color: '#1592c4', ink: '#ffffff', big: 'Item' },
  { id: 'x2', name: '2x Gold', note: '24 hours', chance: 5, boost: 2, color: '#3f9a4a', ink: '#ffffff', big: '2x' },
  { id: 'x3', name: '3x Gold', note: '24 hours', chance: 2, boost: 3, color: '#c42a22', ink: '#ffffff', big: '3x' },
]
/* the order on the wheel; common prizes have two places */
const SLICES = ['g100', 'x2', 'g200', 'item', 'g100', 'g1000', 'g200', 'g500', 'x3']
const SLICE = 360 / SLICES.length
/* what ads may give in one day: more spins, and one common item from the shop */
const RESPINS = 3
const AD_ITEMS = 1
const HOURS_24 = 864e5
function drawPrize(luck = Math.random()) {
  let left = luck * WHEEL.reduce((sum, w) => sum + w.chance, 0)
  return WHEEL.find((w) => (left -= w.chance) < 0) || WHEEL[0]
}
/* days are counted by the player's own calendar */
const dayOf = (t) => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / HOURS_24) }
const untilTomorrow = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1) - t }
/* what was already used today; a clock that went back a day (travel) does not open a new one */
function usedToday(b, t = Date.now()) {
  const day = dayOf(t)
  return b.day === day || b.day === day + 1 ? { day: b.day, spun: b.spun, respins: b.respins, unlocks: b.unlocks } : { day, spun: 0, respins: 0, unlocks: 0 }
}
const boostOf = (b, t = Date.now()) => (b.x3 > t ? 3 : b.x2 > t ? 2 : 1)
const boostLeft = (b, t = Date.now()) => Math.max(0, (b.x3 > t ? b.x3 : b.x2) - t)
const earned = (p) => (p.prize + p.coins + p.style) * p.boost
function timeLeft(ms, exact) {
  const s = Math.ceil(ms / 1000)
  const [h, m] = [Math.floor(s / 3600), Math.floor(s / 60) % 60]
  return exact ? [h, m, s % 60].map((v) => String(v).padStart(2, '0')).join(':') : h ? `${h}h ${m}m` : `${Math.max(1, m)}m`
}
const priceOf = (id) => (ANIMALS.find((a) => a.id === id) || GOODS.find((g) => g.id === id))?.price

/* rows of six coins, laid where nothing stands in the way and where the wheels are on the ground */
function layCoins() {
  const r = seeded(1521)
  const clear = (s, x) => Math.abs(x) < 13
    && !OBSTACLES.some((o) => o.kind !== 'gate' && Math.abs(o.s - s) < 9 && Math.abs(o.home - x) < o.hx + (o.roam ? Math.abs(o.roam) : 0) + 1.6)
    && !RAILS.some((q) => s > q.a - 8 && s < q.b + 4 && Math.abs(railX(q, clamp(s, q.a, q.b)) - x) < 2.4)
    && !RAMPS.some((q) => s > lipOf(q) - 3 && s < q.s + q.len + 62 && Math.abs(x - q.x) < q.w / 2 + 1.5)
    && !RAMPS.some((q) => s > q.s - 2 && s < q.s + q.len + 2 && Math.abs(Math.abs(x - q.x) - q.w / 2) < 1.4)
  const coins = []
  for (let s = 50; s < FINISH - 60; s += 74 + r() * 34) {
    for (let tries = 0; tries < 24; tries++) {
      const from = s + (tries >> 3) * 9
      const x = (r() - 0.5) * 19
      const bend = (r() - 0.5) * 8
      const row = Array.from({ length: 6 }, (_, i) => ({ s: from + i * 4.2, x: x + bend * Math.sin((i / 5) * 1.57) }))
      if (!row.every((c) => clear(c.s, c.x))) continue
      coins.push(...row)
      break
    }
  }
  return coins
}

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
      (0.27 + 0.09 * Math.sin(s / 55) + 0.045 * Math.sin(s / 23)) * smooth(-14, 40, s) * (1 - smooth(FINISH - 10, FINISH + 60, s)) * (1 - 0.8 * levelAt(s))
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
    return out.copy(f.P).addScaledVector(f.R, spread(s, x)).addScaledVector(f.N, h)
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
   AUDIO: effects are synthesised with the Web Audio API, the animal voices are in src/voices, the songs in src/music.
   Each race plays a random one; those named storm-... are kept for the typhoon and menu-... for the menu.
   Where there is no song, a built-in tune plays.
============================================================================ */

const SONGS = Object.entries(import.meta.glob('./music/*.{mp3,m4a,aac,ogg,opus,wav,flac}', { eager: true, query: '?url', import: 'default' }))
  .map(([file, url]) => ({ url, place: file.match(/^\.\/music\/(storm|menu)-/)?.[1] ?? 'race' }))
/* The voices of the animals, src/voices: 1 is short, for a grab; 2 and 3 are for signature tricks; 4 is the long one, for
   the third trick of a combo and for going wild. */
const VOICES = {}
for (const [file, url] of Object.entries(import.meta.glob('./voices/*.mp3', { eager: true, query: '?url&no-inline', import: 'default' }))) {
  const [, id, n] = file.match(/([a-z]+)-(\d)\.mp3$/)
  ;(VOICES[id] ??= {})[n] = url
}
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

const SOUND_KEY = 'wildbeast-tricky-sound'
const LOUD = { music: 0.8, sfx: 0.5 }
/* how far the voices stand out from the other effects */
const VOICE = 1.3
const share = (v, otherwise) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : otherwise)
const keptSound = () => { try { return JSON.parse(localStorage.getItem(SOUND_KEY)) ?? {} } catch { return {} } }

class Sound {
  constructor() {
    this.ctx = null
    this.muted = false
    this.wild = false
    this.racing = false
    /* what the player set last time; the music leads and the effects sit under it until they change that */
    const kept = keptSound()
    this.on = { music: kept.on?.music !== false, sfx: kept.on?.sfx !== false }
    this.level = { music: share(kept.level?.music, LOUD.music), sfx: share(kept.level?.sfx, LOUD.sfx) }
    this.step = 0
    this.nextNote = 0
    this.song = null
    this.tune = null
    this.place = ''
    this.live = false
    this.held = false
    this.soar = 0
    this.voices = {}
    this.saying = {}
  }

  init() {
    if (this.ctx) {
      this.wake()
      return
    }
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    this.build(new AC())
    /* iPhones only play songs on an element that a touch has started, and this is always called from one */
    if (!this.racing) this.playSong('menu')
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
    this.sfx = gain(this.heard('sfx'), this.master)

    /* music: volume <- duck (steps aside for big moments) <- tone (muffles in huge air) <- synth or song */
    this.musicVol = gain(this.heard('music'), this.master)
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
      tyres: this.stream('tread', [['lowpass', 520, 0.8]], this.sfx),
      grit: this.stream('sand', [['bandpass', 1300, 0.5]], this.sfx),
      carve: this.stream('sand', [['bandpass', 900, 0.6]], this.sfx),
      timber: this.stream('tread', [['bandpass', 340, 1.6]], this.sfx),
      jet: this.stream('rumble', [['lowpass', 380, 1.5]], this.sfx),
      flame: this.stream('white', [['bandpass', 1900, 0.6]], this.sfx),
      rail: this.stream('gravel', [['bandpass', 2850, 12]], this.sfx),
      ringing: this.stream('white', [['bandpass', 4720, 26]], this.sfx),
      body: this.stream('rumble', [['bandpass', 240, 3]], this.sfx),
      whirl: this.stream('white', [['bandpass', 700, 2.2]], this.sfx),
      rain: this.stream('white', [['highpass', 1300, 0.4], ['lowpass', 7600, 0.4]], this.sfx),
      patter: this.stream('gravel', [['bandpass', 2300, 0.7]], this.sfx),
      howl: this.stream('rumble', [['bandpass', 520, 2.6]], this.sfx),
    }
    this.nextNote = ctx.currentTime + 0.1
  }

  /* Draw every recording the game needs once: noises for gravel, tyres, wind and steel, drums, and the valley echo. */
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
      /* loose stones: a steady scrape with pebbles pinging off the rims */
      gravel: make(3.1, () => {
        let e = 0
        let ping = 0
        let f = 900
        let p = 0
        const l = low(0.42)
        return () => {
          if (Math.random() < 0.0042) e = Math.max(e, 0.4 + Math.random() * 1.5)
          if (Math.random() < 0.0007) { ping = 0.25 + Math.random() * 0.5; f = 500 + Math.random() * 1700 }
          e *= 0.981
          ping *= 0.991
          return l(white()) * (0.2 + e) + Math.sin((p += (TAU * f) / rate)) * ping * 0.35
        }
      }, 0.2),
      /* big soft tyres: an even rolling hum, the knobs only a faint pulse in it */
      tread: make(4, () => {
        /* without the deepest notes, which flutter like wind in a microphone */
        const l = low(0.1)
        const h = high(0.03)
        const k = high(0.03)
        return (t) => k(h(l(white()))) * 2.7 * (0.94 + 0.06 * Math.sin(TAU * 46 * t)) + Math.sin(TAU * 92 * t) * 0.035
      }, 0.5),
      /* fine dirt brushing along under them */
      sand: make(3.7, () => { const l = low(0.3); const m = low(0.3); return () => m(l(white())) * 1.1 }, 0.5),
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
  /* name is 'music' or 'sfx' */
  setLevel(name, v, on) {
    this.level[name] = v
    this.on[name] = on
    try { localStorage.setItem(SOUND_KEY, JSON.stringify({ level: this.level, on: this.on })) } catch { /* only for this visit */ }
    if (!this.ctx) return
    const node = name === 'sfx' ? this.sfx : this.musicVol
    node.gain.setTargetAtTime(this.heard(name), this.ctx.currentTime, 0.04)
  }
  /* wind, tyres and storm add up, so the effects are mixed well under the music */
  heard(name) {
    return this.on[name] ? this.level[name] * (name === 'sfx' ? 0.62 : 1) : 0
  }

  /* iPhones only give the sound back on a touch after a call or another app */
  wake() {
    if (this.ctx && !this.quiet && !document.hidden && this.ctx.state !== 'running') this.ctx.resume().catch(() => {})
  }

  /* an ad has its own sound: ours stays off until it is over */
  hush(on) {
    this.quiet = on
    this.suspend(on || document.hidden)
  }
  suspend(on) {
    if (!this.ctx || (!on && this.quiet)) return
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

  /* The race begins: a random song if there are any, otherwise the built-in tune from its first bar. */
  startRace(stormy, ids) {
    this.racing = true
    this.wild = false
    this.step = 0
    this.held = false
    this.soar = 0
    this.shape()
    if (!this.ctx) return
    ids.forEach((id) => this.learn(id))
    this.nextNote = this.ctx.currentTime + 0.08
    this.playSong(stormy ? 'storm' : 'race')
  }
  stopRace() {
    this.racing = this.wild = this.held = false
    this.soar = 0
    this.shape()
    this.step = 0
    if (!this.ctx || this.place === 'menu') return
    this.live = false
    this.place = 'menu'
    this.songVol?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.3)
    clearTimeout(this.fade)
    this.fade = setTimeout(() => this.playSong('menu'), 1100)
    this.nextNote = this.ctx.currentTime + 1.2
  }
  /* A random song for 'menu', 'race' or 'storm'. When one ends the next is a different one, if there is another. */
  playSong(place, heard) {
    clearTimeout(this.fade)
    this.place = place
    const fit = (p) => SONGS.filter((s) => s.place === p)
    let list = fit(place)
    if (place === 'storm' && !list.length) list = fit('race')
    if (list.length > 1) list = list.filter((s) => s !== heard)
    this.live = list.length > 0
    if (!this.live) return this.song?.pause()
    if (!this.song) {
      this.song = new Audio()
      this.songVol = this.ctx.createGain()
      this.ctx.createMediaElementSource(this.song).connect(this.songVol).connect(this.veil)
      this.song.addEventListener('ended', () => { if (this.live) this.playSong(this.place, this.tune) })
      this.song.addEventListener('error', () => { this.live = false })
    }
    this.tune = list[Math.floor(Math.random() * list.length)]
    this.song.src = this.tune.url
    this.songVol.gain.cancelScheduledValues(this.ctx.currentTime)
    this.songVol.gain.setTargetAtTime(1, this.ctx.currentTime, 0.05)
    if (this.quiet || document.hidden) return
    this.song.play().catch((e) => { if (e.name !== 'AbortError') this.live = false })
  }

  /* Everything continuous about riding, every frame. */
  ride({ speed = 0, carve = 0, boost = 0, grind = 0, timber = 0, dirt = 0, whirl = 0, air = 0 }) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k)
    const L = this.loops
    const gust = 0.75 + 0.25 * Math.sin(t * 1.7) * Math.sin(t * 0.63 + 1)
    set(L.wind.gain.gain, (speed * speed * 0.5 + air * 0.2) * gust)
    set(L.wind.filter.frequency, 260 + speed * 520 + air * 160)
    set(L.gust.gain.gain, (speed * speed * 0.045 + air * speed * 0.05) * gust)
    set(L.gust.filter.frequency, 900 + speed * 1300 * gust)
    set(L.tyres.gain.gain, dirt * Math.min(1, speed * 1.7) * 0.42, 0.1)
    set(L.tyres.src.playbackRate, 0.55 + speed * 0.75, 0.15)
    set(L.tyres.filter.frequency, 480 + speed * 620 + carve * 260, 0.12)
    set(L.grit.gain.gain, dirt * speed * 0.1, 0.1)
    set(L.grit.src.playbackRate, 0.7 + speed * 0.4, 0.15)
    set(L.carve.gain.gain, carve * 0.34, 0.1)
    set(L.carve.filter.frequency, 700 + carve * 700, 0.12)
    set(L.timber.gain.gain, timber * 0.9, 0.05)
    set(L.timber.src.playbackRate, 0.7 + speed * 0.9)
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

  /* rain on leaves and mud, and the howl of a storm */
  weather(rain, gust) {
    if (!this.ctx) return
    const t = this.ctx.currentTime
    const L = this.loops
    const swell = 0.6 + 0.4 * Math.sin(t * 0.8) * Math.sin(t * 0.31 + 2)
    L.rain.gain.gain.setTargetAtTime(rain * (0.075 + 0.02 * swell), t, 0.15)
    L.patter.gain.gain.setTargetAtTime(rain * 0.1, t, 0.15)
    L.patter.src.playbackRate.setTargetAtTime(1.7, t, 0.1)
    L.howl.gain.gain.setTargetAtTime(gust * 0.55 * swell, t, 0.3)
    L.howl.filter.frequency.setTargetAtTime(330 + 380 * swell, t, 0.4)
  }
  thunder(at, near) {
    this.hit('crunch', { vol: 0.5 * near, rate: 0.5, at, wet: 0.5 })
    this.hit('rumble', { vol: 1.1 * near + 0.3, type: 'lowpass', freq: 900 * near + 160, to: 70, q: 0.5, dur: 4.2, rise: 0.05, at, wet: 0.4 })
    for (const [d, k] of [[0.5, 0.6], [1.15, 0.45], [1.9, 0.3]]) this.hit('thud', { vol: k * near, rate: 0.42 + Math.random() * 0.12, at: at + d, wet: 0.5 })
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
    this.hit('gravel', { vol: 0.3 + k * 0.5, type: 'highpass', freq: 500, dur: 0.35 + k * 0.45, rise: 0.03 })
    this.tone(74, 0.16, { type: 'triangle', vol: 0.2 + k * 0.25, to: 44 })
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
  /* a run of coins climbs the scale */
  coin(n) { this.bell([84, 86, 88, 91, 93, 96][n % 6], 0.085) }
  buy() { [76, 81, 84, 88, 93, 96].forEach((n, i) => this.bell(n, 0.12, i * 0.06)); this.hit('knock', { vol: 0.6, rate: 1.9 }); this.hit('clap', { vol: 0.3, rate: 1.6, at: 0.34, wet: 0.4 }) }
  tick() { this.hit('knock', { vol: 0.28, rate: 2.3 }) }
  deny() { this.tone(196, 0.14, { type: 'triangle', vol: 0.3, to: 150 }) }
  ring() { [88, 93, 100].forEach((n, i) => this.bell(n, 0.09, i * 0.05)) }
  rail(wood) {
    if (wood) {
      this.hit('knock', { vol: 1, rate: 0.62, wet: 0.25 })
      this.hit('thud', { vol: 0.6, rate: 1.5 })
      return
    }
    this.hit('knock', { vol: 0.7, rate: 1.3, wet: 0.3 })
    ;[1180, 2870, 4310, 6100].forEach((f, i) => this.tone(f, 0.5 - i * 0.09, { vol: 0.12 / (i + 1), wet: 0.4 }))
  }
  pad() {
    this.hit('white', { vol: 0.24, type: 'bandpass', freq: 380, to: 4200, q: 1.6, dur: 0.6, rise: 0.12 })
    this.hit('thud', { vol: 0.55, rate: 1.4 })
    this.tone(110, 0.5, { type: 'sawtooth', vol: 0.13, to: 440, cut: 2400 })
  }
  /* rocks breaking loose, a trunk giving way, its fall, and a jet of steam */
  rumble() {
    this.hit('gravel', { vol: 0.9, type: 'lowpass', freq: 900, to: 260, dur: 2.2, rise: 0.4 })
    for (let i = 0; i < 6; i++) this.hit('thud', { vol: 0.35 + i * 0.07, rate: 0.7 + Math.random() * 0.3, at: 0.15 + i * 0.27, pan: (i % 3 - 1) * 0.4 })
  }
  creak() {
    for (const [at, rate] of [[0, 1.5], [0.12, 1.1], [0.4, 1.3], [0.75, 0.8]]) this.hit('crunch', { vol: 0.75, rate, at, wet: 0.3 })
    this.hit('white', { vol: 0.12, type: 'bandpass', freq: 240, to: 900, q: 2, dur: 1.5, rise: 1.1 })
  }
  timber() {
    this.hit('thud', { vol: 1, rate: 0.55, wet: 0.4 })
    this.hit('crunch', { vol: 0.9, rate: 0.6, wet: 0.3 })
    this.hit('gravel', { vol: 0.6, type: 'lowpass', freq: 2600, to: 500, dur: 1 })
  }
  steam(k = 1) {
    this.hit('white', { vol: 0.3 * k, type: 'bandpass', freq: 900, to: 2600, q: 0.7, dur: 1.5, rise: 0.12, wet: 0.2 })
    this.hit('thud', { vol: 0.6 * k, rate: 0.8 })
  }
  /* a short run of whimpers, each lower than the last */
  sob(id, k) {
    const f = { dash: 820, rusty: 520, blaze: 430, tank: 230, coby: 720, croc: 190, eagle: 980, tamaraw: 260, chameleon: 640 }[id]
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
    this.hit('gravel', { vol: 0.8, type: 'lowpass', freq: 4200, to: 700, dur: 1.1 })
    this.hit('white', { vol: 0.07, type: 'bandpass', freq: 620, to: 420, q: 1.6, dur: 1, rise: 0.25, at: 0.1, wet: 0.6 })
  }

  /* fetches the voice of an animal; until it is there the tricks use the synthesised calls below */
  learn(id) {
    if (this.voices[id] || !VOICES[id]) return
    const set = this.voices[id] = {}
    for (const [n, url] of Object.entries(VOICES[id])) {
      fetch(url).then((r) => r.arrayBuffer()).then((b) => this.ctx.decodeAudioData(b)).then((buffer) => {
        /* MP3 starts with a little silence */
        const d = buffer.getChannelData(0)
        let i = 0
        while (i < d.length && Math.abs(d[i]) < 0.008) i++
        set[n] = { buffer, skip: i < d.length ? i / buffer.sampleRate : 0 }
      }).catch(() => { delete this.voices[id] })
    }
  }
  /* an animal calls out, breaking off what it was saying */
  say(id, n, { vol = 1, rate = 1, pan = 0 } = {}) {
    const v = this.ctx && this.voices[id]?.[n]
    if (!v) return
    this.calm(id, 0.05)
    const { ctx } = this
    const src = ctx.createBufferSource()
    src.buffer = v.buffer
    src.playbackRate.value = rate
    const g = ctx.createGain()
    g.gain.value = VOICE * vol
    let node = src.connect(g)
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner()
      p.pan.value = pan
      node = node.connect(p)
    }
    node.connect(this.sfx)
    this.splash(g, 0.25)
    src.start(0, v.skip)
    const mine = this.saying[id] = { src, g }
    src.onended = () => { if (this.saying[id] === mine) delete this.saying[id] }
  }
  /* the trick is over, and so is the call */
  calm(id, over) {
    const v = this.saying[id]
    if (!v) return
    delete this.saying[id]
    const t = this.ctx.currentTime
    v.g.gain.setTargetAtTime(0, t, over / 3)
    v.src.stop(t + over * 2)
  }

  /* one bark: a quick rise, a rough edge, a breath of air */
  bark(at = 0, vol = 1, f = 430) {
    this.tone(f, 0.06, { type: 'sawtooth', vol: 0.3 * vol, to: f * 1.55, at, cut: 2600, soft: 0.008, wet: 0.35 })
    this.tone(f * 1.5, 0.13, { type: 'sawtooth', vol: 0.32 * vol, to: f * 0.72, at: at + 0.05, cut: 2100, soft: 0.01, wet: 0.35 })
    this.tone(f * 0.75, 0.15, { type: 'triangle', vol: 0.34 * vol, to: f * 0.4, at: at + 0.03, wet: 0.3 })
    this.hit('white', { vol: 0.34 * vol, type: 'bandpass', freq: 1100, to: 520, q: 1.4, dur: 0.13, at: at + 0.02, wet: 0.3 })
  }
  /* Every signature trick has a voice of its own; m counts up, down, left, right. */
  uber(id, m = 0) {
    if (!this.ctx) return
    this.dip(0.45, 0.55)
    const mime = !this.voices[id]?.[4]
    this.hit('white', { vol: 0.2, type: 'bandpass', freq: 300 + m * 120, to: 3800, q: 1.5, dur: 0.6, rise: 0.2, wet: 0.3 })
    if (id === 'dash') {
      /* the chirp of a cheetah, then a drill, a tumbling ball, a glassy whirl or a little fanfare on two paws */
      if (mime) for (const at of [0, 0.15]) this.tone(1150, 0.12, { type: 'triangle', vol: 0.2, to: 1750, at, soft: 0.02, wet: 0.5 })
      if (!m) {
        this.warble('white', 2300, 1300, 6, 1.3, 0.7)
        this.tone(420, 0.7, { type: 'triangle', vol: 0.4, to: 1300, wet: 0.5, soft: 0.05 })
      } else if (m === 1) for (let i = 0; i < 6; i++) {
        this.hit('thud', { vol: 0.5, rate: 1.1 + i * 0.08, at: i * 0.15 })
        this.tone(300 + i * 70, 0.13, { type: 'triangle', vol: 0.14, to: 620 + i * 90, at: i * 0.15, wet: 0.3 })
      } else if (m === 2) for (let i = 0; i < 7; i++) this.bell(88 + [0, 3, 7, 12, 7, 15, 12][i], 0.13, i * 0.12)
      else [76, 81, 85, 88].forEach((n, i) => { this.bell(n, 0.13, i * 0.13); this.hit('knock', { vol: 0.4, rate: 1.4 + i * 0.1, at: i * 0.13 }) })
    } else if (id === 'rusty') {
      /* a bar of breakbeat for the headspin; the others keep the beat with a different scratch */
      const beat = m === 0 ? [0, 0.44, 0.7] : [0, 0.44]
      for (const at of beat) {
        this.hit('thud', { vol: 0.7, rate: 0.95, at })
        this.tone(130, 0.16, { vol: 0.28, to: 46, at })
      }
      for (const at of [0.18, 0.53]) {
        this.hit('white', { vol: 0.5, type: 'bandpass', freq: 1900, to: 1200, q: 0.7, dur: 0.12, at, wet: 0.25 })
        this.hit('knock', { vol: 0.5, rate: 1.5, at })
      }
      for (let i = 0; i < 9; i++) this.hit('white', { vol: 0.14, type: 'highpass', freq: 7000, dur: 0.035, at: 0.0875 * i, pan: i % 2 ? 0.3 : -0.3 })
      for (const [at, freq, to] of [[[0.35, 700, 3000]], [[0.1, 3200, 500], [0.3, 2600, 400]], [[0, 500, 3400], [0.23, 3400, 600], [0.44, 700, 4200]], [[0.44, 3200, 700]]][m]) {
        this.hit('white', { vol: 0.45, type: 'bandpass', freq, to, q: 5, dur: 0.09, at, wet: 0.15 })
        this.tone(freq * 0.4, 0.09, { type: 'sawtooth', vol: 0.09, to: to * 0.4, at, cut: 3600 })
      }
    } else if (id === 'coby') {
      /* yaps round and round, a woof between tumbles, a hero's fanfare, two polite barks and a clap */
      if (!m) for (let i = 0; i < 5; i++) {
        if (mime) this.bark(i * 0.17, 0.7, 560 + i * 26)
        this.hit('white', { vol: 0.24, type: 'bandpass', freq: 700, to: 2100, q: 1.2, dur: 0.16, at: i * 0.17, pan: i % 2 ? 0.5 : -0.5 })
      } else if (m === 1) {
        for (let i = 0; i < 5; i++) this.hit('thud', { vol: 0.5, rate: 1.3 + i * 0.06, at: i * 0.16, pan: Math.sin(i * 2) * 0.4 })
        if (mime) for (const at of [0.08, 0.55]) this.bark(at, 1, 415)
      } else if (m === 2) {
        [67, 72, 76, 79, 84].forEach((n, i) => this.bell(n, 0.13, [0, 0.13, 0.26, 0.39, 0.6][i]))
        this.warble('white', 1500, 700, 4, 1.1, 0.8)
        if (mime) this.bark(0.42, 1, 460)
      } else {
        if (mime) for (const at of [0.05, 0.27]) this.bark(at, 1, 455)
        for (const at of [0.5, 0.66]) this.hit('clap', { vol: 0.45, rate: 1, at })
      }
    } else if (id === 'blaze') {
      /* a howl at the moon, the board clattering over, a rush of wind, three taps of the paw */
      if (!m) { if (mime) this.howl(); else this.warble('white', 1000, 500, 3, 0.4) }
      else if (m === 1) for (let i = 0; i < 6; i++) {
        this.hit('knock', { vol: 0.5, rate: 1 + i * 0.1, at: i * 0.11, pan: i % 2 ? 0.4 : -0.4, wet: 0.3 })
        this.hit('white', { vol: 0.24, type: 'bandpass', freq: 1200 + i * 200, to: 500, dur: 0.08, at: i * 0.11 })
      }
      else if (m === 2) this.warble('white', 1000, 600, 3, 2, 0.85)
      else for (let i = 0; i < 3; i++) {
        this.hit('knock', { vol: 0.9, rate: 1.1 + i * 0.12, at: 0.24 + i * 0.31, wet: 0.3 })
        this.hit('clap', { vol: 0.35, rate: 0.9, at: 0.24 + i * 0.31 })
      }
    } else if (id === 'croc') {
      /* water churning round and round, a whip crack, jaws on wood, a splash */
      if (!m) {
        this.warble('white', 700, 420, 4, 1.7, 0.95)
        for (let i = 0; i < 4; i++) this.hit('thud', { vol: 0.5, rate: 0.8 + i * 0.05, at: i * 0.22, pan: i % 2 ? 0.4 : -0.4, wet: 0.3 })
        if (mime) this.growl(0.42, 0.05)
      } else if (m === 1) for (const at of [0.12, 0.5]) {
        this.hit('white', { vol: 0.5, type: 'bandpass', freq: 500, to: 3600, q: 1.4, dur: 0.2, at: at - 0.1, wet: 0.2 })
        this.hit('clap', { vol: 0.8, rate: 1.5, at: at + 0.08, wet: 0.4 })
      } else if (m === 2) {
        if (mime) this.growl(0.5, 0)
        for (let i = 0; i < 5; i++) { this.hit('knock', { vol: 0.85, rate: 0.7 + (i % 2) * 0.14, at: 0.12 + i * 0.15, pan: i % 2 ? 0.35 : -0.35, wet: 0.2 }); this.hit('crunch', { vol: 0.4, rate: 1.3, at: 0.12 + i * 0.15 }) }
      } else {
        this.hit('white', { vol: 0.42, type: 'bandpass', freq: 2600, to: 500, q: 0.8, dur: 0.5, wet: 0.2 })
        this.hit('white', { vol: 0.7, type: 'lowpass', freq: 3800, to: 500, dur: 0.6, at: 0.5, wet: 0.35 })
        this.hit('thud', { vol: 0.7, rate: 0.75, at: 0.5 })
      }
    } else if (id === 'eagle') {
      /* a long thin whistle that falls away, over the beat of heavy wings */
      const cry = (at, f, dur, vol = 0.2) => {
        if (!mime) return
        this.tone(f, dur * 0.35, { type: 'triangle', vol, to: f * 1.32, at, soft: 0.02, keep: 0.8, wet: 0.7 })
        this.tone(f * 1.32, dur, { type: 'triangle', vol, to: f * 0.72, at: at + dur * 0.28, soft: 0.03, wet: 0.7 })
        this.tone(f * 2.02, dur, { type: 'sine', vol: vol * 0.25, to: f * 1.4, at: at + dur * 0.28, soft: 0.03, wet: 0.7 })
      }
      const wing = (at, vol = 0.6) => { this.hit('white', { vol, type: 'lowpass', freq: 900, to: 200, dur: 0.24, rise: 0.06, at, wet: 0.15 }); this.hit('thud', { vol: vol * 0.5, rate: 1.7, at }) }
      if (!m) { cry(0, 1750, 0.6); this.warble('white', 1700, 700, 2, 1.5, 0.9) }
      else if (m === 1) { cry(0.05, 1500, 0.45); wing(0.1); wing(0.45) }
      else if (m === 2) { for (let i = 0; i < 4; i++) wing(i * 0.24, 0.8); cry(0.3, 1620, 0.5, 0.16) }
      else { this.warble('white', 600, 300, 6, 1.1, 0.55); wing(0.56, 1); cry(0.56, 1900, 0.7, 0.24) }
    } else if (id === 'tamaraw') {
      /* a bellow from deep in the chest, hooves, a snort, the ground giving way */
      const low = (at, f, dur, vol) => {
        if (!mime) return
        this.tone(f, dur, { type: 'sawtooth', vol, to: f * 1.35, at, cut: 700, soft: 0.06, keep: 0.8, wet: 0.45 })
        this.tone(f * 0.5, dur, { type: 'triangle', vol: vol * 1.2, to: f * 0.62, at, soft: 0.06, wet: 0.3 })
      }
      const hooves = (list) => list.forEach((at, i) => { this.hit('knock', { vol: 0.8, rate: 0.62 + (i % 2) * 0.12, at, pan: i % 2 ? 0.3 : -0.3, wet: 0.2 }); this.hit('thud', { vol: 0.5, rate: 1.3, at }) })
      if (!m) { for (let i = 0; i < 6; i++) this.hit('white', { vol: 0.34, type: 'bandpass', freq: 900 + i * 120, to: 2200, q: 1.5, dur: 0.13, at: i * 0.15, pan: Math.sin(i * 2) * 0.6 }); low(0.05, 105, 0.6, 0.3) }
      else if (m === 1) hooves([0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72])
      else if (m === 2) { hooves([0.1, 0.18, 0.5, 0.58, 0.86]); this.hit('white', { vol: 0.5, type: 'bandpass', freq: 1500, to: 600, q: 1.1, dur: 0.24, at: 0.3 }) }
      else { low(0, 96, 0.5, 0.36); this.hit('thud', { vol: 1, rate: 0.6, at: 0.62, wet: 0.3 }); this.hit('gravel', { vol: 0.7, type: 'lowpass', freq: 3000, to: 500, dur: 0.5, at: 0.62 }) }
    } else if (id === 'chameleon') {
      /* a wet snap out and back, a run up a rainbow of bells, a creaking branch, a shimmer that fades */
      if (!m) {
        this.tone(240, 0.22, { type: 'triangle', vol: 0.4, to: 1500, soft: 0.01, wet: 0.2 })
        this.hit('clap', { vol: 0.5, rate: 1.7, at: 0.24 })
        this.tone(1400, 0.34, { type: 'triangle', vol: 0.32, to: 200, at: 0.46, soft: 0.01, wet: 0.2 })
        this.hit('knock', { vol: 0.8, rate: 1.1, at: 0.8 })
      } else if (m === 1) [72, 74, 76, 79, 81, 84, 86, 88].forEach((n, i) => this.bell(n, 0.13, i * 0.1))
      else if (m === 2) for (let i = 0; i < 4; i++) this.tone(i % 2 ? 330 : 250, 0.2, { type: 'sawtooth', vol: 0.09, to: i % 2 ? 250 : 330, at: i * 0.24, cut: 1300, soft: 0.03, wet: 0.2 })
      else {
        [96, 93, 88, 84, 81].forEach((n, i) => this.bell(n, 0.12 - i * 0.02, i * 0.09))
        this.hit('white', { vol: 0.3, type: 'highpass', freq: 6000, dur: 0.6, rise: 0.05, wet: 0.7 })
        this.hit('clap', { vol: 0.5, rate: 1.3, at: 0.82, wet: 0.5 })
      }
    } else if (!m) {
      /* a rising roar before the blow, a rolling barrel, a creaking swing, fists on the chest */
      if (mime) this.growl(0.5, 0.02)
      this.hit('white', { vol: 0.4, type: 'bandpass', freq: 1400, to: 200, dur: 0.3, at: 0.36, wet: 0.3 })
    } else if (m === 1) for (let i = 0; i < 6; i++) this.hit('thud', { vol: 0.65, rate: 1.5 - i * 0.08, at: i * 0.13, pan: Math.sin(i) * 0.4, wet: 0.2 })
    else if (m === 2) for (let i = 0; i < 4; i++) {
      this.hit('thud', { vol: 0.42, rate: 2.1, at: i * 0.25, pan: i % 2 ? 0.5 : -0.5 })
      this.hit('white', { vol: 0.34, type: 'bandpass', freq: i % 2 ? 420 : 900, to: i % 2 ? 900 : 420, dur: 0.22, at: i * 0.25, pan: i % 2 ? 0.5 : -0.5 })
    }
    else for (let i = 0; i < 7; i++) this.hit('thud', { vol: 0.8, rate: i % 2 ? 1.45 : 1.25, at: 0.04 + i * 0.115, pan: i % 2 ? 0.3 : -0.3, wet: 0.35 })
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
    const curve = new Float32Array([210, 300, 405, 455, 468, 466, 462, 450, 400, 320])
    const mouth = ctx.createBiquadFilter()
    mouth.type = 'bandpass'
    mouth.Q.value = 1.1
    mouth.frequency.setValueAtTime(400, t)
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
      if (!this.live && this.on.music && !this.muted) this.playStep(this.step, Math.max(0, this.nextNote - ctx.currentTime), len)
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
  const k = w * h < 2e5 ? 1 : pick(1, 0.5, w * h > 1e6 ? 0.25 : 0.5)
  let shown = c
  if (k < 1) {
    /* the same picture, smaller */
    shown = document.createElement('canvas')
    shown.width = w * k
    shown.height = h * k
    const small = shown.getContext('2d')
    small.imageSmoothingQuality = 'high'
    small.drawImage(c, 0, 0, w * k, h * k)
    c.width = c.height = 1
  }
  const t = new THREE.CanvasTexture(shown)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = pick(8, 4, 2)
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
  /* phones get the same bodies from a coarser clay; claws and teeth stay fine */
  if (cell > 0.015) cell *= pick(1, 1.3, 1.45)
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
const DUSTED = `
  float dusted(vec3 p, float dust){
    float low = smoothstep(.34, .02, p.y)*.52, k = max(low, dust);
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
/* Skins that fur cannot draw. Each returns how high the surface stands and how light it is; w says how squarely
   a face looks along each axis, so that no groove ever runs flat along the surface. */
const HIDES = {
  croc: `float hide(vec3 p, vec3 n, out float k){
    vec3 w = smoothstep(.25,.7,1.-n*n), q = p*vec3(27.,23.,27.)+n31(p*8.)*.8; q.xz += mod(floor(q.y),2.)*.5;
    vec3 e = abs(fract(q)-.5)*2.; float g = max(max(smoothstep(.66,.97,e.x)*w.x, smoothstep(.66,.97,e.y)*w.y), smoothstep(.66,.97,e.z)*w.z);
    k = (1.1-.62*g)*(.8+.4*h31(floor(q)))*(.9+.2*n31(p*140.)); return (1.-g)*.0055+n31(p*170.)*.0012; }`,
  chameleon: `float hide(vec3 p, vec3 n, out float k){
    vec3 w = sqrt(max(vec3(0.),1.-n*n)), q = p*58.; q.xz += mod(floor(q.y),2.)*.5; float r = h31(floor(q));
    float d = length((fract(q)-.5)*w), g = smoothstep(.3+.12*r,.56+.1*r,d);
    k = (1.12-.5*g)*(.84+.34*r); return (1.-g)*(.0035+.003*r); }`,
  eagle: `float hide(vec3 p, vec3 n, out float k){
    float u = (abs(n.z) > abs(n.x) ? p.x : p.z)*17., v = -p.y*17., row = floor(v); u += .5*mod(row,2.); float r = h31(vec3(floor(u),row,3.));
    float x = fract(u)-.5, y = fract(v), s = smoothstep(0.,.16,1.02-2.1*x*x-y);
    k = mix(.74,1.,s)*(1.-.14*smoothstep(.05,.0,abs(x))*s)*(.86+.24*r)*(1.+.22*smoothstep(.3,.95,y)*s)*(.94+.12*n31(vec3(x*60.+y*20.,y*8.,r*9.))); return s*(.002+y*.005); }`,
}
/* Outfits from the Gold Shop, drawn over whatever clothes the animal has. s = how rough, how metallic, how bright. */
const OUTFIT_GLSL = `
  vec3 outfit(vec3 p, inout vec3 s){
    float a = atan(p.x, p.z), kind = floor(uWear+.5); s = vec3(.72, 0., 0.);
    bool cape = vTag.x > 3.5;
    if (kind < 1.5) {
      float n = n31(p*9.)+.5*n31(p*21.+7.), m = n31(p*11.+31.)+.5*n31(p*26.+3.);
      vec3 c = mix(vec3(.16,.2,.07), vec3(.3,.33,.13), step(.72, n)); c = mix(c, vec3(.14,.08,.035), step(.92, m)); return mix(c, vec3(.42,.37,.2), step(1.02, n31(p*13.+60.)+.4*n31(p*30.)));
    } else if (kind < 2.5) {
      vec2 q = vec2(a*3.82, p.y*15.), i = floor(q), f = fract(q); float d = mod(i.x+i.y*2., 5.);
      vec3 c = d < 1. ? vec3(.72,.05,.03) : d < 2. ? vec3(.95,.5,.03) : d < 3. ? vec3(.03,.35,.16) : d < 4. ? vec3(.24,.05,.42) : vec3(.86,.75,.48);
      float over = mod(i.x+i.y, 2.); float u = over > .5 ? f.x : f.y, v = over > .5 ? f.y : f.x;
      return c*(.62+.38*sin(u*3.1416))*(.86+.14*step(.5, fract(v*4.)));
    } else if (kind < 3.5) {
      vec2 q = vec2(a*3.82, p.y*13.); float chk = mod(floor(q.x)+floor(q.y), 2.), side = smoothstep(.62, .66, abs(sin(a*.5+.785)-.707)+abs(p.x)*1.2);
      float ax = abs(a) < 1.5708 ? abs(a) : 3.1416-abs(a);
      vec3 c = ax < .52 ? vec3(.62,.02,.03) : ax < .62 ? vec3(.92) : mix(vec3(.018), vec3(.88), chk); s.x = .42;
      return ax < .1 ? vec3(.92) : c;
    } else if (kind < 4.5) {
      vec3 c = vec3(.86,.78,.6)*(.94+.06*sin(p.x*420.)*sin(p.y*420.)); float ax = abs(p.x), front = step(0., p.z);
      vec2 q = vec2(ax*46., p.y*36.); float vine = smoothstep(.16, .06, abs(ax-.062-.014*sin(p.y*36.))*14.);
      float leaf = smoothstep(.36, .26, length(fract(vec2(q.x*.42, q.y*.32))-.5)), panel = step(ax, .125)*step(.022, ax);
      float lace = max(vine, leaf*.8)*panel*front + smoothstep(.0045, .002, abs(ax-.128))*front + smoothstep(.0045, .002, abs(ax-.018))*front;
      s.x = .6; return mix(c, vec3(.62,.36,.08), clamp(lace, 0., 1.)*.85)*(1.-.5*smoothstep(.006, .003, length(vec2(p.x, (fract(p.y*9.)-.5)/9.)))*front);
    } else if (kind < 5.5) {
      float n = n31(p*4.+vec3(0.,uNow*.06,0.))*.65+n31(p*10.)*.35; vec3 c = mix(vec3(.012,.014,.07), vec3(.16,.04,.36), smoothstep(.35,.62,n)); c = mix(c, vec3(.02,.3,.5), smoothstep(.62,.85,n)*.8);
      float star = 0.; for (int k = 0; k < 2; k++) { vec3 q = p*(k == 0 ? 17. : 31.)+float(k)*9., i = floor(q); float r = h31(i); vec3 o = fract(q)-.5-(vec3(r,fract(r*17.),fract(r*53.))-.5)*.5;
        star += step(.55, r)*smoothstep(k == 0 ? .2 : .16, .03, length(o))*(.45+.55*sin(uNow*(2.+r*4.)+r*40.)); }
      s = vec3(.4, .1, .55+star*2.4); return c+vec3(.8,.88,1.)*star;
    }
    if (kind > 10.5) {
      float ax = abs(a), t = vTag.y, side = step(.9, fract(vTag.x));
      if (kind < 11.5) {
        if (cape) {
          /* embers eat their way up from the hem */
          float n = n31(p*vec3(24.,10.,24.)-vec3(0.,uNow*.5,0.))*.65+n31(p*vec3(60.,26.,60.)-vec3(0.,uNow,0.))*.35, heat = smoothstep(.1, 1., t)*(.45+.95*n)+side*.3;
          vec3 c = mix(vec3(.03,.018,.016), vec3(.7,.04,.0), smoothstep(.38, .62, heat)); c = mix(c, vec3(1.,.42,.03), smoothstep(.62, .9, heat));
          s = vec3(.75, 0., .05+.9*smoothstep(.4, .9, heat)); return c;
        }
        float r = abs(n31(p*12.+3.)*.72+n31(p*27.)*.28-.5), crack = smoothstep(.04, .012, r), near = smoothstep(.15, .0, r);
        vec3 c = vec3(.06,.045,.04)*(.5+1.3*n31(p*70.))*(1.-.35*near)+vec3(.3,.035,.0)*near*near;
        s = vec3(.8, 0., .04+(1.1+.35*sin(uNow*2.2+p.y*12.))*crack); return mix(c, vec3(1.,.36,.03), crack);
      } else if (kind < 12.5) {
        if (cape) {
          /* seven long tail feathers, an eye at the end of each */
          float x = p.x*19./(.8+.45*t)+.5, i = mod(floor(x)+30., 6.), f = fract(x)-.5;
          vec3 c = i < 1. ? vec3(.72,.02,.04) : i < 2. ? vec3(.02,.4,.2) : i < 3. ? vec3(.95,.5,.02) : i < 4. ? vec3(.03,.13,.62) : i < 5. ? vec3(.9,.2,.01) : vec3(.02,.38,.5);
          c *= (.78+.22*sin(t*85.+abs(f)*16.))*smoothstep(.5, .4, abs(f)); float shaft = smoothstep(.07, .03, abs(f)), e = length(vec2(f, (t-.84)*3.1));
          float ringed = smoothstep(.43, .38, e), gold = max(max(shaft*.8, ringed*smoothstep(.2, .25, e)), side); s = vec3(.42, gold*.7, .08);
          return mix(mix(c, vec3(.02,.05,.3), ringed), vec3(.95,.56,.08), gold);
        }
        float u = a*2.546, v = -p.y*17., row = floor(v); u += .5*mod(row, 2.); float x = fract(u)-.5, y = fract(v), lit = smoothstep(0., .2, 1.04-2.2*x*x-y), q = mod(row+40., 5.);
        vec3 c = q < 1. ? vec3(.74,.02,.04) : q < 2. ? vec3(.95,.27,.01) : q < 3. ? vec3(.96,.6,.04) : q < 4. ? vec3(.02,.42,.2) : vec3(.02,.2,.62);
        float shaft = smoothstep(.05, .02, abs(x)), barb = .82+.18*sin((y*9.+abs(x)*12.)*3.); s = vec3(.45, shaft*.4, .07);
        return mix(c*.22, mix(c*barb*(.75+.45*y), vec3(.95,.6,.14), shaft*.7), lit);
      } else if (kind < 13.5) {
        /* painted tin: chevrons, and a row of rosettes between chrome beading */
        float y = p.y*5.2, row = mod(floor(y)+20., 2.), f = fract(y), z = abs(fract(a*1.91)-.5)*2., bead = smoothstep(.07, .05, min(f, 1.-f)); vec3 c; float metal = 0.;
        if (row < .5) { float v = fract(f*1.5-z*.45+1.); c = v < .3 ? vec3(.74,.02,.03) : v < .45 ? vec3(.97,.58,.02) : v < .75 ? vec3(.9,.9,.88) : vec3(.02,.1,.6); }
        else {
          vec2 q = vec2(fract(a*1.273)-.5, (f-.5)*.72); float r = length(q), g = atan(q.y, q.x), petal = smoothstep(.02, -.02, r-.2-.11*cos(g*8.)), core = smoothstep(.11, .09, r);
          c = mix(mix(vec3(.02,.1,.6), vec3(.97,.58,.02), petal), vec3(.74,.02,.03), core); c = mix(c, vec3(.92), smoothstep(.025, .01, abs(r-.37)));
        }
        float open = smoothstep(.05, .035, ax)*step(0., p.z); bead = max(bead*(.7+.3*sin(a*64.)), open); metal = bead; s = vec3(.26, metal*.85, .07); return mix(c, vec3(.78,.82,.86), bead);
      } else if (kind < 14.5) {
        /* a beach shirt: hibiscus and palm leaves, open over a white tee */
        vec2 q = vec2(a*1.273, p.y*6.6); q.x += .5*mod(floor(q.y), 2.); vec2 i = floor(q), f = fract(q)-.5; i.x = mod(i.x+16., 8.); float h = h31(vec3(i, 4.)), r = length(f), g = atan(f.y, f.x)+h*6.;
        vec3 c = mix(vec3(.0,.3,.5), vec3(.0,.52,.55), .5+.5*sin(p.y*10.+a)); vec2 l = vec2(f.x*.8+f.y*.6, f.y*.8-f.x*.6); float leaf = smoothstep(.02, -.02, abs(l.y)-.15*(1.-l.x*l.x*4.4))*step(.06, abs(fract(l.x*9.+abs(l.y)*5.)-.5)+.03);
        c = mix(c, vec3(.03,.36,.1), leaf); float petal = smoothstep(.015, -.015, r-.15-.15*abs(cos(g*2.5))); vec3 tone = h < .35 ? vec3(.95,.12,.25) : h < .7 ? vec3(.96,.92,.84) : vec3(.98,.5,.05);
        c = mix(c, tone*(.72+.9*r), petal); c = mix(c, vec3(.98,.75,.1), smoothstep(.07, .05, r)); s = vec3(.66, 0., .04);
        float front = step(0., p.z), tee = smoothstep(.2, .185, ax)*front, rim = smoothstep(.03, .02, abs(ax-.22))*front; return mix(mix(c, vec3(.0,.18,.3), rim), vec3(.88,.88,.84)*(.95+.05*sin(p.y*300.)), tee);
      } else if (kind < 15.5) {
        /* lines of light that wind round the body, with pulses running along them */
        vec2 q = vec2(a*1.91, p.y*10.5), i = floor(q), f = fract(q)-.5; i.x = mod(i.x+24., 12.); if (h31(vec3(i, 9.)) > .5) f.x = -f.x;
        float d = min(abs(length(f-.5)-.5), abs(length(f+.5)-.5)), lit = smoothstep(.075, .04, d), halo = smoothstep(.3, .0, d), run = .55+.45*sin(uNow*5.-p.y*22.+a*2.), mid = smoothstep(.045, .03, ax)*step(0., p.z);
        vec3 glow = mix(vec3(.02,.95,.85), vec3(1.,.1,.72), smoothstep(.3, .7, .5+.5*sin(a*1.+p.y*9.))); lit = max(lit, mid);
        s = vec3(.3, .35, .06+lit*(.5+1.5*run)); return mix(vec3(.012,.014,.045)+glow*halo*.07, glow, lit);
      }
      /* the diamonds of a sleeping mat, strip over strip */
      vec2 q = cape ? vec2(p.x*52.+100.5, t*26.) : vec2(a*7.64+100., p.y*38.+200.), i = floor(q), f = fract(q); float over = mod(i.x+i.y, 2.), lie = over > .5 ? f.x : f.y;
      vec2 m = mod(i, 12.)-5.5; float d = floor((abs(m.x)+abs(m.y))/2.2); vec3 c = d < 1. ? vec3(.78,.03,.03) : d < 2. ? vec3(.96,.5,.03) : d < 3. ? vec3(.03,.36,.14) : d < 4. ? vec3(.26,.05,.46) : vec3(.86,.75,.48);
      c *= (.6+.4*sin(lie*3.1416)); s = vec3(.62, 0., .05); if (!cape) return c;
      float fringe = step(.86, t), x = fract(p.x*34.); vec3 strand = mod(floor(p.x*34.+60.), 3.) < 1. ? vec3(.78,.03,.03) : mod(floor(p.x*34.+60.), 3.) < 2. ? vec3(.96,.5,.03) : vec3(.26,.05,.46);
      c = mix(c, strand*(.25+.75*sin(x*3.1416)), fringe); return mix(c, vec3(.9,.5,.06), max(side, smoothstep(.02, .015, abs(t-.86))));
    }
    if (kind > 6.5) {
      float ax = abs(a), t = vTag.y, side = step(.9, fract(vTag.x));
      if (kind < 7.5) {
        if (cape) {
          /* a wing: dark skin stretched between golden bones, torn into points at the hem */
          float x = p.x*11./(.72+.5*t), m = 1.-2.*abs(fract(x+.5)-.5), bone = smoothstep(.17, .07, m), hem = smoothstep(.9, .93, t+.1*m);
          vec3 c = mix(vec3(.2,.02,.3), vec3(.62,.03,.12), t)*(.72+.5*m)*(.85+.3*n31(p*vec3(30.,9.,30.)));
          s = vec3(.42, .5*max(bone, side), .08+.1*hem); return mix(mix(c, vec3(.9,.5,.07), max(bone, side)), vec3(.95,.58,.12), hem);
        }
        float u = a*3.82, v = -p.y*25., row = floor(v); u += .5*mod(row, 2.);
        float x = fract(u)-.5, y = fract(v), lit = smoothstep(0., .18, 1.02-2.1*x*x-y), r = h31(vec3(floor(u), row, 5.));
        vec3 c = mix(vec3(.01,.2,.27), vec3(.17,.05,.5), smoothstep(.25, .8, .5+.5*sin(p.y*9.+a*2.)+(r-.5)*.5));
        c = mix(c*.25, c*(.8+.5*r)+vec3(.05,.13,.18)*smoothstep(.35, .9, y), lit); s = vec3(.24, .35, .07);
        /* plates of gold over the belly */
        float b = fract(p.y*15.), plate = smoothstep(.43, .41, ax+.05*b);
        return mix(c, mix(vec3(.3,.1,.01), vec3(.9,.5,.06), smoothstep(.0, .2, b)*(.7+.3*b)), plate);
      } else if (kind < 8.5) {
        float fur = .82+.3*n31(p*75.)+.12*n31(p*190.);
        if (cape) {
          float wool = max(side, smoothstep(.84, .87, t+.02*n31(p*40.))); vec2 q = vec2(p.x*9., p.y*9.), i = floor(q), f = fract(q)-.5; i.x += 3.;
          float r = length(f), g = atan(f.y, f.x), arm = smoothstep(.055, .02, abs(sin(g*3.))*r)*step(r, .36)+smoothstep(.04, .015, abs(r-.21))*step(.72, cos(g*6.));
          vec3 c = mix(vec3(.02,.1,.42), vec3(.3,.66,.95), t*t); float shown = clamp(arm, 0., 1.)*step(.35, h31(vec3(i, 2.)));
          float spot = smoothstep(.075, .05, length((fract(vec2(p.x*13., p.y*13.))-.5)*vec2(1.5,.75)));
          s = vec3(mix(.45, .95, wool), 0., mix(.06+.5*shown, .06, wool)); return mix(mix(c, vec3(.9,.97,1.), shown), mix(vec3(.9,.94,.98)*fur, vec3(.03,.03,.05), spot*.9), wool);
        }
        vec2 q = vec2(a*1.91, p.y*7.5), f = fract(q)-.5; float r = length(f), g = atan(f.y, f.x);
        float arm = smoothstep(.06, .02, abs(sin(g*3.))*r)*step(r, .4)+smoothstep(.045, .015, abs(r-.24))*step(.7, cos(g*6.));
        vec3 c = mix(vec3(.05,.26,.72), vec3(.2,.5,.9), .5+.5*sin(p.y*12.)); float shown = clamp(arm, 0., 1.)*step(.34, ax);
        float wool = smoothstep(.27, .24, ax+.03*n31(p*50.)); s = vec3(mix(.34, .95, wool), 0., .05+.4*shown);
        c = mix(mix(c, vec3(.9,.97,1.), shown), vec3(.92,.95,.99)*fur, wool);
        float knob = smoothstep(.016, .012, length(vec2(p.x, (fract(p.y*10.)-.5)/10.)))*step(0., p.z); s.y = knob*.9; return mix(c, vec3(.45,.72,.95), knob);
      } else if (kind < 9.5) {
        vec3 navy = vec3(.018,.026,.075)*(.9+.2*n31(p*60.)), gold = vec3(.9,.5,.07);
        if (cape) {
          float trim = max(side, smoothstep(.93, .94, t)); vec2 v = vec2(p.x*10.5, (.47-t)*4.6);
          float head = length(v*vec2(1.,1.1)-vec2(0.,.15)) - .62, jaw = max(abs(v.x)-.33, abs(v.y+.5)-.28), eye = length((vec2(abs(v.x), v.y)-vec2(.25,.06))*vec2(1.,.9))-.17;
          vec2 k = vec2(abs(v.x), v.y+.15); float cross = max(abs(k.y-k.x*.62)-.085, k.x-1.12), cross2 = max(abs(k.y+k.x*.62)-.085, k.x-1.12), knob = min(length(k-vec2(1.15,.78)), length(k-vec2(1.15,-.78)))-.16;
          float bone = smoothstep(.03, -.03, min(min(head, jaw), min(min(cross, cross2), knob)))*smoothstep(-.03, .03, min(eye, max(abs(v.x)-.05, abs(v.y+.27)-.07)));
          bone *= 1.-step(v.y, -.5)*step(abs(v.x), .33)*smoothstep(.03, .01, abs(fract(v.x*4.5+.5)-.5)/4.5); s = vec3(.6, trim*.6, .04); return mix(mix(navy*1.5, vec3(.88,.82,.68), bone), gold, trim);
        }
        /* an open coat over a white shirt, braid and two rows of brass buttons */
        float linen = smoothstep(.27, .255, ax), edge = smoothstep(.05, .035, abs(ax-.3)), row = fract(p.y*13.);
        float braid = smoothstep(.12, .08, abs(row-.5))*step(.33, ax)*step(ax, .8), brass = smoothstep(.02, .015, length(vec2((ax-.8)*.19, (row-.5)/13.)));
        float lace = smoothstep(.13, .09, abs(abs(fract(p.y*13.)-.5)*.5-ax))*step(ax, .2);
        vec3 c = mix(navy, vec3(.86,.82,.72)*(.9+.14*sin(a*70.)), linen); c = mix(c, vec3(.3,.15,.05), lace*linen);
        float shiny = max(edge, max(braid, brass)); s = vec3(mix(.66, .3, shiny), shiny*.75, .03); return mix(c, gold, shiny);
      }
      float n = n31(p*95.), band = fract(p.y*7.2+.05*(n-.5)), dark = smoothstep(.46, .5, band)*smoothstep(1., .96, band);
      vec2 q = vec2(a*6.6, p.y*30.); q.x += .5*mod(floor(q.y), 2.); float cell = length(fract(q)-.5);
      s = vec3(.9, 0., .05); return mix(vec3(.98,.5,.015)*(.78+.3*n)*(1.-.3*smoothstep(.36, .5, cell)), vec3(.016,.009,.006)*(.7+n), dark);
    }
    if (cape) { float hem = max(smoothstep(.9, .925, vTag.y), step(.9, fract(vTag.x))); s = vec3(.55, 0., .1); return mix(vec3(.5,.012,.03), vec3(.95,.58,.1), hem); }
    float y = p.y*7.; float plate = smoothstep(.05, .0, abs(fract(y+.25*cos(a*2.))-.5)*.9), rays = smoothstep(.75, .95, cos(a*12.))*step(.2, fract(y));
    s = vec3(.24, .82, .1); return mix(vec3(.86,.42,.035), vec3(.3,.11,.01), max(plate, rays*.45));
  }`
const WEAR_TIME = { value: 0 }
const HIDDEN_GEAR = 'if ((aTag.x > 1.5 && aTag.x < 2.5 && uHat > (aTag.x > 2.2 ? 1.5 : aTag.x > 2.1 ? 1.2 : .5)) || (aTag.x > 2.5 && aTag.x < 3.5 && uWear < .5)) gl_Position = vec4(2., 2., 2., 1.);'
/* The shadow of a rider: without the gear that a hat or an outfit hides, and with the ears where the hat put them. */
const riderShadow = (wear) => {
  const m = new THREE.MeshDepthMaterial()
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWear = wear.fit
    sh.uniforms.uHat = wear.hat
    sh.vertexShader = sh.vertexShader
      .replace(/#ifdef USE_DISPLACEMENTMAP[\s\S]*?#endif/, '#include <beginnormal_vertex>')
      .replace('#include <common>', '#include <common>\nattribute vec2 aTag;\nuniform float uWear;\nuniform float uHat;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = lain;')
      .replace('#include <project_vertex>', `#include <project_vertex>\n${HIDDEN_GEAR}`)
    settle(sh, wear.press)
  }
  return m
}
/* in the order of the numbers in OUTFIT_GLSL */
const FITS = ['fit-camo', 'fit-banig', 'fit-race', 'fit-barong', 'fit-star', 'fit-gold', 'fit-dragon', 'fit-frost', 'fit-pirate', 'fit-bee', 'fit-lava', 'fit-bird', 'fit-jeep', 'fit-surf', 'fit-neon', 'fit-weave']
const CAPED = ['fit-star', 'fit-gold', 'fit-dragon', 'fit-frost', 'fit-pirate', 'fit-lava', 'fit-bird', 'fit-weave']
const gearMaterial = (dust, spots = 0, kind = '', morph = { value: new THREE.Vector3() }, wear = { fit: { value: 0 }, hat: { value: 0 } }) => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, envMapIntensity: 0.55, envMap: GEAR.envMap })
  m.customProgramCacheKey = () => `gear${HIDES[kind] ? kind : ''}`
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMorph = morph
    sh.uniforms.uWear = wear.fit
    sh.uniforms.uHat = wear.hat
    sh.uniforms.uFlex = wear.flex || { value: new THREE.Vector2() }
    sh.uniforms.uNow = WEAR_TIME
    sh.uniforms.uDust = dust
    sh.uniforms.uSpots = { value: spots }
    sh.uniforms.uSpotMap = SPOT_BLOCK
    patchSurface(sh)
    sh.vertexShader = twoBoneSkin(sh.vertexShader)
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying float vFold;\nattribute vec2 aTag;\nvarying vec2 vTag;\nuniform float uWear;\nuniform float uHat;\nuniform float uNow;\nuniform vec2 uFlex;')
      .replace('vMat = aMat;', 'vMat = aMat; vTag = aTag; vFold = 0.;\n#ifdef USE_SKINNING\n vFold = 4.*skinWeight.x*skinWeight.y;\n#endif\n')
      /* a cape blows in the wind, more so toward its hem */
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed = lain;
        if (aTag.x > 6.5) { float tip = max(abs(position.z)-.3, 0.); transformed.y += (position.z < 0. ? uFlex.x : uFlex.y)*tip*tip; }
        if (aTag.x > 3.5 && aTag.x < 5.5) { float k = aTag.y*aTag.y; transformed.z -= k*(.13+.05*sin(uNow*7.+position.x*6.-position.y*5.)); transformed.x += k*.035*sin(uNow*5.3+position.y*7.); }`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${HIDDEN_GEAR}`)
    sh.fragmentShader = sh.fragmentShader
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying float vFold;\nuniform float uDust;\nvarying vec2 vTag;\nuniform float uWear;\nuniform float uNow;')
      .replace('void main() {', `${DUSTED}${SPOT_GLSL}${OUTFIT_GLSL}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 wear = vec3(-1., 0., 0.);
        if (uWear > .5 && vTag.x > .5 && (vTag.x < 1.5 || (vTag.x > 2.5 && vTag.x < 5.5))) diffuseColor.rgb = outfit(vObj, wear)*(vTag.x > 3.5 ? 1. : vTag.y);
        if (vMat.z > 3.5 && vMat.z < 4.5) diffuseColor.rgb = spotted(diffuseColor.rgb, vObj);
        float grime = dusted(vObj, uDust)*step(.1, vMat.x)*step(vTag.x, 3.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42,.27,.155), grime*.8);
        float cloth = step(.5, vMat.z)*step(vMat.z, 1.5), drape = 0., pinch = 0.;
        if (cloth > .5) {
          /* broad soft folds, tighter ones where a joint bends, and a faint weave */
          float warp = n31(vObj*5.);
          drape = 1.-abs(2.*n31(vObj*vec3(6.,12.,6.)+warp*1.7)-1.); drape *= drape;
          pinch = vFold*(.5+.5*sin(vObj.y*66.+n31(vObj*8.)*9.));
          diffuseColor.rgb *= 1.04 - drape*.13 - pinch*.16 + (warp-.5)*.1 + (n31(vObj*vec3(260.,120.,260.))-.5)*.08;
        }`)
      .replace('float roughnessFactor = vMat.x;', 'float roughnessFactor = mix(wear.x < 0. ? vMat.x + cloth*.14 : wear.x, .94, grime);')
      .replace('float metalnessFactor = vMat.y;', 'float metalnessFactor = max(vMat.y, wear.y);')
      .replace('relief(vObj, floor(vMat.z+.5))', '(relief(vObj, floor(vMat.z+.5)) + grime*(.01+n31(vObj*80.)*.008) - cloth*(drape*.02 + pinch*.011))')
      .replace('totalEmissiveRadiance += diffuseColor.rgb*vMat.w;', `totalEmissiveRadiance += diffuseColor.rgb*(wear.x < 0. ? vMat.w : wear.z);
        vec3 eyeV = normalize(vViewPosition), mirror = reflect(-eyeV, normal);
        if (vMat.z > 4.5 && vMat.z < 5.5) {
          /* the window of sky every living eye reflects, plus the glow of the sunlit ground */
          totalEmissiveRadiance += vec3(1.,.97,.93)*smoothstep(.952, .968, dot(mirror, normalize(vec3(-.42,.6,.68))))*1.25;
          totalEmissiveRadiance += vec3(.7,.5,.32)*smoothstep(.6, 1., dot(mirror, normalize(vec3(.35,-.62,.7))))*.045;
        } else if (vMat.z > 6.5 && vMat.z < 7.5) {
          float band = mirror.x*.55+mirror.y*.8;
          totalEmissiveRadiance += vec3(1.,.97,.95)*(smoothstep(.1,.16,band)*smoothstep(.34,.28,band)*.2 + smoothstep(.4,.43,band)*smoothstep(.5,.47,band)*.14);
        } else totalEmissiveRadiance += diffuseColor.rgb*cloth*pow(1.-abs(dot(normal, eyeV)), 3.)*.28;`)
    settle(sh, wear.press)
    drain(sh, wear.grey || { value: 0 }, 'vTag.x > 5.5 || (uWear > .5 && vTag.x > .5 && (vTag.x < 1.5 || vTag.x > 2.5)) ? 0. : 1.')
    if (!HIDES[kind]) return
    sh.vertexShader = sh.vertexShader
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying vec4 vNor;')
      .replace('vMat = aMat;', 'vMat = aMat; vNor = vec4(normal, 0.);\n#ifdef USE_SKINNING\n vNor.w = 1.;\n#endif\n')
    sh.fragmentShader = sh.fragmentShader
      .replace('varying vec3 vObj;', 'varying vec3 vObj;\nvarying vec4 vNor;\nuniform vec3 uMorph;')
      .replace('void main() {', `${HIDES[kind]}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float plate = 0.;
        if (vMat.z > 7.5) {
          float k; plate = hide(vObj, normalize(vNor.xyz), k);
          ${kind === 'chameleon' ? `/* waves of colour run over the skin, and it can melt into whatever lies behind it, scale by scale */
          float lum = dot(diffuseColor.rgb, vec3(.3,.6,.1));
          vec3 hue = .5+.5*cos(6.2832*(vObj.y*.9+vObj.x*.5-vObj.z*.6-uMorph.z+vec3(0.,.33,.67)));
          diffuseColor.rgb = mix(diffuseColor.rgb, hue*hue*(.55+lum), uMorph.x);` : ''}
          diffuseColor.rgb *= k;
        }
        ${kind === 'chameleon' ? 'if (vNor.w > .5 && (vMat.z < 4.5 || vMat.z > 7.5) && h31(floor(vObj*34.)+3.) < uMorph.y) discard;' : ''}`)
      .replace('(relief(vObj, floor(vMat.z+.5)) +', '(relief(vObj, floor(vMat.z+.5)) + plate +')
  }
  return m
}

/* Cheetah spots. Every texel of a small repeating block knows how deep it lies inside the nearest spot,
   so the skin and every hair can look up whether it grew out of one. */
const SPOT_BLOCK = (() => {
  const n = 64
  const per = 8
  const data = new Uint8Array(n * n * n)
  const wrapped = (i) => (i + per) % per
  for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [x, y, z] = [i, j, k].map((v) => ((v + 0.5) / n) * per)
    const [cx, cy, cz] = [Math.floor(x), Math.floor(y), Math.floor(z)]
    let best = -1
    for (let c = 0; c < 27; c++) {
      const [a, b, d] = [cx - 1 + (c % 3), cy - 1 + (Math.floor(c / 3) % 3), cz - 1 + Math.floor(c / 9)]
      const [u, v, w] = [wrapped(a), wrapped(b), wrapped(d)]
      const r = 0.36 + 0.13 * hash3(u + 9, v + 4, w + 2)
      const dist = Math.hypot(x - a - 0.28 - 0.44 * hash3(u, v, w + 31), y - b - 0.28 - 0.44 * hash3(u + 17, v, w), z - d - 0.28 - 0.44 * hash3(u, v + 23, w))
      best = Math.max(best, r - dist)
    }
    data[i + n * (j + n * k)] = clamp(0.5 + best * 1.3, 0, 1) * 255
  }
  const t = new THREE.Data3DTexture(data, n, n, n)
  t.format = THREE.RedFormat
  t.minFilter = t.magFilter = THREE.LinearFilter
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping
  t.unpackAlignment = 1
  t.needsUpdate = true
  return { value: t }
})()
/* only golden fur carries spots, never the cream underneath; on the head they are smaller */
const SPOT_GLSL = `
  uniform float uSpots; uniform highp sampler3D uSpotMap;
  vec3 spotted(vec3 c, vec3 p){
    if (uSpots < .1) return c;
    float gold = smoothstep(.5, .72, (c.r-c.b)/(c.r+.004));
    vec3 h = p - vec3(0., uSpots+.07, .045); vec3 ink = vec3(.011,.007,.006);
    float fine = n31(p*90.)-.5, lip = smoothstep(.34, .08, c.r); vec3 was = c;
    if (p.y < uSpots) return mix(c, ink, smoothstep(.47, .56, texture(uSpotMap, p*1.36).r + fine*.1)*gold);
    float ax = abs(h.x), n = (n31(p*38.)-.5)*.012+fine*.005, front = smoothstep(.05, .11, h.z);
    /* the crown is a shade deeper than the cheeks */
    if (gold > .5) c *= mix(vec3(1.1,1.12,1.2), vec3(.94,.92,.9), smoothstep(.05, .24, h.y-.3*ax));
    /* cream around the eyes, along the cheeks, over the muzzle and under the chin */
    vec3 cream = vec3(.87,.79,.66);
    float pale = smoothstep(.052, .034, length(vec2((ax-.084)*.82, (h.y-.098)*1.35))+n)*front;
    pale = max(pale, smoothstep(.026, .012, length(vec2((ax-.07)*.5, h.y-.168))+n)*front*.85);
    pale = max(pale, smoothstep(.05, .018, h.y+n-ax*.12)*smoothstep(-.02, .07, h.z));
    pale = max(pale, smoothstep(.046, .034, length(vec2(ax-.036, (h.y-.02)*1.1))+n*.6)*smoothstep(.17, .2, h.z));
    /* small spots stand in loose rows on the brow, smaller still toward the nose */
    float d = texture(uSpotMap, p*3.5+vec3(.31,.07,.52)).r + fine*.06 - .05*smoothstep(.05, .13, h.z);
    float bare = smoothstep(.03, .016, ax)*smoothstep(.13, .16, h.z)*smoothstep(.16, .13, h.y);
    c = mix(c, ink, smoothstep(.5, .58, d)*gold*(1.-pale)*(1.-bare)*smoothstep(-.1, 0., h.y+.06));
    c = mix(c, cream, pale);
    /* the bridge of the nose, a little darker where it meets the leather */
    c = mix(c, vec3(.36,.19,.075), bare*smoothstep(.17, .24, h.z)*smoothstep(.03, .05, h.y)*.75);
    /* the tear line leaves the inner corner of the eye, runs beside the nose and bends out to the corner of the mouth */
    float t = clamp((.116-h.y)/.13, 0., 1.), path = .05 - .012*sin(t*2.4) + .034*t*t;
    float tear = smoothstep(1., .55, abs(ax-path+n*.35)/mix(.0135, .0088, smoothstep(.1, .7, t)))*smoothstep(.13, .118, h.y)*smoothstep(-.03, -.016, h.y)*smoothstep(.05, .08, h.z);
    /* a dark line around the eye, drawn out toward the temple */
    vec2 e = vec2((ax-.078)*.9, (h.y-.126)*1.22-(ax-.078)*.16); float rim = smoothstep(.0485, .041, length(e)+n*.3)*front;
    float wing = smoothstep(.007, .003, abs(h.y-.128-(ax-.11)*.5)+n*.3)*smoothstep(.1, .112, ax)*smoothstep(.15, .125, ax)*front;
    /* rows of dots where the whiskers stand */
    vec2 g = vec2(h.z*92., h.y*104.+h.z*20.), q = fract(g)-.5;
    float dots = smoothstep(.3, .16, length(q))*smoothstep(.026, .034, ax)*smoothstep(.2, .212, h.z)*smoothstep(-.006, .002, h.y)*smoothstep(.04, .032, h.y);
    return mix(mix(c, ink, max(max(tear, rim), max(wing*.9, dots*.72))), was, lip); }`

const FUR_TIME = { value: 0 }
const FUR_WIND = { value: 0 }

/* Weather. Everything the shaders need to know lives in SKY; WEATHERS says what each kind of day looks like.
   fog is also the colour of the horizon, so sky, mountains and trail always meet in one tone. */
const SKY = {
  cover: { value: 0 }, tone: { value: new THREE.Color('#cfe0e6') }, flash: { value: 0 }, drift: { value: 0 },
  wet: { value: 0 }, rain: { value: 0 }, gust: { value: 0 }, day: { value: 1 },
}
const WEATHERS = [
  { id: 'sunny', name: 'Sunny', sky: '#d6e8ff', ground: '#b08a5e', soft: 1.95, sun: '#ffeccb', hard: 2.7, shadow: 1, fog: '#cfe0e6', near: 90, far: 430, cover: 0, wet: 0, rain: 0, gust: 0, day: 1, peaks: 1, shine: 1 },
  { id: 'drizzle', name: 'Light Rain', sky: '#e2ebf2', ground: '#94836c', soft: 1.95, sun: '#f3efe4', hard: 1.05, shadow: 0.6, fog: '#b4c1c6', near: 75, far: 390, cover: 0.9, wet: 0.6, rain: 0.34, gust: 0.25, day: 0.82, peaks: 0.8, shine: 0.85 },
  { id: 'storm', name: 'Typhoon', sky: '#b4c4d4', ground: '#64605a', soft: 1.5, sun: '#b9c9dc', hard: 0.5, shadow: 0.4, fog: '#6d7b85', near: 60, far: 350, cover: 1, wet: 1, rain: 1, gust: 1, day: 0.55, peaks: 0.5, shine: 0.6 },
]
const FUR_LAYERS = pick(16, 6, 6)
/* layers drawn on the animal in front; a weak phone shows the painted body alone */
const FUR_BEST = pick(16, 6, 0)
/* drains the colour out of a finished pixel */
const drain = (sh, grey, own = '1.') => {
  sh.uniforms.uGrey = grey
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uGrey;')
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(dot(gl_FragColor.rgb, vec3(.3,.59,.11)))*.92, uGrey*(${own}));`)
}
const coatMaterial = (dust, spots = 0, grey = { value: 0 }, press) => {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, alphaToCoverage: true })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDust = dust
    sh.uniforms.uSpots = { value: spots }
    sh.uniforms.uSpotMap = SPOT_BLOCK
    patchCoat(sh)
    settle(sh, press)
    drain(sh, grey)
  }
  return m
}
/* What a closed hat does to the head in it: ears move out from under the rim, a tall crown is pressed flat.
   uRim = height, depth and lean of the rim and how far the hat reaches, uTuck = where the root of an ear goes, its turn and size. */
const settle = (sh, press) => {
  Object.assign(sh.uniforms, { uRim: press?.rim || { value: new THREE.Vector4() }, uEarAt: press?.ears || { value: new THREE.Vector3() }, uTuck: press?.tuck || { value: new THREE.Vector4() }, uFlat: press?.flat || { value: 1 } })
  const [head, left, right] = ['head', 'earL', 'earR'].map((n) => BONES.indexOf(n).toFixed(1))
  sh.vertexShader = sh.vertexShader
    .replace('void main() {', `${sh.vertexShader.includes('uniform vec4 uRim;') ? '' : 'uniform vec4 uRim;'}
      uniform vec3 uEarAt; uniform vec4 uTuck; uniform float uFlat;
      vec3 lain, layNormal;
      void main() {`)
    .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      lain = position; layNormal = normal;
      #ifdef USE_SKINNING
        bool isL = abs(skinIndex.y - ${left}) < .5, isR = abs(skinIndex.y - ${right}) < .5;
        if (uTuck.w > 0. && (isL || isR)) {
          float s = isL ? 1. : -1., c = cos(uTuck.z), k = sin(uTuck.z);
          vec2 e = vec2(lain.x*s - uEarAt.x, lain.y - uEarAt.y)*uTuck.w;
          lain = vec3((uTuck.x + e.x*c + e.y*k)*s, uTuck.y - e.x*k + e.y*c, uEarAt.z + (lain.z - uEarAt.z)*uTuck.w);
          layNormal = vec3((layNormal.x*s*c + layNormal.y*k)*s, -layNormal.x*s*k + layNormal.y*c, layNormal.z);
        } else if (uFlat < 1. && abs(skinIndex.x - ${head}) < .5) lain.y -= max(0., lain.y - uRim.x + (lain.z - uRim.y)*uRim.z)*(1. - uFlat);
        objectNormal = layNormal;
      #endif`)
}
const patchCoat = (sh) => {
  sh.uniforms.uTime = FUR_TIME
  sh.uniforms.uWind = FUR_WIND
  sh.vertexShader = twoBoneSkin(sh.vertexShader)
    .replace('#include <common>', '#include <common>\nattribute vec4 aFur;\nattribute float aLayer;\nuniform vec4 uRim;\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vRoot;\nvarying vec2 vHair;\nvarying vec3 vAlong;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoot = position; vHair = vec2(aLayer, aFur.w);
      vec3 sway = vec3(sin(uTime*7.+position.y*5.), sin(uTime*6.+position.x*6.)*.5, cos(uTime*8.+position.y*7.))*(.06+uWind*.22);
      transformed = lain;
      vec3 grow = normalize(layNormal + (aFur.xyz+sway)*aLayer*1.15);
      float under = uRim.w > 0. ? smoothstep(-.012, .012, lain.y - uRim.x + (lain.z - uRim.y)*uRim.z)*smoothstep(1.12, 1., length(vec2(lain.x, lain.z - uRim.y))/uRim.w) : 0.;
      transformed += grow*aFur.w*aLayer*(1. - .86*under);
      vAlong = normalize(normal*.35 + aFur.xyz);
      #ifdef USE_SKINNING
        vAlong = mat3(skinM)*vAlong;
      #endif
      vAlong = normalMatrix*vAlong;`)
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>\nvarying vec3 vRoot;\nvarying vec2 vHair;\nvarying vec3 vAlong;\nuniform float uDust;\n${NOISE_GLSL}${DUSTED}${SPOT_GLSL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (vHair.y < .006) discard;
      float dens = mix(175., 104., smoothstep(.014,.09,vHair.y)) + (uSpots > .1 ? mix(190., 50., smoothstep(.006,.03,vHair.y)) : 0.);
      float close = smoothstep(15., 4., vViewPosition.z);
      float clump = n31(vRoot*17.);
      vec3 q = vRoot*dens + clump*5., id = floor(q); float r = h31(id);
      vec3 off = (vec3(h31(id+3.1),h31(id+7.3),h31(id+11.7))-.5)*.5;
      float tip = (.42+.58*r)*(.7+.42*clump); if (vHair.x > tip) discard;
      float rad = .66*(1.-pow(vHair.x/tip,1.6)*.8);
      float a = smoothstep(rad, rad-.2, length(fract(q)-.5-off));
      if (a < .12) discard;
      diffuseColor.a = a;
      diffuseColor.rgb = spotted(diffuseColor.rgb, vRoot);
      float lum = dot(diffuseColor.rgb, vec3(.3,.6,.1));
      diffuseColor.rgb *= mix(mix(.5,.8,lum)+.18*smoothstep(.6,.85,lum), 1.18, vHair.x)*(1.+(r-.5)*mix(.24,.1,lum)*close)*mix(.8+.4*clump, 1., .7*smoothstep(.6,.85,lum));
      float strand = r;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42,.27,.155), .75*dusted(vRoot, uDust)*smoothstep(.25, .8, vHair.x));`)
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

/* Every rider has a mountainboard of their own: the outline of the deck here, its artwork in BOARD_ART.
   Dash rides a dart with a needle tail, Rusty a flame with a split tail, Blaze a fang sharp at both ends,
   Tank a wide plank with its corners sawn off, Coby a bone, Snapper a saw with a flat snout, Talon a swallow-tailed
   wing, Mindo a pair of horns and Pixel a leaf. They all run on the same trucks and knobbly tyres. */
const HALF_W = { dash: 0.44, rusty: 0.4, blaze: 0.41, tank: 0.48, coby: 0.44, croc: 0.45, eagle: 0.42, tamaraw: 0.46, chameleon: 0.45 }
const WAIST = { dash: 0.035, rusty: 0.085, blaze: 0.06, tank: 0.022, coby: 0.105, croc: 0.03, eagle: 0.1, tamaraw: 0.05, chameleon: 0 }
function boardGeometry(id) {
  const w = HALF_W[id]
  const L = 1.6
  /* rows from tail to nose: [position, inner edge, outer edge]; the inner edge opens the split tail */
  const rows = []
  const body = (from, to) => {
    for (let i = 0; i <= 16; i++) rows.push([lerp(from, to, i / 16), 0, w - Math.sin((i / 16) * Math.PI) * WAIST[id]])
  }
  const n = 14
  if (id === 'dash') {
    /* drawn out to a point behind, blunt and round in front */
    for (let i = 0; i < n; i++) { const t = i / n; rows.push([-L + 1.05 * t, 0, w * Math.pow(Math.sin((t * Math.PI) / 2), 0.82)]) }
    body(-L + 1.05, L - 0.5)
    for (let i = 1; i <= n; i++) { const a = (i / n) * Math.PI / 2; rows.push([L - 0.5 + 0.5 * Math.sin(a), 0, w * Math.pow(Math.cos(a), 0.8)]) }
  } else if (id === 'rusty') {
    /* two licks of flame */
    const m = 0.66
    for (let i = 0; i <= n; i++) {
      const t = i / n
      rows.push([-L + m * t, 0.3 * Math.pow(1 - t, 0.85), 0.3 + (w - 0.3) * Math.sin(t * Math.PI / 2) + 0.05 * Math.sin(t * Math.PI)])
    }
    body(-L + m, L - 0.6)
    for (let i = 1; i <= n; i++) { const t = i / n; rows.push([L - 0.6 + 0.6 * Math.sin(t * Math.PI / 2), 0, w * Math.pow(Math.cos(t * Math.PI / 2), 1.25)]) }
  } else if (id === 'coby') {
    /* a bone: two round knobs at either end, a slim shank between */
    const k = w / 2
    const knob = (d) => { const c = Math.sqrt(Math.max(0, k * k - d * d)); return [k - c, k + c] }
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; rows.push([-L + k - k * Math.cos(a), ...knob(k * Math.cos(a))]) }
    body(-L + k + 0.01, L - k - 0.01)
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; rows.push([L - k + k * Math.sin(a), ...knob(k * Math.sin(a))]) }
  } else if (id === 'croc') {
    /* a row of teeth along either edge, and a broad blunt snout */
    const tooth = (y) => 0.034 * (1 - Math.abs(((y * 6.5) % 1 + 1) % 1 - 0.5) * 2)
    const M = 78
    for (let i = 0; i <= M; i++) {
      const y = lerp(-L, L, i / M)
      const tail = Math.pow(clamp((y + L) / 0.75, 0, 1), 0.7)
      const e = (y - L + 0.26) / 0.26
      const snout = e > 0 ? Math.sqrt(Math.max(0, 1 - e * e)) : 1
      const jaw = 1 - 0.1 * smooth(0.7, 1.05, y) * smooth(1.4, 1.15, y)
      rows.push([y, 0, Math.max(0, (w - WAIST.croc - 0.004) * tail * snout * jaw + tooth(y) * Math.min(1, tail * snout * 1.5))])
    }
  } else if (id === 'eagle') {
    /* a deep swallow tail with two pointed tips, a wing that narrows to a beak */
    const m = 0.78
    for (let i = 0; i <= n; i++) { const t = i / n; rows.push([-L + m * t, 0.37 * Math.pow(1 - t, 1.15), lerp(0.375, w, Math.sin(t * Math.PI / 2))]) }
    body(-L + m, L - 0.95)
    for (let i = 1; i <= n; i++) { const t = i / n; rows.push([L - 0.95 + 0.95 * t, 0, w * Math.pow(Math.cos((t * Math.PI) / 2), 1.0) * (1 - 0.18 * Math.sin(t * Math.PI))]) }
  } else if (id === 'tamaraw') {
    /* square behind, two horns in front */
    const m = 0.72
    for (let i = 0; i < 6; i++) { const t = i / 6; rows.push([-L + 0.14 * t, 0, w * (0.72 + 0.28 * Math.sin(t * Math.PI / 2))]) }
    body(-L + 0.14, L - m)
    for (let i = 0; i <= n; i++) { const t = i / n; rows.push([L - m + m * t, 0.33 * Math.pow(t, 0.62), Math.max(0.33 * Math.pow(t, 0.62), lerp(w, 0.335, Math.pow(t, 1.7)) + 0.03 * Math.sin(t * Math.PI))]) }
  } else if (id === 'chameleon') {
    /* a leaf: widest in the middle, a drawn-out tip, a softly scalloped edge */
    const M = 64
    for (let i = 0; i <= M; i++) {
      const t = i / M
      const leaf = t < 0.42 ? Math.pow(Math.sin((t / 0.42) * Math.PI / 2), 0.62) : Math.pow(Math.max(0, Math.cos(((t - 0.42) / 0.58) * Math.PI / 2)), 0.78)
      rows.push([lerp(-L, L, t), 0, w * leaf * (0.95 + 0.05 * Math.sin(t * Math.PI * 22))])
    }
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

  return deckMesh(rows, w)
}

/* how far the ends of a deck kick up */
const kickAt = (y, kick = 1) => Math.max(0, Math.abs(y) - 1.12) ** 2 * 1.25 * kick
/* A grid that bends cleanly: the ends kick up, the top sheet is slightly bevelled. shift moves a row sideways. */
function deckMesh(rows, w, kick = 1, shift = () => 0) {
  const L = 1.6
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
    const u = (x / w) * 0.24
    return [[x + shift(y), (top ? high : low) + kickAt(y, kick), -y], [top ? 0.245 + u : 0.755 - u, 0.5 + y / (L * 2)]]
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
/* the broken rosettes of a big cat */
const spots = (c, r, x0, y0, x1, y1, n, size, color) => {
  for (let i = 0; i < n; i++) {
    const x = lerp(x0, x1, r())
    const y = lerp(y0, y1, r())
    const k = size * (0.6 + r() * 0.7)
    poly(c, Array.from({ length: 9 }, (_, j) => { const a = (j / 9) * TAU; const q = k * (0.75 + r() * 0.45); return [x + Math.cos(a) * q, y + Math.sin(a) * q * 1.2] }), color)
  }
}
const BOLT = [[60, -520], [-150, 60], [-10, 40], [-90, 520], [160, -110], [20, -90], [130, -520]]
const IMPACT = 'Impact, Haettenschweiler, "Arial Narrow Bold", sans-serif'

const BOARD_ART = {
  dash: {
    /* a cheetah staring over the savanna at sunrise */
    base(c, r) {
      wash(c, [[0, '#0b5fae'], [0.22, '#19b8f0'], [0.42, '#ffd36b'], [0.56, '#ff8a2a'], [1, '#b8380e']])
      oval(c, 246, 900, 230, 230, 'rgba(255,240,170,.45)')
      oval(c, 246, 900, 180, 180, '#fff0ac')
      poly(c, [[-10, 1080], [130, 1030], [260, 1062], [400, 1020], [502, 1050], [502, 2060], [-10, 2060]], '#5c1f0a')
      /* a thorn tree on the horizon */
      poly(c, [[404, 1060], [416, 900], [398, 850], [426, 880], [446, 840], [434, 900], [430, 1060]], '#2a0d05')
      for (const [x, y, w] of [[400, 842, 84], [446, 818, 66], [356, 862, 48]]) oval(c, x, y, w, 20, '#2a0d05')
      c.save()
      c.translate(246, 560)
      pair((k) => { oval(c, k * 132, -128, 50, 50, '#1b100a'); oval(c, k * 126, -118, 30, 32, '#f4e2c4') })
      oval(c, 0, 0, 176, 172, '#1b100a')
      oval(c, 0, 0, 164, 160, '#e9a53c')
      spots(c, r, -110, -140, 110, -74, 26, 9, '#1b100a')
      pair((k) => spots(c, r, k * 122, -30, k * 150, 70, 9, 8, '#1b100a'))
      pair((k) => {
        oval(c, k * 66, 6, 48, 40, '#fff3dc')
        oval(c, k * 48, 90, 56, 48, '#fff3dc')
        poly(c, [[k * 22, 12], [k * 62, -28], [k * 114, -18], [k * 72, 24]], '#1b100a')
        oval(c, k * 68, -4, 21, 19, '#ffb01f')
        oval(c, k * 68, -4, 9, 11, '#1b100a')
        /* the tear line */
        poly(c, [[k * 26, 10], [k * 42, 14], [k * 58, 70], [k * 88, 118], [k * 70, 122], [k * 42, 76]], '#1b100a')
      })
      poly(c, [[-32, 42], [32, 42], [10, 78], [-10, 78]], '#1b100a')
      poly(c, [[-62, 112], [0, 92], [62, 112], [0, 146]], '#1b100a')
      pair((k) => poly(c, [[k * 40, 108], [k * 24, 104], [k * 31, 130]], '#ffffff'))
      c.restore()
      for (let i = 0; i < 26; i++) {
        const y = 1120 + r() * 900
        poly(c, [[-10, y], [502, y - 90], [502, y - 84 + r() * 10], [-10, y + 4]], ['#ffb01f', '#19d3ff', '#ff6a1a'][i % 3])
      }
      title(c, 'DASH', 1580, 240, IMPACT, '#ffffff', '#0b3a6e', 34, -0.16)
    },
    /* its own coat, torn open by speed stripes */
    top(c, r) {
      wash(c, [[0, '#f2b44a'], [0.6, '#e09a2f'], [1, '#c97c1c']])
      spots(c, r, -10, 0, 502, 2048, 300, 17, '#22130a')
      for (const [x, w, color] of [[120, 74, '#0b3a6e'], [132, 46, '#19d3ff'], [330, 40, '#ffffff']]) poly(c, [[x + 190, 0], [x + 190 + w, 0], [x - 60 + w, 2048], [x - 60, 2048]], color)
      title(c, 'DASH', 1540, 190, IMPACT, '#ffffff', '#22130a', 34, -0.16)
    },
  },
  rusty: {
    /* a panda staring out of the fire */
    base(c, r) {
      wash(c, [[0, '#120a10'], [0.4, '#3a0d10'], [1, '#7a1408']])
      for (let i = 0; i < 90; i++) oval(c, r() * 492, r() * 1300, 2 + r() * 6, 4 + r() * 12, r() > 0.5 ? '#ff7a1f' : '#ffd23a', 0.3)
      blazeUp(c, 1250, 900, 4, '#c21d0a', r)
      blazeUp(c, 1330, 720, 5, '#ff5a14', r)
      blazeUp(c, 1440, 560, 5, '#ff9a1f', r)
      blazeUp(c, 1560, 360, 6, '#ffd93a', r)
      c.save()
      c.translate(246, 560)
      const night = '#14121a'
      pair((k) => { oval(c, k * 128, -118, 62, 60, night); oval(c, k * 126, -112, 30, 29, '#3a3644') })
      oval(c, 0, 10, 186, 160, night)
      oval(c, 0, 4, 174, 148, '#fbf8f0')
      pair((k) => {
        /* drooping patches, and eyes that glow like the fire */
        oval(c, k * 78, 6, 40, 58, night, k * 0.6)
        oval(c, k * 70, -6, 18, 18, '#ffffff')
        oval(c, k * 67, -4, 13, 14, '#c2440e')
        oval(c, k * 66, -4, 6, 8, night)
        oval(c, k * 72, -11, 4, 4, '#ffffff')
      })
      oval(c, 0, 50, 30, 20, night)
      poly(c, [[-4, 62], [4, 62], [4, 88], [-4, 88]], night)
      poly(c, [[-52, 82], [0, 96], [52, 82], [30, 116], [-30, 116]], night)
      oval(c, 0, 108, 20, 9, '#ff6a7a')
      c.restore()
      title(c, 'RUSTY', 1560, 240, IMPACT, '#160708', '#9dff2e', 24, -0.14)
    },
    /* waves of black and white over the fire, clawed open */
    top(c) {
      wash(c, [[0, '#ff7a1f'], [1, '#8a2208']])
      for (let i = 0; i < 9; i++) swell(c, 130 + i * 230, 46, 6, i, i % 2 ? '#fbf8f0' : '#17151c', i % 2 ? '#ffd23a' : null)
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

BOARD_ART.coby = {
  /* the face of a Jack Russell in the sun of the flag, lettered like a jeepney */
  base(c, r) {
    c.fillStyle = '#0a3fa8'
    c.fillRect(0, 0, 492, 1024)
    c.fillStyle = '#d3142a'
    c.fillRect(0, 1024, 492, 1024)
    for (let i = 0; i < 24; i++) poly(c, [[246, 640], [246 + Math.cos((i / 24) * TAU) * 1500, 640 + Math.sin((i / 24) * TAU) * 1500], [246 + Math.cos(((i + 0.5) / 24) * TAU) * 1500, 640 + Math.sin(((i + 0.5) / 24) * TAU) * 1500]], 'rgba(255,255,255,.1)')
    sunburst(c, 246, 640, 236, '#ffd21a')
    c.save()
    c.translate(246, 640)
    const ink = '#2a1a12'
    oval(c, 0, 0, 150, 148, ink)
    oval(c, 0, -2, 139, 137, '#fbf7ee')
    /* a patch over each eye, both tan, a white blaze between */
    c.save()
    c.beginPath()
    c.ellipse(0, -2, 139, 137, 0, 0, TAU)
    c.clip()
    oval(c, -92, -44, 72, 96, '#c0702c', 0.2)
    oval(c, 96, -30, 76, 100, '#c0702c', -0.2)
    c.restore()
    /* ears folded forward */
    for (const [k, own] of [[-1, '#9a5420'], [1, '#9a5420']]) {
      poly(c, [[k * 44, -122], [k * 104, -172], [k * 178, -120], [k * 172, -20], [k * 118, -62]], ink)
      poly(c, [[k * 58, -120], [k * 106, -158], [k * 166, -114], [k * 162, -44], [k * 118, -76]], own)
    }
    pair((k) => { oval(c, k * 58, -24, 27, 26, '#ffffff'); oval(c, k * 54, -22, 20, 21, '#2a1206'); oval(c, k * 47, -30, 7, 7, '#ffffff') })
    oval(c, 0, 62, 70, 58, '#ffffff')
    oval(c, 0, 34, 33, 23, '#120a08')
    poly(c, [[-46, 82], [46, 82], [26, 116], [-26, 116]], '#120a08')
    oval(c, 4, 124, 22, 34, '#ff6a7a')
    c.restore()
    for (const [x, y] of [[80, 1120], [412, 1120], [246, 1180]]) star(c, x, y, 40, '#ffd21a')
    title(c, 'COBY', 1440, 250, IMPACT, '#ffffff', '#0a1f5c', 34, -0.12)
    for (let i = 0; i < 5; i++) poly(c, [[-10, 1640 + i * 56], [246, 1560 + i * 56], [502, 1640 + i * 56], [502, 1668 + i * 56], [246, 1588 + i * 56], [-10, 1668 + i * 56]], ['#ffd21a', '#ffffff', '#0a3fa8', '#ffd21a', '#ffffff'][i])
  },
  /* paw prints trotting up the deck */
  top(c) {
    wash(c, [[0, '#ffd21a'], [0.5, '#ffb01a'], [1, '#ff8a1a']])
    poly(c, [[-10, 0], [150, 0], [60, 2048], [-10, 2048]], '#0a3fa8')
    poly(c, [[502, 0], [342, 0], [432, 2048], [502, 2048]], '#d3142a')
    for (let i = 0; i < 9; i++) paw(c, 246 + (i % 2 ? 52 : -52), 200 + i * 150, 44, '#3a1c0c', i % 2 ? 0.2 : -0.2)
    title(c, 'COBY', 1690, 215, IMPACT, '#ffffff', '#3a1c0c', 32, -0.12)
  },
}
BOARD_ART.croc = {
  /* jaws wide open, coming up out of the river */
  base(c, r) {
    wash(c, [[0, '#0b5a52'], [0.45, '#0a3a38'], [1, '#041c1e']])
    for (let i = 0; i < 26; i++) { c.globalAlpha = 0.08 + r() * 0.16; oval(c, r() * 492, r() * 2048, 60 + r() * 150, 4 + r() * 9, '#8fe0c8') }
    c.globalAlpha = 1
    c.save()
    c.translate(246, 700)
    const [skin, dark] = ['#6f8a2c', '#1d2a10']
    pair((k) => { oval(c, k * 96, -372, 74, 70, dark); oval(c, k * 96, -372, 60, 56, skin); oval(c, k * 96, -376, 42, 40, '#ffd21a'); poly(c, [[k * 96, -418], [k * 108, -376], [k * 96, -334], [k * 84, -376]], '#0c0f08') })
    poly(c, [[-178, -330], [178, -330], [150, -60], [196, 60], [120, 90], [-120, 90], [-196, 60], [-150, -60]], dark)
    poly(c, [[-162, -322], [162, -322], [134, -60], [176, 48], [112, 74], [-112, 74], [-176, 48], [-134, -60]], skin)
    for (let i = 0; i < 7; i++) for (let j = -2; j < 3; j++) oval(c, j * 52 + (i % 2) * 22, -290 + i * 44, 19, 15, i % 2 ? '#5b7324' : '#86a338')
    pair((k) => { oval(c, k * 44, 20, 30, 20, dark); oval(c, k * 44, 24, 17, 11, '#050804') })
    poly(c, [[-176, 90], [176, 90], [204, 430], [0, 520], [-204, 430]], '#7a1420')
    poly(c, [[-86, 250], [86, 250], [110, 440], [0, 490], [-110, 440]], '#ff6f7a')
    for (let i = 0; i < 8; i++) { const x = -166 + i * 47; const h = i % 3 === 1 ? 96 : 62; poly(c, [[x - 21, 62], [x + 21, 62], [x, 62 + h]], '#fff6dc') }
    pair((k) => { for (let i = 0; i < 6; i++) poly(c, [[k * (196 + i * 1.5), 160 + i * 48], [k * (200 + i * 1.5), 204 + i * 48], [k * (132 - i * 6), 172 + i * 48]], '#fff6dc') })
    c.restore()
    for (let i = 0; i < 3; i++) swell(c, 1290 + i * 90, 44, 3 + i, i * 1.7, ['#0f7a6c', '#0a5c56', '#063f40'][i], '#c8fff0')
    title(c, 'SNAPPER', 1610, 190, IMPACT, '#ff7a1a', '#041c1e', 34, -0.12)
  },
  /* its own plated back, with a bite taken out of the paint */
  top(c, r) {
    wash(c, [[0, '#55691f'], [0.5, '#7d9634'], [1, '#3d4d17']])
    for (let y = 0; y < 34; y++) for (let x = 0; x < 9; x++) {
      const [px, py] = [x * 62 - (y % 2) * 31, y * 62]
      const mid = Math.abs(px - 246) < 110
      poly(c, [[px + 5, py + 5], [px + 57, py + 5], [px + 53, py + 57], [px + 9, py + 57]], mid ? ['#2f3d12', '#3c4c18'][(x + y) % 2] : ['#8ba83c', '#768f30', '#657c28'][Math.floor(r() * 3)])
      if (mid) poly(c, [[px + 31, py + 8], [px + 46, py + 54], [px + 16, py + 54]], '#56691f')
    }
    pair((k) => { for (let i = 0; i < 11; i++) poly(c, [[246 + k * 250, 620 + i * 74], [246 + k * 250, 688 + i * 74], [246 + k * 176, 654 + i * 74]], '#fff6dc') })
    title(c, 'SNAPPER', 1580, 170, IMPACT, '#ff7a1a', '#121a08', 36, -0.12)
  },
}
BOARD_ART.eagle = {
  /* the head of the eagle against the sun over the ridges */
  base(c, r) {
    wash(c, [[0, '#0a3fa8'], [0.34, '#3f8fe0'], [0.5, '#ffe9b0'], [1, '#d3142a']])
    sunburst(c, 246, 640, 250, '#ffd21a')
    c.save()
    c.translate(246, 660)
    const [deep, brown] = ['#24140a', '#7a4e2b']
    for (let i = 0; i < 15; i++) { const a = -Math.PI * (0.04 + (i / 14) * 0.92); const l = 300 + (i % 3) * 34; poly(c, [[Math.cos(a) * 90 - Math.sin(a) * 30, Math.sin(a) * 90 + Math.cos(a) * 30], [Math.cos(a) * l, Math.sin(a) * l], [Math.cos(a) * 90 + Math.sin(a) * 30, Math.sin(a) * 90 - Math.cos(a) * 30]], deep); poly(c, [[Math.cos(a) * 90 - Math.sin(a) * 21, Math.sin(a) * 90 + Math.cos(a) * 21], [Math.cos(a) * (l - 26), Math.sin(a) * (l - 26)], [Math.cos(a) * 90 + Math.sin(a) * 21, Math.sin(a) * 90 - Math.cos(a) * 21]], i % 2 ? brown : '#b98a52') }
    oval(c, 0, 10, 166, 172, deep)
    oval(c, 0, 10, 152, 158, '#f6ecd6')
    pair((k) => { poly(c, [[k * 14, -50], [k * 146, -92], [k * 140, -46], [k * 40, 6]], deep); oval(c, k * 74, -24, 34, 30, deep); oval(c, k * 74, -24, 25, 23, '#a9cfe6'); oval(c, k * 72, -24, 11, 12, '#0c0a0b') })
    poly(c, [[-64, 0], [0, -34], [64, 0], [54, 96], [18, 150], [0, 214], [-18, 150], [-54, 96]], deep)
    poly(c, [[-50, 6], [0, -20], [50, 6], [42, 90], [14, 138], [0, 184], [-14, 138], [-42, 90]], '#5d7a94')
    poly(c, [[-16, 0], [0, -14], [16, 0], [8, 110], [0, 150], [-8, 110]], '#a9c4d6')
    c.restore()
    for (let i = 0; i < 3; i++) poly(c, Array.from({ length: 14 }, (_, j) => [j * 42 - 20, 1200 + i * 90 - (r() * 110 + (j % 3) * 36)]).concat([[540, 2060], [-20, 2060]]), ['#7a1424', '#4e0c1e', '#260812'][i])
    title(c, 'TALON', 1560, 236, IMPACT, '#ffffff', '#0a1f5c', 34, -0.14)
  },
  /* one great wing folded over the deck */
  top(c, r) {
    wash(c, [[0, '#3a2415'], [1, '#1f130a']])
    for (let row = 11; row >= 0; row--) for (let i = 0; i < 6; i++) {
      const [x, y] = [i * 98 - (row % 2) * 49, 60 + row * 172]
      const tone = ['#7a4e2b', '#6a4224', '#8d5e36'][Math.floor(r() * 3)]
      oval(c, x + 24, y + 60, 56, 190, '#1a0f07')
      oval(c, x + 24, y + 50, 52, 186, '#e6c795')
      oval(c, x + 24, y + 40, 46, 180, tone)
      c.fillStyle = '#2a180c'
      c.fillRect(x + 22, y - 120, 5, 330)
    }
    poly(c, [[-10, 1440], [502, 1360], [502, 1430], [-10, 1510]], '#0a3fa8')
    poly(c, [[-10, 1510], [502, 1430], [502, 1620], [-10, 1700]], '#ffffff')
    poly(c, [[-10, 1700], [502, 1620], [502, 1690], [-10, 1770]], '#d3142a')
    title(c, 'TALON', 1566, 170, IMPACT, '#24140a', '#ffffff', 14, -0.14)
  },
}
BOARD_ART.tamaraw = {
  /* horns lowered, dust flying, under the peak of its island */
  base(c, r) {
    wash(c, [[0, '#ffb01a'], [0.36, '#ff7a2a'], [0.62, '#0f6b3c'], [1, '#06301c']])
    oval(c, 246, 420, 190, 190, '#ffe9a0')
    poly(c, [[-10, 900], [90, 640], [170, 720], [270, 480], [380, 700], [430, 640], [502, 800], [502, 1100], [-10, 1100]], '#7a3512')
    poly(c, [[270, 480], [310, 560], [276, 610], [240, 550]], '#ffd98a')
    c.save()
    c.translate(246, 960)
    const [night, coat] = ['#17100e', '#46362e']
    pair((k) => {
      poly(c, [[k * 40, -150], [k * 104, -120], [k * 176, -360], [k * 150, -470], [k * 118, -340]], night)
      poly(c, [[k * 58, -158], [k * 94, -140], [k * 160, -352], [k * 149, -420], [k * 126, -330]], '#cdbb9a')
      for (let i = 0; i < 5; i++) poly(c, [[k * (74 + i * 11), -180 - i * 36], [k * (106 + i * 11), -168 - i * 36], [k * (106 + i * 11), -160 - i * 36], [k * (74 + i * 11), -172 - i * 36]], '#7d6a52')
      poly(c, [[k * 128, -76], [k * 236, -96], [k * 226, -34], [k * 134, -20]], night)
      poly(c, [[k * 140, -68], [k * 216, -80], [k * 210, -46], [k * 142, -32]], '#8a6a58')
    })
    poly(c, [[-138, -140], [138, -140], [146, 0], [96, 200], [64, 262], [-64, 262], [-96, 200], [-146, 0]], night)
    poly(c, [[-122, -126], [122, -126], [130, 0], [84, 192], [54, 246], [-54, 246], [-84, 192], [-130, 0]], coat)
    pair((k) => { poly(c, [[k * 34, -42], [k * 118, -84], [k * 110, -44], [k * 52, -20]], night); oval(c, k * 78, -30, 23, 19, '#ff5a1a'); oval(c, k * 78, -30, 9, 12, night); oval(c, k * 50, -84, 20, 11, '#e8dfcc', k * 0.4) })
    oval(c, 0, 196, 78, 50, night)
    pair((k) => { oval(c, k * 34, 190, 17, 14, '#6a4a40'); for (let i = 0; i < 4; i++) oval(c, k * (96 + i * 40), 232 + i * 14, 34 + i * 12, 22 + i * 9, 'rgba(255,238,206,.5)') })
    c.restore()
    for (let i = 0; i < 60; i++) { const x = r() * 492; const y = 1300 + r() * 500; poly(c, [[x - 5, y], [x + 5, y], [x + (r() - 0.5) * 50, y - 60 - r() * 90]], ['#2f8a3c', '#1c6a30', '#57a83c'][i % 3]) }
    title(c, 'MINDO', 1580, 236, IMPACT, '#ffd21a', '#06301c', 34, -0.12)
  },
  /* hoof marks across a woven green field */
  top(c) {
    wash(c, [[0, '#0f6b3c'], [1, '#07391f']])
    for (let i = -2; i < 12; i++) { poly(c, [[-10, i * 200], [502, i * 200 + 150], [502, i * 200 + 196], [-10, i * 200 + 46]], '#ffd21a'); poly(c, [[-10, i * 200 + 60], [502, i * 200 + 210], [502, i * 200 + 222], [-10, i * 200 + 72]], '#ffffff') }
    for (let i = 0; i < 7; i++) {
      const [x, y] = [246 + (i % 2 ? 66 : -66), 330 + i * 172]
      pair((k) => { poly(c, [[x + k * 7, y + 58], [x + k * 9, y - 62], [x + k * 40, y - 40], [x + k * 54, y + 10], [x + k * 44, y + 56]], '#1b120e') })
    }
    title(c, 'MINDO', 1650, 210, IMPACT, '#ffffff', '#1b120e', 36, -0.12)
  },
}
BOARD_ART.chameleon = {
  /* a big eye in a turret, scales in every colour round it */
  base(c, r) {
    wash(c, [[0, '#2a0f5c'], [0.5, '#5b2aa8'], [1, '#c02a8a']])
    const hue = ['#ff4fb0', '#ffb01a', '#ffe036', '#5be04a', '#19d3ff', '#6a5cff']
    for (let ring = 11; ring > 0; ring--) for (let i = 0; i < ring * 7; i++) { const a = (i / (ring * 7)) * TAU + ring * 0.4; oval(c, 246 + Math.cos(a) * ring * 66, 660 + Math.sin(a) * ring * 66, 31, 25, hue[(ring + (i % 3 === 0 ? 1 : 0)) % 6], a) }
    oval(c, 246, 660, 176, 176, '#14330f')
    for (let i = 0; i < 6; i++) oval(c, 246, 660, 164 - i * 13, 164 - i * 13, i % 2 ? '#2f9a2c' : '#7be04a')
    oval(c, 246, 660, 84, 84, '#0c0a0b')
    oval(c, 246, 660, 74, 74, '#ffb01a')
    oval(c, 246, 660, 34, 38, '#0c0a0b')
    oval(c, 222, 632, 17, 17, '#ffffff')
    /* the tongue, all the way down the deck, after a fly */
    c.lineCap = 'round'
    for (const [w, tone] of [[50, '#5c0f2a'], [36, '#ff5f7e'], [10, '#ffb3c0']]) { c.strokeStyle = tone; c.lineWidth = w; c.beginPath(); c.moveTo(246, 900); c.bezierCurveTo(420, 1080, 60, 1180, 250, 1330); c.stroke() }
    oval(c, 250, 1340, 44, 36, '#ff5f7e')
    title(c, 'PIXEL', 1590, 236, IMPACT, '#ffffff', '#2a0f5c', 34, -0.12)
  },
  /* a leaf with bright veins */
  top(c, r) {
    wash(c, [[0, '#8dff5a'], [0.45, '#35c43c'], [1, '#0f7a4a']])
    for (let i = 0; i < 420; i++) { c.globalAlpha = 0.35; oval(c, r() * 492, r() * 2048, 8 + r() * 10, 7 + r() * 8, ['#19d3b0', '#c8ff5a', '#1f9a3c'][i % 3]) }
    c.globalAlpha = 1
    c.lineCap = 'round'
    for (const [w, tone] of [[30, '#0b5a34'], [14, '#ffe036']]) {
      c.strokeStyle = tone
      c.lineWidth = w
      c.beginPath(); c.moveTo(246, 10); c.lineTo(246, 2040); c.stroke()
      c.lineWidth = w * 0.6
      for (let i = 0; i < 9; i++) pair((k) => { c.beginPath(); c.moveTo(246, 420 + i * 190); c.quadraticCurveTo(246 + k * 150, 360 + i * 190, 246 + k * 250, 200 + i * 190); c.stroke() })
    }
    title(c, 'PIXEL', 1560, 210, IMPACT, '#ff4fb0', '#ffffff', 26, -0.12)
  },
}
function paw(c, x, y, k, color, turn = 0) {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  oval(c, 0, k * 0.4, k * 0.72, k * 0.58, color)
  for (const [a, b, q] of [[-0.86, -0.24, 0.27], [-0.32, -0.72, 0.3], [0.32, -0.72, 0.3], [0.86, -0.24, 0.27]]) oval(c, a * k, b * k, q * k, q * k * 1.35, color, a * 0.4)
  c.restore()
}
/* woven bands after the cloths of the islands: every board its own colours and its own figure */
const WEAVES = {
  dash: ['#0b3a6e', '#ffd21a', '#ffffff', 0], rusty: ['#7a0f1c', '#ffd21a', '#19b85a', 1], blaze: ['#14101c', '#d3142a', '#f4ead2', 2], tank: ['#17161b', '#d3142a', '#ffd21a', 3], coby: ['#ffffff', '#0a3fa8', '#d3142a', 0],
  croc: ['#041c1e', '#ff7a1a', '#c8fff0', 1], eagle: ['#0a1f5c', '#ffd21a', '#d3142a', 3], tamaraw: ['#06301c', '#ffd21a', '#ff7a2a', 2], chameleon: ['#2a0f5c', '#ff4fb0', '#7dff5a', 0],
}
function weave(c, y, h, [ground, one, two, figure]) {
  c.fillStyle = ground
  c.fillRect(0, y, 492, h)
  for (const [at, k] of [[0, one], [h - 10, one], [14, two], [h - 20, two]]) { c.fillStyle = k; c.fillRect(0, y + at, 492, 7) }
  const m = y + h / 2
  const k = h * 0.3
  for (let i = 0; i < 7; i++) {
    const x = 41 + i * 68.4
    if (figure === 0) { poly(c, [[x, m - k], [x + 30, m], [x, m + k], [x - 30, m]], one); poly(c, [[x, m - k * 0.5], [x + 15, m], [x, m + k * 0.5], [x - 15, m]], two) }
    if (figure === 1) for (const d of [-1, 0, 1]) poly(c, [[x - 34, m + d * k * 0.6 + 12], [x, m + d * k * 0.6 - 14], [x + 34, m + d * k * 0.6 + 12], [x + 34, m + d * k * 0.6 + 22], [x, m + d * k * 0.6 - 4], [x - 34, m + d * k * 0.6 + 22]], d ? one : two)
    if (figure === 2) { poly(c, [[x - 30, m - k], [x + 30, m - k], [x, m]], one); poly(c, [[x - 30, m + k], [x + 30, m + k], [x, m]], two) }
    if (figure === 3) { star(c, x, m, k * 1.05, i % 2 ? one : two, 0.5) }
  }
}
function boardArt(def, deck) {
  const r = seeded(def.id.charCodeAt(0) * 91 + (deck ? def.id.length * 7 : 0))
  return canvasTexture(1024, 2048, (c, w, h) => {
    for (const [x, side] of [[0, 'top'], [532, 'base']]) {
      c.save()
      c.beginPath()
      c.rect(x, 0, 492, h)
      c.clip()
      c.translate(x, 0)
      if (deck) deck.draw(c, r, side === 'top')
      else {
        BOARD_ART[def.id][side](c, r)
        weave(c, 1856, 120, WEAVES[def.id])
        if (side === 'top') weave(c, 96, 96, WEAVES[def.id])
      }
      c.restore()
    }
    /* the plywood shows through: long grain, pale raw edges, truck bolts and a strip of grip under each foot */
    for (const [x, side] of [[0, 'top'], [532, 'base']]) {
      c.save()
      c.beginPath()
      c.rect(x, 0, 492, h)
      c.clip()
      c.translate(x, 0)
      for (let i = 0; i < (deck ? 40 : 120); i++) {
        const at = r() * 492
        const bow = (r() - 0.5) * 46
        c.strokeStyle = `rgba(${r() > 0.35 ? '62,30,10' : '255,214,160'},${0.08 + r() * 0.2})`
        c.lineWidth = 1 + r() * 3.4
        c.beginPath()
        c.moveTo(at, -10)
        c.bezierCurveTo(at + bow, 700, at - bow, 1400, at + bow * 0.4, 2060)
        c.stroke()
      }
      if (!deck) for (const [edge, color] of [[30, '#8a5630'], [20, '#d9a566']]) {
        c.fillStyle = color
        c.fillRect(0, 0, edge, h)
        c.fillRect(492 - edge, 0, edge, h)
      }
      if (side === 'top') for (const y of [734, 1314]) {
        c.fillStyle = 'rgba(20,17,16,0.86)'
        c.beginPath()
        c.roundRect(52, y - 150, 388, 300, 34)
        c.fill()
        for (let i = 0; i < 900; i++) {
          c.fillStyle = `rgba(255,240,220,${r() * 0.22})`
          c.fillRect(56 + r() * 380, y - 146 + r() * 292, 2.4, 2.4)
        }
      }
      for (const y of [262, 312, 1736, 1786]) for (const k of [-1, 1]) {
        oval(c, 246 + k * 46, y, 13, 13, '#3a2a1e')
        oval(c, 246 + k * 46 - 1, y - 2, 9.5, 9.5, '#d5d9de')
      }
      c.restore()
    }
    c.fillStyle = deck ? DECK_FORMS[def.id].rim : '#c48d54'
    c.fillRect(492, 0, 40, h)
    /* scuffs from stones */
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

/* ---------- boards from the Gold Shop ----------
   They fit every animal: only the artwork changes, never the shape. On top the feet stand at 584-884 and 1164-1464. */
const starry = (c, x, y, R, q, n, fill, turn = 0) => poly(c, Array.from({ length: n * 2 }, (_, i) => { const a = turn + (i / n) * Math.PI - Math.PI / 2; const k = i % 2 ? R * q : R; return [x + Math.cos(a) * k, y + Math.sin(a) * k] }), fill)
const heart = (c, x, y, k, fill, turn = 0) => {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.scale(k, k)
  c.beginPath()
  c.moveTo(0, 0.9)
  c.bezierCurveTo(-1.5, -0.1, -0.9, -1.1, 0, -0.45)
  c.bezierCurveTo(0.9, -1.1, 1.5, -0.1, 0, 0.9)
  c.fillStyle = fill
  c.fill()
  c.restore()
}
const blossom = (c, x, y, k, petal, core, n = 5, turn = 0) => {
  for (let i = 0; i < n; i++) { const a = turn + (i / n) * TAU; oval(c, x + Math.cos(a) * k * 0.62, y + Math.sin(a) * k * 0.62, k * 0.52, k * 0.36, petal, a) }
  oval(c, x, y, k * 0.3, k * 0.3, core)
}
/* the eight-rayed sun of the flag */
const flagSun = (c, x, y, k, fill) => {
  oval(c, x, y, k * 0.42, k * 0.42, fill)
  for (let i = 0; i < 8; i++) for (const [d, long] of [[-0.13, 0.86], [0, 1], [0.13, 0.86]]) {
    const a = (i / 8) * TAU + d
    poly(c, [[x + Math.cos(a - 0.07) * k * 0.46, y + Math.sin(a - 0.07) * k * 0.46], [x + Math.cos(a) * k * long, y + Math.sin(a) * k * long], [x + Math.cos(a + 0.07) * k * 0.46, y + Math.sin(a + 0.07) * k * 0.46]], fill)
  }
}
const line = (c, pts, w, color) => {
  c.beginPath()
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)))
  c.lineWidth = w
  c.lineCap = c.lineJoin = 'round'
  c.strokeStyle = color
  c.stroke()
}
const curl = (c, pts, w, color) => {
  c.beginPath()
  c.moveTo(pts[0], pts[1])
  c.bezierCurveTo(...pts.slice(2))
  c.lineWidth = w
  c.lineCap = 'round'
  c.strokeStyle = color
  c.stroke()
}
const palmTree = (c, x, y, high, color, lean = 40) => {
  curl(c, [x, y, x + lean * 0.1, y - high * 0.4, x + lean * 0.4, y - high * 0.7, x + lean, y - high], high * 0.05, color)
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 1.12 + (i / 8) * Math.PI * 1.24
    const [dx, dy] = [Math.cos(a) * high * 0.42, Math.sin(a) * high * 0.24]
    c.beginPath()
    c.moveTo(x + lean, y - high)
    c.quadraticCurveTo(x + lean + dx * 0.6, y - high + dy * 1.7 - high * 0.05, x + lean + dx, y - high + dy + high * 0.14)
    c.quadraticCurveTo(x + lean + dx * 0.5, y - high + dy * 0.9, x + lean, y - high)
    c.fillStyle = color
    c.fill()
  }
}
/* cracks that wander from tail to nose and branch */
const cracks = (c, r, put) => {
  for (let k = 0; k < 7; k++) {
    let [x, y] = [30 + k * 72 + r() * 30, 2060]
    const pts = [[x, y]]
    while (y > -20) {
      x = clamp(x + (r() - 0.5) * 110, -10, 502)
      y -= 36 + r() * 60
      pts.push([x, y])
      if (r() > 0.5) { const s = r() > 0.5 ? 1 : -1; put([[x, y], [x + s * (30 + r() * 40), y - 20 - r() * 40], [x + s * (70 + r() * 60), y - 30 - r() * 90]], 0.55) }
    }
    put(pts, 1)
  }
}
const bat = (c, x, y, k, color) => {
  oval(c, x, y, k * 0.16, k * 0.26, color)
  pair((s) => { poly(c, [[x, y - k * 0.12], [x + s * k * 0.4, y - k * 0.42], [x + s * k, y - k * 0.2], [x + s * k * 0.78, y + k * 0.16], [x + s * k * 0.56, y - k * 0.02], [x + s * k * 0.36, y + k * 0.2], [x + s * k * 0.16, y + k * 0.04]], color); poly(c, [[x + s * k * 0.02, y - k * 0.2], [x + s * k * 0.1, y - k * 0.4], [x + s * k * 0.15, y - k * 0.16]], color) })
}
const burst = (c, r, x, y, k, color) => {
  const n = 18
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.1
    const far = k * (0.82 + r() * 0.25)
    line(c, [[x + Math.cos(a) * k * 0.24, y + Math.sin(a) * k * 0.24], [x + Math.cos(a) * far, y + Math.sin(a) * far]], k * 0.035, color)
    oval(c, x + Math.cos(a) * far, y + Math.sin(a) * far, k * 0.05, k * 0.05, '#ffffff')
    oval(c, x + Math.cos(a + 0.17) * far * 0.6, y + Math.sin(a + 0.17) * far * 0.6, k * 0.032, k * 0.032, color)
  }
}
const lantern = (c, x, y, k, tones) => {
  for (const [q, t] of [[1.16, '#fff3c0'], [1.05, tones[0]], [0.8, tones[1]], [0.52, tones[2]], [0.26, '#fff8dc']]) starry(c, x, y, k * q, 0.42, 5, t)
  for (let i = 0; i < 5; i++) { const a = (i / 5) * TAU - Math.PI / 2; oval(c, x + Math.cos(a) * k * 1.16, y + Math.sin(a) * k * 1.16, k * 0.07, k * 0.07, '#ffffff') }
}
const NIGHT = ['#ff4a6a', '#ffd23a', '#4fe0ff', '#8aff6a', '#ff8af0']
const crescent = (c, x, y, k, fill, turn = 0) => {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  c.beginPath()
  c.arc(0, 0, k, 0.95, TAU - 0.95)
  c.arc(k * 0.62, 0, k * 0.815, TAU - 1.57, 1.57, true)
  c.closePath()
  c.fillStyle = fill
  c.fill()
  c.restore()
}
const snowflake = (c, x, y, k, color, w = k * 0.09) => {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU - Math.PI / 2
    const at = (r, d = 0) => [x + Math.cos(a + d) * r, y + Math.sin(a + d) * r]
    line(c, [[x, y], at(k)], w, color)
    for (const [r, q] of [[0.42, 0.24], [0.68, 0.2]]) for (const d of [-1, 1]) line(c, [at(k * r), [at(k * r)[0] + Math.cos(a + d * 0.85) * k * q, at(k * r)[1] + Math.sin(a + d * 0.85) * k * q]], w * 0.75, color)
  }
}
const jollyRoger = (c, x, y, k, bone = '#f4ead0', dark = '#15121a') => {
  for (const d of [-1, 1]) {
    line(c, [[x - d * k * 1.35, y - k * 0.2], [x + d * k * 1.35, y + k * 1.35]], k * 0.26, bone)
    for (const [u, v] of [[-1.42, -0.34], [-1.5, -0.08], [1.42, 1.52], [1.5, 1.24]]) oval(c, x + d * k * u, y + k * v, k * 0.2, k * 0.2, bone)
  }
  oval(c, x, y + k * 0.62, k * 0.66, k * 0.5, dark)
  oval(c, x, y, k * 0.92, k * 0.82, bone)
  poly(c, [[x - k * 0.52, y + k * 0.5], [x + k * 0.52, y + k * 0.5], [x + k * 0.44, y + k * 1.08], [x - k * 0.44, y + k * 1.08]], bone)
  pair((d) => oval(c, x + d * k * 0.38, y + k * 0.1, k * 0.25, k * 0.28, dark, d * 0.2))
  poly(c, [[x, y + k * 0.34], [x + k * 0.13, y + k * 0.62], [x - k * 0.13, y + k * 0.62]], dark)
  for (const d of [-0.22, 0, 0.22]) line(c, [[x + k * d, y + k * 0.8], [x + k * d, y + k * 1.08]], k * 0.06, dark)
}
const hexagon = (c, x, y, k, fill) => poly(c, Array.from({ length: 6 }, (_, i) => [x + Math.sin((i / 6) * TAU) * k, y + Math.cos((i / 6) * TAU) * k]), fill)
/* draw(c, r, top) paints one side; light(c, r, top) paints what glows by itself on black */
const DECKS = {
  'deck-banig': { draw(c, r, top) {
    const tones = ['#e8421f', '#ffc21a', '#1f9a5a', '#7a2fb0', '#f4e4bc']
    for (let j = 0; j < 42; j++) for (let i = 0; i < 10; i++) {
      const [x, y] = [i * 49.2, j * 49.2]
      const d = Math.abs(((j + 4) % 12) - 6) + Math.abs(i - 4.5)
      c.fillStyle = d < 2 ? tones[0] : d < 3.6 ? tones[1] : d < 5.1 ? tones[2] : d < 6.6 ? tones[3] : tones[4]
      c.fillRect(x, y, 50, 50)
      c.fillStyle = 'rgba(0,0,0,.17)'
      for (let k = 0; k < 4; k++) (i + j) % 2 ? c.fillRect(x + k * 12.3, y, 3, 49) : c.fillRect(x, y + k * 12.3, 49, 3)
      c.fillStyle = 'rgba(0,0,0,.28)'
      c.fillRect(x, y + 45, 49, 4)
    }
    if (!top) title(c, 'FIESTA', 1580, 170, IMPACT, '#fff5e4', '#5a1408', 32, -0.14)
  } },
  'deck-surf': { draw(c, r, top) {
    wash(c, [[0, '#ffb35a'], [0.2, '#ff7a6a'], [0.32, '#8fe4ec'], [1, '#0a6a9a']])
    oval(c, 246, 430, 130, 130, '#fff0b8')
    ;[[620, 90, 1.5, 0.3, '#7fe6ea', '#ffffff'], [860, 110, 1.2, 1.4, '#3cc6dc', '#e8ffff'], [1120, 120, 1.6, 2.2, '#1d9fca', '#ffffff'], [1400, 130, 1.1, 0.8, '#0f78b0', '#d8f6ff'], [1690, 120, 1.4, 1.9, '#0a5a92', '#ffffff']].forEach((q) => swell(c, ...q))
    for (let i = 0; i < 260; i++) oval(c, r() * 492, 620 + r() * 1400, 1.5 + r() * 4, 1.5 + r() * 4, `rgba(255,255,255,${0.2 + r() * 0.5})`)
    if (!top) title(c, 'SWELL', 1560, 200, IMPACT, '#ffffff', '#083a62', 32, -0.14)
  } },
  'deck-jeep': { draw(c, r, top) {
    c.fillStyle = '#c9d0d8'
    c.fillRect(0, 0, 492, 2048)
    for (let y = 0; y < 2048; y += 6) { c.fillStyle = `rgba(${r() > 0.5 ? '255,255,255' : '70,80,96'},${r() * 0.18})`; c.fillRect(0, y, 492, 4) }
    for (const [x, w, k] of [[34, 34, '#d3142a'], [74, 16, '#ffd21a'], [96, 34, '#0a3fa8'], [362, 34, '#0a3fa8'], [402, 16, '#ffd21a'], [424, 34, '#d3142a']]) { c.fillStyle = k; c.fillRect(x, 0, w, 2048) }
    for (let i = 0; i < 9; i++) for (const x of [82, 410]) { starry(c, x, 130 + i * 224, 40, 0.42, 5, '#14161c'); starry(c, x, 130 + i * 224, 33, 0.42, 5, '#ffffff') }
    for (const y of [330, 1024, 1720]) {
      for (let i = 0; i < 16; i++) poly(c, [[246, y], [246 + Math.cos(i * 0.3927 - 0.1) * 118, y + Math.sin(i * 0.3927 - 0.1) * 118], [246 + Math.cos(i * 0.3927 + 0.1) * 118, y + Math.sin(i * 0.3927 + 0.1) * 118]], i % 2 ? '#d3142a' : '#ffd21a')
      oval(c, 246, y, 62, 62, '#14161c')
      oval(c, 246, y, 54, 54, '#eef3f7')
      starry(c, 246, y, 50, 0.42, 5, y === 1024 ? '#0a3fa8' : '#d3142a')
    }
    if (top) return
    title(c, 'KING OF', 560, 118, IMPACT, '#ffd21a', '#8a0f1c', 26)
    title(c, 'THE ROAD', 690, 118, IMPACT, '#ffd21a', '#8a0f1c', 26)
    title(c, 'HONK!', 1420, 190, IMPACT, '#ffffff', '#0a2f8a', 34, -0.14)
  } },
  'deck-neon': { draw(c, r) {
    wash(c, [[0, '#1a0b3a'], [0.5, '#2a0f4a'], [1, '#0a0a24']])
    for (let i = 0; i < 26; i++) { const [x, w, y] = [r() * 440, 40 + r() * 70, 200 + r() * 1700]; c.fillStyle = ['#120a2a', '#1c1040', '#241452'][i % 3]; c.fillRect(x, y, w, 420); for (let k = 0; k < 14; k++) { c.fillStyle = `rgba(255,220,140,${r() * 0.5})`; c.fillRect(x + 6 + (k % 3) * 16, y + 12 + Math.floor(k / 3) * 34, 9, 14) } }
    DECKS['deck-neon'].light(c, r)
  }, light(c) {
    c.save()
    c.shadowBlur = 26
    const lit = (pts, k, w = 9) => { c.shadowColor = k; line(c, pts, w, k); line(c, pts, w * 0.35, '#ffffff') }
    for (let i = 0; i < 6; i++) { const y = 120 + i * 350; lit([[40, y + 150], [246, y], [452, y + 150]], ['#ff4fd0', '#3affe0', '#ffe03a'][i % 3]) }
    for (const [y, k] of [[500, '#3affe0'], [1024, '#ff4fd0'], [1540, '#7a8aff']]) lit(Array.from({ length: 11 }, (_, i) => { const a = (i / 5) * Math.PI - Math.PI / 2; const q = i % 2 ? 40 : 96; return [246 + Math.cos(a) * q, y + Math.sin(a) * q] }), k)
    for (const x of [52, 440]) lit([[x, 0], [x, 2048]], '#7a5aff', 7)
    c.restore()
  } },
  'deck-lava': { draw(c, r) {
    wash(c, [[0, '#17120f'], [0.5, '#241814'], [1, '#3a1a10']])
    for (let i = 0; i < 900; i++) oval(c, r() * 492, r() * 2048, 4 + r() * 26, 3 + r() * 14, `rgba(${r() > 0.5 ? '78,62,54' : '8,6,5'},${0.1 + r() * 0.25})`, r() * 3)
    DECKS['deck-lava'].light(c, seeded(5))
  }, light(c) {
    const r = seeded(5)
    const all = []
    cracks(c, r, (pts, k) => all.push([pts, k]))
    c.save()
    c.shadowColor = '#ff3a00'
    c.shadowBlur = 30
    for (const [w, tone] of [[17, '#d62a00'], [9, '#ff7a10'], [3.4, '#ffe27a']]) for (const [pts, k] of all) line(c, pts, w * k, tone)
    c.restore()
  } },
  'deck-bird': { draw(c, r, top) {
    wash(c, [[0, '#0b2f5c'], [0.55, '#0f5a6a'], [1, '#0a2440']])
    c.globalAlpha = 0.5
    for (let j = 0; j < 30; j++) for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(i * 98 + (j % 2) * 49, j * 72, 46, 0, Math.PI); c.lineWidth = 5; c.strokeStyle = '#1f8a8a'; c.stroke() }
    c.globalAlpha = 1
    const plumes = (x, y, k) => ['#d3142a', '#ff7a1a', '#ffd21a', '#1fa85a', '#19b8d8', '#6a3ad0'].forEach((tone, i) => {
      const s = (i - 2.5) / 2.5
      for (const [w, t] of [[50, '#ffd76a'], [38, tone], [8, '#fff0b8']]) curl(c, [x, y, x + s * 60 * k, y + 170 * k, x + s * 230 * k, y + 260 * k, x + s * 190 * k, y + (520 - Math.abs(s) * 120) * k], w * k, t)
      oval(c, x + s * 190 * k, y + (520 - Math.abs(s) * 120) * k, 34 * k, 40 * k, '#ffd76a')
      oval(c, x + s * 190 * k, y + (520 - Math.abs(s) * 120) * k, 22 * k, 27 * k, tone)
    })
    plumes(246, top ? 1440 : 760, 1)
    if (top) { for (const y of [300, 1024]) { oval(c, 246, y, 124, 124, '#ffd76a'); oval(c, 246, y, 112, 112, '#8a0f2a'); flagSun(c, 246, y, 100, '#ffd21a') } return }
    /* the bird: a proud chest, a curled crest and a fish in its beak */
    for (const [q, t] of [[1.08, '#ffd76a'], [1, '#d3142a']]) { oval(c, 246, 640, 112 * q, 168 * q, t); oval(c, 262, 440, 66 * q, 74 * q, t) }
    for (let j = 0; j < 6; j++) for (let i = 0; i < 4; i++) oval(c, 176 + i * 46 + (j % 2) * 20, 570 + j * 40, 19, 24, ['#ffd21a', '#1fa85a', '#19b8d8', '#ff7a1a'][(i + j) % 4])
    pair((k) => { for (const [w, t] of [[46, '#ffd76a'], [34, k > 0 ? '#19b8d8' : '#1fa85a']]) curl(c, [246 + k * 80, 560, 246 + k * 200, 560, 246 + k * 200, 700, 246 + k * 130, 790], w, t) })
    for (const [i, t] of ['#ffd21a', '#19b8d8', '#1fa85a'].entries()) curl(c, [250 - i * 14, 380, 220 - i * 20, 300, 180 - i * 30, 290 + i * 12, 170 - i * 24, 340 + i * 18], 18, t)
    poly(c, [[314, 420], [392, 446], [312, 476]], '#ffd76a')
    oval(c, 280, 424, 18, 18, '#ffffff')
    oval(c, 284, 424, 9, 9, '#14161c')
    for (const [q, t] of [[1.14, '#ffd76a'], [1, '#e8f2f8']]) { oval(c, 400, 520, 22 * q, 52 * q, t); poly(c, [[400, 566], [400 - 26 * q, 612], [400 + 26 * q, 612]], t) }
    title(c, 'LUCKY', 1610, 190, IMPACT, '#ffd76a', '#5a0a1c', 32, -0.14)
  } },
  'deck-m1': { draw(c, r) {
    wash(c, [[0, '#070a24'], [0.6, '#1a1450'], [1, '#4a1a5a']])
    for (let i = 0; i < 200; i++) oval(c, r() * 492, r() * 2048, 1 + r() * 2, 1 + r() * 2, '#ffffff')
    DECKS['deck-m1'].light(c)
    title(c, String(new Date().getFullYear()), 1650, 190, IMPACT, '#ffd23a', '#070a24', 30, -0.12)
  }, light(c) {
    const r = seeded(8)
    ;[[150, 260, 170], [350, 470, 150], [246, 1020, 200], [110, 780, 110], [390, 1260, 130], [140, 1440, 150], [370, 1860, 140], [100, 1900, 110]].forEach(([x, y, k], i) => burst(c, r, x, y, k, NIGHT[i % 5]))
  } },
  'deck-m2': { draw(c, r, top) {
    wash(c, [[0, '#ffd0e0'], [0.5, '#ff7aa8'], [1, '#d3144a']])
    for (let i = 0; i < 90; i++) heart(c, r() * 492, r() * 2048, 16 + r() * 34, ['rgba(255,255,255,.8)', '#d3143a', '#ff3a7a', '#ffb0cc'][i % 4], (r() - 0.5) * 0.9)
    for (const y of top ? [330, 1024, 1690] : [520, 1180]) { heart(c, 246, y, 150, '#ffffff'); heart(c, 246, y, 128, '#d3142a'); line(c, [[246, y - 56], [216, y - 14], [268, y + 18], [240, y + 100]], 11, '#ffffff') }
    if (!top) title(c, 'LOVE', 1610, 230, IMPACT, '#ffffff', '#8a0a2a', 34, -0.12)
  } },
  'deck-m3': { draw(c, r, top) {
    wash(c, [[0, '#3a1a6a'], [0.25, '#c83a7a'], [0.5, '#ff8a3a'], [0.64, '#ffd36b'], [0.65, '#0f6a8a'], [1, '#083a5a']])
    for (const y of top ? [1024] : [1130]) { oval(c, 246, y, 210, 210, '#fff0a8'); for (let i = 0; i < 6; i++) { c.fillStyle = '#ff8a3a'; c.fillRect(0, y + 30 + i * 32, 492, 6 + i * 3) } }
    c.fillStyle = '#0f6a8a'
    c.fillRect(0, 1332, 492, 716)
    for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(255,214,130,${0.2 + r() * 0.5})`; const w = 30 + r() * 130; c.fillRect(246 - w / 2 + (r() - 0.5) * 150, 1340 + i * 11, w, 5) }
    palmTree(c, 60, 1420, 760, '#1a0a2a', 120)
    palmTree(c, 440, 1440, 560, '#1a0a2a', -110)
    palmTree(c, 250, 420, 330, '#1a0a2a', 50)
    if (!top) title(c, 'SUMMER', 1640, 170, IMPACT, '#ffe08a', '#1a0a2a', 30, -0.12)
  } },
  'deck-m4': { draw(c, r, top) {
    wash(c, [[0, '#f4fbff'], [0.3, '#dff2fa'], [0.42, '#c8a0ff'], [0.56, '#8a4fd0'], [0.72, '#ffd86a'], [0.86, '#6ad08a'], [1, '#e84a5a']])
    for (let i = 0; i < 260; i++) poly(c, [0, 1, 2, 3].map((k) => { const a = k * 1.57 + r(); return [(i * 97) % 492 + Math.cos(a) * 20, (i * 61) % 760 + Math.sin(a) * 16] }), `rgba(255,255,255,${0.3 + r() * 0.5})`)
    for (let i = 0; i < 90; i++) { const [x, y] = [r() * 492, 860 + r() * 1180]; c.fillStyle = ['#e82a4a', '#3ac86a', '#ffb01a', '#ff7ac8'][i % 4]; c.globalAlpha = 0.85; c.beginPath(); c.roundRect(x, y, 34 + r() * 20, 34 + r() * 20, 9); c.fill(); c.globalAlpha = 1; oval(c, x + 12, y + 11, 6, 4, 'rgba(255,255,255,.7)') }
    for (let i = 0; i < 60; i++) { const [x, y] = [r() * 492, 900 + r() * 1100]; oval(c, x, y, 15, 21, '#7a1f2a', r() * 3); oval(c, x - 4, y - 5, 4, 5, '#d8909a') }
    const y0 = top ? 300 : 560
    oval(c, 246, y0 + 60, 150, 120, '#a86ae0')
    oval(c, 246, y0 + 30, 126, 100, '#bf8af0')
    oval(c, 246, y0 - 86, 40, 40, '#d3142a')
    oval(c, 234, y0 - 98, 11, 9, '#ffb0b8')
    curl(c, [250, y0 - 120, 256, y0 - 170, 280, y0 - 190, 310, y0 - 200], 8, '#3a7a2a')
    if (!top) title(c, 'HALO-HALO', 1600, 130, IMPACT, '#ffffff', '#5a1f8a', 28)
  } },
  'deck-m5': { draw(c, r) {
    wash(c, [[0, '#c8f0b0'], [0.5, '#6ac07a'], [1, '#2a7a5a']])
    for (let i = 0; i < 160; i++) oval(c, r() * 492, r() * 2048, 34, 13, ['#2f8a4a', '#58b04a', '#1f6a3a'][i % 3], r() * 3)
    const tones = [['#ff5a8a', '#ffe03a'], ['#ffffff', '#ffb01a'], ['#ffb01a', '#a83a0a'], ['#c06aff', '#fff0a0'], ['#ff3a3a', '#ffe03a'], ['#ff9ad0', '#ffffff']]
    for (let i = 0; i < 120; i++) blossom(c, r() * 492, i * 17.2, 34 + r() * 44, ...tones[Math.floor(r() * 6)], 5 + (i % 2), r() * 3)
  } },
  'deck-m6': { draw(c, r, top) {
    c.fillStyle = '#0a3fa8'
    c.fillRect(0, 0, 246, 2048)
    c.fillStyle = '#d3142a'
    c.fillRect(246, 0, 246, 2048)
    poly(c, [[0, 0], [492, 0], [246, 640]], '#ffffff')
    flagSun(c, 246, 190, 130, '#ffc21a')
    for (const [x, y] of [[60, 60], [432, 60], [246, 500]]) starry(c, x, y, 38, 0.42, 5, '#ffc21a')
    for (let i = 0; i < 26; i++) { const y = 700 + r() * 1300; const s = r() > 0.5 ? 1 : -1; curl(c, [246, y, 246 + s * 90, y - 60, 246 + s * 160, y + 60, 246 + s * 270, y - 20], 6 + r() * 14, `rgba(255,255,255,${0.08 + r() * 0.16})`) }
    flagSun(c, 246, top ? 1024 : 1160, 128, '#ffc21a')
    if (!top) title(c, 'FREEDOM', 1610, 150, IMPACT, '#ffffff', '#0a1f5c', 28, -0.12)
  } },
  'deck-m7': { draw(c, r) {
    wash(c, [[0, '#28384a'], [0.4, '#3f5a72'], [1, '#12222f']])
    for (let i = 0; i < 40; i++) oval(c, r() * 492, r() * 420, 60 + r() * 80, 34 + r() * 30, `rgba(${r() > 0.5 ? '150,170,190' : '26,36,50'},.35)`)
    for (let i = 0; i < 420; i++) { const [x, y, l] = [r() * 520, r() * 2048, 30 + r() * 90]; line(c, [[x, y], [x - l * 0.24, y + l]], 1.5 + r() * 3, `rgba(190,226,255,${0.2 + r() * 0.5})`) }
    for (let i = 0; i < 26; i++) { c.beginPath(); c.ellipse(r() * 492, 1500 + r() * 540, 24 + r() * 50, 9 + r() * 16, 0, 0, TAU); c.lineWidth = 4; c.strokeStyle = 'rgba(200,232,255,.6)'; c.stroke() }
    DECKS['deck-m7'].light(c)
  }, light(c) {
    c.save()
    c.shadowColor = '#6ab8ff'
    c.shadowBlur = 40
    poly(c, BOLT.map(([x, y]) => [246 + x * 1.15, 1010 + y * 1.5]), '#eaf6ff')
    c.restore()
  } },
  'deck-m8': { draw(c, r) {
    wash(c, [[0, '#fff0c0'], [1, '#ffd08a']])
    for (let i = 0; i < 15; i++) {
      const [x, y, a] = [100 + (i % 2) * 290 + (r() - 0.5) * 50, 90 + i * 138, r() * 3]
      c.save()
      c.translate(x, y)
      c.rotate(a)
      if (i % 3 === 0) { oval(c, 0, 0, 150, 96, '#e89a1a'); oval(c, -6, -8, 136, 82, '#ffc83a'); oval(c, -30, -30, 60, 24, '#ffe48a'); oval(c, 140, -10, 22, 10, '#5a7a2a') }
      if (i % 3 === 1) { c.beginPath(); c.arc(0, -50, 150, 0, Math.PI); c.fillStyle = '#1f8a3a'; c.fill(); c.beginPath(); c.arc(0, -50, 132, 0, Math.PI); c.fillStyle = '#f4ffe0'; c.fill(); c.beginPath(); c.arc(0, -50, 120, 0, Math.PI); c.fillStyle = '#f03a4a'; c.fill(); for (let k = 0; k < 11; k++) oval(c, -90 + k * 18, -28 + (k % 3) * 24, 5, 8, '#1a1210') }
      if (i % 3 === 2) { oval(c, 0, 0, 118, 128, '#e8287a'); for (let k = 0; k < 10; k++) { const q = k * 0.628; poly(c, [[Math.cos(q - 0.16) * 112, Math.sin(q - 0.16) * 120], [Math.cos(q) * 156, Math.sin(q) * 164], [Math.cos(q + 0.16) * 112, Math.sin(q + 0.16) * 120]], '#6ac03a') } oval(c, 0, 0, 98, 108, '#ffffff'); for (let k = 0; k < 90; k++) { const [q, d] = [r() * TAU, Math.sqrt(r()) * 88]; oval(c, Math.cos(q) * d, Math.sin(q) * d, 3.4, 4.4, '#1a1210') } }
      c.restore()
    }
  } },
  'deck-m9': { draw(c, r, top) {
    wash(c, [[0, '#0a1a3a'], [0.45, '#1f4a6a'], [0.7, '#c88a2a'], [1, '#7a4a0a']])
    for (let i = 0; i < 160; i++) oval(c, r() * 492, r() * 1000, 1 + r() * 2.4, 1 + r() * 2.4, '#ffffff')
    const y = top ? 1024 : 560
    oval(c, 246, y, 220, 220, 'rgba(255,236,170,.25)')
    oval(c, 246, y, 180, 180, '#fff0b8')
    for (let i = 0; i < 14; i++) oval(c, 246 + (r() - 0.5) * 240, y + (r() - 0.5) * 240, 12 + r() * 24, 10 + r() * 20, 'rgba(214,182,110,.5)')
    for (let i = 0; i < 46; i++) {
      const [x, h, s] = [r() * 492, 420 + r() * 420, (r() - 0.5) * 130]
      curl(c, [x, 2060, x, 2060 - h * 0.5, x + s * 0.2, 2060 - h * 0.8, x + s, 2060 - h], 6, i % 2 ? '#e8b83a' : '#b8862a')
      for (let k = 0; k < 9; k++) oval(c, x + s * (1 - k * 0.09) + (k % 2 ? 9 : -9), 2060 - h + k * 17, 6, 12, '#ffd86a', k % 2 ? -0.5 : 0.5)
    }
  } },
  'deck-m10': { draw(c, r, top) {
    wash(c, [[0, '#1a0a2a'], [0.45, '#5a1f6a'], [0.75, '#ff7a1a'], [1, '#2a0f1a']])
    oval(c, 246, top ? 1024 : 1090, 190, 190, '#ffe0a0')
    ;[[120, 160, 110], [360, 300, 130], [150, 470, 90], [250, 1010, 150], [390, 900, 80], [90, 1170, 90]].forEach((q) => bat(c, ...q, '#12071a'))
    DECKS['deck-m10'].light(c, r, top, true)
    if (!top) title(c, 'BOO!', 600, 230, IMPACT, '#ff8a1a', '#12071a', 36, -0.1)
  }, light(c, r, top, whole) {
    for (const [x, y, k] of [[246, 1680, 170], [80, 1900, 84], [420, 1880, 96]]) {
      if (whole) { for (const [dx, t] of [[-0.55, '#c8500a'], [0.55, '#c8500a'], [-0.28, '#e8660f'], [0.28, '#e8660f'], [0, '#ff8a1f']]) oval(c, x + dx * k, y, k * 0.55, k * 0.78, t); poly(c, [[x - k * 0.1, y - k * 0.72], [x + k * 0.02, y - k * 1.06], [x + k * 0.2, y - k * 1.02], [x + k * 0.12, y - k * 0.72]], '#3a6a1f') }
      const lit = '#ffe85a'
      pair((s) => poly(c, [[x + s * k * 0.18, y - k * 0.08], [x + s * k * 0.62, y - k * 0.1], [x + s * k * 0.46, y - k * 0.42]], lit))
      poly(c, [[-0.66, 0.14], [-0.4, 0.26], [-0.28, 0.14], [-0.1, 0.3], [0.1, 0.18], [0.28, 0.3], [0.42, 0.16], [0.66, 0.14], [0.4, 0.52], [0, 0.6], [-0.4, 0.52]].map(([a, b]) => [x + a * k, y + b * k]), lit)
    }
  } },
  'deck-m11': { draw(c, r) {
    wash(c, [[0, '#04081f'], [0.5, '#141a5a'], [0.8, '#3a2a7a'], [1, '#0a1030']])
    for (let i = 0; i < 40; i++) oval(c, r() * 492, r() * 2048, 60 + r() * 90, 40 + r() * 60, `rgba(${r() > 0.5 ? '90,80,220' : '30,150,200'},.09)`)
    for (let i = 0; i < 340; i++) oval(c, r() * 492, r() * 2048, 1 + r() * 2.6, 1 + r() * 2.6, '#ffffff')
    DECKS['deck-m11'].light(c)
  }, light(c) {
    const r = seeded(12)
    for (let i = 0; i < 15; i++) {
      const [x, y, l] = [60 + r() * 380, 130 + i * 126, 200 + r() * 200]
      const g = c.createLinearGradient(x, y, x + l * 0.5, y - l)
      g.addColorStop(0, i % 3 ? '#bfe8ff' : '#ffe08a')
      g.addColorStop(1, 'rgba(120,180,255,0)')
      poly(c, [[x - 13, y - 4], [x + 13, y + 6], [x + l * 0.5, y - l]], g)
      starry(c, x, y, 30, 0.45, 5, '#ffffff', 0.4)
    }
  } },
  'deck-m12': { draw(c, r, top) {
    wash(c, [[0, '#0a3a2a'], [0.5, '#0f5a3a'], [1, '#062a1f']])
    for (let i = 0; i < 180; i++) oval(c, r() * 492, r() * 2048, 2 + r() * 5, 2 + r() * 5, 'rgba(255,255,255,.7)')
    pair((k) => { for (let i = 0; i < 40; i++) oval(c, 246 + k * 200, i * 53, 46, 20, i % 2 ? '#1f7a3a' : '#2f9a4a', k * 0.7) })
    DECKS['deck-m12'].light(c, r, top)
  }, light(c, r, top) {
    for (const [y, k, t] of top ? [[300, 150, 0], [1024, 116, 1], [1700, 160, 2]] : [[400, 180, 0], [1024, 180, 1], [1640, 180, 2]]) lantern(c, 246, y, k, [['#ff3a4a', '#ffd23a', '#3ac86a'], ['#ffd23a', '#ff4fb0', '#4fd8ff'], ['#4fd8ff', '#ff3a4a', '#ffd23a']][t])
    for (let i = 0; i < 36; i++) for (const x of [46, 446]) oval(c, x, 30 + i * 57, 10, 13, NIGHT[(i + (x > 200)) % 5])
  } },
  /* bundles */
  'deck-dragon': { draw(c, r, top) {
    wash(c, [[0, '#0c0a2e'], [0.5, '#1c1458'], [1, '#0a3a52']])
    for (let j = 41; j >= 0; j--) for (let i = 0; i < 9; i++) {
      const [x, y] = [i * 62 + (j % 2) * 31, j * 51]
      const t = 0.5 + 0.5 * Math.sin(j * 0.33 + Math.abs(i - 4) * 0.5)
      oval(c, x, y, 36, 46, '#070518')
      oval(c, x, y - 4, 31, 40, `rgb(${30 + t * 74},${104 - t * 44},${150 + t * 56})`)
      oval(c, x, y + 14, 15, 15, `rgba(190,230,255,${0.14 + r() * 0.12})`)
    }
    if (!top) {
      /* the dragon climbs toward the moon */
      oval(c, 246, 250, 150, 150, '#fff2c0')
      for (const [x, y, k] of [[200, 210, 26], [290, 290, 34], [300, 190, 16], [190, 310, 18]]) oval(c, x, y, k, k, '#e8cf8a')
      const body = Array.from({ length: 30 }, (_, i) => [246 + Math.sin(i * 0.42 + 0.3) * 126, 520 + i * 29])
      for (const [w, t] of [[126, '#ffd76a'], [108, '#1a8a96'], [44, '#ffe7a0']]) line(c, body, w, t)
      for (const [x, y] of body) line(c, [[x - 20, y], [x + 20, y]], 5, '#c8902a')
      const [x, y] = [282, 470]
      pair((d) => { for (const [w, t] of [[34, '#ffd76a'], [20, '#fff3c8']]) curl(c, [x + d * 46, y - 40, x + d * 120, y - 60, x + d * 130, y - 150, x + d * 76, y - 176], w, t) })
      oval(c, x, y, 92, 84, '#ffd76a')
      oval(c, x, y, 80, 73, '#1a8a96')
      oval(c, x, y - 62, 50, 58, '#22a2aa')
      pair((d) => { poly(c, [[x + d * 26, y - 30], [x + d * 76, y - 52], [x + d * 66, y - 8]], '#ffe23a'); oval(c, x + d * 54, y - 30, 7, 15, '#14061c'); oval(c, x + d * 20, y - 100, 8, 11, '#0a3a44') })
      title(c, 'ECLIPSE', 1590, 178, IMPACT, '#ffe7a0', '#2a0a4a', 32, -0.14)
    }
    DECKS['deck-dragon'].light(c, r, top)
  }, light(c, r, top) {
    if (!top) return
    oval(c, 246, 300, 138, 138, '#ffd76a')
    oval(c, 246, 300, 122, 122, '#fff2c0')
    for (const [x, y, k] of [[200, 262, 24], [286, 340, 30], [300, 250, 14]]) oval(c, x, y, k, k, '#d8b25a')
    crescent(c, 236, 1024, 104, '#ffe7a0', -0.5)
    crescent(c, 246, 1730, 128, '#ffe7a0', 0.5)
    for (const [x, y] of [[330, 970], [350, 1060], [120, 1640], [380, 1600], [110, 1840], [390, 1830], [96, 170], [400, 180], [90, 460], [410, 470]]) starry(c, x, y, 22, 0.3, 4, '#d8c8ff')
  } },
  'deck-frost': { draw(c, r, top) {
    wash(c, [[0, '#f2fcff'], [0.45, '#8fd4f2'], [1, '#2a78c0']])
    for (let i = 0; i < 110; i++) {
      const [x, y, k] = [r() * 492, r() * 2048, 50 + r() * 130]
      const a = r() * TAU
      poly(c, [0, 2.2, 4.1].map((d) => [x + Math.cos(a + d) * k, y + Math.sin(a + d) * k * 1.5]), `rgba(${r() > 0.45 ? '255,255,255' : '20,90,170'},${0.07 + r() * 0.15})`)
    }
    DECKS['deck-frost'].light(c, seeded(5), top)
    if (!top) { snowflake(c, 246, 520, 210, '#ffffff', 22); snowflake(c, 246, 1060, 130, '#eafaff', 14); title(c, 'FROZEN', 1560, 186, IMPACT, '#ffffff', '#0f4a8a', 34, -0.14) }
  }, light(c, _, top) {
    const all = []
    cracks(c, seeded(23), (pts, k) => all.push([pts, k]))
    for (const [w, tone] of [[9, 'rgba(90,190,255,.55)'], [3, '#dff6ff']]) for (const [pts, k] of all) line(c, pts, w * k, tone)
    if (top) for (const [y, k] of [[300, 150], [1024, 112], [1730, 160]]) { snowflake(c, 246, y, k, '#5ab8f0', k * 0.15); snowflake(c, 246, y, k, '#ffffff', k * 0.07) }
  } },
  'deck-pirate': { draw(c, r, top) {
    for (let i = 0; i < 6; i++) {
      c.fillStyle = ['#8a5526', '#7a4a20', '#96602c', '#845024', '#744318', '#8f5a2a'][i]
      c.fillRect(i * 82, 0, 82, 2048)
      for (let k = 0; k < 26; k++) curl(c, [i * 82 + 8 + r() * 66, r() * 2000, i * 82 + r() * 80, r() * 2000, i * 82 + r() * 80, r() * 2000, i * 82 + 8 + r() * 66, r() * 2048], 1.5 + r() * 2, `rgba(50,24,8,${0.1 + r() * 0.2})`)
      c.fillStyle = 'rgba(28,12,4,.8)'
      c.fillRect(i * 82 - 3, 0, 6, 2048)
      for (let y = (i % 2) * 170 + 60; y < 2048; y += 340) { c.fillRect(i * 82, y, 82, 5); for (const x of [16, 66]) oval(c, i * 82 + x, y + 22, 6, 6, '#2c1a10') }
    }
    if (!top) {
      c.fillStyle = '#15121a'
      c.fillRect(30, 250, 432, 880)
      for (const y of [262, 1106]) { c.fillStyle = '#c8202a'; c.fillRect(30, y, 432, 14) }
      jollyRoger(c, 246, 560, 140)
      title(c, 'AHOY!', 1480, 210, IMPACT, '#ffd76a', '#2a0f08', 34, -0.14)
      return
    }
    /* a treasure map in front, the rose of the winds between the feet, crossed swords behind */
    poly(c, [[70, 150], [150, 138], [300, 152], [424, 140], [430, 300], [418, 440], [280, 430], [160, 446], [66, 432], [74, 290]], '#e8cf94')
    for (const [x, y, a, b] of [[170, 260, 64, 44], [330, 350, 58, 40]]) { oval(c, x, y, a + 6, b + 6, '#a8803a'); oval(c, x, y, a, b, '#9ab86a') }
    for (let i = 0; i < 9; i++) oval(c, 168 + i * 17, 262 + Math.sin(i * 0.8) * 18 + i * 9, 5, 5, '#8a1a14')
    pair((d) => line(c, [[330 - d * 22, 322], [330 + d * 22, 366]], 11, '#c8202a'))
    oval(c, 246, 1024, 112, 112, '#2c1a10')
    oval(c, 246, 1024, 102, 102, '#e8cf94')
    starry(c, 246, 1024, 84, 0.3, 4, '#8a1a14', Math.PI / 4)
    starry(c, 246, 1024, 100, 0.22, 4, '#1f3a6a')
    oval(c, 246, 1024, 14, 14, '#ffd76a')
    jollyRoger(c, 246, 1660, 92, '#f4ead0', '#2c1a10')
  } },
  'deck-bee': { draw(c, r, top) {
    wash(c, [[0, '#7a3a04'], [1, '#5a2802']])
    for (let j = 0; j < 27; j++) for (let i = 0; i < 6; i++) {
      const [x, y] = [i * 104 + (j % 2) * 52 - 10, j * 84 - 30]
      const t = r()
      hexagon(c, x, y, 55, t > 0.82 ? '#8a4406' : ['#ffb81a', '#ffa60a', '#ffc93a'][Math.floor(t * 3.6)])
      if (t <= 0.82) { oval(c, x - 12, y - 20, 17, 8, 'rgba(255,250,210,.75)', -0.5); oval(c, x + 8, y + 22, 24, 9, 'rgba(190,90,0,.35)', -0.4) }
    }
    if (top) return
    for (const [q, t] of [[1.07, '#2a1408'], [1, '#ffc21a']]) oval(c, 246, 640, 150 * q, 220 * q, t)
    for (const y of [540, 660, 770]) { c.save(); c.beginPath(); c.ellipse(246, 640, 150, 220, 0, 0, TAU); c.clip(); c.fillStyle = '#1c0f08'; c.fillRect(80, y, 340, 54); c.restore() }
    pair((d) => { oval(c, 246 + d * 165, 560, 112, 62, '#2a1408', d * 0.5); oval(c, 246 + d * 165, 560, 102, 53, '#e8f8ff', d * 0.5); curl(c, [246 + d * 40, 360, 246 + d * 50, 290, 246 + d * 90, 270, 246 + d * 106, 300], 13, '#1c0f08'); oval(c, 246 + d * 106, 300, 18, 18, '#1c0f08') })
    oval(c, 246, 420, 98, 86, '#2a1408')
    oval(c, 246, 420, 88, 76, '#ffc21a')
    pair((d) => { oval(c, 246 + d * 40, 410, 24, 30, '#1c0f08'); oval(c, 246 + d * 40 - 7, 399, 8, 9, '#ffffff'); oval(c, 246 + d * 62, 448, 15, 10, '#ff8a6a') })
    curl(c, [214, 446, 226, 474, 266, 474, 278, 446], 9, '#1c0f08')
    title(c, 'BUZZ!', 1500, 220, IMPACT, '#ffe36a', '#1c0f08', 36, -0.14)
  } },
}

/* ---------- the shapes of the boards in the Gold Shop ----------
   edge: half the width from tail (-1.6) to nose (1.6); gap: a split or hole along the middle; shift: sideways;
   trim(k) adds everything that stands out. The wheels stand at 1.16 and reach in to 0.5, the feet at 0.45. */
const CHROME = [0.14, 0.95, 0, 0.05]
const LACQUER = [0.22, 0.1, 0, 0.06]
const BAMBOO = [0.5, 0, 0, 0.04]
const ROCK = [0.95, 0, 0, 0]
const shineBy = (k = 1.5) => [0.4, 0, 0, k]
const along = (pts) => (y) => {
  if (y <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) if (y <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (y - pts[i - 1][0]) / Math.max(1e-5, pts[i][0] - pts[i - 1][0]))
  return pts.at(-1)[1]
}
/* the same points, joined by a soft curve */
const softly = (pts) => new THREE.CatmullRomCurve3(pts.map(([y, x]) => new THREE.Vector3(y, x, 0))).getPoints(110).map((p) => [p.x, Math.max(0, p.y)]).sort((a, b) => a[0] - b[0])
const twice = (make) => [-1, 1].flatMap(make)
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i, n)).flat()
/* a feather, leaf or flame that lies along +x and curls upwards */
const quill = (long, wide, thick, curl, color, s, shade) => {
  const g = new THREE.SphereGeometry(1, 12, 8).scale(long / 2, thick, wide / 2).translate(long / 2, 0, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + curl * (p.getX(i) / long) ** 2)
  g.computeVertexNormals()
  return stock(g, color, s, shade)
}
const pipe = (pts, r, color, s, closed = false, n = pts.length * 5) => stock(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed), n, r, 7, closed), color, s)
/* a bent pipe that grows thinner: horns, tails, feelers */
const taper = (pts, r0, r1, color, s, n = 16, shade) => {
  const path = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
  const g = new THREE.TubeGeometry(path, n, r0, 8, false)
  const p = g.attributes.position
  const at = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    path.getPointAt(Math.floor(i / 9) / n, at)
    const k = lerp(1, r1 / r0, Math.floor(i / 9) / n)
    p.setXYZ(i, at.x + (p.getX(i) - at.x) * k, at.y + (p.getY(i) - at.y) * k, at.z + (p.getZ(i) - at.z) * k)
  }
  return stock(g, color, s, shade)
}
/* a six-sided crystal with sharp edges, standing on its foot */
const ICE = [0.07, 0.15, 0, 0.3]
const crystal = (h, w, color = '#bfeaff', s = ICE) => {
  const g = new THREE.LatheGeometry([[w * 0.72, 0], [w, h * 0.5], [w * 0.8, h * 0.72], [0.0001, h]].map(([r, y]) => new THREE.Vector2(r, y)), 6).toNonIndexed()
  g.computeVertexNormals()
  g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
  return stock(g, color, s, (x, y, z, c) => c.lerp(TMP_C.set('#ffffff'), smooth(h * 0.45, h, y) * 0.8))
}
/* a snowflake cut from ice, lying around the z axis */
const flakeOf = (k, deep, color, s = ICE) => many(6, (i) => [
  block(k * 0.13, k, deep, 0, k * 0.5, 0, color, s), ...twice((d) => [[0.46, 0.34], [0.72, 0.26]].map(([y, q]) => block(k * 0.1, k * q, deep * 0.9, 0, k * q * 0.5, 0, color, s).rotateZ(-d * 0.9).translate(0, k * y, 0))),
].map((g) => g.rotateZ((i / 6) * TAU)))
const WOOD = [0.46, 0, 0, 0.05]
const HONEY = [0.06, 0.05, 0, 0.35]
const hexRod = (r, h, color, s) => { const g = new THREE.CylinderGeometry(r, r, h, 6).toNonIndexed(); g.computeVertexNormals(); g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)); return stock(g, color, s) }
const boneHead = (k, f = 1) => [
  blob(0, 0, 0, k, '#f4ead0', LACQUER, 0.9), block(k * 1.0, k * 0.62, k * 0.9, 0, -k * 0.8, k * 0.18 * f, '#f4ead0', LACQUER),
  ...twice((d) => blob(d * k * 0.4, -k * 0.1, f * k * 0.78, k * 0.27, '#15121a', MATT)), blob(0, -k * 0.46, f * k * 0.86, k * 0.12, '#15121a', MATT),
  ...many(3, (i) => block(k * 0.05, k * 0.34, k * 0.04, (i - 1) * k * 0.25, -k * 0.95, f * k * 0.64, '#15121a', MATT)),
]
const block = (w, h, d, x, y, z, color, s) => stock(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, s)
const rod = (r0, r1, h, color, s, n = 14) => stock(new THREE.CylinderGeometry(r0, r1, h, n), color, s)
const plate = (pts, deep, color, s) => flat(pts, deep, color, s, (g) => g)
const bloom = (k, petal, core, n = 6) => [
  ...many(n, (i) => quill(k, k * 0.62, k * 0.1, k * 0.22, petal, LACQUER).rotateY((i / n) * TAU)),
  blob(0, k * 0.08, 0, k * 0.3, core, LACQUER, 0.7),
]
const shift = (list, x, y, z) => list.map((g) => g.translate(x, y, z))

const DECK_FORMS = {
  /* a sleeping mat: square, rolled at both ends around bamboo, with a long fringe */
  'deck-banig': { rim: '#f4e4bc', kick: 1.1, edge: [[-1.5, 0.46], [1.5, 0.46]], trim: ({ top }) => [
    ...twice((e) => [
      rod(0.06, 0.06, 1, '#d9a33a', BAMBOO).rotateZ(Math.PI / 2).translate(0, top(1.5) + 0.02, e * 1.5),
      ...many(5, (i) => rod(0.068, 0.068, 0.02, '#8a5a1a', BAMBOO).rotateZ(Math.PI / 2).translate(-0.4 + i * 0.2, top(1.5) + 0.02, e * 1.5)),
      ...twice((s) => blob(s * 0.53, top(1.5) + 0.02, e * 1.5, 0.082, '#e8421f', LACQUER)),
      ...many(13, (i) => pipe([[-0.42 + i * 0.07, top(1.5), e * 1.54], [-0.42 + i * 0.07 + (i % 3 - 1) * 0.012, top(1.5) - 0.02, e * 1.62], [-0.42 + i * 0.07, top(1.5) - 0.1, e * 1.7]], 0.017, ['#e8421f', '#ffc21a', '#1f9a5a', '#7a2fb0'][i % 4], MATT, false, 5)),
    ]),
    /* thick woven bands between the feet and the wheels */
    ...[-0.86, -0.1, 0.1, 0.86].flatMap((z, j) => many(8, (i) => block(0.105, 0.03, 0.1, -0.385 + i * 0.11, top(0) + ((i + j) % 2 ? 0.012 : 0.002), z, ['#e8421f', '#ffc21a', '#1f9a5a', '#7a2fb0'][(i + j) % 4], MATT))),
    ...twice((s) => many(22, (i) => blob(s * 0.462, 0.055, -1.36 + i * 0.1295, 0.034, i % 2 ? '#ffc21a' : '#e8421f', MATT, 0.8))),
  ] },
  /* a surfboard: a drawn-out nose, a rounded tail on three fins, and the wave breaking over it */
  'deck-surf': { rim: '#eafcff', kick: 1.9, soft: true, edge: [[-1.6, 0], [-1.5, 0.19], [-1.1, 0.35], [-0.5, 0.455], [0.1, 0.48], [0.7, 0.43], [1.2, 0.27], [1.5, 0.1], [1.6, 0]], trim: ({ top, rail }) => [
    ...[[0, 1.43, 0.3], [-0.27, 0.72, 0.17], [0.27, 0.72, 0.17]].map(([x, z, h]) => flat([[-0.13, 0], [0.13, 0], [0.24, h * 0.75], [0.2, h], [0.06, h * 0.82]], 0.024, x ? '#ffb03a' : '#ff5a4a', LACQUER, (g) => g.rotateZ(Math.PI).rotateY(Math.PI / 2).translate(x, x ? 0.03 : 0.19, z))),
    ...rail(-1.5, 1.5, 0.026, '#ffffff', LACQUER),
    /* the curl of the wave on the nose */
    ...[[0.2, '#0f86c0', 0], [0.15, '#35c6e0', 0.012], [0.1, '#a8f0f4', 0.024]].map(([r, tone, d]) => flat([...many(15, (i) => [[Math.cos(0.2 + i * 0.31) * r, Math.sin(0.2 + i * 0.31) * r]]), ...many(15, (i) => [[Math.cos(0.2 + (14 - i) * 0.31) * r * 0.62 + r * 0.1, Math.sin(0.2 + (14 - i) * 0.31) * r * 0.62]])], 0.17 + d * 2, tone, LACQUER, (g) => g.rotateY(Math.PI / 2).translate(0, top(1.25) + 0.15, -1.25))),
    ...many(16, (i) => blob(-0.1 + (i % 4) * 0.066, top(1.25) + 0.33 + ((i * 7) % 5) * 0.014, -1.13 - Math.floor(i / 4) * 0.06, 0.034 + (i % 3) * 0.009, '#ffffff', MATT)),
    ...many(5, (i) => block(0.3 - i * 0.02, 0.022, 0.03, 0, top(0.9) + 0.006, 0.86 + i * 0.062, '#083a62', RUBBER)),
    ...twice((s) => many(6, (i) => blob(s * (0.1 + i * 0.05), top(1.3) + 0.015 + (i % 2) * 0.01, -1.0 + i * 0.03, 0.036, '#ffffff', MATT))),
  ] },
  /* the king of the road: grille, headlamps, horns, mirrors and mud flaps */
  'deck-jeep': { rim: '#e4eaf0', kick: 0.6, edge: [[-1.52, 0.4], [-1.46, 0.47], [-0.8, 0.47], [-0.76, 0.5], [0.76, 0.5], [0.8, 0.47], [1.4, 0.47], [1.5, 0.4]], trim: ({ top, rail }) => [
    block(0.66, 0.2, 0.08, 0, top(1.45) + 0.09, -1.45, '#d9e0e8', CHROME),
    ...many(7, (i) => block(0.032, 0.15, 0.03, -0.18 + i * 0.06, top(1.45) + 0.09, -1.497, '#14161c', LACQUER)),
    ...twice((s) => [
      rod(0.085, 0.07, 0.1, '#e8eef4', CHROME, 20).rotateX(-Math.PI / 2).translate(s * 0.31, top(1.45) + 0.1, -1.5),
      rod(0.068, 0.068, 0.02, '#fff2b8', shineBy(1.7), 20).rotateX(Math.PI / 2).translate(s * 0.31, top(1.45) + 0.1, -1.556),
      /* trumpets on the bonnet */
      rod(0.022, 0.022, 0.26, '#ffd24a', GOLD).rotateX(Math.PI / 2).translate(s * 0.15, top(1.3) + 0.14, -1.22),
      rod(0.03, 0.075, 0.12, '#ffd24a', GOLD, 18).rotateX(Math.PI / 2).translate(s * 0.15, top(1.3) + 0.14, -1.4),
      rod(0.014, 0.014, 0.12, '#d9e0e8', CHROME).translate(s * 0.15, top(1.25) + 0.07, -1.2),
      /* running boards, tail lamps, mud flaps, whips with pennants */
      block(0.09, 0.035, 1.42, s * 0.53, 0.035, 0, '#d9e0e8', CHROME),
      ...many(8, (i) => block(0.094, 0.01, 0.07, s * 0.53, 0.057, -0.62 + i * 0.177, i % 2 ? '#d3142a' : '#ffd21a', LACQUER)),
      block(0.13, 0.07, 0.03, s * 0.3, 0.13, 1.535, '#ff2a1a', shineBy(1.3)),
      block(0.15, 0.09, 0.02, s * 0.3, 0.13, 1.522, '#e8eef4', CHROME),
      block(0.2, 0.17, 0.016, s * 0.3, -0.02, 1.53, s > 0 ? '#0a3fa8' : '#d3142a', RUBBER),
      stock(new THREE.CylinderGeometry(0.007, 0.012, 0.5, 6).translate(0, 0.25, 0).rotateX(0.35), '#e8eef4', CHROME).translate(s * 0.4, 0.13, 1.44),
      flat([[0, 0], [0.24, -0.06], [0, -0.13]], 0.01, s > 0 ? '#ffd21a' : '#d3142a', MATT, (g) => g.rotateY(-Math.PI / 2)).translate(s * 0.4, 0.58, 1.62),
    ]),
    pipe([[-0.45, 0.1, -1.53], [-0.3, 0.07, -1.6], [0.3, 0.07, -1.6], [0.45, 0.1, -1.53]], 0.036, '#e8eef4', CHROME),
    pipe([[-0.45, 0.16, 1.48], [-0.3, 0.2, 1.57], [0.3, 0.2, 1.57], [0.45, 0.16, 1.48]], 0.026, '#e8eef4', CHROME),
    /* the star that every jeepney carries in front */
    plate(starPts(0.13, 0.42), 0.035, '#ffd24a', GOLD).translate(0, top(1.45) + 0.3, -1.45),
    ...rail(-0.72, 0.72, 0.018, '#e8eef4', CHROME, 0.085),
  ] },
  /* cut with a ruler: a forked nose, a slot through the middle, light tubes and two jets */
  'deck-neon': { rim: '#3affe0', kick: 0.9, edge: [[-1.6, 0.26], [-1.42, 0.34], [-1.4, 0.45], [-0.86, 0.45], [-0.72, 0.37], [-0.2, 0.37], [-0.1, 0.43], [0.1, 0.43], [0.2, 0.37], [0.72, 0.37], [0.86, 0.45], [1.2, 0.45], [1.6, 0.2]], gap: [[-0.17, 0], [-0.1, 0.12], [0.1, 0.12], [0.17, 0], [1.2, 0], [1.6, 0.14]], trim: ({ top, rail }) => [
    ...rail(-1.55, 1.55, 0.02, '#ff4fd0', shineBy(1.8), 0.05),
    ...twice((s) => [
      /* fins of light along the waist */
      block(0.1, 0.03, 1.1, s * 0.47, 0.05, 0, '#1c1040', CHROME),
      block(0.02, 0.15, 1.2, s * 0.53, 0.06, 0, '#1c1040', CHROME),
      block(0.03, 0.03, 1.24, s * 0.535, 0.145, 0, '#3affe0', shineBy(1.9)),
      block(0.03, 0.03, 1.24, s * 0.535, -0.02, 0, '#ff4fd0', shineBy(1.9)),
      /* jets */
      rod(0.1, 0.085, 0.34, '#2a2450', CHROME, 20).rotateX(Math.PI / 2).translate(s * 0.17, 0.32, 1.44),
      stock(new THREE.TorusGeometry(0.1, 0.018, 8, 24), '#3affe0', shineBy(1.9)).translate(s * 0.17, 0.32, 1.61),
      rod(0.08, 0.08, 0.02, '#ff4fd0', shineBy(2), 20).rotateX(Math.PI / 2).translate(s * 0.17, 0.32, 1.6),
      block(0.05, 0.16, 0.2, s * 0.17, 0.2, 1.42, '#1c1040', CHROME),
    ]),
    /* a small skyline with its windows lit */
    ...[[-0.24, 0.16], [-0.13, 0.27], [0, 0.2], [0.13, 0.34], [0.24, 0.13]].flatMap(([x, h], i) => [
      block(0.095, h, 0.1, x, top(1.0) + h / 2 - 0.01, -0.98, '#171033', LACQUER),
      ...many(Math.floor(h / 0.055), (k) => twice((s) => block(0.06, 0.018, 0.005, x, top(1.0) + 0.03 + k * 0.052, -0.98 + s * 0.052, ['#ffe03a', '#3affe0', '#ff8af0'][(i + k) % 3], shineBy(1.7)))),
      block(0.1, 0.012, 0.105, x, top(1.0) + h, -0.98, ['#ff4fd0', '#3affe0'][i % 2], shineBy(1.7)),
    ]),
  ] },
  /* a slab broken out of the mountain, with a crater on the nose */
  'deck-lava': { rim: '#2a1a14', kick: 0.9, rough: (y) => (Math.abs(((y * 7.3) % 1 + 1) % 1 - 0.5) + Math.abs(((y * 11.7) % 1 + 1) % 1 - 0.5)) * 0.085 - 0.04, edge: [[-1.6, 0.06], [-1.5, 0.2], [-1.38, 0.17], [-1.2, 0.36], [-0.8, 0.43], [0.8, 0.43], [1.2, 0.4], [1.42, 0.3], [1.5, 0.16], [1.6, 0.05]], trim: ({ top, edge }) => {
    const r = seeded(7)
    const stone = (k) => { const g = new THREE.DodecahedronGeometry(k).scale(1, 0.55 + r() * 0.5, 0.8 + r() * 0.5).rotateY(r() * 3).rotateZ(r() * 0.8); return stock(g, ['#1c1512', '#2c211c', '#3a2c26'][Math.floor(r() * 3)], ROCK) }
    const cone = (x, y, z, h, w, tone, s, lean = 0) => stock(new THREE.ConeGeometry(w, h, 5).translate(0, h / 2, 0).rotateZ(lean), tone, s).translate(x, y, z)
    return [
      ...twice((s) => many(15, (i) => { const y = -1.42 + i * 0.2; return Math.abs(Math.abs(y) - 1.16) < 0.34 ? [stone(0.05 + r() * 0.03).translate(s * (edge(y) - 0.05), top(y), -y)] : [stone(0.07 + r() * 0.06).translate(s * (edge(y) + 0.02), 0.07 + kickAt(y, 0.9), -y)] })),
      ...twice((s) => [[-0.55, 0.2], [-0.1, 0.27], [0.34, 0.18]].flatMap(([z, h]) => [cone(s * 0.47, 0.05, z, h, 0.045, '#ff6a10', shineBy(1.5), -s * 0.5), cone(s * 0.45, 0.05, z + 0.07, h * 0.66, 0.035, '#ffb03a', shineBy(1.6), -s * 0.8)])),
      /* the crater */
      lathe([[0.3, 0], [0.24, 0.07], [0.15, 0.2], [0.115, 0.29], [0.09, 0.3], [0.08, 0.24], [0, 0.23]], '#2a1e19', ROCK, 11).translate(0, top(1.25) - 0.02, -1.22),
      rod(0.088, 0.088, 0.02, '#ffc24a', shineBy(1.9), 11).translate(0, top(1.25) + 0.245, -1.22),
      ...many(5, (i) => pipe([[0.1, 0.28, 0], [0.15, 0.2, 0.012], [0.23, 0.08, -0.012], [0.3, 0.01, 0.02]], 0.019, '#ff5a10', shineBy(1.6), false, 8).rotateY(i * 1.257 + 0.4).translate(0, top(1.25) - 0.01, -1.22)),
      /* a broken edge behind, still hot */
      ...[[-0.15, 0.3], [0, 0.42], [0.15, 0.27]].map(([x, h], i) => stock(new THREE.ConeGeometry(0.085, h, 5).translate(0, h / 2, 0).rotateX(0.7), i === 1 ? '#ff6a10' : '#241a16', i === 1 ? shineBy(1.4) : ROCK).translate(x, top(1.4), 1.36)),
    ]
  } },
  /* the bird itself: a crested head in front, wings at the sides, a fan of plumes behind */
  'deck-bird': { rim: '#ffd76a', kick: 1.2, soft: true, edge: [[-1.6, 0.3], [-1.45, 0.43], [-1.1, 0.4], [-0.7, 0.37], [0, 0.42], [0.6, 0.42], [1, 0.36], [1.3, 0.22], [1.52, 0.14], [1.6, 0]], trim: ({ top, rail }) => {
    const tones = ['#d3142a', '#ff7a1a', '#ffd21a', '#1fa85a', '#19b8d8', '#6a3ad0']
    const h = top(1.45)
    return [
      ...rail(-1.4, 1.4, 0.02, '#ffd24a', GOLD),
      /* neck, head, beak, crest */
      stock(new THREE.SphereGeometry(0.15, 16, 12).scale(0.85, 1, 1.5).rotateX(0.6), '#1fa85a', LACQUER).translate(0, h + 0.05, -1.34),
      blob(0, h + 0.19, -1.49, 0.12, '#d3142a', LACQUER),
      stock(new THREE.ConeGeometry(0.06, 0.2, 10).rotateX(-Math.PI / 2 - 0.25), '#ffc21a', GOLD).translate(0, h + 0.16, -1.67),
      ...twice((s) => [blob(s * 0.085, h + 0.225, -1.54, 0.036, '#ffffff', GEM), blob(s * 0.1, h + 0.228, -1.562, 0.02, '#14161c', GEM)]),
      ...many(5, (i) => pipe([[0, 0, 0], [0, 0.13, 0.02], [0, 0.2, 0.1], [0, 0.17, 0.17]].map(([x, y, z]) => [x + (i - 2) * y * 0.32, y * (1 - Math.abs(i - 2) * 0.13), z]), 0.02, tones[i], LACQUER).translate(0, h + 0.27, -1.46)),
      ...many(5, (i) => blob((i - 2) * 0.055, h + 0.27 + 0.17 * (1 - Math.abs(i - 2) * 0.13), -1.29, 0.032, '#ffd24a', GOLD)),
      /* wings: every feather has a golden quill */
      ...twice((s) => many(6, (i) => { const long = 0.46 - Math.abs(i - 1.5) * 0.045; const put = (g) => (s < 0 ? g.rotateZ(0.16).rotateY(Math.PI + 0.42 + i * 0.07) : g.rotateZ(0.16).rotateY(-0.42 - i * 0.07)).translate(s * 0.36, 0.05 + i * 0.004, -0.52 + i * 0.185); return [put(quill(long, 0.19, 0.022, 0.06, tones[i], LACQUER)), put(quill(long * 0.95, 0.03, 0.032, 0.06, '#ffd24a', GOLD))] })),
      /* tail plumes, each with an eye at its tip */
      ...many(7, (i) => { const a = (i - 3) * 0.2; const pts = [[0, 0, 0], [0, 0.17, 0.16], [0, 0.37, 0.24], [0, 0.55, 0.2]].map(([, y, z]) => [Math.sin(a) * y * 1.5 + (i - 3) * 0.06, y * Math.cos(a) + top(1.4) - 0.02, 1.4 + z]); const [x, y, z] = pts[3]; return [pipe(pts, 0.03, tones[i % 6], LACQUER), stock(new THREE.SphereGeometry(0.085, 14, 10).scale(0.85, 1.15, 0.3), '#ffd24a', GOLD).translate(x, y, z), stock(new THREE.SphereGeometry(0.058, 14, 10).scale(0.85, 1.15, 0.6), tones[(i + 3) % 6], GEM).translate(x, y, z)] }),
    ]
  } },
  /* a firework rocket, lit at the back */
  'deck-m1': { rim: '#d3142a', kick: 0.7, edge: [[-1.6, 0.34], [-1.45, 0.47], [-0.95, 0.41], [-0.85, 0.38], [0.9, 0.38], [1.1, 0.37], [1.35, 0.26], [1.52, 0.1], [1.6, 0]], trim: ({ top, rail }) => [
    ...rail(-1.5, 1.5, 0.02, '#ffd24a', GOLD),
    /* the nose cone */
    stock(new THREE.ConeGeometry(0.25, 0.62, 24).scale(1, 1, 0.62).rotateX(-Math.PI / 2), '#e8203a', LACQUER).translate(0, top(1.2) + 0.1, -1.36),
    ...[[0.245, -1.07, '#ffd24a'], [0.175, -1.25, '#ffffff'], [0.11, -1.42, '#ffffff']].map(([r, z, t]) => stock(new THREE.TorusGeometry(r, 0.02, 8, 28).scale(1, 0.62, 1), t, t === '#ffffff' ? LACQUER : GOLD).translate(0, top(1.2) + 0.1, z)),
    /* two strapped-on rockets */
    ...twice((s) => [
      rod(0.07, 0.07, 0.86, '#2a3ad0', LACQUER, 18).rotateX(Math.PI / 2).translate(s * 0.47, 0.06, 0.02),
      ...many(4, (i) => rod(0.073, 0.073, 0.075, i % 2 ? '#ffffff' : '#ffd24a', LACQUER, 18).rotateX(Math.PI / 2).translate(s * 0.47, 0.06, -0.27 + i * 0.19)),
      stock(new THREE.ConeGeometry(0.1, 0.24, 18).rotateX(-Math.PI / 2), '#ff3a4a', LACQUER).translate(s * 0.47, 0.06, -0.52),
      rod(0.05, 0.066, 0.06, '#39404c', CHROME, 16).rotateX(-Math.PI / 2).translate(s * 0.47, 0.06, 0.47),
      stock(new THREE.ConeGeometry(0.045, 0.2, 10).rotateX(Math.PI / 2), '#ffb03a', shineBy(1.8)).translate(s * 0.47, 0.06, 0.58),
      /* tail fins */
      flat([[0, 0], [0.4, 0], [0.5, 0.34], [0.34, 0.34]], 0.03, '#ffd21a', LACQUER, (g) => g.rotateY(-Math.PI / 2).rotateZ(-s * 0.3)).translate(s * 0.24, top(1.3) - 0.01, 1.1),
    ]),
    rod(0.1, 0.15, 0.16, '#39404c', CHROME, 20).rotateX(-Math.PI / 2).translate(0, top(1.45) + 0.1, 1.52),
    rod(0.13, 0.13, 0.02, '#ffe27a', shineBy(1.9), 20).rotateX(Math.PI / 2).translate(0, top(1.45) + 0.1, 1.6),
    /* a burst frozen in the air */
    ...many(14, (i) => { const a = (i / 14) * TAU; const k = i % 2 ? 0.2 : 0.29; const t = NIGHT[i % 5]; const at = (q) => [Math.sin(a) * k * q, top(1.3) + 0.37 + Math.cos(a) * k * q, 1.22]; return [pipe([at(0.28), at(1)], 0.01, t, shineBy(1.7), false, 2), blob(...at(1), 0.027, t, shineBy(1.9))] }),
  ] },
  /* a heart with an arrow right through it */
  'deck-m2': { rim: '#ff9ac0', kick: 0.8, edge: [[-1.6, 0], [-1.5, 0.09], [-1.16, 0.23], [-0.7, 0.385], [-0.2, 0.44], [0.9, 0.47], ...many(13, (i) => [[1.34 + 0.26 * Math.sin((i / 12) * Math.PI / 2), 0.235 + 0.235 * Math.cos((i / 12) * Math.PI / 2)]])], gap: [[1.12, 0], ...many(13, (i) => { const t = i / 12; return [[1.16 + 0.44 * Math.sin(t * Math.PI / 2), 0.235 * (1 - Math.cos(t * Math.PI / 2))]] })], trim: ({ top, rail }) => {
    const puffy = (k, tone, s = LACQUER) => stock(new THREE.ExtrudeGeometry(new THREE.Shape(heartPts(k).map(([x, y]) => new THREE.Vector2(x, y))), { depth: k * 0.25, bevelEnabled: true, bevelSize: k * 0.16, bevelThickness: k * 0.2, bevelSegments: 4 }), tone, s)
    const lay = (g) => g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
    return [
      /* a string of pearls around the edge */
      ...twice((s) => many(24, (i) => { const y = -1.36 + i * 0.108; return [blob(s * rail.edge(y), 0.055 + kickAt(y, 0.8), -y, 0.03, '#fff4f8', GEM)] })),
      lay(puffy(0.25, '#e8143a')).rotateX(-Math.PI / 2 + 0.5).translate(0, top(1.2) + 0.1, -1.13),
      ...[[0.9, 0.11], [1.12, 0.085], [1.3, 0.065]].map(([z, k], i) => lay(puffy(k, ['#ff5a8a', '#ffffff', '#ff8ab0'][i])).rotateX(-0.35).translate(0, top(z) + k * 0.9, z + 0.02)),
      /* the arrow goes under the feet */
      rod(0.024, 0.024, 1.34, '#ffd24a', GOLD).rotateZ(Math.PI / 2).translate(0, -0.03, 0),
      flat(heartPts(0.15), 0.05, '#ffd24a', GOLD, (g) => g.rotateZ(Math.PI / 2).rotateX(-Math.PI / 2)).translate(0.72, -0.03, 0),
      ...many(4, (i) => twice((s) => flat([[0, 0], [0.1, 0.13], [0.03, 0.13], [-0.06, 0]], 0.014, i % 2 ? '#ffffff' : '#ff5a8a', LACQUER, (g) => g.rotateX(s * Math.PI / 2)).translate(-0.7 + i * 0.062, -0.03, 0))),
    ]
  } },
  /* an outrigger boat under the evening sun */
  'deck-m3': { rim: '#c98a3a', kick: 2, soft: true, edge: [[-1.6, 0], [-1.45, 0.12], [-1.1, 0.29], [-0.6, 0.4], [0, 0.43], [0.6, 0.4], [1.1, 0.29], [1.45, 0.12], [1.6, 0]], trim: ({ top, rail }) => [
    ...rail(-1.55, 1.55, 0.032, '#e8b04a', BAMBOO, 0.085),
    ...twice((s) => [
      pipe([[s * 0.68, 0.16, -0.98], [s * 0.7, 0.01, -0.72], [s * 0.7, -0.03, 0], [s * 0.7, 0.01, 0.72], [s * 0.68, 0.16, 0.98]], 0.042, '#e8c05a', BAMBOO),
      ...many(7, (i) => stock(new THREE.TorusGeometry(0.044, 0.01, 6, 14), '#9a6a20', BAMBOO).translate(s * 0.7, -0.027, -0.6 + i * 0.2)),
      ...[-0.5, 0.5].flatMap((z) => [pipe([[0, 0.0, z], [s * 0.34, 0.0, z], [s * 0.54, 0.06, z], [s * 0.7, 0.0, z]], 0.024, '#c98a3a', BAMBOO), stock(new THREE.TorusGeometry(0.05, 0.016, 6, 12), '#d3142a', MATT).translate(s * 0.7, -0.01, z)]),
    ]),
    /* the sun goes down behind the bow */
    flat([[-0.21, 0], ...many(13, (i) => [[-Math.cos((i / 12) * Math.PI) * 0.21, Math.sin((i / 12) * Math.PI) * 0.21]])], 0.05, '#ff9a2a', shineBy(1.1), (g) => g).translate(0, top(1.1) + 0.02, -1.14),
    ...many(7, (i) => { const a = -1.3 + i * 0.433; return stock(new THREE.ConeGeometry(0.032, 0.13, 4).translate(0, 0.31, 0).rotateZ(a), '#ffd23a', shineBy(1.3)).translate(0, top(1.1) + 0.02, -1.14) }),
    /* a little palm on the stern */
    pipe([[0, top(1.2) - 0.02, 1.16], [0.02, top(1.2) + 0.2, 1.2], [0.0, top(1.2) + 0.4, 1.3]], 0.026, '#8a5a2a', BAMBOO),
    ...many(8, (i) => quill(0.34, 0.1, 0.012, -0.17, i % 2 ? '#2fae4a' : '#58cc4a', LACQUER).rotateZ(0.35).rotateY(i * 0.785).translate(0, top(1.2) + 0.4, 1.3)),
    ...many(3, (i) => blob(Math.sin(i * 2.1) * 0.045, top(1.2) + 0.365, 1.3 + Math.cos(i * 2.1) * 0.045, 0.038, '#6a4020', MATT)),
  ] },
  /* a tall glass of it, melting over the rim */
  'deck-m4': { rim: '#e8d4ff', kick: 0.8, soft: true, edge: [[-1.6, 0.36], [-1.5, 0.37], [-1.4, 0.2], [-1.25, 0.15], [-1.05, 0.24], [-0.8, 0.4], [-0.4, 0.45], [0, 0.4], [0.3, 0.46], [0.6, 0.41], [0.9, 0.47], [1.2, 0.46], [1.45, 0.34], [1.56, 0.18], [1.6, 0]], trim: ({ top, edge }) => {
    const r = seeded(3)
    return [
      /* ube, milk and mango scoops with a cherry */
      ...[[0.15, 0.2, '#9a5ae0', -1.02], [-0.16, 0.18, '#fff4dc', -1.07], [0, 0.19, '#ffc83a', -1.3]].flatMap(([x, k, t, z]) => [blob(x, top(1.1) + k * 0.55, z, k, t, [0.6, 0, 0, 0.06], 0.95), ...many(8, (i) => blob(x + Math.sin(i * 0.785) * k * 0.92, top(1.1) + 0.03 + (i % 3) * 0.012, z + Math.cos(i * 0.785) * k * 0.92, 0.05, t, [0.6, 0, 0, 0.06], 0.8))]),
      blob(0, top(1.1) + 0.37, -1.13, 0.075, '#e0142a', GEM),
      pipe([[0, 0, 0], [0.02, 0.09, 0], [0.08, 0.15, 0.02]], 0.01, '#3a7a2a', MATT).translate(0, top(1.1) + 0.43, -1.13),
      /* two wafers and a slab of leche flan */
      ...twice((s) => rod(0.034, 0.034, 0.42, '#d99a4a', BAMBOO).rotateZ(-s * 0.5).rotateX(-0.25).translate(s * 0.3, top(1.1) + 0.27, -1.2)),
      block(0.24, 0.1, 0.2, 0, top(1.25) + 0.05, 1.3, '#ffc83a', LACQUER), block(0.245, 0.025, 0.205, 0, top(1.25) + 0.105, 1.3, '#a8500f', LACQUER),
      /* cubes of jelly and sweet beans all along the side */
      ...twice((s) => many(13, (i) => { const y = -0.72 + i * 0.12; const k = 0.07 + r() * 0.035; return [stock(new THREE.BoxGeometry(k, k, k).rotateY(r() * 3).rotateX(r()), ['#ff2a4a', '#2fd06a', '#ff9a1a', '#4fc8ff', '#ff6ac0'][i % 5], GEM).translate(s * (edge(y) + 0.01), 0.07, -y)] })),
      /* the long spoon */
      pipe([[-0.56, 0.02, 0.84], [-0.56, 0.0, 0], [-0.56, 0.03, -0.5]], 0.017, '#e8eef4', CHROME),
      stock(new THREE.SphereGeometry(0.085, 14, 10).scale(0.75, 0.3, 1.25), '#e8eef4', CHROME).translate(-0.56, 0.035, -0.64),
    ]
  } },
  /* petals all the way round, and one enormous flower */
  'deck-m5': { rim: '#ffb0dc', kick: 1, rough: (y) => Math.abs(Math.sin((y + 1.6) * 4.9)) * 0.095 - 0.03, edge: [[-1.6, 0], [-1.55, 0.2], [-1.42, 0.34], [-1.2, 0.39], [1.2, 0.39], [1.42, 0.34], [1.55, 0.2], [1.6, 0]], trim: ({ top, edge, rail }) => {
    const sorts = [['#ff5a9a', '#ffe03a'], ['#ffffff', '#ffb01a'], ['#ffb01a', '#a83a0a'], ['#b86aff', '#fff0a0'], ['#ff4a3a', '#ffe03a']]
    return [
      ...rail(-1.45, 1.45, 0.018, '#2f9a4a', MATT, 0.06),
      ...twice((s) => many(9, (i) => { const y = -1.38 + i * 0.345; const near = Math.abs(Math.abs(y) - 1.16) < 0.32; return [...shift(bloom(near ? 0.085 : 0.135, ...sorts[(i + (s > 0 ? 2 : 0)) % 5], 5), s * (edge(y) - (near ? 0.07 : 0.0)), top(y) + 0.005, -y), quill(near ? 0.1 : 0.2, 0.07, 0.012, 0.03, '#3aa84a', LACQUER).rotateY(s > 0 ? -0.7 : Math.PI + 0.7).translate(s * (edge(y) - (near ? 0.12 : 0.02)), 0.08 + kickAt(y), -y + 0.06)] })),
      /* the big one */
      ...shift([...many(12, (i) => quill(0.34, 0.15, 0.022, 0.1, '#ffd21a', LACQUER).rotateY(i * 0.5236)), ...many(10, (i) => quill(0.23, 0.12, 0.02, 0.13, '#ff8a1a', LACQUER).rotateY(i * 0.628 + 0.2)), blob(0, 0.05, 0, 0.13, '#5a2a10', MATT, 0.6), ...many(16, (i) => blob(Math.sin(i * 2.4) * 0.028 * Math.sqrt(i), 0.125 - i * 0.002, Math.cos(i * 2.4) * 0.028 * Math.sqrt(i), 0.017, '#a86a20', MATT))].map((g) => g.rotateX(0.45)), 0, top(1.15) + 0.16, -1.2),
      /* a butterfly rests at the back */
      rod(0.016, 0.01, 0.2, '#2a1a3a', MATT).rotateX(Math.PI / 2).translate(0, top(1.25) + 0.14, 1.25),
      ...twice((s) => [quill(0.27, 0.24, 0.01, 0.16, '#4f8aff', LACQUER), quill(0.19, 0.17, 0.01, 0.1, '#8ad0ff', LACQUER).translate(0, 0, 0.13)].map((g) => (s < 0 ? g.scale(-1, 1, 1) : g)).map((g) => { if (s < 0) { const q = g.index.array; for (let i = 0; i < q.length; i += 3) [q[i], q[i + 1]] = [q[i + 1], q[i]] } return g.translate(0, top(1.25) + 0.14, 1.2) })),
    ]
  } },
  /* a war banner: an arrow in front, a deep swallow tail behind, and the golden sun */
  'deck-m6': { rim: '#ffd24a', kick: 0.9, edge: [[-1.6, 0.46], [0.95, 0.46], [1.2, 0.33], [1.6, 0]], gap: [[-1.6, 0.34], [-1.02, 0]], trim: ({ top, rail }) => [
    ...rail(-1.56, 1.5, 0.022, '#ffd24a', GOLD),
    /* the sun rises from the nose */
    ...shift([stock(new THREE.SphereGeometry(0.13, 20, 12).scale(1, 1, 0.5), '#ffc21a', GOLD), ...many(8, (i) => many(3, (k) => stock(new THREE.ConeGeometry(k === 1 ? 0.032 : 0.022, k === 1 ? 0.19 : 0.13, 4).translate(0, k === 1 ? 0.225 : 0.19, 0).rotateZ(i * 0.7854 + (k - 1) * 0.2), '#ffd24a', GOLD)))].map((g) => g.rotateX(-0.35)), 0, top(1.1) + 0.26, -1.14),
    block(0.05, 0.16, 0.05, 0, top(1.1) + 0.06, -1.12, '#ffd24a', GOLD),
    /* three stars */
    ...[[0, -1.47, 0.085], [-0.34, -0.9, 0.08], [0.34, -0.9, 0.08]].map(([x, z, k]) => flat(starPts(k, 0.42), 0.04, '#ffd24a', GOLD, (g) => g.rotateX(-Math.PI / 2)).translate(x, top(-z) + 0.025, z)),
    /* two flags in the wind */
    ...twice((s) => {
      const cloth = new THREE.BoxGeometry(0.012, 0.22, 0.42, 1, 4, 12).translate(0, 0, 0.21)
      const p = cloth.attributes.position
      for (let i = 0; i < p.count; i++) { const z = p.getZ(i); p.setX(i, p.getX(i) + Math.sin(z * 15) * 0.035 * (z / 0.42)); p.setY(i, p.getY(i) * (1 - z * 0.5)) }
      cloth.computeVertexNormals()
      return [rod(0.014, 0.018, 0.62, '#ffd24a', GOLD).translate(s * 0.38, top(1.1) + 0.3, 1.02), blob(s * 0.38, top(1.1) + 0.63, 1.02, 0.03, '#ffd24a', GOLD),
        stock(cloth, '#ffffff', MATT, (x, y, z, c) => c.set(z < 0.1 ? '#ffffff' : y > 0 ? '#0a3fa8' : '#d3142a')).translate(s * 0.38, top(1.1) + 0.48, 1.03)]
    }),
  ] },
  /* a bolt of lightning under its own cloud */
  'deck-m7': { rim: '#bfe6ff', kick: 0.9, edge: [[-1.6, 0], [-1.3, 0.2], [-0.95, 0.35], [-0.05, 0.41], [0.05, 0.41], [0.95, 0.35], [1.3, 0.2], [1.6, 0]], shift: along([[-1.6, -0.17], [-0.06, 0.1], [0.06, -0.1], [1.6, 0.17]]), trim: ({ top, rail }) => [
    ...rail(-1.56, 1.56, 0.017, '#9adcff', shineBy(1.5), 0.055),
    /* the cloud, and what falls out of it */
    ...[[0, 0.17, -1.16, 0.19], [-0.19, 0.11, -1.1, 0.15], [0.22, 0.12, -1.13, 0.16], [0.1, 0.1, -1.32, 0.14], [-0.08, 0.1, -1.0, 0.13], [0.09, 0.28, -1.1, 0.13], [-0.09, 0.25, -1.2, 0.12]].map(([x, y, z, k], i) => blob(x + 0.06, top(1.15) + y - 0.02, z, k, ['#5a6c80', '#6f8296', '#8a9cb0'][i % 3], MATT, 0.85)),
    ...twice((s) => [
      ...[[-0.42, 0.2], [0.3, 0.26]].map(([z, k]) => flat([[0.02, 1], [0.3, 1], [0.12, 0.32], [0.34, 0.32], [-0.14, -1], [0, -0.14], [-0.24, -0.14]].map(([x, y]) => [x * k, y * k]), 0.034, '#ffe86a', shineBy(1.6), (g) => g.rotateX(-Math.PI / 2 + 0.25).rotateZ(-s * 0.5)).translate(s * 0.47, 0.1, z)),
      ...many(8, (i) => [-0.74, -0.58, -0.12, 0.0, 0.1, 0.56, 0.66, 0.78][i] === 0 ? [] : [lathe([[0, 0.09], [0.012, 0.05], [0.03, 0], [0.022, -0.024], [0, -0.034]], '#7ac8ff', GEM, 10).translate(s * (0.42 + (i % 2) * 0.06), 0.0 - (i % 3) * 0.03, [-0.74, -0.58, -0.12, 0.0, 0.1, 0.56, 0.66, 0.78][i])]),
    ]),
    /* a wave thrown up behind */
    ...many(7, (i) => quill(0.34 - Math.abs(i - 3) * 0.035, 0.09, 0.03, 0.18, i % 2 ? '#5ac0ff' : '#c8eeff', GEM).rotateZ(0.5).rotateY(-Math.PI / 2 + (i - 3) * 0.3).translate(-0.1 + (i - 3) * 0.035, top(1.25), 1.2)),
  ] },
  /* a pineapple carrying the whole stall */
  'deck-m8': { rim: '#f0a020', kick: 0.9, rough: (y) => 0.03 * (1 - 2 * Math.abs(((y * 5) % 1 + 1) % 1 - 0.5)), edge: [...softly([[-1.6, 0], [-1.5, 0.22], [-1.2, 0.39], [-0.7, 0.455], [0, 0.465], [0.6, 0.45], [1, 0.37], [1.25, 0.24]]), [1.6, 0.17]], trim: ({ top, edge }) => [
    /* the crown of leaves */
    ...many(11, (i) => quill(0.5 - Math.abs(i - 5) * 0.03, 0.11, 0.016, 0.2 + (i % 2) * 0.12, ['#1f8a3a', '#3aae4a', '#68c84a'][i % 3], LACQUER).rotateZ(0.12 + (i % 3) * 0.16).rotateY(Math.PI / 2 + (i - 5) * 0.19).translate((5 - i) * 0.014, top(1.3) - 0.01, -1.26)),
    /* eyes of the skin along the edge */
    ...twice((s) => many(13, (i) => { const y = -1.3 + i * 0.2; return [stock(new THREE.ConeGeometry(0.06, 0.07, 4).rotateZ(-s * Math.PI / 2), i % 2 ? '#e8a01a' : '#c87a10', LACQUER).translate(s * (edge(y) - 0.005), 0.052 + kickAt(y, 0.9), -y)] })),
    /* a slice of watermelon, a mango and a dragon fruit */
    ...[[0.2, '#1f8a3a', 0.07], [0.178, '#f4ffe0', 0.076], [0.164, '#f03a4a', 0.082]].map(([k, t, d]) => flat([[-k, 0], ...many(13, (i) => [[-Math.cos((i / 12) * Math.PI) * k, -Math.sin((i / 12) * Math.PI) * k]])], d, t, LACQUER, (g) => g.rotateZ(0.25).rotateY(0.4)).translate(0.13, top(1) + 0.19, -0.98)),
    ...many(6, (i) => twice((s) => blob(0.13 + (-0.1 + i * 0.04) * Math.cos(0.4) + s * 0.043 * Math.sin(0.4), top(1) + 0.12 - (i % 2) * 0.03 + i * 0.008, -0.98 - (-0.1 + i * 0.04) * Math.sin(0.4) + s * 0.043 * Math.cos(0.4), 0.011, '#1a1210', LACQUER))),
    stock(new THREE.SphereGeometry(0.12, 18, 12).scale(0.85, 0.8, 1.25).rotateY(0.5), '#ffb41a', LACQUER, (x, y, z, c) => c.lerp(TMP_C.set('#ff5a2a'), clamp(x * 3 + 0.2, 0, 0.6))).translate(-0.18, top(1) + 0.08, -0.98),
    blob(0.17, top(1.1) + 0.11, 1.05, 0.13, '#f0287a', LACQUER, 1.12),
    ...many(12, (i) => quill(0.11, 0.05, 0.01, 0.05, i % 3 ? '#ff6aa8' : '#8ad04a', LACQUER).rotateZ(0.5).translate(0.09, 0, 0).rotateY(i * 2.4).translate(0.17, top(1.1) + 0.03 + (i % 4) * 0.045, 1.05)),
    /* a hand of bananas */
    ...many(5, (i) => pipe([[0, 0, 0], [0.02, 0.09, 0.1], [0.03, 0.12, 0.23], [0.02, 0.09, 0.34]], 0.038, '#ffdc2a', LACQUER).rotateY((i - 2) * 0.24).translate(-0.17, top(1.1) + 0.01, 0.95)),
    rod(0.03, 0.045, 0.08, '#6a5a1a', MATT).translate(-0.17, top(1.1) + 0.03, 0.94),
  ] },
  /* the moon between two horns, ripe rice behind */
  'deck-m9': { rim: '#ffe9a0', kick: 1, edge: [[-1.6, 0], [-1.45, 0.16], [-1.15, 0.32], [-0.7, 0.42], [0, 0.45], [0.8, 0.46], [1.15, 0.47], [1.35, 0.44], [1.5, 0.34], [1.6, 0.2]], gap: softly([[0.88, 0], [0.93, 0.12], [1.05, 0.24], [1.2, 0.305], [1.35, 0.305], [1.5, 0.25], [1.6, 0.18]]), trim: ({ top, rail }) => [
    ...rail(-1.5, 1.55, 0.022, '#ffd86a', GOLD),
    blob(0, 0.2, -1.24, 0.225, '#fff0b0', shineBy(1.0)),
    ...[[0.09, 0.36, -1.13, 0.05], [-0.1, 0.38, -1.27, 0.035], [0.02, 0.41, -1.2, 0.028], [-0.14, 0.31, -1.1, 0.045], [0.12, 0.33, -1.36, 0.04]].map(([x, y, z, k]) => blob(x, y, z, k, '#dcb860', shineBy(0.5), 0.5)),
    /* sheaves */
    ...many(13, (i) => { const a = (i - 6) * 0.13; const h = 0.5 - Math.abs(i - 6) * 0.018; const q = (t) => [Math.sin(a) * h * t * 1.3 + (i - 6) * 0.014, top(1.15) + h * t * (1.2 - t * 0.45), 1.08 + t * t * 0.36 + (i % 2) * 0.05]; return [pipe([q(0), q(0.4), q(0.75), q(1)], 0.009, '#d8a83a', MATT), ...many(7, (k) => { const [x, y, z] = q(0.64 + k * 0.06); return blob(x + (k % 2 ? 0.02 : -0.02), y - 0.008, z, 0.024, k % 3 ? '#ffcf4a' : '#e8a82a', LACQUER, 1.5) })] }),
    stock(new THREE.TorusGeometry(0.1, 0.028, 8, 18).rotateX(Math.PI / 2).scale(1.15, 1, 0.8), '#c83a2a', MATT).translate(0, top(1.15) + 0.1, 1.11),
    /* fireflies keep the riders company */
    ...twice((s) => many(7, (i) => blob(s * (0.47 + (i % 2) * 0.05), 0.06 + (i % 3) * 0.045, -0.7 + i * 0.22, 0.022, '#eaff7a', shineBy(1.9)))),
  ] },
  /* a coffin with wings */
  'deck-m10': { rim: '#7a3ab0', kick: 0.8, edge: [[-1.56, 0.22], [0.72, 0.47], [1.56, 0.26]], trim: ({ top, rail }) => [
    ...rail(-1.54, 1.54, 0.022, '#c8a8e8', CHROME, 0.08),
    /* leather stretched between fingers of bone */
    ...twice((s) => [
      flat([[0, 0.52], [0.16, 0.62], [0.4, 0.72], [0.33, 0.42], [0.43, 0.2], [0.29, 0.06], [0.34, -0.2], [0.17, -0.22], [0, -0.5]].map(([x, y]) => [x * s, y]), 0.02, '#3a1452', LACQUER, (g) => g.rotateX(-Math.PI / 2).rotateZ(s * 0.3)).translate(s * 0.38, 0.05, 0.02),
      ...[[0.4, 0.72], [0.43, 0.2], [0.34, -0.2]].map(([x, y]) => pipe([[0, 0, -0.44], [x * 0.5, 0.015, -y * 0.6 - 0.14], [x, 0, -y]].map(([a, b, c]) => [a * s, b + 0.012, c]), 0.016, '#8a5ab8', LACQUER).rotateZ(s * 0.3).translate(s * 0.38, 0.055, 0.02)),
    ]),
    /* the lantern */
    ...many(8, (i) => stock(new THREE.SphereGeometry(0.14, 12, 10).scale(0.62, 1, 0.62).translate(0.1, 0, 0).rotateY(i * 0.785), i % 2 ? '#ff8a1f' : '#f0700f', LACQUER).translate(0, top(1.2) + 0.14, -1.2)),
    pipe([[0, 0.26, 0], [0.015, 0.33, 0], [0.06, 0.37, 0.02]], 0.024, '#4a7a2a', MATT).translate(0, top(1.2), -1.2),
    ...twice((f) => [
      ...twice((s) => flat([[-0.045, -0.02], [0.045, -0.035], [0.02, 0.05]].map(([x, y]) => [x * s, y]), 0.03, '#ffe85a', shineBy(1.9), (g) => g).translate(s * 0.07, top(1.2) + 0.18, -1.2 + f * 0.17)),
      flat([[-0.1, 0.03], [-0.05, 0.005], [-0.025, 0.03], [0.02, 0], [0.05, 0.028], [0.1, 0.03], [0.05, -0.05], [-0.05, -0.05]], 0.03, '#ffe85a', shineBy(1.9), (g) => g).translate(0, top(1.2) + 0.1, -1.2 + f * 0.17),
    ]),
    /* candles on the lid */
    ...[[-0.13, 0.15], [0.02, 0.25], [0.15, 0.11]].flatMap(([x, h], i) => [rod(0.045, 0.05, h, '#f4ead0', LACQUER).translate(x, top(1.2) + h / 2, 1.18 + (i % 2) * 0.1), ...many(4, (k) => blob(x + Math.sin(k * 1.6) * 0.045, top(1.2) + h - 0.015 - (k % 2) * 0.03, 1.18 + (i % 2) * 0.1 + Math.cos(k * 1.6) * 0.045, 0.017, '#f4ead0', LACQUER, 1.8)), lathe([[0, 0], [0.024, 0.025], [0.018, 0.06], [0, 0.11]], '#ffb03a', shineBy(2), 10).translate(x, top(1.2) + h + 0.01, 1.18 + (i % 2) * 0.1)]),
  ] },
  /* a falling star with a planet in tow */
  'deck-m11': { rim: '#9ad8ff', kick: 1, edge: [[-1.6, 0.46], [-1.45, 0.42], [-1.1, 0.37], [-0.6, 0.4], [0, 0.4], [0.62, 0.4], [0.82, 0.33], [0.98, 0.46], [1.03, 0.47], [1.16, 0.28], [1.32, 0.3], [1.45, 0.28], [1.34, 0.14], [1.6, 0]].sort((a, b) => a[0] - b[0]), gap: [[-1.6, 0.34], [-1.3, 0.2], [-0.84, 0]], trim: ({ top, rail }) => [
    ...rail(-1.56, 0.7, 0.018, '#9ad8ff', shineBy(1.7)),
    /* the burning head */
    stock(new THREE.IcosahedronGeometry(0.19, 0), '#ffb84a', shineBy(0.9)).translate(0, top(1.15) + 0.2, -1.14),
    ...many(9, (i) => stock(new THREE.DodecahedronGeometry(0.085 + (i % 3) * 0.014).translate(0.135, 0, 0).rotateZ(((i * 5) % 7) * 0.42 - 1.2).rotateY(i * 2.4), i % 2 ? '#3a2f4a' : '#52456a', ROCK).translate(0, top(1.15) + 0.2, -1.14)),
    stock(new THREE.TorusGeometry(0.34, 0.016, 8, 40).rotateX(Math.PI / 2 - 0.42).rotateZ(0.3), '#ffe08a', shineBy(1.5)).translate(0, top(1.15) + 0.2, -1.14),
    stock(new THREE.TorusGeometry(0.29, 0.009, 6, 40).rotateX(Math.PI / 2 - 0.42).rotateZ(0.3), '#8ad0ff', shineBy(1.6)).translate(0, top(1.15) + 0.2, -1.14),
    /* the tail streams up from both prongs */
    ...twice((s) => many(4, (i) => pipe([[s * (0.3 + i * 0.03), top(1.1), 1.02], [s * (0.34 + i * 0.03), top(1.1) + 0.05 + i * 0.05, 1.28], [s * (0.4 + i * 0.02), top(1.1) + 0.1 + i * 0.11, 1.56 + i * 0.05]], 0.022 - i * 0.003, ['#ffffff', '#9ad8ff', '#6a8aff', '#ffe08a'][i], shineBy(1.6)))),
    ...twice((s) => many(3, (i) => plate(starPts(0.07 - i * 0.012, 0.42), 0.025, i % 2 ? '#ffffff' : '#ffe08a', shineBy(1.6)).rotateY(s * 0.5).translate(s * (0.5 + (i % 2) * 0.06), 0.09 + i * 0.03, -0.5 + i * 0.46))),
    /* a small planet */
    stock(new THREE.SphereGeometry(0.11, 18, 14), '#8a6aff', LACQUER, (x, y, z, c) => c.set(Math.sin(y * 70) > 0.1 ? '#8a6aff' : '#ff9ad8')).translate(0, top(0.9) + 0.17, 0.98),
    stock(new THREE.RingGeometry(0.14, 0.2, 30).rotateX(-Math.PI / 2 + 0.4), '#ffe0a0', shineBy(0.5)).translate(0, top(0.9) + 0.17, 0.98),
    stock(new THREE.RingGeometry(0.14, 0.2, 30).rotateX(Math.PI / 2 + 0.4), '#ffe0a0', shineBy(0.5)).translate(0, top(0.9) + 0.165, 0.98),
    rod(0.012, 0.018, 0.1, '#9ad8ff', CHROME).translate(0, top(0.9) + 0.03, 0.98),
  ] },
  /* the lantern of a long Christmas: a star in front, two tassels behind */
  'deck-m12': { rim: '#ffd23a', kick: 0.8, edge: [[-1.5, 0.3], [-1.38, 0.43], [-1.2, 0.36], [-0.9, 0.42], [0.66, 0.42], [0.84, 0.28], [0.98, 0.36], [1.22, 0.47], [1.26, 0.47], [1.3, 0.15], [1.6, 0]], gap: [[-1.5, 0.1], [-1.2, 0]], trim: ({ top, edge }) => [
    /* three stars of capiz shell, one in front of the other */
    ...shift([
      plate(starPts(0.36, 0.44), 0.05, '#fff0b0', shineBy(0.9)), plate(starPts(0.3, 0.44), 0.075, '#ff3a4a', shineBy(1.0)), plate(starPts(0.215, 0.44), 0.1, '#3ad06a', shineBy(1.0)), plate(starPts(0.13, 0.44), 0.125, '#ffd23a', shineBy(1.3)),
      stock(new THREE.TorusGeometry(0.37, 0.016, 8, 44), '#ffd24a', GOLD),
      ...many(20, (i) => blob(Math.sin(i * 0.314) * 0.37, Math.cos(i * 0.314) * 0.37, 0, 0.026, NIGHT[i % 5], shineBy(1.9))),
    ].map((g) => g.rotateX(-0.3)), 0, top(1.15) + 0.35, -1.12),
    /* a string of lamps */
    ...twice((s) => many(17, (i) => { const y = -1.3 + i * 0.125; return [blob(s * edge(y), 0.06 + kickAt(y, 0.8), -y, 0.034, NIGHT[(i + (s > 0 ? 2 : 0)) % 5], shineBy(1.7), 1.15)] })),
    /* tassels of cut paper */
    ...twice((s) => [blob(s * 0.25, 0.2, 1.5, 0.06, '#ffd24a', GOLD), ...many(11, (i) => pipe([[s * 0.25, 0.2, 1.52], [s * 0.25 + Math.cos(i * 0.571) * 0.07, 0.17 + Math.sin(i * 0.571) * 0.05, 1.62], [s * 0.25 + Math.cos(i * 0.571) * 0.1, 0.09 + Math.sin(i * 0.571) * 0.07, 1.78]], 0.013, ['#ff3a4a', '#ffffff', '#3ad06a', '#ffd23a'][i % 4], LACQUER, false, 5))]),
    /* holly */
    ...twice((s) => [quill(0.24, 0.12, 0.014, 0.05, '#1f8a3a', LACQUER).rotateY(s > 0 ? 0.5 : Math.PI - 0.5), quill(0.22, 0.11, 0.014, 0.05, '#2faa4a', LACQUER).rotateY(s > 0 ? -0.5 : Math.PI + 0.5)].map((g) => g.translate(0, top(1) + 0.02, 1.0))),
    ...many(3, (i) => blob(Math.sin(i * 2.1) * 0.05, top(1) + 0.05, 1.0 + Math.cos(i * 2.1) * 0.05, 0.045, '#e0142a', GEM)),
  ] },
  /* ---- bundles ---- */
  /* the dragon that swallows the moon: horned head in front, fins along its sides, a tail that curls up behind */
  'deck-dragon': { rim: '#ffd76a', kick: 1.2, soft: true, edge: [[-1.6, 0.08], [-1.45, 0.2], [-1.15, 0.35], [-0.7, 0.42], [0, 0.44], [0.7, 0.42], [1.1, 0.38], [1.35, 0.28], [1.5, 0.2], [1.6, 0.08]], trim: ({ top, rail }) => {
    const h = top(1.4)
    const skin = (x, y, z, c) => c.lerp(TMP_C.set('#7a4ad8'), 0.5 + 0.5 * Math.sin(z * 46) * Math.cos(y * 60 + x * 40))
    return [
      ...rail(-1.45, 1.4, 0.02, '#ffd24a', GOLD),
      /* neck, skull, snout and the lower jaw */
      stock(new THREE.SphereGeometry(0.19, 18, 14).scale(0.9, 0.85, 1.45).rotateX(0.35), '#1a8a96', LACQUER, skin).translate(0, h + 0.03, -1.24),
      stock(new THREE.SphereGeometry(0.155, 18, 14).scale(1, 0.85, 1.1), '#1f9aa4', LACQUER, skin).translate(0, h + 0.2, -1.42),
      stock(new THREE.SphereGeometry(0.1, 16, 12).scale(0.95, 0.62, 1.7), '#26a8b0', LACQUER).translate(0, h + 0.2, -1.58),
      stock(new THREE.SphereGeometry(0.095, 16, 12).scale(0.95, 0.42, 1.6).rotateX(0.42), '#168090', LACQUER).translate(0, h + 0.02, -1.55),
      blob(0, h + 0.1, -1.69, 0.082, '#fff2c0', shineBy(1.5)),
      ...twice((d) => [
        ...[[0.055, -1.71], [0.075, -1.64], [0.082, -1.57]].map(([x, z]) => stock(new THREE.ConeGeometry(0.014, 0.06, 6).rotateX(Math.PI), '#fffbe8', LACQUER).translate(d * x, h + 0.135, z)),
        blob(d * 0.045, h + 0.25, -1.71, 0.022, '#ffd24a', GOLD),
        blob(d * 0.105, h + 0.25, -1.5, 0.042, '#ffe23a', shineBy(1.6)), stock(new THREE.SphereGeometry(0.016, 8, 8).scale(0.6, 1.9, 1), '#14061c', GEM).translate(d * 0.138, h + 0.252, -1.515),
        taper([[d * 0.05, h + 0.3, -1.5], [d * 0.12, h + 0.32, -1.47], [d * 0.18, h + 0.27, -1.4]], 0.022, 0.008, '#ffd24a', GOLD, 8),
        /* swept-back horns and long whiskers */
        taper([[d * 0.07, h + 0.3, -1.36], [d * 0.14, h + 0.45, -1.26], [d * 0.22, h + 0.54, -1.08], [d * 0.2, h + 0.68, -0.94]], 0.042, 0.006, '#ffd24a', GOLD, 18),
        taper([[d * 0.07, h + 0.19, -1.7], [d * 0.2, h + 0.24, -1.76], [d * 0.32, h + 0.14, -1.62], [d * 0.42, h + 0.2, -1.46]], 0.014, 0.004, '#ffe7a0', GOLD, 18),
        /* a mane of fins */
        ...many(4, (i) => quill(0.27 - i * 0.025, 0.1, 0.014, 0.07, i % 2 ? '#ff5a7a' : '#d8244a', LACQUER).rotateZ(0.95 - i * 0.42).rotateY(d > 0 ? -0.75 : Math.PI + 0.75).translate(d * 0.1, h + 0.17 - i * 0.025, -1.3)),
        /* fins along the body, a golden bone in each */
        ...many(5, (i) => { const long = 0.3 - Math.abs(i - 1.5) * 0.03; const set = (g) => g.rotateZ(0.22).rotateY(d > 0 ? -0.6 : Math.PI + 0.6).translate(d * 0.4, 0.05, -0.56 + i * 0.25); return [set(quill(long, 0.2, 0.014, 0.06, i % 2 ? '#8a4ae8' : '#d8244a', LACQUER)), set(quill(long * 1.04, 0.026, 0.024, 0.06, '#ffd24a', GOLD))] }),
      ]),
      /* spikes down the back, before and behind the feet */
      ...[-1.04, -0.94, -0.84, 0.84, 0.94, 1.04, 1.14].map((z, i) => stock(new THREE.ConeGeometry(0.035, 0.13 + (i % 2) * 0.03, 4).scale(0.5, 1, 1.25).translate(0, 0.06, 0).rotateX(0.35), '#ff5a7a', LACQUER).translate(0, top(z), z)),
      taper([[0, top(1.3) - 0.02, 1.22], [0.02, top(1.4) + 0.1, 1.5], [0.16, top(1.4) + 0.34, 1.62], [0.06, top(1.4) + 0.54, 1.5], [-0.1, top(1.4) + 0.5, 1.4]], 0.1, 0.022, '#1a8a96', LACQUER, 30, skin),
      ...[[0.5, 0.24, '#d8244a'], [1.15, 0.28, '#ff5a7a'], [-0.15, 0.2, '#8a4ae8']].map(([a, long, t]) => quill(long, 0.12, 0.014, 0.04, t, LACQUER).rotateY(Math.PI).rotateZ(-a).translate(-0.09, top(1.4) + 0.5, 1.4)),
    ]
  } },
  /* a splinter of a glacier, grown over with crystals */
  'deck-frost': { rim: '#e8faff', kick: 0.9, edge: [[-1.6, 0.14], [-1.42, 0.35], [-1.2, 0.3], [-1, 0.44], [-0.5, 0.4], [-0.1, 0.46], [0.3, 0.4], [0.8, 0.45], [1.05, 0.34], [1.25, 0.4], [1.6, 0]], trim: ({ top, edge }) => {
    const r = seeded(31)
    const tones = ['#bfeaff', '#8fd4f6', '#e4f8ff', '#6ab8ee']
    return [
      /* a crown of ice on the nose */
      ...[[0, 0.56, 0, 0.1], [-0.13, 0.42, 0.32, 0.02], [0.13, 0.44, -0.32, 0.04], [-0.24, 0.27, 0.66, 0], [0.24, 0.29, -0.66, 0.02], [-0.06, 0.3, 0.16, 0.5], [0.08, 0.27, -0.2, 0.56], [0.02, 0.22, 0, 0.95]].map(([x, h, a, b], i) => crystal(h, 0.055 + h * 0.055, tones[i % 4]).rotateX(-b).rotateZ(a).translate(x, top(1.2) - 0.03, -1.2 - b * 0.16)),
      /* shards breaking out of both flanks, icicles below them */
      ...twice((d) => [
        ...many(8, (i) => { const y = -0.72 + i * 0.205; return crystal(0.14 + r() * 0.14, 0.035 + r() * 0.02, tones[(i + (d > 0 ? 1 : 0)) % 4]).rotateZ(-d * (0.95 + r() * 0.4)).rotateY((r() - 0.5) * 0.7).translate(d * (edge(y) - 0.04), 0.06, -y) }),
        ...many(7, (i) => { const y = -0.66 + i * 0.22; return crystal(0.09 + r() * 0.1, 0.017 + r() * 0.01, '#dff6ff').rotateX(Math.PI).translate(d * (edge(y) - 0.02), 0.03, -y) }),
        ...[[0.24, 0.2], [0.33, 0.14]].map(([x, h], i) => crystal(h, 0.04, tones[i]).rotateZ(-d * 0.35).translate(d * x, top(1.1) - 0.02, 0.98 + i * 0.1)),
      ]),
      /* a great snowflake stands at the back */
      ...flakeOf(0.3, 0.045, '#eafaff').map((g) => g.rotateX(-0.2).translate(0, top(1.25) + 0.36, 1.3)),
      hexRod(0.07, 0.07, '#5ab8f0', shineBy(1.1)).rotateX(Math.PI / 2 - 0.2).translate(0, top(1.25) + 0.36, 1.3),
      crystal(0.16, 0.06, '#8fd4f6').translate(0, top(1.25) - 0.03, 1.27),
    ]
  } },
  /* a ship on wheels: bowsprit, treasure, six guns, a black sail and the lantern at the stern */
  'deck-pirate': { rim: '#5a3418', kick: 0.9, edge: [[-1.52, 0.38], [-1.42, 0.44], [-0.8, 0.46], [0, 0.47], [0.7, 0.46], [1.05, 0.39], [1.35, 0.2], [1.6, 0]], trim: ({ top, rail, edge }) => {
    const h = top(1.2)
    const sail = (() => {
      const g = new THREE.BoxGeometry(0.56, 0.36, 0.014, 14, 8, 1)
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) { const [x, y] = [p.getX(i) / 0.28, p.getY(i) / 0.18]; p.setZ(i, p.getZ(i) - 0.085 * (1 - x * x) * (1 - y * y * 0.6)); p.setX(i, p.getX(i) * (0.94 - y * 0.06)) }
      g.computeVertexNormals()
      return stock(g, '#1d1822', MATT)
    })()
    return [
      ...rail(-1.46, 1.46, 0.022, '#ffc83a', GOLD, 0.045), ...rail(-1.4, 1.3, 0.02, '#8a5a2a', WOOD, 0.15),
      ...twice((d) => many(12, (i) => { const y = -1.36 + i * 0.235; return rod(0.016, 0.02, 0.1, '#a8703a', WOOD, 7).translate(d * edge(y), 0.095 + kickAt(y, 0.9), -y) })),
      taper([[0, top(1.35), -1.34], [0, top(1.5) + 0.1, -1.62], [0, top(1.5) + 0.2, -1.86]], 0.035, 0.016, '#8a5a2a', WOOD, 8), blob(0, top(1.5) + 0.2, -1.87, 0.03, '#ffc83a', GOLD),
      /* the chest */
      block(0.34, 0.15, 0.22, 0, h + 0.07, -1.14, '#7a4a20', WOOD), stock(new THREE.CylinderGeometry(0.11, 0.11, 0.34, 16, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateX(-0.95), '#8a5526', WOOD).translate(0, h + 0.2, -1.245),
      ...[-0.13, 0, 0.13].map((x) => block(0.03, 0.158, 0.228, x, h + 0.07, -1.14, '#ffc83a', GOLD)),
      block(0.07, 0.07, 0.02, 0, h + 0.1, -1.02, '#ffe08a', GOLD),
      ...many(22, (i) => rod(0.034, 0.034, 0.012, i % 3 ? '#ffc21a' : '#ffe08a', GOLD, 12).rotateX((i % 5) * 0.4 - 0.7).rotateZ((i % 7) * 0.24 - 0.7).translate(Math.sin(i * 2.4) * 0.033 * Math.sqrt(i), h + 0.2 - i * 0.0022, -1.13 + Math.cos(i * 2.4) * 0.02 * Math.sqrt(i))),
      blob(0.07, h + 0.215, -1.1, 0.03, '#e8142f', GEM), blob(-0.08, h + 0.21, -1.12, 0.026, '#19c46a', GEM),
      /* three guns to a side */
      ...twice((d) => [-0.56, 0, 0.56].flatMap((z) => [
        rod(0.052, 0.04, 0.24, '#2c3038', [0.4, 0.75, 0, 0], 16).rotateZ(Math.PI / 2 * (d > 0 ? -1 : 1)).scale(1, 1, 1).translate(d * 0.54, 0.085, z),
        stock(new THREE.TorusGeometry(0.046, 0.014, 8, 18).rotateY(Math.PI / 2), '#ffc83a', GOLD).translate(d * 0.655, 0.085, z), rod(0.034, 0.034, 0.01, '#0c0a0c', MATT, 14).rotateZ(Math.PI / 2).translate(d * 0.663, 0.085, z),
      ])),
      /* mast, yards, sail and pennant */
      rod(0.02, 0.028, 0.74, '#8a5a2a', WOOD, 10).translate(0, h + 0.36, 1.16),
      ...[[0.6, 0.62], [0.2, 0.56]].map(([y, w]) => rod(0.013, 0.013, w, '#a8703a', WOOD, 8).rotateZ(Math.PI / 2).translate(0, h + y, 1.14)),
      sail.translate(0, h + 0.4, 1.14),
      ...boneHead(0.075, 1).map((g) => g.scale(1, 1, 0.45).translate(0, h + 0.44, 1.085)), ...boneHead(0.075, -1).map((g) => g.scale(1, 1, 0.45).translate(0, h + 0.44, 1.03)),
      flat([[0, 0], [0.24, -0.05], [0, -0.1]], 0.01, '#d3142a', MATT, (g) => g.rotateY(-Math.PI / 2 + 0.3)).translate(0, h + 0.75, 1.17),
      /* stern lantern */
      rod(0.012, 0.012, 0.18, '#ffc83a', GOLD, 8).translate(0, top(1.45) + 0.08, 1.48), rod(0.05, 0.038, 0.1, '#ffd88a', shineBy(1.5), 6).translate(0, top(1.45) + 0.22, 1.48),
      stock(new THREE.ConeGeometry(0.066, 0.06, 6), '#ffc83a', GOLD).translate(0, top(1.45) + 0.3, 1.48), rod(0.056, 0.05, 0.02, '#ffc83a', GOLD, 6).translate(0, top(1.45) + 0.165, 1.48),
    ]
  } },
  /* a bee that carries its honeycomb: big eyes in front, glassy wings, stripes and a sting behind */
  'deck-bee': { rim: '#ffc21a', kick: 1, edge: [[-1.58, 0.12], [-1.45, 0.34], ...many(13, (i) => [[-1.28 + i * 0.212, i % 2 ? 0.455 : 0.375]]), [1.44, 0.34], [1.58, 0.14]], trim: ({ top, edge }) => {
    const h = top(1.3) + 0.05
    const stripes = (x, y, z, c) => c.set(Math.sin(z * 34) > 0 ? '#1c0f08' : '#ffc21a')
    return [
      stock(new THREE.SphereGeometry(0.2, 22, 16).scale(1.1, 0.82, 0.95), '#ffc21a', KNIT).translate(0, h + 0.14, -1.32),
      ...twice((d) => [
        stock(new THREE.SphereGeometry(0.075, 16, 12).scale(0.75, 1.15, 0.7), '#1c0f08', GEM).translate(d * 0.115, h + 0.17, -1.475), blob(d * 0.115 - 0.02, h + 0.215, -1.522, 0.019, '#ffffff', shineBy(0.8)),
        blob(d * 0.17, h + 0.08, -1.44, 0.035, '#ff8a6a', MATT, 0.7),
        taper([[d * 0.07, h + 0.28, -1.34], [d * 0.1, h + 0.42, -1.36], [d * 0.2, h + 0.47, -1.46]], 0.016, 0.012, '#1c0f08', LACQUER, 12), blob(d * 0.2, h + 0.47, -1.465, 0.038, '#1c0f08', LACQUER),
        /* two pairs of wings */
        ...[[0.46, 0.22, 0.62, -0.5, -1.06], [0.33, 0.17, 0.4, -0.95, -0.98]].flatMap(([long, wide, up, turn, z]) => { const set = (g) => g.rotateZ(up).rotateY(d > 0 ? turn : Math.PI - turn).translate(d * 0.07, h + 0.13, z); return [set(quill(long, wide, 0.008, 0.05, '#d4f0ff', [0.08, 0.1, 0, 0.35])), set(pipe([[0, 0.01, 0], [long * 0.5, 0.022, 0.02], [long * 0.93, 0.05, 0]], 0.006, '#6a8a9a', LACQUER, false, 8))] }),
        /* honey runs over the edge */
        ...many(9, (i) => { const y = -0.8 + i * 0.2; const long = [0.09, 0.15, 0.06, 0.12, 0.17, 0.08, 0.13, 0.06, 0.14][i]; return [rod(0.024, 0.02, long, '#ffa60a', HONEY, 8).translate(d * (edge(y) + 0.004), 0.06 - long / 2, -y), blob(d * (edge(y) + 0.004), 0.06 - long, -y, 0.03, '#ffb41a', HONEY, 1.2), blob(d * (edge(y) - 0.02), 0.085, -y, 0.05, '#ffa60a', HONEY, 0.5)] }),
      ]),
      curlSmile(h),
      /* open cells full of honey */
      ...[-0.86, 0, 0.86].flatMap((z, j) => [-0.2, 0, 0.2].flatMap((x, i) => [hexRod(0.108, 0.03, '#b8660a', MATT).translate(x, top(0) + 0.012, z + (i % 2 ? 0.05 : -0.05)), hexRod(0.086, 0.036, j === 1 && i === 1 ? '#ffd24a' : '#ffae14', HONEY).translate(x, top(0) + 0.014, z + (i % 2 ? 0.05 : -0.05))])),
      stock(new THREE.SphereGeometry(0.2, 26, 20).scale(0.95, 0.72, 1.3).rotateX(-0.22), '#ffc21a', KNIT, stripes).translate(0, h + 0.13, 1.26),
      stock(new THREE.ConeGeometry(0.04, 0.17, 10).rotateX(Math.PI / 2 - 0.2), '#2a1408', LACQUER).translate(0, h + 0.21, 1.57),
    ]
  } },
}
const curlSmile = (h) => pipe([[-0.06, h + 0.075, -1.5], [-0.03, h + 0.05, -1.51], [0.03, h + 0.05, -1.51], [0.06, h + 0.075, -1.5]], 0.008, '#1c0f08', LACQUER, false, 10)
const FORMED = {}
const deckForm = (id) => (FORMED[id] ??= (() => {
  const f = DECK_FORMS[id]
  const wide = along(f.soft ? softly(f.edge) : f.edge)
  const gap = f.gap ? along(f.gap) : () => 0
  const from = f.edge[0][0]
  const to = f.edge.at(-1)[0]
  const edge = (y) => {
    const x = wide(y) + (f.rough ? f.rough(y) * Math.min(1, wide(y) * 4) : 0)
    /* the tyres turn beside the deck */
    return Math.max(gap(y), Math.abs(Math.abs(y) - 1.16) < 0.32 ? Math.min(x, 0.47) : x)
  }
  const ys = [...many(97, (i) => [lerp(from, to, i / 96)]), ...(f.soft ? [] : f.edge), ...(f.gap && f.gap.length < 20 ? f.gap : [])].map((y) => (Array.isArray(y) ? y[0] : y)).filter((y) => y >= from && y <= to).sort((a, b) => a - b)
  const rows = ys.filter((y, i) => !i || y - ys[i - 1] > 1e-4).map((y) => [y, gap(y), edge(y)])
  const move = f.shift || (() => 0)
  const rail = (a, b, r, color, s, high = 0.052) => twice((k) => pipe(many(27, (i) => { const y = lerp(a, b, i / 26); return [[move(y) + k * (edge(y) + 0.004), high + kickAt(y, f.kick), -y]] }), r, color, s, false, 78))
  rail.edge = edge
  const trim = mergeGeometries(f.trim({ top: (y) => 0.087 + kickAt(y, f.kick), edge, rail }).map((g) => (g.index ? g : g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)))))
  trim.setAttribute('aTag', new THREE.BufferAttribute(new Float32Array(trim.attributes.position.count * 2).map((_, i) => (i % 2 ? 0 : 7)), 2))
  return { deck: deckMesh(rows, Math.max(...rows.map((r) => r[2])), f.kick, move), trim }
})())

/* Artwork is drawn when somebody first looks at it; only the last few stay in memory. */
const DECK_ART = new Map()
function deckArt(id, keep) {
  let art = DECK_ART.get(id)
  if (!art) {
    const deck = DECKS[id]
    art = { map: boardArt({ id }, deck), light: deck.light ? canvasTexture(512, 1024, (c, w, h) => {
      c.fillStyle = '#000'
      c.fillRect(0, 0, w, h)
      for (const [x, top] of [[0, true], [532, false]]) {
        c.save()
        c.scale(0.5, 0.5)
        c.beginPath()
        c.rect(x + 30, 0, 432, 2048)
        c.clip()
        c.translate(x, 0)
        deck.light(c, seeded(5), top)
        /* the pads under the feet stay dark */
        c.fillStyle = '#000'
        if (top) for (const y of [584, 1164]) c.fillRect(52, y, 388, 300)
        c.restore()
      }
    }) : null }
  }
  DECK_ART.delete(id)
  DECK_ART.set(id, art)
  for (const [old, a] of DECK_ART) {
    if (DECK_ART.size <= 4) break
    if (old === id || old === keep) continue
    a.map.dispose()
    a.light?.dispose()
    DECK_ART.delete(old)
  }
  return art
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
/* drawn by the skin of whichever animal wears it: scutes, beads or feathers */
const SCALES = [0.5, 0, 8, 0]

/* bands, shades and caps that hug whatever head they are given */
const bandOn = (prims, y0, slope, half, grow, color, surface = KNIT, cell = 0.024) =>
  sculpt({ prims: prims.map((q) => ({ ...q, c: color })), cell, grow, color, surface, clip: (x, y, z) => Math.abs(y - y0 - z * slope) - half })

/* hidden while a hat covers it: 2.25 = only by a closed one, 2.15 = also by a band around the head */
const underHat = (g, tag = 2.25) => { g.userData.tag = tag; return g }

/* Sunglasses, laid on a bow that runs round the head from ear to ear: x = the half width at the temples, z = how far
   the bow stands out in front, y = its height, back = its middle. A style is its outlines (metres along the bow,
   metres up), its rims, bridges and tints. */
function shades({ x: across, y, z: deep, back = -0.02, tilt = 0.1 }, { eye = 0, outline, rim = 0.007, metal = '#14151d', surface = [0.25, 0.1, 0, 0], tint, bridge = [], arm = 0.011, top = false }) {
  const at = (u, v, out = 0) => {
    const a = u / ((across + deep) / 2)
    return new THREE.Vector3(Math.sin(a) * (across + out), y + v, back + Math.cos(a) * (deep + out) - v * tilt)
  }
  const [a, b] = tint.map((k) => new THREE.Color(k))
  const parts = []
  const wire = (points, r, closed) => parts.push(stock(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), points.length * 2, r, 7, closed), metal, surface))
  const N = outline.length
  for (const side of eye ? [-1, 1] : [1]) {
    const pts = outline.map(([u, v]) => [side * (eye + u), v])
    const mid = [side * eye, outline.reduce((s, p) => s + p[1], 0) / N]
    const pos = []
    const idx = []
    const rings = [1, 0.8, 0.55, 0.28, 0.001]
    rings.forEach((k, j) => pts.forEach(([u, v], i) => {
      pos.push(...at(lerp(mid[0], u, k), lerp(mid[1], v, k), 0.012 * (1 - k * k)).toArray())
      if (!j) return
      const m = (i + 1) % N
      const [p, q, r, s] = [(j - 1) * N + i, (j - 1) * N + m, j * N + i, j * N + m]
      idx.push(...(side > 0 ? [p, r, q, q, r, s] : [p, q, r, q, s, r]))
    }))
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    parts.push(stock(g, tint[0], LENS, (px, py, pz, c) => c.copy(a).lerp(b, smooth(y - 0.05, y + 0.05, py))))
    wire(top ? pts.filter((p) => p[1] > mid[1]).map(([u, v]) => at(u, v)) : pts.map(([u, v]) => at(u, v)), rim, !top)
    /* the far corner of the frame, where the arm is hinged */
    if (eye || side > 0) for (const s of eye ? [side] : [-1, 1]) {
      const edge = Math.max(...pts.map((p) => Math.abs(p[0])))
      const v0 = pts.filter((p) => Math.abs(p[0]) > edge - 0.02).reduce((m, p) => Math.max(m, p[1]), -1)
      const end = Math.PI * 0.6 * ((across + deep) / 2)
      wire(Array.from({ length: 7 }, (_, i) => at(s * lerp(edge, end, i / 6), lerp(v0, 0.015, i / 6), 0.004 - 0.024 * (i / 6) ** 2)), arm, false)
    }
  }
  for (const [u, v, r] of bridge) wire([-1, -0.5, 0, 0.5, 1].map((k) => at(k * u, v + 0.008 * (1 - k * k), 0.004)), r, false)
  return parts
}
/* outlines, from the inner side over the top: a racing shield, a pilot's teardrop, a heavy square */
const SHIELD = (() => {
  const half = [[0, 0.038], [0.05, 0.047], [0.1, 0.049], [0.15, 0.043], [0.187, 0.026], [0.194, 0.008], [0.172, -0.018], [0.13, -0.04], [0.09, -0.047], [0.056, -0.036], [0.026, -0.008]]
  return [...half, [0, 0.002], ...half.slice(1).reverse().map(([u, v]) => [-u, v])]
})()
const PILOT = [[-0.046, 0.012], [-0.04, 0.036], [-0.012, 0.046], [0.026, 0.045], [0.056, 0.034], [0.063, 0.006], [0.052, -0.03], [0.026, -0.055], [-0.004, -0.055], [-0.028, -0.034]]
const SQUARE = [[-0.05, 0.02], [-0.047, 0.041], [-0.02, 0.045], [0.02, 0.046], [0.054, 0.046], [0.064, 0.034], [0.062, 0], [0.056, -0.032], [0.04, -0.042], [0, -0.043], [-0.034, -0.041], [-0.045, -0.028]]

/* A cap: a crown that follows the dome of the head above a tilted rim line, holes for the ears, a curved peak.
   way = 1 wears it forwards, -1 back to front. */
function cap({ dome: [cy, cz, rx, ry, rz], rim, slope, ears, hole, way = 1, peak = 0.15, crown, front, brim, button, mark }) {
  const [c, seam, badge] = [crown, new THREE.Color(crown).multiplyScalar(0.55), new THREE.Color(front)]
  const line = (z) => rim + (z - cz) * slope
  const parts = [
    sculpt({
      prims: [ball(0, cy, cz, rx, ry, rz)], cell: 0.0125, color: c, surface: FABRIC, soft: 0.012,
      clip: (x, y, z) => Math.max(line(z) - y, hole - Math.hypot(Math.abs(x) - ears[0], y - ears[1], (z - ears[2]) * 0.9)),
      paint: (x, y, z, s) => {
        const f = (z - cz) * way
        const a = Math.atan2(x, f)
        const high = (y - line(z)) / (cy + ry - line(z))
        mix(s, front, smooth(0.86, 0.8, Math.abs(a)) * smooth(0.0, 0.03, f))
        /* six panels stitched together, and a band round the edge */
        const panel = Math.abs(((a / TAU) * 6 + 6.5) % 1 - 0.5) * Math.hypot(x, z - cz)
        mix(s, seam, smooth(0.0085, 0.003, panel) * 0.6)
        mix(s, seam, smooth(0.13, 0.1, high) * 0.45)
        if (f > 0) mark(x, y - line(cz + way * rz * 0.93), s)
        else {
          /* the half-moon over the strap */
          const open = Math.hypot(x / 0.062, (y - line(z) - 0.03) / 0.05)
          if (y - line(z) > 0.03) mix(s, badge.clone().multiplyScalar(0.12), smooth(1.05, 0.95, open))
          mix(s, seam, smooth(0.012, 0.007, Math.abs(open - 1.12) * 0.06) * (y - line(z) > 0.024 ? 0.7 : 0))
        }
      },
    }),
    stock(new THREE.SphereGeometry(0.02, 12, 8).scale(1, 0.55, 1).translate(0, cy + ry + 0.004, cz), button, FABRIC),
  ]
  /* where the rim meets the crown, in the direction a */
  const edge = (a) => {
    let r = rz
    for (let i = 0; i < 6; i++) {
      const z = Math.cos(a) * way * r
      const h = Math.min(0.98, Math.abs(rim + z * slope - cy) / ry)
      r = Math.sqrt(1 - h * h) / Math.hypot(Math.sin(a) / rx, Math.cos(a) / rz)
    }
    return r - 0.006
  }
  const [U, V] = [24, 6]
  const sheet = (lift) => {
    const pos = []
    const idx = []
    for (let i = 0; i <= U; i++) {
      const k = (i / U) * 2 - 1
      const a = k * 1.08
      const r = edge(a)
      const reach = peak * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(k), 2.6)), 0.6)
      for (let j = 0; j <= V; j++) {
        const t = j / V
        const x = Math.sin(a) * (r + reach * t * 0.42)
        const f = Math.cos(a) * r + reach * t
        const round = lift * Math.sqrt(Math.max(0, 1 - Math.pow(t, 6)))
        pos.push(x, rim + Math.cos(a) * r * way * slope + 0.004 - t * reach * 0.16 - x * x * 1.7 * t + round, cz + f * way)
        const n = i * (V + 1) + j
        if (i && j) idx.push(...((lift > 0) === (way > 0) ? [n - V - 2, n - V - 1, n - 1, n - V - 1, n, n - 1] : [n - V - 2, n - 1, n - V - 1, n - V - 1, n - 1, n]))
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2))
    g.setIndex(idx)
    g.computeVertexNormals()
    return g
  }
  const dark = new THREE.Color(brim).multiplyScalar(0.4)
  parts.push(stock(sheet(0.007), brim, FABRIC), stock(sheet(-0.007), `#${dark.getHexString()}`, FABRIC))
  for (const g of parts) g.userData.tag = 2
  return parts
}

/* a claw, tooth or spine: a cone standing on [x, y, z] and pointing along dir */
function spike([x, y, z], dir, r, len, color, { sides = 6, flat = 1, surface = [0.3, 0, 0, 0], rigid, bend = 0 } = {}) {
  const g = new THREE.ConeGeometry(r, len, sides, bend ? 4 : 1).scale(flat, 1, 1).translate(0, len / 2, 0)
  const p = g.attributes.position
  if (bend) for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + bend * len * (p.getY(i) / len) ** 2)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir).normalize())).translate(x, y, z)
  if (bend) g.computeVertexNormals()
  g.userData.rigid = rigid
  g.userData.thin = true
  return stock(g, color, surface)
}
/* One feather: a rounded blade with a shaft, from its root along dir; side is the direction of its width.
   paint(t, u, c, under): t runs from root to tip, u from -1 to 1 across. */
function feather(root, dir, side, len, wide, { rigid, bend = 0, paint, slim = 1 }) {
  const D = new THREE.Vector3(...dir).normalize()
  const S = new THREE.Vector3(...side)
  S.addScaledVector(D, -S.dot(D)).normalize()
  const N = new THREE.Vector3().crossVectors(D, S)
  const pos = []
  const nor = []
  const col = []
  const mat = []
  const idx = []
  const c = new THREE.Color()
  const [rows, cols] = [8, 4]
  for (const face of [1, -1]) {
    const base = pos.length / 3
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const t = i / rows
      const u = (j / cols) * 2 - 1
      const w = wide * Math.min(1, 0.25 + t * 3) * Math.pow(Math.max(0, 1 - Math.pow(t, 3.2 * slim)), 0.6)
      const h = bend * len * t * t + (1 - Math.abs(u)) * wide * 0.14 + face * 0.002
      for (const k of ['x', 'y', 'z']) pos.push(root['xyz'.indexOf(k)] + D[k] * len * t + S[k] * w * u + N[k] * h)
      nor.push(...N.clone().multiplyScalar(face).addScaledVector(S, u * 0.35).normalize().toArray())
      paint(t, u, c, face < 0)
      if (Math.abs(u) < 0.1) c.multiplyScalar(0.72)
      col.push(c.r, c.g, c.b)
      mat.push(0.72, 0, 0, 0)
      if (i && j) {
        const n = base + i * (cols + 1) + j
        const [a, b, d, e] = [n - cols - 2, n - cols - 1, n - 1, n]
        idx.push(...(face > 0 ? [a, d, b, b, d, e] : [a, b, d, b, e, d]))
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aMat', new THREE.Float32BufferAttribute(mat, 4))
  g.setIndex(idx)
  g.userData.rigid = rigid
  g.userData.thin = true
  return g
}
/* where a sculpted body begins, coming from behind (or from the front) at a given width and height */
const surfaceAt = (prims, x, y, way = -1) => {
  let z = way * 0.8
  while (Math.abs(z) > 0.01 && Math.min(...prims.map((q) => primDistance(q, x, y, z))) > 0) z -= way * 0.008
  return z
}
/* round spectacles, a slim racing wedge and a heavy six-sided frame */
const ROUND = Array.from({ length: 16 }, (_, i) => [Math.cos(Math.PI - (i / 16) * TAU) * 0.052, Math.sin((i / 16) * TAU) * 0.052])
const WEDGE = [[-0.066, 0.004], [-0.058, 0.018], [-0.02, 0.03], [0.03, 0.04], [0.07, 0.044], [0.078, 0.034], [0.066, 0.004], [0.036, -0.022], [-0.004, -0.032], [-0.044, -0.024]]
const HEX = [[-0.066, 0.0], [-0.056, 0.022], [-0.038, 0.044], [0, 0.047], [0.04, 0.044], [0.058, 0.022], [0.067, 0.0], [0.056, -0.022], [0.038, -0.042], [0, -0.044], [-0.036, -0.042], [-0.055, -0.022]]

/* a foam pad, a heel stop and two broad padded straps over the foot */
const footStrap = (z, trim) => {
  const out = []
  const box = (w, h, d, x, y, dz, color, s) => out.push(stock(new THREE.BoxGeometry(w, h, d).translate(x, y, z + dz), color, s))
  box(0.46, 0.035, 0.26, 0.02, 0.105, 0, '#17181f', RUBBER)
  box(0.035, 0.09, 0.2, -0.2, 0.14, 0, trim, RUBBER)
  for (const [x, y, r] of [[0.02, 0.14, 0.132], [0.16, 0.115, 0.114]]) {
    out.push(stock(new THREE.TorusGeometry(r, 0.026, 8, 22, Math.PI).scale(1, 0.98, 2.5).rotateY(Math.PI / 2).translate(x, y, z), '#1d1f28', FABRIC))
    out.push(stock(new THREE.TorusGeometry(r + 0.008, 0.021, 6, 22, Math.PI).scale(1, 0.98, 1).rotateY(Math.PI / 2).translate(x, y, z), trim, FABRIC))
    for (const k of [-1, 1]) box(0.09, 0.07, 0.022, x, y - 0.005, k * (r + 0.012), '#c9ced8', [0.25, 0.95, 0, 0])
  }
  return out
}

/* the truck under each end of the deck: base plate, kingpin, hanger and a pair of springs */
const truck = (z, trim) => {
  const y = TYRE - RIDE
  const metal = [0.34, 0.85, 0, 0]
  const out = [
    stock(new THREE.BoxGeometry(0.24, 0.035, 0.34).translate(0, 0.004, z), '#8d949e', metal),
    stock(new THREE.CylinderGeometry(0.04, 0.052, 0.1, 12).translate(0, -0.04, z), '#5c636d', metal),
    stock(new THREE.BoxGeometry(0.62, 0.07, 0.1).translate(0, y, z), '#b9c0ca', metal),
    stock(new THREE.BoxGeometry(0.26, 0.1, 0.14).translate(0, y + 0.005, z), '#7a828d', metal),
  ]
  for (const k of [-1, 1]) for (let i = 0; i < 3; i++) out.push(stock(new THREE.TorusGeometry(0.036, 0.011, 6, 12).rotateX(Math.PI / 2).translate(k * 0.17, -0.012 - i * 0.022, z), trim, RUBBER))
  return out
}

/* Two knobbly off-road tyres on one axle, turning together about x. */
const wheelPair = (rim, shine = 0.32) => {
  const parts = []
  const put = (g, color, s) => parts.push(stock(g, color, s))
  const tyre = [[0.14, -0.1], [0.2, -0.122], [0.244, -0.112], [0.262, -0.068], [0.266, 0], [0.262, 0.068], [0.244, 0.112], [0.2, 0.122], [0.14, 0.1]]
  for (const side of [-1, 1]) {
    const x = side * 0.62
    const place = (g) => g.rotateZ(Math.PI / 2).translate(x, 0, 0)
    put(place(new THREE.LatheGeometry(tyre.map(([r, y]) => new THREE.Vector2(r, y)), 22)), '#23211f', RUBBER)
    for (let i = 0; i < 16; i++) for (const [row, turn, r, tall] of [[0, 0, 0.27, 0.052], [-0.068, 0.5, 0.266, 0.05], [0.068, 0.5, 0.266, 0.05], [-0.112, 0, 0.246, 0.03], [0.112, 0, 0.246, 0.03]]) {
      const a = ((i + turn) / 16) * TAU
      put(place(new THREE.BoxGeometry(0.034, tall, 0.058).translate(r, row, 0).rotateY(a)), row ? '#2c2926' : '#35312d', RUBBER)
    }
    /* the coloured rim, with five windows that make the spin easy to see */
    put(place(new THREE.CylinderGeometry(0.15, 0.15, 0.2, 22)), rim, [0.09, 0.25, 0, shine])
    for (const face of [-1, 1]) {
      for (let i = 0; i < 5; i++) put(place(new THREE.CylinderGeometry(0.034, 0.034, 0.012, 9).translate(0.092, face * 0.1, 0).rotateY((i / 5) * TAU)), '#141313', [0.09, 0, 0, 0])
      put(place(new THREE.CylinderGeometry(0.036, 0.042, 0.03, 12).translate(0, face * 0.11, 0)), '#dfe4ea', [0.09, 0.9, 0, 0])
    }
  }
  put(new THREE.CylinderGeometry(0.024, 0.024, 1.1, 8).rotateZ(Math.PI / 2), '#c2c8d0', [0.3, 0.9, 0, 0])
  return mergeGeometries(parts)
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
  const skinLegs = (l1, l2, r, o, paw) => {
    put('pelvis', [sculpt({ prims: [ball(0, 0.02, -0.01, dims.hipW + r * 0.8, r * 1.25, r * 1.25), ...both(ball(dims.hipW, -0.03, -0.01, r, r * 1.1, r * 1.12))], cell: 0.036, color: o.color, surface: SCALES, paint: o.hips })])
    for (const [n, side] of sides) {
      const back = -l2 * o.hock
      put(`thigh${n}`, [sculpt({ prims: side([ball(0, -l1 * 0.32, -0.015, r * 0.98, l1 * 0.66, r * 1.24), limb([0, -l1 * 0.4, 0], [0, -l1, 0.012], r * 0.86, r * 0.6)]), cell: 0.032, color: o.color, surface: SCALES, paint: o.thigh })])
      put(`shin${n}`, [sculpt({ prims: side([limb([0, 0.01, 0.012], [0, -l2 * 0.64, back], r * 0.62, r * (o.slim ?? 0.46)), limb([0, -l2 * 0.64, back], [0, -l2 - 0.05, 0], r * (o.slim ?? 0.46), r * (o.slim ?? 0.46))]), cell: 0.026, color: o.shinColor || o.color, surface: SCALES, paint: o.shin })])
      put(`boot${n}`, paw(side, n === 'L' ? 1 : -1))
    }
  }
  const fang = (x, y, z, len, r = 0.009) => both(limb([x, y, z], [x * 0.96, y + len, z + 0.004], r, 0.002)).map((q) => sculpt({ prims: [q], cell: 0.007, color: '#f1ead8', surface: [0.25, 0, 0, 0] }))

  if (def.id === 'dash') {
    dims = { hipY: 0.88, hipW: 0.118, l1: 0.39, l2: 0.39, ankle: 0.12, shoulder: [0.232, 0.62], elbow: 0.31, wrist: 0.3, palm: 0.075, thumb: 0.04, girth: 0.1, chestY: 0.31, eye: [0.074, 0.125, 0.142, 0.34], ear: [0.128, 0.225, -0.04], tailPts: [[0, 0, 0], [0, -0.09, -0.2], [0, -0.24, -0.5], [0, -0.26, -0.84], [0, -0.08, -1.14], [0, 0.14, -1.28]], headY: 0.93, headZ: 0.045, jaw: [-0.02, 0.07], head: 1, armLen: 0.72, scale: 1.05, tail: [0, 0.04, -0.15], spread: 0.4, side: 0.75 }
    const gold = '#cc9a5c'
    const cream = '#f3ebdc'
    const belly = (x, y, z, s) => mix(s, cream, smooth(0.04, 0.12, z + fuzz(x, y, z) * 0.05) * smooth(0.17, 0.09, Math.abs(x)))
    const shell = [ball(0, 0.04, -0.005, 0.192, 0.19, 0.168), ball(0, 0.3, 0, 0.186, 0.3, 0.166), ball(0, 0.57, 0.01, 0.238, 0.18, 0.2)]
    const folds = (x, y, z) => fuzz(x, y * 1.6, z, 7) * 0.03 + fuzz(x, y, z, 17) * 0.008
    put('torso', [
      /* a close-fitting racing vest with a white flash and a number plate */
      sculpt({ prims: shell, cell: 0.021, grow: 0.024, color: '#0e7fc2', surface: FABRIC, disp: folds, clip: (x, y) => Math.max(0.2 - y, y - 0.68 - Math.abs(x) * 0.1),
        paint: (x, y, z, s) => {
          const slash = y - 0.4 - x * 0.75
          mix(s, '#0a2f52', smooth(0.09, 0.105, Math.abs(slash + 0.09)) * smooth(0.52, 0.5, y))
          mix(s, '#ffffff', smooth(0.05, 0.038, Math.abs(slash)))
          mix(s, '#ffd21a', smooth(0.022, 0.014, Math.abs(slash)))
          mix(s, '#d3142a', smooth(0.022, 0.014, Math.abs(slash - 0.075)))
          if (z < 0) mix(s, '#ffffff', smooth(0.125, 0.112, Math.max(Math.abs(x), Math.abs(y - 0.44))))
          if (z < 0 && Math.abs(y - 0.44) < 0.078) mix(s, '#0a2f52', Math.abs(x + (y - 0.44) * 0.2) < 0.02 ? 1 : 0)
        } }),
      sculpt({ prims: shell, cell: 0.024, grow: 0.034, color: '#0a2f52', surface: KNIT, disp: folds, clip: (x, y) => Math.abs(y - 0.215) - 0.024 }),
      sculpt({ prims: [limb([0, 0.7, 0.012], [0, 0.755, 0.02], 0.142, 0.138)], cell: 0.024, grow: 0.045, color: def.accent, surface: FABRIC, disp: (x, y, z) => fuzz(x, y * 2, z, 13) * 0.03, clip: (x, y, z) => Math.abs(y - 0.735 + z * 0.22) - 0.05 }),
    ], [
      pelt({ prims: [limb([0, 0.64, 0], [0, 0.96, 0.03], 0.138, 0.124, { f: 0.032 })], cell: 0.034, color: gold, comb: [0, -0.9, -0.1], paint: (x, y, z, s) => { mix(s, cream, smooth(0.03, 0.1, z)); s.fur *= smooth(0.6, 0.68, y) } }),
      pelt({ prims: shell.map((q) => ({ ...q, f: 0.03 })), cell: 0.045, color: gold, comb: [0, -0.9, -0.2], paint: (x, y, z, s) => { belly(x, y, z, s); s.fur *= smooth(0.26, 0.18, y) } }),
    ])
    /* a small round head: a domed brow, eyes in shallow sockets, flat cheeks with a ruff, a short broad muzzle */
    const skull = [
      ball(0, 0.118, -0.03, 0.163, 0.148, 0.182, { f: 0.015 }), ...both(ball(0.094, 0.026, 0.016, 0.08, 0.1, 0.098, { f: 0.026 })),
      ...both(ball(0.062, 0.168, 0.112, 0.05, 0.022, 0.034, { f: 0.01, k: 0.05 })), ...both(ball(0.098, 0.064, 0.108, 0.046, 0.032, 0.04, { f: 0.011, k: 0.05 })),
      limb([0, 0.1, 0.09], [0, 0.056, 0.228], 0.07, 0.041, { f: 0.006 }), ball(0, 0.016, 0.196, 0.07, 0.044, 0.06, { f: 0.007 }),
      ...both(ball(0.035, 0.014, 0.236, 0.041, 0.034, 0.044, { f: 0.006, k: 0.022 })),
      ...both(ball(0.083, 0.125, 0.178, 0.036, 0.03, 0.032, { cut: true, k: 0.035 })),
    ]
    const ears = both(ball(0.13, 0.248, -0.035, 0.064, 0.06, 0.026, { f: 0.013, k: 0.04, t: [-0.05, 0.38, -0.5] }), ball(0.136, 0.256, -0.004, 0.038, 0.038, 0.019, { cut: true, k: 0.02, t: [-0.05, 0.38, -0.5] }))
    const face = (x, y, z, s) => {
      /* the markings are in SPOT_GLSL; here only the lips and the length of the hair */
      const ax = Math.abs(x)
      s.fur *= 1 - 0.8 * smooth(0.07, 0.036, Math.hypot(ax - 0.078, y - 0.125)) * smooth(0.07, 0.13, z)
      const lip = smooth(-0.013, -0.02, y + ax * 0.06) * smooth(0.12, 0.17, z) * smooth(0.082, 0.07, ax)
      mix(s, '#120b0a', lip)
      mix(s, '#7a2c34', lip * smooth(0.05, 0.036, ax) * smooth(-0.022, -0.03, y))
      s.fur *= 1 - lip * 0.9
    }
    dims.skull = skull
    put('head', [
      /* the leather of the nose: broad on top, wings around comma-shaped nostrils, a groove down to the lip */
      sculpt({ prims: [ball(0, 0.058, 0.268, 0.027, 0.011, 0.016, { k: 0.02 }), ...both(ball(0.017, 0.048, 0.27, 0.014, 0.012, 0.014, { k: 0.016 })), ball(0, 0.042, 0.274, 0.012, 0.014, 0.013, { k: 0.016 }), limb([0, 0.034, 0.279], [0, 0.002, 0.277], 0.0045, 0.003, { k: 0.01 }),
        ...both(ball(0.0135, 0.046, 0.286, 0.0052, 0.0042, 0.009, { cut: true, k: 0.004 })), ...both(ball(0.022, 0.0435, 0.281, 0.006, 0.0024, 0.009, { cut: true, k: 0.004, t: [0, 0, 0.35] }))], cell: pick(0.0045, 0.0075, 0.0088), color: '#1d1110', surface: [0.3, 0, 3, 0],
        paint: (x, y, z, s) => mix(s, '#4a2c28', smooth(0.05, 0.062, y) * 0.55) }),
      ...fang(0.034, -0.01, 0.254, -0.02, 0.0056),
      ...eyeball(0.076, 0.125, 0.139, 0.0375, 0.32, '#e39a2c'), ...eyeball(-0.076, 0.125, 0.139, 0.0375, -0.32, '#e39a2c'),
      ...whiskers([[0.056, 0.036, 0.228, 0.9, 0.14, 0.1, 0.24], [0.062, 0.01, 0.246, 0.94, -0.02, 0.04, 0.27], [0.064, -0.008, 0.216, 0.9, -0.18, 0.06, 0.24], [0.046, 0.036, 0.256, 0.82, 0.3, 0.18, 0.18], [0.07, 0.19, 0.14, 0.45, 0.75, 0.3, 0.13]], '#fbf6ee'),
      ...shades({ x: 0.196, y: 0.13, z: 0.236 }, { outline: SHIELD, tint: ['#ffb020', '#ff2e88'], metal: '#ffffff', rim: 0.009, arm: 0.012, top: true }),
    ], [pelt({ prims: skull, cell: pick(0.0155, 0.0195, 0.0195), color: gold, comb: [0, -0.3, -1], paint: face })])
    put('ears', [], [
      pelt({ prims: ears, cell: 0.0155, color: gold, comb: [0, 0.7, -0.2], paint: (x, y, z, s) => {
        const a = Math.hypot(Math.abs(x) - 0.13, y - 0.25)
        mix(s, '#17100c', smooth(-0.042, -0.056, z) * smooth(0.2, 0.225, y) * smooth(0.07, 0.05, a))
        mix(s, '#efe4d2', smooth(-0.046, -0.034, z) * smooth(0.058, 0.046, a))
        mix(s, '#8a6656', smooth(-0.046, -0.034, z) * smooth(0.03, 0.008, a) * 0.7)
      } }),
    ])
    put('jaw', [
      sculpt({ prims: [ball(0, -0.024, 0.13, 0.023, 0.0095, 0.07), ball(0, -0.025, 0.182, 0.019, 0.0085, 0.02)], cell: 0.0095, color: '#c95a66', surface: WET, paint: (x, y, z, q) => mix(q, '#a83c4c', smooth(0.006, 0.001, Math.abs(x)) * 0.7) }),
      ...fang(0.025, -0.02, 0.232, 0.016, 0.005),
    ], [
      pelt({ prims: [limb([0, -0.036, 0.05], [0, -0.041, 0.205], 0.074, 0.037, { f: 0.009 }), ball(0, -0.035, 0.228, 0.034, 0.028, 0.027, { f: 0.007, k: 0.03 })], cell: pick(0.0135, 0.017, 0.017), color: cream, comb: [0, -0.6, -0.8], clip: (x, y, z) => y + 0.011 - Math.abs(x) * 0.12 - Math.max(0, 0.085 - z) * 2, paint: (x, y, z, q) => { const rim = smooth(-0.019, -0.013, y - Math.abs(x) * 0.12) * smooth(0.06, 0.1, z); mix(q, '#120b0a', rim); q.fur *= 1 - rim } }),
    ])
    const inside = (x, y, z, q) => mix(q, cream, smooth(0.045, 0.1, z + fuzz(x, y, z) * 0.04) * 0.85)
    hindLegs(0.39, 0.39, 0.118, { color: gold, fur: 0.028, hock: 0.28, hips: belly, thigh: inside, shin: undefined }, hindPaw('#dba558', '#1c1412', 1.05))
    for (const [s, side] of sides) {
      const coat = { f: 0.028 }
      const pads = [-0.042, -0.014, 0.015, 0.043]
      const paw = side([ball(0, -0.34, 0.01, 0.055, 0.066, 0.065, { f: 0.016 }), ...pads.map((z) => limb([0, -0.365, z], [-0.012, -0.442, z * 1.12 + 0.01], 0.024, 0.02, { f: 0.011, k: 0.02 }))])
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.03, 0, 0.1, 0.115, 0.105, coat), limb([0, 0, 0], [0, -0.31, 0], 0.09, 0.066, coat)], cell: 0.034, color: gold, comb: [0, -1, -0.2] })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.2, 0], [0, -0.25, 0], 0.056, 0.054)], cell: 0.021, grow: 0.032, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.225) - 0.026 }),
        sculpt({ prims: side(pads.map((z) => limb([-0.012, -0.452, z * 1.12 + 0.012], [-0.026, -0.484, z * 1.15 + 0.02], 0.008, 0.003))), cell: 0.008, color: '#1c1412', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.29, 0], 0.068, 0.05, coat), ...paw], cell: 0.025, color: gold })])
    }
    /* a long rudder of a tail: spots, then rings, then a white tuft */
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.05, 0.052, 0.05, 0.052, 0.06, 0.045], { f: 0.05 }), cell: 0.036, color: gold, comb: [0, -0.1, -1], paint: (x, y, z, s) => {
      const end = smooth(-0.72, -0.78, z)
      mix(s, '#e8c48c', end * 0.8)
      mix(s, '#120b08', end * smooth(-0.1, 0.35, Math.sin(z * 46)))
      mix(s, '#fbf7ef', smooth(-1.2, -1.25, z))
    } })])
  }

  if (def.id === 'rusty') {
    dims = { hipY: 0.7, hipW: 0.155, l1: 0.3, l2: 0.3, ankle: 0.12, shoulder: [0.29, 0.6], elbow: 0.28, wrist: 0.27, palm: 0.07, thumb: 0.05, girth: 0.125, chestY: 0.3, eye: [0.108, 0.128, 0.219, 0.42], ear: [0.19, 0.25, -0.03], tailPts: [[0, 0, 0], [0, -0.012, -0.03], [0, -0.026, -0.06], [0, -0.04, -0.088], [0, -0.054, -0.112], [0, -0.066, -0.132]], headY: 0.83, headZ: 0.03, jaw: [-0.03, 0.12], head: 0.93, armLen: 0.68, scale: 1.14, tail: [0, 0.03, -0.27], spread: 0.43, side: 0.86 }
    const white = '#f7f3e9'
    const black = '#17161a'
    const f = { f: 0.075 }
    const trunk = [ball(0, 0.07, 0, 0.31, 0.235, 0.285, f), ball(0, 0.27, 0.055, 0.362, 0.3, 0.342, f), ball(0, 0.56, 0, 0.285, 0.19, 0.225, f), limb([0, 0.64, 0], [0, 0.86, 0.02], 0.19, 0.175, f)]
    put('torso', [
      sculpt({ prims: trunk, cell: 0.023, grow: 0.062, color: '#1a8a3a', surface: FABRIC, soft: 0.02,
        clip: (x, y, z) => Math.max(0.17 - y, y - 0.64 - Math.abs(x) * 0.1, z > 0 ? 0.125 + (0.6 - y) * 0.16 - Math.abs(x) : -1), disp: (x, y, z) => fuzz(x, y * 1.5, z, 7) * 0.05 + fuzz(x, y, z, 11) * 0.014,
        /* a handwoven vest: rows of diamonds between striped bands */
        paint: (x, y, z, s) => {
          const u = Math.atan2(x, z) * 2.86
          const row = y * 7.6
          const d = Math.abs(u - Math.floor(u) - 0.5) + Math.abs(row - Math.floor(row) - 0.5)
          mix(s, '#c8201e', smooth(0.44, 0.4, d))
          mix(s, '#ffd21a', smooth(0.07, 0.04, Math.abs(d - 0.36)))
          mix(s, '#ffffff', smooth(0.13, 0.09, d))
          /* piping along the open edges and the hem */
          if (z > 0) mix(s, '#ffd21a', smooth(0.024, 0.014, Math.abs(x) - 0.125 - (0.6 - y) * 0.16))
          mix(s, '#ffd21a', smooth(0.03, 0.02, y - 0.17))
        } }),
      sculpt({ prims: [limb([0, 0.68, 0], [0, 0.73, 0.01], 0.2, 0.205)], cell: 0.028, grow: 0.05, color: '#d3142a', surface: FABRIC, clip: (x, y, z) => Math.abs(y - 0.715 + z * 0.12) - 0.045, disp: (x, y, z) => fuzz(x, y * 2, z, 13) * 0.03 }),
    ], [pelt({ prims: trunk, cell: 0.05, color: white, paint: (x, y, z, s) => {
      /* a black yoke across the shoulders, everything below it white */
      const n = fuzz(x, y, z, 9) * 0.08
      mix(s, '#e3d8c2', smooth(0.05, 0.75, fuzz(x, y, z, 5) + 0.35) * 0.3)
      mix(s, black, smooth(0.47, 0.51, y + n + Math.abs(x) * 0.12) * smooth(0.8, 0.77, y + n))
    } })])
    const skull = [
      ball(0, 0.13, -0.01, 0.272, 0.232, 0.245, { c: white, f: 0.062 }), ...both(ball(0.18, 0.02, 0.045, 0.142, 0.142, 0.142, { c: white, f: 0.066 })),
      ball(0, 0.014, 0.222, 0.106, 0.076, 0.114, { c: white, f: 0.02 }), limb([0, 0.09, 0.15], [0, 0.058, 0.288], 0.09, 0.056, { c: white, f: 0.022 }),
    ]
    const ear = both(ball(0.215, 0.325, -0.035, 0.092, 0.092, 0.046, { c: black, f: 0.042, k: 0.04, t: [0, 0.35, -0.3] }))
    dims.skull = skull
    put('head', [
      sculpt({ prims: [ball(0, 0.05, 0.335, 0.036, 0.027, 0.026), ball(0, 0.028, 0.333, 0.012, 0.024, 0.014), ...both(ball(0.017, 0.045, 0.361, 0.0075, 0.0065, 0.011, { cut: true, k: 0.005 }))], cell: 0.0088, color: '#0d0a0b', surface: WET }),
      ...fang(0.034, -0.028, 0.288, -0.034, 0.007),
      ...eyeball(0.108, 0.128, 0.22, 0.037, 0.42, '#6b3a14'), ...eyeball(-0.108, 0.128, 0.22, 0.037, -0.42, '#6b3a14'),
      ...cap({ dome: [0.15, -0.01, 0.318, 0.292, 0.302], rim: 0.27, slope: 0.2, ears: [0.225, 0.35, -0.035], hole: 0.112, way: -1, peak: 0.17, crown: '#d3142a', front: '#17161a', brim: '#17161a', button: '#9dff2e',
        mark: (x, y, s) => {
          /* a little flame */
          const h = (y - 0.045) / 0.1
          mix(s, '#ff8a1f', smooth(0.006, -0.004, Math.abs(x + Math.sin(h * 5) * 0.008) - 0.036 * Math.sqrt(Math.max(0, h * 3)) * (1 - h)) * (h > 0 && h < 1 ? 1 : 0))
          mix(s, '#ffe11a', smooth(0.005, -0.004, Math.abs(x) - 0.018 * Math.sqrt(Math.max(0, h * 4)) * (1 - h * 1.7)) * (h > 0 && h < 0.58 ? 1 : 0))
        } }),
    ], [
      pelt({ prims: skull, cell: 0.026, soft: 0.02, comb: [0, -0.35, -0.9], paint: (x, y, z, s) => {
        const ax = Math.abs(x)
        const n = fuzz(x, y, z, 24) * 0.03
        mix(s, '#e3d8c2', smooth(0.0, -0.12, y) * 0.35)
        /* patches that droop outwards round the eyes */
        const [dx, dy] = [ax - 0.122, y - 0.112]
        const patch = Math.hypot((dx * 0.62 - dy * 0.78) / 0.088, (dx * 0.78 + dy * 0.62) / 0.06) + n * 2.5
        mix(s, black, smooth(1.08, 0.92, patch) * smooth(0.06, 0.12, z))
        s.fur *= 1 - 0.75 * smooth(0.1, 0.05, Math.hypot(ax - 0.108, y - 0.128)) * smooth(0.1, 0.18, z)
        const roof = smooth(-0.03, -0.044, y) * smooth(0.17, 0.2, z) * smooth(0.075, 0.06, ax)
        mix(s, '#4a1a1c', roof)
        s.fur *= 1 - roof
      } }),
    ])
    put('ears', [], [
      pelt({ prims: ear, cell: 0.024, comb: [0, 0.6, -0.3], paint: (x, y, z, s) => { s.col.multiplyScalar(0.85 + fuzz(x, y, z, 18) * 0.4) } }),
    ])
    put('jaw', [sculpt({ prims: [limb([0, -0.028, 0.15], [0, -0.032, 0.285], 0.032, 0.022, {}), ball(0, -0.03, 0.29, 0.024, 0.01, 0.022)], cell: 0.011, color: '#d9606c', surface: WET }), ...fang(0.03, -0.048, 0.292, 0.03, 0.0065)], [
      pelt({ prims: [limb([0, -0.05, 0.1], [0, -0.06, 0.275], 0.066, 0.036, { f: 0.018 })], cell: 0.017, color: white, comb: [0, -0.5, -0.8], paint: (x, y, z, q) => { const rim = smooth(-0.045, -0.034, y) * smooth(0.15, 0.2, z); mix(q, '#17110f', rim); q.fur *= 1 - rim } }),
    ])
    const ink = (x, y, z, q) => q.col.multiplyScalar(0.8 + fuzz(x, y, z, 18) * 0.5)
    hindLegs(0.3, 0.3, 0.155, { color: black, fur: 0.05, hock: 0.2, hips: (x, y, z, q) => mix(q, white, smooth(-0.1, -0.04, y + fuzz(x, y, z, 9) * 0.05)), thigh: ink, shin: ink }, hindPaw(black, '#6a645c', 1.28))
    for (const [s, side] of sides) {
      const dark = { f: 0.055, c: black }
      const paw = side([ball(0, -0.31, 0.012, 0.074, 0.08, 0.086, { ...dark, f: 0.03 }), ...[-0.045, -0.015, 0.018, 0.048].map((z) => limb([0, -0.33, z], [0, -0.4, z * 1.15 + 0.012], 0.026, 0.021, { ...dark, f: 0.02, k: 0.02 }))])
      put(`arm${s}`, [], [pelt({ prims: [limb([0, 0, 0], [0, -0.28, 0], 0.128, 0.1, dark)], cell: 0.036, color: black, paint: ink })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.19, 0], [0, -0.23, 0], 0.086, 0.086)], cell: 0.024, grow: 0.045, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.21) - 0.03 }),
        sculpt({ prims: side([-0.045, -0.015, 0.018, 0.048].map((z) => limb([0, -0.415, z * 1.15 + 0.014], [-0.012, -0.452, z * 1.2 + 0.022], 0.009, 0.003))), cell: 0.008, color: '#6a645c', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.26, 0], 0.102, 0.08, dark), ...paw], cell: 0.03, color: black, paint: ink })])
    }
    /* no more than a white tuft */
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.072, 0.078, 0.078, 0.072, 0.06, 0.042], { f: 0.055 }), cell: 0.034, color: white, comb: [0, -0.5, -0.8] })])
  }

  if (def.id === 'blaze') {
    dims = { hipY: 0.87, hipW: 0.138, l1: 0.385, l2: 0.385, ankle: 0.12, shoulder: [0.3, 0.64], elbow: 0.32, wrist: 0.3, palm: 0.085, thumb: 0.04, girth: 0.13, chestY: 0.32, eye: [0.074, 0.12, 0.168, 0.3], ear: [0.112, 0.245, -0.055], tailPts: [[0, 0, 0], [0, -0.1, -0.13], [0, -0.28, -0.24], [0, -0.48, -0.31], [0, -0.66, -0.35], [0, -0.78, -0.36]], headY: 0.96, headZ: 0.09, jaw: [-0.02, 0.1], head: 1.02, armLen: 0.76, scale: 1.09, tail: [0, 0.05, -0.17], spread: 0.4, side: 0.82 }
    const back = '#5b554f'
    const flank = '#a08d74'
    const pale = '#dcd3c2'
    /* grizzled: dark and light hairs mixed, black along the spine, tan on the flanks, pale below */
    const coatOf = (x, y, z, s) => {
      const n = fuzz(x, y, z, 11) * 0.1
      const grain = fuzz(x, y, z, 42)
      mix(s, '#24211f', smooth(-0.05, -0.17, z + n) * smooth(0.22, 0.08, Math.abs(x)) * 0.85)
      mix(s, flank, smooth(-0.04, 0.05, z + n) * 0.8)
      mix(s, pale, smooth(0.05, 0.12, z + n))
      s.col.multiplyScalar(1 + grain * 0.55)
    }
    const shell = [ball(0, 0.04, 0, 0.225, 0.2, 0.19), ball(0, 0.32, 0, 0.245, 0.3, 0.2), ball(0, 0.6, 0, 0.31, 0.185, 0.225)]
    const folds = (x, y, z) => fuzz(x, y * 1.5, z, 6) * 0.045 + fuzz(x, y, z, 15) * 0.014
    put('torso', [
      sculpt({ prims: shell, cell: 0.021, grow: 0.028, color: '#4a2f9e', surface: SHELL, disp: folds, clip: (x, y) => Math.max(0.16 - y, y - 0.66 - Math.abs(x) * 0.1),
        paint: (x, y, z, s) => {
          mix(s, '#17141f', smooth(-0.008, 0.008, y - 0.48 - Math.abs(x) * 0.25))
          /* the zigzags of a t'nalak cloth */
          const u = Math.atan2(x, z) * 3.5
          const zig = Math.abs(u - Math.floor(u) - 0.5) * 0.075
          mix(s, '#e8dcc0', smooth(0.012, 0.005, Math.abs(y - 0.235 - zig)))
          mix(s, '#d3142a', smooth(0.012, 0.005, Math.abs(y - 0.275 - zig)))
          mix(s, '#e8dcc0', smooth(0.012, 0.005, Math.abs(y - 0.315 - zig)))
          if (z > 0) mix(s, '#0c0d13', smooth(0.022, 0.012, Math.abs(x)))
          if (z > 0 && Math.abs(y - 0.27) < 0.012 && Math.abs(Math.abs(x) - 0.13) < 0.06) mix(s, '#0c0d13', 1)
        } }),
      sculpt({ prims: shell, cell: 0.024, grow: 0.044, color: def.accent, surface: REFLECT, disp: folds, clip: (x, y) => Math.abs(y - 0.4 - Math.abs(x) * 0.25) - 0.02 }),
      sculpt({ prims: shell, cell: 0.026, grow: 0.036, color: '#17141f', surface: FABRIC, disp: folds, clip: (x, y) => Math.abs(y - 0.175) - 0.026 }),
    ], [
      /* the heavy mane of a wolf spilling over the vest, and the coat below it */
      pelt({ prims: [ball(0, 0.7, 0.01, 0.27, 0.14, 0.215, { f: 0.13 }), limb([0, 0.7, 0], [0, 0.97, 0.07], 0.195, 0.175, { f: 0.115 })], cell: 0.045, color: back, comb: [0, -0.95, -0.05], paint: (x, y, z, s) => { coatOf(x, y, z - 0.03, s); s.fur *= smooth(0.58, 0.68, y) } }),
      pelt({ prims: shell.map((q) => ({ ...q, f: 0.06 })), cell: 0.05, color: back, comb: [0, -0.9, -0.2], paint: (x, y, z, s) => { coatOf(x, y, z, s); s.fur *= smooth(0.22, 0.14, y) } }),
    ])
    /* a broad flat skull, a long heavy muzzle and cheeks framed by a ruff */
    const skull = [
      ball(0, 0.12, -0.03, 0.186, 0.155, 0.21, { f: 0.045 }), ...both(ball(0.128, 0.0, -0.02, 0.115, 0.15, 0.125, { f: 0.1 })),
      limb([0, 0.075, 0.12], [0, 0.035, 0.4], 0.108, 0.066, { f: 0.017 }), ...both(ball(0.038, 0.01, 0.355, 0.038, 0.038, 0.06, { f: 0.012, k: 0.03 })),
      limb([-0.06, 0.158, 0.13], [0.06, 0.158, 0.13], 0.042, 0.042, { f: 0.022 }),
    ]
    const ears = both(ball(0.118, 0.3, -0.055, 0.076, 0.125, 0.036, { f: 0.034, k: 0.045, t: [-0.08, 0.32, -0.24] }), limb([0.128, 0.33, -0.06], [0.163, 0.47, -0.064], 0.038, 0.01, { f: 0.022, k: 0.05 }))
    const mask = (x, y, z, s) => {
      const ax = Math.abs(x)
      const n = fuzz(x, y, z, 22) * 0.04
      const grain = fuzz(x, y, z, 48)
      /* grey-brown crown fading through tan to pale cheeks and throat */
      mix(s, flank, smooth(0.13, 0.05, y + n) * 0.9)
      mix(s, pale, Math.max(smooth(0.045, -0.02, y + n - ax * 0.12), smooth(0.03, -0.06, y + n) * smooth(0.12, 0.2, ax)))
      mix(s, '#2d2825', smooth(0.036, 0.014, ax + n * 0.5) * smooth(0.1, 0.13, y) * smooth(0.02, 0.1, z) * 0.7)
      mix(s, '#7d654b', smooth(0.05, 0.026, ax) * smooth(0.05, 0.072, y) * smooth(0.17, 0.24, z) * 0.85)
      mix(s, pale, smooth(0.034, 0.016, Math.hypot(ax - 0.07, (y - 0.18) * 1.5) + n * 0.6) * smooth(0.06, 0.12, z) * 0.28)
      /* dark rims slanting out from the eyes */
      mix(s, '#1b1614', smooth(0.044, 0.032, Math.hypot((ax - 0.078) * 0.8, y - 0.122 - (ax - 0.074) * 0.45)) * smooth(0.09, 0.14, z) * 0.85)
      s.col.multiplyScalar(1 + grain * 0.5)
      s.fur *= 1 - 0.75 * smooth(0.066, 0.04, Math.hypot(ax - 0.074, y - 0.122)) * smooth(0.08, 0.14, z)
      const lip = smooth(0.0, -0.018, y + ax * 0.12) * smooth(0.18, 0.24, z)
      mix(s, '#0f0b0c', lip)
      mix(s, '#7a2c34', lip * smooth(0.058, 0.042, ax) * smooth(-0.02, -0.032, y))
      s.fur *= 1 - lip * 0.9
      const dots = z > 0.27 && y > 0.005 && y < 0.05 ? smooth(0.4, 0.8, Math.sin(z * 190) * Math.sin(y * 260)) * smooth(0.03, 0.05, ax) : 0
      mix(s, '#544a43', dots * 0.6)
    }
    dims.skull = skull
    put('head', [
      sculpt({ prims: [ball(0, 0.075, 0.462, 0.041, 0.032, 0.03), ball(0, 0.048, 0.458, 0.013, 0.026, 0.017), ...both(ball(0.02, 0.071, 0.492, 0.009, 0.0075, 0.013, { cut: true, k: 0.004 }))], cell: 0.0098, color: '#0b0a0c', surface: WET }),
      ...fang(0.043, -0.012, 0.398, -0.058, 0.0105), ...fang(0.018, -0.014, 0.425, -0.02, 0.0065),
      ...eyeball(0.074, 0.12, 0.176, 0.036, 0.3, '#ffbe2e', '#0c0a0b', 0.9), ...eyeball(-0.074, 0.12, 0.176, 0.036, -0.3, '#ffbe2e', '#0c0a0b', 0.9),
      ...whiskers([[0.055, 0.036, 0.34, 0.88, 0.1, 0.1, 0.22], [0.058, 0.02, 0.33, 0.92, -0.04, 0.02, 0.24], [0.058, 0.006, 0.34, 0.88, -0.2, 0.08, 0.2], [0.048, 0.042, 0.37, 0.8, 0.28, 0.2, 0.15]], '#1d1b1c'),
      ...shades({ x: 0.23, y: 0.128, z: 0.268 }, { eye: 0.088, outline: PILOT, tint: ['#3a6cff', '#241046'], metal: '#e8b93a', surface: [0.22, 0.9, 0, 0], rim: 0.0062, arm: 0.0065, bridge: [[0.05, 0.036, 0.0055], [0.044, 0.014, 0.005]] }),
    ], [pelt({ prims: skull, cell: 0.025, color: back, comb: [0, -0.35, -1], paint: mask })])
    put('ears', [], [
      pelt({ prims: ears, cell: 0.022, color: '#4d443c', comb: [0, 0.8, -0.2], paint: (x, y, z, s) => { mix(s, '#1f1a18', smooth(0.4, 0.46, y) * 0.8); mix(s, '#c9b9a2', smooth(-0.046, -0.028, z + (y - 0.33) * 0.05) * smooth(0.42, 0.35, y) * smooth(0.05, 0.03, Math.abs(Math.abs(x) - 0.128))) } }),
    ])
    put('jaw', [
      sculpt({ prims: [ball(0, -0.018, 0.27, 0.036, 0.014, 0.125), ball(0, -0.022, 0.385, 0.027, 0.012, 0.03)], cell: 0.0115, color: '#cf5b68', surface: WET, paint: (x, y, z, q) => mix(q, '#9a3444', smooth(0.006, 0.001, Math.abs(x)) * 0.7) }),
      ...fang(0.034, -0.03, 0.382, 0.046, 0.009), ...fang(0.014, -0.03, 0.4, 0.016, 0.006),
    ], [
      pelt({ prims: [limb([0, -0.052, 0.08], [0, -0.054, 0.362], 0.08, 0.04, { f: 0.022 })], cell: 0.018, color: pale, comb: [0, -0.6, -0.8], paint: (x, y, z, q) => { const rim = smooth(-0.038, -0.026, y) * smooth(0.14, 0.2, z); mix(q, '#0f0b0c', rim); q.fur *= 1 - rim } }),
    ])
    const leg = (from) => (x, y, z, q) => { mix(q, flank, smooth(-0.03, 0.06, z + fuzz(x, y, z) * 0.08)); mix(q, '#c2b296', smooth(from, from - 0.16, y + fuzz(x, y, z, 9) * 0.1) * 0.9); q.col.multiplyScalar(1 + fuzz(x, y, z, 42) * 0.5) }
    hindLegs(0.385, 0.385, 0.138, { color: back, fur: 0.055, hock: 0.27, hips: coatOf, thigh: leg(-0.2), shin: leg(0.06) }, hindPaw('#c2b296', '#1c1a1c', 1.22))
    for (const [s, side] of sides) {
      const coat = { f: 0.058 }
      const pads = [-0.047, -0.016, 0.017, 0.048]
      const paw = side([ball(0, -0.345, 0.01, 0.064, 0.074, 0.075, { f: 0.024 }), ...pads.map((z) => limb([0, -0.37, z], [-0.012, -0.452, z * 1.12 + 0.01], 0.028, 0.024, { f: 0.016, k: 0.02 }))])
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.03, 0, 0.13, 0.135, 0.13, coat), limb([0, 0, 0], [0, -0.32, 0], 0.115, 0.082, coat)], cell: 0.038, color: back, comb: [0, -1, -0.2], paint: leg(-0.16) })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.21, 0], [0, -0.25, 0], 0.068, 0.068)], cell: 0.022, grow: 0.044, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.23) - 0.024 }),
        sculpt({ prims: side(pads.map((z) => limb([-0.012, -0.464, z * 1.12 + 0.012], [-0.028, -0.504, z * 1.15 + 0.022], 0.0105, 0.003))), cell: 0.0085, color: '#1c1a1c', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.29, 0], 0.083, 0.06, coat), ...paw], cell: 0.027, color: flank, paint: leg(0.04) })])
    }
    /* a heavy brush that hangs straight down, black at the tip */
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.055, 0.085, 0.105, 0.105, 0.08, 0.035], { f: 0.12 }), cell: 0.045, color: back, comb: [0, -1, -0.15], paint: (x, y, z, s) => { mix(s, flank, smooth(-0.02, 0.06, z + 0.3 + y * 0.1) * 0.5); mix(s, '#171412', smooth(-0.6, -0.7, y)); s.col.multiplyScalar(1 + fuzz(x, y, z, 30) * 0.5) } })])
  }

  if (def.id === 'coby') {
    dims = { hipY: 0.82, hipW: 0.118, l1: 0.36, l2: 0.36, ankle: 0.12, shoulder: [0.24, 0.6], elbow: 0.31, wrist: 0.29, palm: 0.08, thumb: 0.04, girth: 0.105, chestY: 0.31, eye: [0.074, 0.12, 0.168, 0.3], ear: [0.112, 0.225, -0.045], tailPts: [[0, 0, 0], [0, 0.055, -0.05], [0, 0.115, -0.088], [0, 0.175, -0.108], [0, 0.23, -0.112], [0, 0.275, -0.104]], headY: 0.92, headZ: 0.07, jaw: [-0.02, 0.1], head: 1.02, armLen: 0.74, scale: 1.08, tail: [0, 0.06, -0.15], spread: 0.36, side: 0.8 }
    const white = '#fbf8f0'
    const tan = '#b8682a'
    /* white all over, with one tan saddle above the tail */
    const coatOf = (x, y, z, s) => {
      const n = fuzz(x, y, z, 9) * 0.1
      mix(s, '#dccfba', smooth(0.0, 0.7, fuzz(x, y, z, 5) + 0.3) * 0.22)
      const saddle = Math.hypot(x * 0.9 - 0.03, (y - 0.12) * 0.62) + n * 0.6
      const behind = smooth(0.02, -0.06, z)
      mix(s, tan, smooth(0.165, 0.145, saddle) * behind)
      s.col.multiplyScalar(1 + fuzz(x, y, z, 42) * 0.14)
    }
    const shell = [ball(0, 0.04, 0, 0.19, 0.19, 0.17), ball(0, 0.3, 0, 0.2, 0.3, 0.176), ball(0, 0.57, 0, 0.25, 0.18, 0.2)]
    const folds = (x, y, z) => fuzz(x, y * 1.5, z, 6) * 0.035 + fuzz(x, y, z, 15) * 0.01
    put('torso', [
      /* a basketball jersey: blue over red, white piping, the sun on the chest and a number behind */
      sculpt({ prims: shell, cell: 0.0165, grow: 0.026, color: '#0a3fa8', surface: FABRIC, disp: folds, clip: (x, y) => Math.max(0.13 - y, y - 0.66 - Math.abs(x) * 0.1),
        paint: (x, y, z, q) => {
          const cutline = y - 0.33 - Math.abs(x) * 0.35
          mix(q, '#d3142a', smooth(0.006, -0.006, cutline))
          mix(q, '#ffffff', smooth(0.021, 0.011, Math.abs(cutline)))
          if (z > 0) {
            const [a, d] = [Math.atan2(y - 0.505, x), Math.hypot(x, y - 0.505)]
            mix(q, '#ffd21a', Math.max(smooth(0.05, 0.04, d), smooth(0.098, 0.088, d) * smooth(0.3, 0.6, Math.cos(a * 8))))
          } else {
            const one = Math.max(Math.abs(Math.abs(x) - 0.055) - 0.017, Math.abs(y - 0.45) - 0.085)
            const foot = Math.max(Math.abs(x + 0.055) - 0.045, Math.abs(y - 0.375) - 0.014)
            mix(q, '#ffd21a', smooth(0.005, -0.005, Math.min(one, foot)))
          }
          mix(q, '#ffd21a', smooth(0.014, 0.006, Math.abs(y - 0.155)))
        } }),
      /* a red kerchief knotted round the neck, its corner hanging over the chest */
      sculpt({ prims: [limb([0, 0.7, 0.01], [0, 0.75, 0.02], 0.15, 0.145), ball(0, 0.64, 0.17, 0.085, 0.085, 0.03, { k: 0.05 })], cell: 0.02, grow: 0.04, color: '#d3142a', surface: FABRIC, disp: (x, y, z) => fuzz(x, y * 2, z, 13) * 0.03, clip: (x, y, z) => (z > 0.1 && y < 0.7 ? Math.abs(x) - (y - 0.55) * 0.9 : Math.abs(y - 0.735 + z * 0.22) - 0.055),
        paint: (x, y, z, q) => mix(q, '#ffffff', smooth(0.55, 0.8, Math.sin(x * 105) * Math.sin(y * 105 + 1) * Math.cos(z * 60)) * 0.9) }),
    ], [
      pelt({ prims: [ball(0, 0.68, 0.01, 0.2, 0.11, 0.17, { f: 0.02 }), limb([0, 0.68, 0], [0, 0.95, 0.055], 0.152, 0.142, { f: 0.02 })], cell: 0.033, color: white, comb: [0, -0.95, -0.05], paint: (x, y, z, q) => { coatOf(x, y, z - 0.03, q); q.fur *= smooth(0.58, 0.68, y) } }),
      pelt({ prims: shell.map((q) => ({ ...q, f: 0.018 })), cell: 0.042, color: white, comb: [0, -0.9, -0.2], paint: (x, y, z, q) => { coatOf(x, y, z, q); q.fur *= smooth(0.2, 0.12, y) } }),
    ])
    /* a clean wedge of a head with a square white muzzle, and button ears that fold forward */
    const skull = [
      ball(0, 0.12, -0.03, 0.176, 0.15, 0.19, { f: 0.012 }), ...both(ball(0.104, 0.005, 0.01, 0.088, 0.112, 0.11, { f: 0.014 })),
      limb([0, 0.068, 0.12], [0, 0.036, 0.35], 0.1, 0.069, { f: 0.009 }), ...both(ball(0.038, 0.01, 0.325, 0.04, 0.041, 0.058, { f: 0.008, k: 0.03 })),
      limb([-0.055, 0.162, 0.125], [0.055, 0.162, 0.125], 0.04, 0.04, { f: 0.014 }),
    ]
    const ears = both(
      ball(0.142, 0.232, -0.05, 0.05, 0.046, 0.05, { f: 0.009, k: 0.035 }),
      ball(0.184, 0.196, -0.006, 0.022, 0.07, 0.064, { f: 0.008, k: 0.03, t: [0.35, 0, 0.3] }),
      limb([0.196, 0.16, 0.018], [0.206, 0.075, 0.062], 0.03, 0.009, { f: 0.007, k: 0.035 }),
    )
    const mask = (x, y, z, s) => {
      const ax = Math.abs(x)
      const n = fuzz(x, y, z, 14) * 0.03
      mix(s, '#e2d6c2', smooth(-0.02, -0.12, y) * 0.35)
      /* a patch over each eye and ear, a white blaze running up between them and widening to the muzzle */
      const blaze = 0.03 + smooth(0.13, 0.24, z) * 0.12 + smooth(0.2, 0.28, y) * 0.012
      const low = x > 0 ? 0.0 : 0.03
      const patch = smooth(-0.007, 0.007, ax + n - blaze) * smooth(low - 0.014, low + 0.014, y + n + smooth(0.02, -0.16, z) * 0.02) * smooth(-0.19, -0.15, z + n)
      mix(s, tan, patch)
      mix(s, '#d18a45', patch * smooth(0.06, 0.02, y - low) * 0.5)
      mix(s, '#14100f', smooth(0.043, 0.034, Math.hypot((ax - 0.076) * 0.85, y - 0.122 - (ax - 0.074) * 0.3)) * smooth(0.09, 0.14, z) * smooth(0.225, 0.195, z) * smooth(0.03, 0.05, ax) * 0.9)
      s.col.multiplyScalar(1 + fuzz(x, y, z, 48) * 0.14)
      s.fur *= 1 - 0.75 * smooth(0.066, 0.04, Math.hypot(ax - 0.074, y - 0.122)) * smooth(0.08, 0.14, z)
      const lip = smooth(-0.006, -0.02, y + ax * 0.12) * smooth(0.18, 0.24, z)
      mix(s, '#1a1212', lip)
      mix(s, '#7a2c34', lip * smooth(0.058, 0.042, ax) * smooth(-0.02, -0.032, y))
      s.fur *= 1 - lip * 0.9
      const dots = z > 0.27 && y > 0.005 && y < 0.05 ? smooth(0.4, 0.8, Math.sin(z * 190) * Math.sin(y * 260)) * smooth(0.03, 0.05, ax) : 0
      mix(s, '#8a7a6c', dots * 0.5)
    }
    dims.skull = skull
    put('head', [
      sculpt({ prims: [ball(0, 0.075, 0.42, 0.041, 0.032, 0.03), ball(0, 0.048, 0.416, 0.013, 0.026, 0.017), ...both(ball(0.02, 0.071, 0.45, 0.009, 0.0075, 0.013, { cut: true, k: 0.004 }))], cell: 0.0098, color: '#0b0a0c', surface: WET }),
      ...fang(0.04, -0.012, 0.36, -0.036, 0.008), ...fang(0.018, -0.014, 0.385, -0.014, 0.0065),
      ...eyeball(0.074, 0.12, 0.176, 0.038, 0.3, '#54280c', '#0c0a0b', 0.95), ...eyeball(-0.074, 0.12, 0.176, 0.038, -0.3, '#54280c', '#0c0a0b', 0.95),
      ...whiskers([[0.055, 0.036, 0.34, 0.88, 0.1, 0.1, 0.22], [0.058, 0.02, 0.33, 0.92, -0.04, 0.02, 0.24], [0.058, 0.006, 0.34, 0.88, -0.2, 0.08, 0.2], [0.048, 0.042, 0.37, 0.8, 0.28, 0.2, 0.15]], '#1d1b1c'),
      ...cap({ dome: [0.14, -0.03, 0.203, 0.185, 0.222], rim: 0.208, slope: 0.2, ears: [0.158, 0.215, -0.03], hole: 0.076, way: 1, peak: 0.15, crown: '#0a3fa8', front: '#ffffff', brim: '#d3142a', button: '#ffd21a',
        mark: (x, y, s) => {
          const [a, d] = [Math.atan2(y - 0.045, x), Math.hypot(x, y - 0.045)]
          mix(s, '#ffb81a', Math.max(smooth(0.021, 0.016, d), smooth(0.042, 0.037, d) * smooth(0.2, 0.55, Math.cos(a * 8))))
        } }),
    ], [pelt({ prims: skull, cell: 0.022, color: white, comb: [0, -0.35, -1], paint: mask })])
    put('ears', [], [
      pelt({ prims: ears, cell: 0.019, color: '#a85c22', comb: [0, -0.7, 0.6], paint: (x, y, z, s) => { mix(s, '#7d4015', smooth(0.05, 0.1, z) * 0.6); s.col.multiplyScalar(1 + fuzz(x, y, z, 40) * 0.2) } }),
    ])
    put('jaw', [
      sculpt({ prims: [ball(0, -0.016, 0.27, 0.036, 0.014, 0.12), limb([0, -0.016, 0.34], [0.012, -0.075, 0.41], 0.03, 0.026), ball(0.014, -0.1, 0.415, 0.029, 0.032, 0.012)], cell: 0.0115, color: '#cf5b68', surface: WET, paint: (x, y, z, q) => mix(q, '#9a3444', smooth(0.006, 0.001, Math.abs(x)) * 0.7) }),
      ...fang(0.032, -0.03, 0.345, 0.032, 0.0075), ...fang(0.014, -0.03, 0.36, 0.013, 0.006),
    ], [
      pelt({ prims: [limb([0, -0.05, 0.08], [0, -0.052, 0.33], 0.07, 0.038, { f: 0.009 })], cell: 0.018, color: white, comb: [0, -0.6, -0.8], paint: (x, y, z, q) => { const rim = smooth(-0.038, -0.026, y) * smooth(0.14, 0.2, z); mix(q, '#0f0b0c', rim); q.fur *= 1 - rim } }),
    ])
    const leg = (x, y, z, q) => { mix(q, '#dccfba', smooth(-0.02, -0.1, z) * 0.35); q.col.multiplyScalar(1 + fuzz(x, y, z, 42) * 0.16) }
    /* one tan spot high on the left thigh */
    const spotted = (x, y, z, q) => { leg(x, y, z, q); if (z < 0.05) mix(q, tan, smooth(0.1, 0.085, Math.hypot(y + 0.1, z + 0.04) + fuzz(x, y, z, 12) * 0.03)) }
    hindLegs(0.36, 0.36, 0.118, { color: white, fur: 0.016, hock: 0.27, hips: coatOf, thigh: spotted, shin: leg }, hindPaw(white, '#1c1a1c', 1.12))
    for (const [s, side] of sides) {
      const coat = { f: 0.016 }
      const pads = [-0.047, -0.016, 0.017, 0.048]
      const paw = side([ball(0, -0.345, 0.01, 0.064, 0.074, 0.075, { f: 0.015 }), ...pads.map((z) => limb([0, -0.37, z], [-0.012, -0.452, z * 1.12 + 0.01], 0.029, 0.025, { f: 0.01, k: 0.02 }))])
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.03, 0, 0.108, 0.115, 0.11, coat), limb([0, 0, 0], [0, -0.31, 0], 0.095, 0.068, coat)], cell: 0.034, color: white, comb: [0, -1, -0.2], paint: leg })])
      put(`fore${s}`, [
        sculpt({ prims: [limb([0, -0.21, 0], [0, -0.25, 0], 0.058, 0.058)], cell: 0.022, grow: 0.044, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.23) - 0.024 }),
        sculpt({ prims: side(pads.map((z) => limb([-0.012, -0.464, z * 1.12 + 0.012], [-0.028, -0.504, z * 1.15 + 0.022], 0.0105, 0.003))), cell: 0.0085, color: '#1c1a1c', surface: [0.3, 0, 0, 0] }),
      ], [pelt({ prims: [limb([0, 0, 0], [0, -0.28, 0], 0.069, 0.052, coat), ...paw], cell: 0.025, color: white, paint: leg })])
    }
    /* a short tail carried straight up, white from the saddle to the tip */
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.05, 0.05, 0.046, 0.041, 0.035, 0.026], { f: 0.018 }), cell: 0.026, color: white, comb: [0, 0.9, -0.2], paint: (x, y, z, s) => { mix(s, tan, smooth(0.1, 0.075, y)); s.col.multiplyScalar(1 + fuzz(x, y, z, 30) * 0.16) } })])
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
        paint: (x, y, z, s) => { mix(s, '#1a1b22', Math.max(smooth(0.552, 0.536, y), smooth(0.852, 0.868, y)))
          const u = Math.atan2(x, z) * 3.2
          const zig = Math.abs(u - Math.floor(u) - 0.5) * 0.09
          mix(s, '#0a3fa8', smooth(0.017, 0.007, Math.abs(y - 0.765 - zig)))
          mix(s, '#ffffff', smooth(0.017, 0.007, Math.abs(y - 0.585 - zig * 0.8))) } }),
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
    dims.skull = skull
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
      underHat(bandOn([...skull, ...face.filter((q) => !q.cut)], 0.185, 0.12, 0.034, 0.036, '#e2321f', FABRIC, 0.022), 2.15),
      ...shades({ x: 0.236, y: 0.066, z: 0.256 }, { eye: 0.08, outline: SQUARE, tint: ['#3a3020', '#0c0b10'], metal: '#f2b91c', surface: [0.2, 0.9, 0, 0.05], rim: 0.0125, arm: 0.015, bridge: [[0.034, 0.02, 0.012]] }),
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
  if (def.id === 'croc') {
    dims = { hipY: 0.74, hipW: 0.15, l1: 0.32, l2: 0.32, ankle: 0.12, shoulder: [0.31, 0.68], elbow: 0.29, wrist: 0.28, palm: 0.085, thumb: 0.04, girth: 0.13, chestY: 0.34, eye: [0.1, 0.14, 0.085, 0.5], ear: [0.2, 9, 0], tailPts: [[0, 0, 0], [0, -0.13, -0.2], [0, -0.27, -0.44], [0, -0.35, -0.74], [0, -0.32, -1.04], [0, -0.2, -1.3]], headY: 1.0, headZ: 0.09, jaw: [-0.02, 0.0], head: 1, armLen: 0.76, scale: 1.13, tail: [0, 0.03, -0.12], spread: 0.4, side: 0.86 }
    const olive = '#66733c'
    const dark = '#2a3018'
    const cream = '#dccf9c'
    /* olive back broken by dark bands and blotches, a pale yellow belly */
    const skin = (x, y, z, s) => {
      const n = fuzz(x, y, z, 9)
      mix(s, dark, smooth(0.12, 0.42, Math.sin(y * 21 + n * 5) * 0.5 + n) * smooth(0.08, -0.05, z) * 0.85)
      mix(s, '#8a8a48', smooth(0.02, 0.09, z) * 0.6)
      mix(s, cream, smooth(0.06, 0.13, z + n * 0.05) * smooth(0.2, 0.13, Math.abs(x)))
    }
    const shell = [ball(0, 0.04, 0, 0.235, 0.2, 0.2), ball(0, 0.32, 0.015, 0.262, 0.32, 0.225), ball(0, 0.64, 0, 0.32, 0.19, 0.225)]
    const neck = limb([0, 0.68, 0], [0, 1.0, 0.05], 0.225, 0.185)
    const folds = (x, y, z) => fuzz(x, y * 1.4, z, 6) * 0.03
    /* two rows of keeled plates run down the back */
    const ridge = []
    for (let i = 0; i < 15; i++) for (const k of [-1, 1]) for (const far of i % 2 ? [0.055] : [0.055, 0.135]) {
      const y = 0.02 + i * 0.066
      ridge.push(spike([k * far, y, surfaceAt([...shell, neck], k * far, y) + 0.012 - (y > 0.17 && y < 0.71 ? 0.03 : 0)], [0, 0.35, -1], 0.036, 0.055, far > 0.1 ? '#4c5629' : '#39421f', { sides: 4, flat: 0.55, surface: [0.55, 0, 0, 0], rigid: y > 0.9 ? 'head' : y > 0.4 ? 'chest' : 'hips' }))
    }
    put('torso', [
      sculpt({ prims: [...shell, neck], cell: 0.03, color: olive, surface: SCALES, paint: skin }),
      ...ridge,
      /* a river guide's life vest: fat foam panels, black webbing, buckles and a strip that shines */
      sculpt({ prims: shell, cell: 0.02, grow: 0.046, color: '#f4600e', surface: SHELL,
        disp: (x, y, z) => folds(x, y, z) - 0.016 * smooth(0.012, 0.0, Math.abs(((y - 0.2) * 8.2) % 1 - 0.5) / 8.2),
        clip: (x, y, z) => Math.max(0.185 - y, y - 0.7 - Math.abs(x) * 0.12, z > 0 ? 0.016 - Math.abs(x) : -1),
        paint: (x, y, z, s) => {
          mix(s, '#ffc21a', smooth(0.58, 0.592, y))
          for (const at of [0.29, 0.47]) mix(s, '#15151a', smooth(0.022, 0.016, Math.abs(y - at)))
          if (z > 0) for (const at of [0.29, 0.47]) mix(s, '#dfe4ea', smooth(0.03, 0.024, Math.max(Math.abs(y - at), Math.abs(x) - 0.024)))
          if (z < 0) {
            const jaw = Math.abs(y - 0.4) - 0.034 - 0.02 * Math.abs(((x * 26) % 1 + 1) % 1 - 0.5)
            mix(s, '#ffffff', smooth(0.006, -0.002, Math.max(jaw, Math.abs(x) - 0.15)))
          }
        } }),
      sculpt({ prims: shell, cell: 0.024, grow: 0.062, color: '#eef2f4', surface: REFLECT, disp: folds, clip: (x, y, z) => Math.max(Math.abs(y - 0.555) - 0.016, z > 0 ? 0.03 - Math.abs(x) : -1) }),
    ])
    /* a long flat skull: eyes on top, swollen jaw muscles, a broad snout with raised nostrils */
    const skull = [
      ball(0, 0.055, -0.05, 0.185, 0.115, 0.2), ...both(ball(0.1, 0.135, 0.045, 0.06, 0.058, 0.078, { k: 0.05 }), ball(0.135, 0.0, -0.02, 0.082, 0.105, 0.14)),
      ...both(limb([0.058, 0.045, 0.1], [0.04, 0.02, 0.5], 0.08, 0.054)), limb([0, 0.075, 0.1], [0, 0.045, 0.46], 0.05, 0.032),
      ball(0, 0.018, 0.53, 0.095, 0.045, 0.062), ...both(ball(0.026, 0.066, 0.545, 0.026, 0.02, 0.03, { k: 0.03 }), ball(0.027, 0.083, 0.556, 0.011, 0.013, 0.016, { cut: true, k: 0.008 })),
    ]
    const wide = (z) => (z < 0.44 ? lerp(0.128, 0.082, smooth(0.12, 0.44, z)) : 0.088 * Math.sqrt(Math.max(0, 1 - ((z - 0.5) / 0.085) ** 2)))
    const teeth = (up) => {
      const out = []
      for (let i = 0; i < 13; i++) {
        const z = 0.15 + i * 0.034 + (up ? 0 : 0.017)
        if (z > 0.575) continue
        const big = [0.03, 0.022, 0.026, 0.044, 0.028, 0.022, 0.03][(i + (up ? 0 : 3)) % 7]
        for (const k of [-1, 1]) out.push(spike([k * (wide(z) - 0.006), up ? 0.004 : -0.046, z], [k * 0.22, up ? -1 : 1, 0.05], 0.0095, big, '#f6efd8', { sides: 7, surface: [0.22, 0, 0, 0], rigid: up ? 'head' : 'jaw' }))
      }
      return out
    }
    dims.skull = skull
    put('head', [
      sculpt({ prims: skull, cell: 0.0175, color: olive, surface: SCALES, clip: (x, y, z) => (z > 0.06 ? -0.008 - y : -1), paint: (x, y, z, s) => {
        const n = fuzz(x, y, z, 13)
        mix(s, dark, smooth(0.1, 0.4, Math.sin(z * 27 + n * 4) * 0.45 + n) * smooth(0.0, 0.06, y) * 0.7)
        mix(s, '#a39b56', smooth(0.05, 0.0, y + n * 0.02) * 0.75)
        mix(s, cream, smooth(0.0, -0.05, y) * 0.9)
        mix(s, '#16180d', smooth(0.05, 0.03, Math.hypot(Math.abs(x) - 0.1, y - 0.14, z - 0.1)) * 0.75)
        if (z > 0.06) mix(s, '#c98a78', smooth(-0.001, -0.007, y))
      } }),
      ...teeth(true),
      ...[0.16, 0.11].flatMap((x) => [-1, 1].map((k) => spike([k * x, 0.115 - (x - 0.11) * 0.9, -0.16], [k * 0.2, 0.9, -0.6], 0.03, 0.05, '#39421f', { sides: 4, surface: [0.55, 0, 0, 0] }))),
      ...eyeball(0.112, 0.148, 0.084, 0.034, 0.5, '#e2c21a', '#1a1d10', 0.86), ...eyeball(-0.112, 0.148, 0.084, 0.034, -0.5, '#e2c21a', '#1a1d10', 0.86),
      ...shades({ x: 0.222, y: 0.146, z: 0.205 }, { eye: 0.094, outline: HEX, tint: ['#ff9a1f', '#c21d3a'], metal: '#101114', surface: [0.22, 0.1, 0, 0], rim: 0.011, arm: 0.013, bridge: [[0.03, 0.012, 0.011]] }),
    ])
    put('jaw', [
      sculpt({ prims: [...both(limb([0.062, -0.075, 0.03], [0.036, -0.066, 0.49], 0.066, 0.04)), ball(0, -0.068, 0.51, 0.074, 0.034, 0.055), ball(0, -0.09, 0.0, 0.13, 0.07, 0.12)], cell: 0.0175, color: '#a59c5c', surface: SCALES, clip: (x, y, z) => (z > 0.04 ? y + 0.046 : y + 0.02), paint: (x, y, z, q) => { mix(q, cream, smooth(-0.055, -0.1, y)); if (z > 0.04) mix(q, '#d98f84', smooth(-0.053, -0.048, y)) } }),
      sculpt({ prims: [ball(0, -0.045, 0.25, 0.06, 0.016, 0.17)], cell: 0.016, color: '#e8a48f', surface: WET }),
      ...teeth(false),
    ])
    const limbSkin = (x, y, z, q) => { const n = fuzz(x, y, z, 10); mix(q, dark, smooth(0.1, 0.4, Math.sin(y * 34 + n * 5) * 0.5 + n) * 0.75); mix(q, cream, smooth(0.05, 0.11, z) * 0.55) }
    const claws = (list, n) => list.map(([p, d]) => spike(p, d, 0.012, 0.045, '#1c1a14', { sides: 7, bend: 0.2, rigid: n }))
    skinLegs(0.32, 0.32, 0.142, { color: olive, hock: 0.16, slim: 0.5, hips: skin, thigh: limbSkin, shin: limbSkin }, (side, k) => {
      const toes = [[-0.07, 0.12], [-0.025, 0.155], [0.025, 0.155], [0.07, 0.12]]
      return [
        sculpt({ prims: side([limb([0, 0.16, -0.02], [0, 0.07, -0.01], 0.072, 0.07), ball(0, 0.045, 0.03, 0.085, 0.04, 0.105), ...toes.map(([x, z]) => limb([x * 0.7, 0.035, 0.06], [x * 1.2, 0.024, z + 0.03], 0.03, 0.02, { k: 0.02 }))]), cell: 0.0175, color: olive, surface: SCALES, clip: (x, y) => 0.003 - y, paint: limbSkin }),
        ...claws(toes.map(([x, z]) => [[k * x * 1.22, 0.024, z + 0.036], [k * x, -0.1, 0.5]]), `boot${k > 0 ? 'L' : 'R'}`),
      ]
    })
    for (const [s, side] of sides) {
      const k = s === 'L' ? 1 : -1
      const pads = [-0.054, -0.018, 0.018, 0.054]
      put(`arm${s}`, [sculpt({ prims: [ball(0, -0.03, 0, 0.125, 0.13, 0.125), limb([0, 0, 0], [0, -0.3, 0], 0.112, 0.078)], cell: 0.03, color: olive, surface: SCALES, paint: limbSkin })])
      put(`fore${s}`, [
        sculpt({ prims: side([limb([0, 0, 0], [0, -0.27, 0], 0.08, 0.06), ball(0, -0.325, 0.005, 0.056, 0.07, 0.076), ...pads.map((z) => limb([0, -0.35, z], [-0.014, -0.44, z * 1.3 + 0.008], 0.026, 0.021, { k: 0.018 })), limb([-0.01, -0.3, 0.06], [-0.05, -0.36, 0.105], 0.026, 0.02, { k: 0.02 })]), cell: 0.0185, color: olive, surface: SCALES, paint: limbSkin }),
        sculpt({ prims: [limb([0, -0.17, 0], [0, -0.23, 0], 0.07, 0.066)], cell: 0.022, grow: 0.022, color: '#15151a', surface: FABRIC, clip: (x, y) => Math.abs(y + 0.2) - 0.032, paint: (x, y, z, q) => mix(q, def.accent, smooth(0.012, 0.006, Math.abs(y + 0.2))) }),
        ...claws(pads.map((z) => [[-k * 0.015, -0.452, z * 1.31 + 0.01], [-k * 0.35, -1, 0.15]]), `grip${s}`),
      ])
    }
    /* a tail like an oar, crested with two rows of tall plates that meet halfway */
    const T = dims.tailPts
    const thick = [0.185, 0.15, 0.115, 0.08, 0.05, 0.018]
    const crest = []
    for (let i = 0; i < 21; i++) {
      const at = 0.25 + (i / 21) * 4.7
      const a = Math.floor(at)
      const p = [0, 1, 2].map((n) => lerp(T[a][n], T[a + 1][n], at - a))
      const d = [0, 1, 2].map((n) => T[a + 1][n] - T[a][n])
      const r = lerp(thick[a], thick[a + 1], at - a)
      const l = Math.hypot(...d)
      const up = [0, -d[2] / l, d[1] / l]
      for (const k of at < 2.4 ? [-1, 1] : [0]) crest.push(spike([k * r * 0.55, p[1] + up[1] * r * (k ? 0.76 : 0.92), p[2] + up[2] * r * (k ? 0.76 : 0.92)], [k * 0.15, up[1] - (d[1] / l) * -0.45, up[2] + (d[2] / l) * 0.45], 0.05, k ? 0.075 : 0.105 - 0.05 * smooth(3.4, 5, at), '#343c1c', { sides: 4, flat: 0.32, surface: [0.55, 0, 0, 0], rigid: `tail${Math.min(4, a)}` }))
    }
    put('tail', [sculpt({ prims: chain(T, thick), cell: 0.03, color: olive, surface: SCALES, paint: (x, y, z, s) => {
      const n = fuzz(x, y, z, 9)
      mix(s, dark, smooth(0.0, 0.45, Math.sin(z * 17 + n * 3)) * 0.85)
      mix(s, cream, smooth(0.35, 0.8, -y * 1.1 + z * 0.55 + n * 0.05 + (z < -0.7 ? -0.25 : 0)) * 0.0)
    } }), ...crest])
  }

  if (def.id === 'eagle') {
    dims = { hipY: 0.8, hipW: 0.115, l1: 0.35, l2: 0.35, ankle: 0.12, shoulder: [0.26, 0.64], elbow: 0.35, wrist: 0.35, palm: 0.075, thumb: 0.035, girth: 0.14, chestY: 0.33, eye: [0.084, 0.125, 0.105, 0.55], ear: [0.09, 0.2, -0.04], tailPts: [[0, 0, 0], [0, -0.1, -0.1], [0, -0.2, -0.2], [0, -0.3, -0.3], [0, -0.4, -0.4], [0, -0.5, -0.5]], headY: 0.95, headZ: 0.05, jaw: [-0.01, 0.06], head: 1.04, armLen: 0.86, scale: 1.12, tail: [0, 0.02, -0.12], spread: 0.36, side: 0.84 }
    const brown = '#5b3a22'
    const deep = '#3a2415'
    const cream = '#f6ecd6'
    const buff = '#d9b98a'
    const coatOf = (x, y, z, s) => {
      const n = fuzz(x, y, z, 10) * 0.08
      const front = smooth(-0.03, 0.05, z + n)
      mix(s, cream, front)
      /* streaks down the breast */
      mix(s, buff, front * smooth(0.55, 0.9, Math.sin(x * 60 + n * 30) * Math.sin(y * 21 + x * 9)) * 0.55)
    }
    const shell = [ball(0, 0.04, -0.01, 0.185, 0.19, 0.18), ball(0, 0.32, 0.02, 0.215, 0.3, 0.205), ball(0, 0.58, 0.015, 0.265, 0.19, 0.215)]
    const folds = (x, y, z) => fuzz(x, y * 2, z, 12) * 0.03
    put('torso', [
      sculpt({ prims: [...shell, limb([0, 0.62, 0.01], [0, 0.95, 0.035], 0.165, 0.135)], cell: 0.03, color: brown, surface: SCALES, paint: coatOf }),
      /* a flyer's harness, and a long silk scarf in the colours of the flag */
      sculpt({ prims: shell, cell: 0.021, grow: 0.016, color: '#2a1a10', surface: FABRIC, clip: (x, y) => Math.max(Math.min(Math.abs(Math.abs(x) - 0.12 - (0.62 - y) * 0.1) - 0.02, Math.abs(y - 0.27) - 0.022), 0.24 - y, y - 0.76),
        paint: (x, y, z, s) => { mix(s, '#e8b93a', smooth(0.012, 0.007, Math.abs(y - 0.27)) * 0.8); if (z > 0.1 && Math.abs(x) < 0.045 && Math.abs(y - 0.27) < 0.03) mix(s, '#e8b93a', 1) } }),
      Object.assign(sculpt({ prims: shell, cell: 0.024, grow: 0.026, color: '#ffffff', surface: FABRIC, disp: folds, clip: (x, y) => Math.max(0.17 - y, y - 0.68 - Math.abs(x) * 0.1) }), { userData: { tag: 3 } }),
      sculpt({ prims: [limb([0, 0.7, 0.01], [0, 0.75, 0.02], 0.158, 0.15)], cell: 0.021, grow: 0.05, color: '#0a3fa8', surface: FABRIC, disp: folds, clip: (x, y, z) => Math.abs(y - 0.735 + z * 0.24) - 0.062, paint: (x, y, z, s) => { mix(s, '#ffffff', smooth(0.022, 0.018, Math.abs(y - 0.735 + z * 0.24))); mix(s, '#d3142a', smooth(-0.018, -0.022, y - 0.735 + z * 0.24)) } }),
      sculpt({ prims: [limb([0.1, 0.72, -0.16], [0.14, 0.42, -0.27], 0.05, 0.062), limb([0.14, 0.42, -0.27], [0.12, 0.2, -0.3], 0.062, 0.07)].map((q) => ({ ...q, k: 0.02 })), cell: 0.02, color: '#0a3fa8', surface: FABRIC, disp: folds, clip: (x, y, z) => Math.abs(z + 0.17 + (0.72 - y) * 0.27) - 0.014, paint: (x, y, z, s) => { const u = x - 0.1 - (0.72 - y) * 0.1; mix(s, '#ffffff', smooth(0.021, 0.017, Math.abs(u))); mix(s, '#d3142a', smooth(0.017, 0.021, u)); mix(s, '#ffd21a', smooth(0.22, 0.2, y)) } }),
    ], [
      /* a loose ruff at the throat */
      pelt({ prims: [limb([0, 0.8, 0.02], [0, 0.98, 0.04], 0.15, 0.142, { f: 0.06 })], cell: 0.036, color: brown, comb: [0, -0.95, -0.05], paint: (x, y, z, s) => { mix(s, cream, smooth(-0.02, 0.05, z)); s.fur *= smooth(0.76, 0.84, y) } }),
    ])
    /* the face: a pale brow, dark round the eye, and the deepest bill of any eagle */
    const steel = '#5d7a94'
    const skull = [ball(0, 0.12, -0.02, 0.152, 0.15, 0.17), ...both(ball(0.075, 0.04, 0.03, 0.08, 0.1, 0.1), limb([0.03, 0.182, 0.13], [0.115, 0.178, 0.075], 0.028, 0.024, { k: 0.03 }))]
    dims.skull = skull
    put('head', [
      sculpt({ prims: skull, cell: 0.0185, color: buff, surface: SCALES, paint: (x, y, z, s) => {
        const ax = Math.abs(x)
        const n = fuzz(x, y, z, 24) * 0.03
        mix(s, cream, smooth(0.08, 0.0, y + n))
        mix(s, brown, smooth(0.02, -0.06, z + n) * 0.75)
        mix(s, deep, smooth(0.075, 0.045, Math.hypot(ax - 0.09, y - 0.115, z - 0.11) + n * 0.4) * 0.85)
        mix(s, deep, smooth(0.03, 0.012, Math.abs(ax - 0.06 - (0.06 - y) * 0.35)) * smooth(0.05, 0.02, y) * smooth(-0.06, -0.03, y) * smooth(0.08, 0.12, z) * 0.8)
      } }),
      sculpt({ prims: [limb([0, 0.085, 0.1], [0, 0.085, 0.23], 0.062, 0.05), ball(0, 0.045, 0.175, 0.045, 0.062, 0.09), limb([0, 0.082, 0.23], [0, 0.03, 0.31], 0.05, 0.034), limb([0, 0.03, 0.31], [0, -0.05, 0.322], 0.032, 0.005), ...both(ball(0.046, 0.088, 0.178, 0.014, 0.006, 0.012, { cut: true, k: 0.006, t: [0.6, 0, 0] }))], cell: 0.0115, color: steel, surface: [0.28, 0, 3, 0], clip: (x, y, z) => (z < 0.285 ? 0.012 - y : -1), paint: (x, y, z, s) => { mix(s, '#8fb0c6', smooth(0.17, 0.12, z)); mix(s, '#27323e', smooth(0.26, 0.33, z)); mix(s, '#c98a78', smooth(0.02, 0.012, y) * smooth(0.28, 0.26, z)) } }),
      ...eyeball(0.09, 0.125, 0.112, 0.034, 0.55, '#a9cfe6', '#1c120c', 0.92), ...eyeball(-0.09, 0.125, 0.112, 0.034, -0.55, '#a9cfe6', '#1c120c', 0.92),
      ...shades({ x: 0.186, y: 0.128, z: 0.212 }, { eye: 0.082, outline: WEDGE, tint: ['#ffd21a', '#e2321f'], metal: '#f7f4ec', surface: [0.24, 0.15, 0, 0], rim: 0.0085, arm: 0.011, bridge: [[0.022, 0.006, 0.01]] }),
    ])
    put('jaw', [sculpt({ prims: [limb([0, -0.016, 0.07], [0, -0.012, 0.265], 0.048, 0.024)], cell: 0.0115, color: steel, surface: [0.28, 0, 3, 0], clip: (x, y) => y - 0.004, paint: (x, y, z, s) => { mix(s, '#27323e', smooth(0.2, 0.28, z)); mix(s, '#d98f84', smooth(-0.004, 0.002, y)) } })])
    /* the great crest: long blades that stand up round the back of the head */
    const crest = []
    for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 9 - ring; i++) {
      const u = (i / (8 - ring)) * 2 - 1
      const a = u * (1.35 - ring * 0.12)
      const up = 0.75 - ring * 0.42
      const len = (0.27 - ring * 0.02) * (1 - 0.28 * u * u)
      crest.push(feather([Math.sin(a) * 0.125, 0.16 + Math.cos(a) * 0.09 - ring * 0.035, -0.045 - ring * 0.045], [Math.sin(a) * 0.62, 0.3 + up * Math.cos(a) * 0.8, -0.62 - ring * 0.12], [Math.cos(a), -Math.sin(a), 0], len, 0.027, { rigid: u >= 0 ? 'earL' : 'earR', bend: -0.12, slim: 0.6,
        paint: (t, w, c) => { c.set(brown).lerp(TMP_C.set(deep), t * 0.6); if (Math.abs(w) > 0.6 || t > 0.9) c.set(buff) } }))
    }
    put('ears', crest)
    /* wings: long fingers at the hand, then the broad blades of the arm, and a row of coverts over their roots */
    const top = (tone, bars) => (t, u, c, under) => {
      if (under) { c.set(cream).lerp(TMP_C.set('#a98d68'), smooth(0.2, 1, t) * 0.5); if (bars && Math.sin(t * 24) > 0.45) c.set('#7a5b3d') } else {
        c.set(tone).lerp(TMP_C.set(deep), t * 0.55)
        if (bars && Math.sin(t * 24) > 0.6) c.multiplyScalar(0.62)
        if (Math.abs(u) > 0.7 || t > 0.93) c.lerp(TMP_C.set(buff), 0.62)
      }
    }
    for (const [s, side] of sides) {
      const k = s === 'L' ? 1 : -1
      const wing = (part, bone, y, down, back, len, wide, out, tone, bars) => feather([k * out, y, -0.02], [0, -down, -back], [0, back * k, -down * k], len, wide, { rigid: `${bone}${s}`, bend: 0.03, paint: top(tone, bars) })
      const fingers = []
      for (let i = 0; i < 7; i++) { const a = 0.1 + i * 0.17; fingers.push(wing('fore', i < 4 ? 'hand' : 'fore', -0.34 + i * 0.022, Math.cos(a), Math.sin(a), 0.6 - i * 0.022, 0.05, 0.004 + i * 0.003, brown, true)) }
      const broad = []
      for (let i = 0; i < 6; i++) { const a = 1.18 + i * 0.05; broad.push(wing('fore', 'fore', -0.2 + i * 0.045, Math.cos(a), Math.sin(a), 0.47, 0.052, 0.026 + i * 0.002, brown, true)) }
      for (let i = 0; i < 9; i++) { const a = 0.75 + i * 0.07; broad.push(wing('fore', i < 3 ? 'hand' : 'fore', -0.33 + i * 0.042, Math.cos(a), Math.sin(a), 0.25, 0.036, 0.045, '#6f4a2c', false)) }
      const near = []
      for (let i = 0; i < 6; i++) { const a = 1.3 + i * 0.03; near.push(wing('arm', 'arm', -0.33 + i * 0.052, Math.cos(a), Math.sin(a), 0.42 - i * 0.025, 0.052, 0.04, brown, true)) }
      for (let i = 0; i < 7; i++) { const a = 1.0 + i * 0.05; near.push(wing('arm', 'arm', -0.32 + i * 0.048, Math.cos(a), Math.sin(a), 0.22, 0.038, 0.058, '#6f4a2c', false)) }
      const plume = (x, y, z, q) => mix(q, cream, smooth(0.0, 0.05, -x * k) * 0.9)
      put(`arm${s}`, [sculpt({ prims: [ball(0, -0.03, 0, 0.105, 0.125, 0.12), limb([0, 0, 0], [0, -0.35, 0], 0.092, 0.062)], cell: 0.03, color: brown, surface: SCALES, paint: plume }), ...near])
      put(`fore${s}`, [
        sculpt({ prims: side([limb([0, 0, 0], [0, -0.33, 0], 0.064, 0.042), ball(0, -0.38, 0.0, 0.04, 0.062, 0.052), ...[-0.02, 0.018].map((z) => limb([0, -0.41, z], [-0.01, -0.47, z * 1.3], 0.022, 0.016, { k: 0.02 })), limb([0, -0.36, 0.035], [-0.03, -0.41, 0.075], 0.02, 0.014, { k: 0.02 })]), cell: 0.0195, color: brown, surface: SCALES, paint: plume }),
        sculpt({ prims: [limb([0, -0.27, 0], [0, -0.31, 0], 0.05, 0.048)], cell: 0.018, grow: 0.02, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.29) - 0.018 }),
        ...fingers, ...broad,
      ])
    }
    /* feathered trousers, scaly yellow shins and black talons */
    const horn = '#e8b52a'
    skinLegs(0.35, 0.35, 0.125, { color: cream, shinColor: horn, hock: 0.1, slim: 0.34, hips: (x, y, z, s) => { mix(s, brown, smooth(0.02, -0.05, z)) }, thigh: (x, y, z, s) => { mix(s, buff, smooth(0.5, 0.9, Math.sin(y * 40) * Math.sin(z * 40 + x * 20)) * 0.6); mix(s, brown, smooth(0.0, -0.08, z) * 0.6) }, shin: (x, y, z, s) => { mix(s, cream, smooth(-0.08, -0.04, y)); mix(s, '#a87412', smooth(0.5, 0.95, Math.sin(y * 210)) * smooth(-0.06, -0.1, y) * 0.6) } }, (side, k) => {
      const toes = [[-0.075, 0.15], [0, 0.185], [0.075, 0.15], [0, -0.13]]
      return [
        sculpt({ prims: side([limb([0, 0.16, 0], [0, 0.06, 0], 0.046, 0.05), ...toes.map(([x, z]) => limb([0, 0.045, 0.01], [x, 0.03, z], 0.036, 0.024, { k: 0.02 }))]), cell: 0.0135, color: horn, surface: SCALES, clip: (x, y) => 0.003 - y, paint: (x, y, z, s) => mix(s, '#a87412', smooth(0.4, 0.95, Math.sin(Math.hypot(x, z) * 190)) * 0.55) }),
        ...toes.map(([x, z]) => spike([k * x * 1.02, 0.036, z * 1.04], [k * x, z < 0 ? -0.03 : -0.02, z], 0.0165, 0.082, '#17120f', { sides: 8, bend: 0.32, surface: [0.18, 0, 0, 0] })),
      ]
    })
    /* a long fan of a tail, barred */
    const fan = []
    for (let i = 0; i < 9; i++) {
      const u = (i - 4) / 4
      fan.push(feather([u * 0.05, 0, -0.03 + Math.abs(u) * 0.01], [u * 0.36, -0.72, -0.72], [1, 0, 0], 0.62 - Math.abs(u) * 0.06, 0.055, { rigid: 'tail0', bend: 0.05, paint: (t, w, c, under) => { c.set(under ? '#d8c5a2' : brown); if (Math.sin(t * 21 + 1) > 0.3) c.lerp(TMP_C.set(deep), under ? 0.5 : 0.85); if (t > 0.92) c.set(cream) } }))
    }
    put('tail', [sculpt({ prims: [ball(0, -0.02, -0.02, 0.1, 0.1, 0.1), limb([0, -0.03, -0.03], [0, -0.2, -0.17], 0.09, 0.05)], cell: 0.026, color: brown, surface: SCALES }), ...fan].map((g) => { g.userData.rigid = 'tail0'; return g }))
  }

  if (def.id === 'tamaraw') {
    dims = { hipY: 0.78, hipW: 0.165, l1: 0.34, l2: 0.34, ankle: 0.12, shoulder: [0.38, 0.74], elbow: 0.33, wrist: 0.31, palm: 0.09, thumb: 0.05, girth: 0.14, chestY: 0.37, eye: [0.118, 0.13, 0.115, 0.75], ear: [0.17, 0.02, -0.05], tailPts: [[0, 0, 0], [0, -0.12, -0.09], [0, -0.27, -0.14], [0, -0.42, -0.155], [0, -0.56, -0.15], [0, -0.68, -0.13]], headY: 1.03, headZ: 0.16, jaw: [-0.03, 0.06], head: 1, armLen: 0.86, scale: 1.12, tail: [0, 0.08, -0.2], spread: 0.42, side: 0.98 }
    const coat = '#3a2d28'
    const night = '#1c1615'
    const pale = '#cfc6b6'
    const coatOf = (x, y, z, s) => {
      const n = fuzz(x, y, z, 11) * 0.1
      mix(s, night, smooth(-0.04, -0.18, z + n) * 0.8)
      mix(s, '#57463d', smooth(0.05, 0.16, z + n) * 0.7)
      s.col.multiplyScalar(1 + fuzz(x, y, z, 46) * 0.5)
    }
    /* a barrel of a chest under the heavy hump of a wild buffalo */
    const shell = [ball(0, 0.05, 0, 0.27, 0.23, 0.23), ball(0, 0.36, 0.02, 0.32, 0.33, 0.265), ball(0, 0.7, 0, 0.385, 0.215, 0.26), ball(0, 0.85, -0.09, 0.24, 0.17, 0.2)]
    const folds = (x, y, z) => fuzz(x, y * 1.5, z, 6) * 0.045 + fuzz(x, y, z, 15) * 0.012
    put('torso', [
      /* a rugby shirt in forest green and gold hoops */
      sculpt({ prims: shell, cell: 0.024, grow: 0.026, color: '#0f6b3c', surface: FABRIC, disp: folds, clip: (x, y) => Math.max(0.17 - y, y - 0.78 - Math.abs(x) * 0.1),
        paint: (x, y, z, s) => {
          for (const at of [0.3, 0.52]) { mix(s, '#ffd21a', smooth(0.046, 0.038, Math.abs(y - at))); mix(s, '#0b3a24', smooth(0.056, 0.05, Math.abs(y - at)) * smooth(0.038, 0.046, Math.abs(y - at))) }
          mix(s, '#ffd21a', smooth(0.02, 0.012, Math.abs(y - 0.19)))
          if (z < 0) {
            const w = Math.abs(y - 0.47)
            const seven = Math.min(Math.max(Math.abs(y - 0.575) - 0.022, Math.abs(x) - 0.085), Math.max(Math.abs(x + 0.0 + (y - 0.47) * -0.42) - 0.026, w - 0.125))
            mix(s, '#0b3a24', smooth(0.018, 0.01, seven))
            mix(s, '#ffffff', smooth(0.004, -0.004, seven))
          }
        } }),
      sculpt({ prims: [limb([0, 0.86, 0.02], [0, 0.94, 0.07], 0.215, 0.205)], cell: 0.026, grow: 0.045, color: '#ffffff', surface: FABRIC, clip: (x, y, z) => Math.max(Math.abs(y - 0.84 + z * 0.2) - 0.036, z > 0 ? 0.03 - Math.abs(x) : -1) }),
    ], [
      pelt({ prims: [ball(0, 0.84, -0.03, 0.27, 0.17, 0.24, { f: 0.045 }), limb([0, 0.8, 0.02], [0, 1.07, 0.13], 0.225, 0.19, { f: 0.035 })], cell: 0.042, color: coat, comb: [0, -0.95, -0.1], paint: (x, y, z, s) => {
        coatOf(x, y, z - 0.05, s)
        /* the white crescent every tamaraw wears at the throat */
        mix(s, pale, smooth(0.036, 0.02, Math.abs(y - 0.93 - Math.abs(x) * 0.35)) * smooth(0.1, 0.17, z))
        s.fur *= smooth(0.72, 0.82, y)
      } }),
      pelt({ prims: shell.map((q) => ({ ...q, f: 0.03 })), cell: 0.05, color: coat, comb: [0, -0.9, -0.2], paint: (x, y, z, s) => { coatOf(x, y, z, s); s.fur *= smooth(0.24, 0.16, y) } }),
    ])
    /* a long broad head, a wide wet nose, and horns that rise in a V and sweep straight back */
    const skull = [
      ball(0, 0.12, -0.03, 0.178, 0.165, 0.2, { f: 0.014 }), ...both(ball(0.11, 0.02, 0.02, 0.09, 0.12, 0.13, { f: 0.014 })),
      limb([0, 0.075, 0.1], [0, -0.005, 0.36], 0.13, 0.102, { f: 0.008 }), ...both(ball(0.052, -0.012, 0.38, 0.065, 0.062, 0.07, { f: 0.008, k: 0.04 })), ball(0, 0.27, -0.03, 0.12, 0.06, 0.09, { f: 0.035 }),
    ]
    const horns = both(limb([0.09, 0.24, -0.005], [0.19, 0.4, -0.05], 0.078, 0.066), limb([0.19, 0.4, -0.05], [0.258, 0.59, -0.16], 0.064, 0.045), limb([0.258, 0.59, -0.16], [0.262, 0.78, -0.33], 0.045, 0.008))
    dims.skull = skull
    put('head', [
      sculpt({ prims: horns, cell: 0.0155, color: '#6b5d4e', surface: [0.36, 0, 3, 0], disp: (x, y, z) => 0.0042 * Math.sin((y - z * 0.8) * 105) * smooth(0.6, 0.35, y), paint: (x, y, z, s) => { mix(s, '#b5a288', smooth(0.42, 0.62, y - z * 0.2) * 0.7); mix(s, '#1d1714', smooth(0.7, 0.82, y - z * 0.2)); s.col.multiplyScalar(1 + 0.3 * Math.sin((y - z * 0.8) * 105)) } }),
      sculpt({ prims: [ball(0, 0.004, 0.432, 0.084, 0.052, 0.032), ...both(ball(0.05, 0.014, 0.445, 0.028, 0.028, 0.02, { k: 0.03 }), ball(0.052, 0.01, 0.468, 0.015, 0.0125, 0.02, { cut: true, k: 0.006 }))], cell: 0.0115, color: '#171213', surface: WET }),
      ...eyeball(0.124, 0.13, 0.118, 0.033, 0.75, '#4a240e', '#0c0a0b', 0.88), ...eyeball(-0.124, 0.13, 0.118, 0.033, -0.75, '#4a240e', '#0c0a0b', 0.88),
      ...cap({ dome: [0.14, -0.03, 0.2, 0.18, 0.226], rim: 0.196, slope: 0.16, ears: [0.112, 0.29, -0.02], hole: 0.085, way: 1, peak: 0.16, crown: '#ffd21a', front: '#0f6b3c', brim: '#0b3a24', button: '#ffffff',
        mark: (x, y, s) => {
          /* a pair of horns */
          const v = Math.abs(Math.hypot(x, y - 0.062) - 0.03) - 0.0085
          mix(s, '#ffffff', smooth(0.003, -0.003, Math.max(v, y - 0.066)))
        } }),
    ], [pelt({ prims: skull, cell: 0.0235, color: coat, comb: [0, -0.35, -0.9], paint: (x, y, z, s) => {
      const ax = Math.abs(x)
      const n = fuzz(x, y, z, 18) * 0.03
      mix(s, '#57463d', smooth(0.1, 0.2, z + n) * 0.7)
      /* grey-white marks over the inner corner of each eye and along the lip */
      mix(s, pale, smooth(0.03, 0.016, Math.hypot(ax - 0.066, (y - 0.158) * 1.3) + n * 0.5) * smooth(0.08, 0.13, z) * 0.9)
      mix(s, pale, smooth(-0.03, -0.055, y + n) * smooth(0.2, 0.28, z) * 0.85)
      mix(s, night, smooth(0.052, 0.036, Math.hypot(ax - 0.12, y - 0.13)) * smooth(0.06, 0.1, z) * 0.8)
      s.fur *= 1 - 0.7 * smooth(0.06, 0.036, Math.hypot(ax - 0.12, y - 0.13)) * smooth(0.05, 0.1, z)
      s.col.multiplyScalar(1 + fuzz(x, y, z, 48) * 0.4)
    } })])
    /* long leaf-shaped ears held out to the sides */
    put('ears', [], [pelt({ prims: both(limb([0.155, 0.13, -0.05], [0.28, 0.09, -0.055], 0.036, 0.062, { f: 0.016, k: 0.04 }), limb([0.28, 0.09, -0.055], [0.41, 0.02, -0.04], 0.058, 0.014, { f: 0.028, k: 0.05 })), cell: 0.021, color: coat, comb: [0, -0.5, -0.2], paint: (x, y, z, s) => { mix(s, '#a08c7c', smooth(-0.035, -0.015, z) * 0.7); mix(s, night, smooth(-0.06, -0.09, z) * 0.7) } })])
    put('jaw', [sculpt({ prims: [ball(0, -0.028, 0.2, 0.045, 0.014, 0.11)], cell: 0.0125, color: '#a9656c', surface: WET })], [
      pelt({ prims: [limb([0, -0.05, 0.04], [0, -0.068, 0.33], 0.098, 0.066, { f: 0.013 })], cell: 0.0205, color: '#57463d', comb: [0, -0.6, -0.8], paint: (x, y, z, q) => { mix(q, pale, smooth(0.16, 0.26, z) * 0.75); const rim = smooth(-0.042, -0.028, y) * smooth(0.1, 0.16, z); mix(q, '#171213', rim); q.fur *= 1 - rim } }),
    ])
    /* dark legs in dirty white stockings, on cloven hooves */
    const sock = (from, to) => (x, y, z, q) => { coatOf(x, y, z, q); mix(q, pale, smooth(from, to, y + fuzz(x, y, z, 12) * 0.07) * 0.85) }
    const cloven = (side, w, top) => sculpt({ prims: side([-1, 1].flatMap((h) => [limb([h * 0.036 * w, 0.075, -0.005], [h * 0.042 * w, 0.028, 0.075], 0.05 * w, 0.05 * w, { k: 0.012 }), ball(h * 0.036 * w, 0.03, -0.02, 0.044 * w, 0.045, 0.05, { k: 0.02 })])), cell: 0.0165, color: '#1d1816', surface: [0.3, 0, 3, 0], clip: (x, y) => Math.max(0.003 - y, y - top), paint: (x, y, z, q) => mix(q, '#5d4c40', smooth(0.4, 0.9, Math.sin(y * 190)) * 0.4) })
    hindLegs(0.34, 0.34, 0.158, { color: coat, fur: 0.03, hock: 0.24, hips: coatOf, thigh: coatOf, shin: sock(-0.1, -0.16) }, (side) => [
      [cloven(side, 1.25, 0.095)],
      [pelt({ prims: side([limb([0, 0.17, -0.01], [0, 0.09, 0], 0.074, 0.082, { f: 0.024 })]), cell: 0.024, color: pale, comb: [0, -1, 0.1] })],
    ])
    for (const [s, side] of sides) {
      const f = { f: 0.03 }
      put(`arm${s}`, [], [pelt({ prims: [ball(0, -0.03, 0, 0.158, 0.16, 0.158, f), limb([0, 0, 0], [0, -0.33, 0], 0.142, 0.1, f)], cell: 0.042, color: coat, comb: [0, -1, -0.2], paint: coatOf })])
      /* two broad hoofed fingers and a dewclaw for a thumb */
      put(`fore${s}`, [
        sculpt({ prims: side([...[-0.036, 0.036].flatMap((z) => [limb([0, -0.375, z], [-0.014, -0.45, z * 1.15], 0.04, 0.038, { k: 0.012 }), limb([-0.014, -0.45, z * 1.15], [-0.032, -0.485, z * 1.15], 0.036, 0.026, { k: 0.012 })]), limb([-0.012, -0.345, 0.075], [-0.05, -0.405, 0.105], 0.029, 0.021, { k: 0.02 })]), cell: 0.016, color: '#1d1816', surface: [0.3, 0, 3, 0] }),
        sculpt({ prims: [limb([0, -0.2, 0], [0, -0.26, 0], 0.08, 0.076)], cell: 0.024, grow: 0.032, color: '#ffffff', surface: KNIT, clip: (x, y) => Math.abs(y + 0.23) - 0.034, paint: (x, y, z, q) => mix(q, def.accent, smooth(0.014, 0.009, Math.abs(y + 0.23))) }),
      ], [pelt({ prims: side([limb([0, 0, 0], [0, -0.3, 0], 0.104, 0.076, f), ball(0, -0.35, 0, 0.062, 0.062, 0.078, { f: 0.02 })]), cell: 0.029, color: coat, comb: [0, -1, -0.1], paint: sock(-0.04, -0.12) })])
    }
    /* a thin rope with a tuft */
    put('tail', [], [pelt({ prims: chain(dims.tailPts, [0.042, 0.03, 0.026, 0.028, 0.055, 0.022], { f: 0.03 }), cell: 0.026, color: coat, comb: [0, -1, -0.1], paint: (x, y, z, s) => { mix(s, night, smooth(-0.44, -0.52, y)); s.fur *= 1 + 2.2 * smooth(-0.42, -0.52, y) } })])
  }

  if (def.id === 'chameleon') {
    dims = { hipY: 0.78, hipW: 0.112, l1: 0.34, l2: 0.34, ankle: 0.12, shoulder: [0.225, 0.6], elbow: 0.32, wrist: 0.3, palm: 0.08, thumb: 0.04, girth: 0.1, chestY: 0.31, eye: [0.118, 0.105, 0.11, 0.62], ear: [0.2, 9, 0], tailPts: [[0, 0, 0], [0, -0.12, -0.15], [0, -0.2, -0.36], [0, -0.16, -0.6], [0, 0.02, -0.76], [0, 0.2, -0.74]], headY: 0.93, headZ: 0.06, jaw: [-0.02, 0.0], head: 1.06, armLen: 0.74, scale: 1.08, tail: [0, 0.03, -0.13], spread: 0.36, side: 0.78 }
    const green = '#35c43c'
    const teal = '#0fb5b0'
    const sun = '#ffe036'
    const hot = '#ff7a1f'
    /* bands of turquoise edged with yellow over leaf green, freckled with orange */
    const skin = (x, y, z, s) => {
      const n = fuzz(x, y, z, 8)
      const band = Math.sin(y * 19 + Math.abs(x) * 7 + n * 5)
      mix(s, sun, smooth(0.35, 0.6, band) * 0.9)
      mix(s, teal, smooth(0.62, 0.8, band))
      mix(s, hot, smooth(0.32, 0.42, fuzz(x, y, z, 26)))
      mix(s, '#c9f0a0', smooth(0.07, 0.13, z) * smooth(0.12, 0.07, Math.abs(x)) * 0.85)
    }
    const shell = [ball(0, 0.04, -0.005, 0.175, 0.185, 0.17), ball(0, 0.3, 0.01, 0.175, 0.3, 0.19), ball(0, 0.56, 0.005, 0.228, 0.17, 0.19)]
    const neck = limb([0, 0.6, 0], [0, 0.93, 0.03], 0.15, 0.128)
    const folds = (x, y, z) => fuzz(x, y * 1.5, z, 7) * 0.035
    const spine = []
    for (let i = 0; i < 17; i++) { const y = 0.06 + i * 0.05; spine.push(spike([0, y, surfaceAt([...shell, neck], 0, y) + (y > 0.2 && y < 0.72 ? -0.02 : 0.008)], [0, 0.45, -1], 0.018, 0.05 - Math.abs(i - 9) * 0.0012, i % 2 ? sun : hot, { flat: 0.7, surface: [0.45, 0, 8, 0], rigid: y > 0.88 ? 'head' : y > 0.35 ? 'chest' : 'hips' })) }
    put('torso', [
      sculpt({ prims: [...shell, neck], cell: 0.028, color: green, surface: SCALES, paint: skin }),
      ...spine,
      /* an open beach shirt, purple with big leaves */
      sculpt({ prims: shell, cell: 0.0205, grow: 0.028, color: '#5b2aa8', surface: FABRIC, disp: folds, clip: (x, y, z) => Math.max(0.19 - y, y - 0.66 - Math.abs(x) * 0.1, z > 0 ? 0.045 + (0.62 - y) * 0.06 - Math.abs(x) : -1),
        paint: (x, y, z, s) => {
          for (const [ax, ay, turned, tint] of [[-0.09, 0.52, 0.6, '#ff4fa0'], [0.1, 0.42, -0.7, '#ffd21a'], [-0.06, 0.3, -0.4, '#19d3ff'], [0.13, 0.6, 0.5, '#19d3ff'], [-0.17, 0.4, 1.2, '#ffd21a'], [0.05, 0.25, 1.1, '#ff4fa0']]) {
            const [u, v] = [x - ax, y - ay]
            const [a, b] = [u * Math.cos(turned) + v * Math.sin(turned), v * Math.cos(turned) - u * Math.sin(turned)]
            const leaf = Math.abs(a) - 0.032 * Math.sqrt(Math.max(0, 1 - (b / 0.075) ** 2)) * (0.75 + 0.25 * Math.sin(b * 260 + Math.abs(a) * 120))
            if (Math.abs(b) < 0.075) { mix(s, tint, smooth(0.004, -0.003, leaf)); mix(s, '#5b2aa8', smooth(0.004, 0.002, Math.abs(a)) * 0.8) }
          }
          mix(s, '#ffd21a', Math.max(smooth(0.012, 0.007, Math.abs(y - 0.205)), z > 0 ? smooth(0.014, 0.008, Math.abs(Math.abs(x) - 0.058 - (0.62 - y) * 0.06)) : 0))
        } }),
    ])
    /* the helmet of a chameleon, a wide smiling mouth and eyes in turrets */
    const skull = [
      ball(0, 0.1, -0.03, 0.142, 0.135, 0.17), ball(0, 0.235, -0.13, 0.058, 0.17, 0.13, { t: [-0.55, 0, 0], k: 0.09 }), limb([0, 0.05, 0.06], [0, 0.022, 0.235], 0.112, 0.078),
      ...both(ball(0.115, 0.105, 0.075, 0.07, 0.07, 0.07, { k: 0.03 }), limb([0.05, 0.15, 0.12], [0.03, 0.08, 0.245], 0.026, 0.02, { k: 0.03 }), ball(0.036, 0.058, 0.3, 0.008, 0.007, 0.012, { cut: true, k: 0.005 })),
    ]
    const crown = []
    for (let i = 0; i < 9; i++) { const a = -0.35 + i * 0.2; crown.push(spike([0, 0.235 + Math.cos(a) * 0.17 - 0.02, -0.13 - Math.sin(a) * 0.15], [0, Math.cos(a), -Math.sin(a) * 0.9], 0.017, 0.045, i % 2 ? hot : sun, { flat: 0.7, surface: [0.45, 0, 8, 0] })) }
    crown.forEach((q) => underHat(q))
    dims.skull = skull
    put('head', [
      sculpt({ prims: skull, cell: 0.0165, color: green, surface: SCALES, clip: (x, y, z) => (z > 0.03 ? -0.012 - y + z * 0.04 : -1), paint: (x, y, z, s) => {
        const ax = Math.abs(x)
        const n = fuzz(x, y, z, 14)
        const d = Math.hypot(ax - 0.118, y - 0.105, z - 0.08)
        mix(s, teal, smooth(0.16, 0.3, y) * 0.85)
        mix(s, sun, smooth(0.022, 0.01, Math.abs(y - 0.2 + z * 0.35 + n * 0.02)) * smooth(0.05, 0.0, z))
        mix(s, sun, smooth(0.045, 0.02, y) * smooth(0.0, 0.05, z) * 0.85)
        /* rings on the turrets */
        mix(s, smooth(0, 1, Math.sin(d * 210)) > 0.5 ? hot : sun, smooth(0.078, 0.066, d) * 0.85)
        if (z > 0.03) mix(s, '#ff9aa8', smooth(-0.001, -0.008, y - z * 0.04))
      } }),
      ...crown,
      ...eyeball(0.142, 0.109, 0.112, 0.036, 0.62, '#ffb01a', '#1d5a20', 0.82), ...eyeball(-0.142, 0.109, 0.112, 0.036, -0.62, '#ffb01a', '#1d5a20', 0.82),
      ...shades({ x: 0.232, y: 0.112, z: 0.256 }, { eye: 0.128, outline: ROUND, tint: ['#ff4fb0', '#3a4cff'], metal: '#f2c230', surface: [0.18, 0.95, 0, 0], rim: 0.0058, arm: 0.0062, bridge: [[0.078, 0.02, 0.0055]] }),
    ])
    put('jaw', [
      sculpt({ prims: [limb([0, -0.05, 0.02], [0, -0.038, 0.225], 0.112, 0.076), ball(0, -0.09, 0.02, 0.09, 0.075, 0.1)], cell: 0.0165, color: '#8fe05a', surface: SCALES, clip: (x, y, z) => y + 0.018 - z * 0.04, paint: (x, y, z, q) => { mix(q, teal, smooth(0.6, 0.9, Math.sin(z * 46 + 1)) * 0.6); if (z > 0) mix(q, '#ff8a9a', smooth(-0.026, -0.02, y - z * 0.04)) } }),
      sculpt({ prims: [ball(0, -0.022, 0.13, 0.05, 0.014, 0.1)], cell: 0.013, color: '#ff4f6a', surface: WET }),
      ...Array.from({ length: 7 }, (_, i) => spike([0, -0.105 - i * 0.006, 0.2 - i * 0.034], [0, -1, 0.25], 0.012, 0.038, i % 2 ? sun : hot, { flat: 0.7, surface: [0.45, 0, 8, 0], rigid: 'jaw' })),
    ])
    const banded = (x, y, z, q) => { const n = fuzz(x, y, z, 10); const b = Math.sin(y * 44 + n * 5); mix(q, sun, smooth(0.45, 0.65, b) * 0.85); mix(q, teal, smooth(0.66, 0.85, b)) }
    /* feet and hands like mittens: toes joined in two bundles that close round a branch */
    const mitten = (o, w) => [[-1, 1.05], [1, 0.9]].flatMap(([h, l]) => [limb([h * 0.022 * w, o, 0], [h * 0.052 * w, o - 0.045, 0.085 * l * w], 0.036 * w, 0.034 * w, { k: 0.02 }), limb([h * 0.052 * w, o - 0.045, 0.085 * l * w], [h * 0.058 * w, o - 0.058, 0.14 * l * w], 0.034 * w, 0.024 * w, { k: 0.02 })])
    skinLegs(0.34, 0.34, 0.108, { color: green, hock: 0.12, slim: 0.5, hips: skin, thigh: banded, shin: banded }, (side, k) => [
      sculpt({ prims: side([limb([0, 0.16, -0.01], [0, 0.07, -0.005], 0.05, 0.056), ...mitten(0.085, 1.15), limb([0, 0.06, 0], [0, 0.03, -0.05], 0.045, 0.034)]), cell: 0.0155, color: '#8fe05a', surface: SCALES, clip: (x, y) => 0.003 - y }),
      ...[[-0.085, 0.16], [-0.055, 0.178], [0.055, 0.156], [0.088, 0.14]].map(([x, z]) => spike([k * x, 0.032, z], [k * x * 0.6, -0.12, 0.3], 0.009, 0.035, '#f3ead0', { sides: 7 })),
    ])
    for (const [s, side] of sides) {
      const k = s === 'L' ? 1 : -1
      put(`arm${s}`, [sculpt({ prims: [ball(0, -0.03, 0, 0.096, 0.108, 0.1), limb([0, 0, 0], [0, -0.32, 0], 0.084, 0.056)], cell: 0.027, color: green, surface: SCALES, paint: banded })])
      put(`fore${s}`, [
        sculpt({ prims: side([limb([0, 0, 0], [0, -0.3, 0], 0.058, 0.042), ball(0, -0.34, 0, 0.044, 0.056, 0.056), ...[[-0.034, -0.062], [0.034, 0.06]].flatMap(([a, b]) => [limb([0, -0.36, a], [-0.012, -0.43, b], 0.032, 0.03, { k: 0.02 }), limb([-0.012, -0.43, b], [-0.03, -0.468, b], 0.03, 0.02, { k: 0.02 })])]), cell: 0.0165, color: green, surface: SCALES, paint: (x, y, z, q) => { banded(x, y, z, q); mix(q, '#8fe05a', smooth(-0.32, -0.36, y)) } }),
        sculpt({ prims: [limb([0, -0.21, 0], [0, -0.25, 0], 0.052, 0.05)], cell: 0.0195, grow: 0.022, color: def.accent, surface: REFLECT, clip: (x, y) => Math.abs(y + 0.23) - 0.022 }),
        ...[-0.076, -0.05, 0.05, 0.076].map((z) => spike([-k * 0.032, -0.474, z], [-k * 0.5, -1, 0], 0.008, 0.03, '#f3ead0', { sides: 7, rigid: `grip${s}` })),
      ])
    }
    /* a tail that ends in a curl */
    const T = dims.tailPts
    const coil = []
    for (let i = 0; i <= 15; i++) { const a = -Math.PI * 0.5 + i * 0.52; const r = 0.128 * Math.pow(1 - i / 19, 1.15); coil.push([0, 0.2 + 0.0 + Math.sin(a + Math.PI * 0.5) * r, -0.612 - Math.cos(a + Math.PI * 0.5) * r]) }
    const curl = sculpt({ prims: chain(coil, coil.map((_, i) => lerp(0.05, 0.02, i / 15)), { k: 0.012 }), cell: 0.0165, color: green, surface: SCALES, paint: (x, y, z, s) => { const b = Math.sin(Math.atan2(y - 0.2, z + 0.612) * 5); mix(s, sun, smooth(0.35, 0.6, b) * 0.85); mix(s, teal, smooth(0.62, 0.85, b)) } })
    curl.userData.rigid = 'tail4'
    put('tail', [sculpt({ prims: chain(T, [0.115, 0.098, 0.082, 0.068, 0.058, 0.05]), cell: 0.026, color: green, surface: SCALES, paint: (x, y, z, s) => { const b = Math.sin((z - y * 0.5) * 24 + fuzz(x, y, z, 9) * 4); mix(s, sun, smooth(0.35, 0.6, b) * 0.85); mix(s, teal, smooth(0.62, 0.85, b)) } }), curl])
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
    if (g.userData.rigid) set(i, g.userData.rigid)
    else if (g.userData.bone) set(i, g.userData.bone + s)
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
/* A lighter copy of a mesh for phones: points that lie together, face the same way and belong to the same bone and
   material become one. Every attribute is kept. */
function thin(src, cell) {
  if (!cell || !src) return src
  const { position: p, normal: n, skinIndex: b, aMat: m, aTag: t, color: c } = src.attributes
  const index = src.index ? src.index.array : Uint32Array.from({ length: p.count }, (_, i) => i)
  const spots = new Map()
  const map = new Uint32Array(p.count)
  const first = []
  const sum = []
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [n.getX(i), n.getY(i), n.getZ(i)]
    const [ax, ay, az] = [Math.abs(x), Math.abs(y), Math.abs(z)]
    const face = ax > ay && ax > az ? (x > 0 ? 0 : 1) : ay > az ? (y > 0 ? 2 : 3) : z > 0 ? 4 : 5
    const tone = c ? Math.round(c.getX(i) * 3) * 16 + Math.round(c.getY(i) * 3) * 4 + Math.round(c.getZ(i) * 3) : 0
    const key = `${Math.round(p.getX(i) / cell)},${Math.round(p.getY(i) / cell)},${Math.round(p.getZ(i) / cell)},${face},${tone},${b ? b.getX(i) : 0},${m ? m.getZ(i) : 0},${t ? t.getX(i) : 0}`
    let k = spots.get(key)
    if (k === undefined) {
      spots.set(key, (k = first.length))
      first.push(i)
      sum.push([0, 0, 0, 0, 0, 0, 0])
    }
    map[i] = k
    const s = sum[k]
    s[0]++; s[1] += p.getX(i); s[2] += p.getY(i); s[3] += p.getZ(i); s[4] += x; s[5] += y; s[6] += z
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a] of Object.entries(src.attributes)) {
    const size = a.itemSize
    const out = new a.array.constructor(first.length * size)
    first.forEach((i, k) => { for (let j = 0; j < size; j++) out[k * size + j] = a.array[i * size + j] })
    g.setAttribute(name, new THREE.BufferAttribute(out, size, a.normalized))
  }
  sum.forEach(([k, x, y, z, nx, ny, nz], i) => {
    const l = Math.hypot(nx, ny, nz) || 1
    g.attributes.position.setXYZ(i, x / k, y / k, z / k)
    g.attributes.normal.setXYZ(i, nx / l, ny / l, nz / l)
  })
  const idx = []
  const seen = new Set()
  for (let i = 0; i < index.length; i += 3) {
    const [x, y, z] = [map[index[i]], map[index[i + 1]], map[index[i + 2]]]
    if (x === y || y === z || x === z) continue
    const key = [x, y, z].sort((q, r) => q - r).join()
    if (seen.has(key)) continue
    seen.add(key)
    idx.push(x, y, z)
  }
  g.setIndex(idx)
  return g
}

function animalParts(def) {
  if (SCULPTED[def.id]) return SCULPTED[def.id]
  const { dims, J } = sculptAnimal(def)
  const at = restPose(dims)
  const solid = []
  const coat = []
  for (const [name, { gear, fur }] of Object.entries(J)) {
    for (const g of gear) {
      if (name === 'torso' && !g.userData.tag && [1, 2, 0].includes(g.attributes.aMat.getZ(0)) && (g.attributes.aMat.getZ(0) || g.attributes.aMat.getW(0) > 0.5)) g.userData.tag = 1
      if (g.userData.tag & 1) g.userData.bare = g.attributes.color.array.slice()
      solid.push(rigPart(name, g, dims, at))
    }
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
  /* outfits replace the colour of the cloth, so the shade in its folds is kept apart */
  let back = null
  for (const g of solid) {
    const { tag = 0, bare } = g.userData
    const c = g.attributes.color.array
    const p = g.attributes.position
    g.setAttribute('aTag', new THREE.BufferAttribute(new Float32Array(p.count * 2).map((_, i) => (i % 2 ? (bare ? Math.max(...[0, 1, 2].map((k) => c[((i - 1) / 2) * 3 + k] / Math.max(1e-4, bare[((i - 1) / 2) * 3 + k]))) : 1) : tag)), 2))
    if (tag & 1) for (let i = 0; i < p.count; i++) {
      if (Math.abs(p.getX(i)) > 0.2) continue
      const row = Math.floor((p.getY(i) - dims.hipY) * 20)
      back ??= []
      back[row] = Math.min(back[row] ?? 0, p.getZ(i))
    }
  }
  const z = dims.spread * dims.scale
  const cape = capeFor(dims, at, back)
  const straps = mergeGeometries([...footStrap(-z, def.accent), ...footStrap(z, def.accent), ...truck(-AXLE_Z, def.accent), ...truck(AXLE_Z, def.accent)])
  return (SCULPTED[def.id] = { dims, at, cape, solid: thin(mergeGeometries(solid), pick(0, 0.019, 0.022)), coat: coat.length ? mergeGeometries(coat) : null, art: boardArt(def), straps: thin(straps, pick(0, 0.018, 0.02)), wheels: thin(wheelPair(def.accent), pick(0, 0.026, 0.028)) })
}

/* A cape cut to fit: it hangs from the shoulders and follows the back down to the tail. */
function capeFor(dims, at, back = []) {
  const [U, V] = [10, 12]
  const [top, low] = [dims.headY - 0.23, -0.1]
  const pos = []
  const tag = []
  const idx = []
  let deep = 0
  for (let j = 0; j <= V; j++) {
    const t = j / V
    const y = lerp(top, low, t)
    for (let q = 0; q < 3; q++) deep = Math.min(deep, back[Math.floor(y * 20) + q - 1] ?? 0)
    const wide = lerp(dims.shoulder[0] * 0.92, dims.shoulder[0] * 1.35, Math.pow(t, 0.8))
    for (let i = 0; i <= U; i++) {
      const u = (i / U) * 2 - 1
      const fold = Math.cos(u * Math.PI * 3) * 0.022 * t
      pos.push(u * wide - at.chest[0], y + dims.hipY - at.chest[1] - u * u * 0.03 * (1 - t), deep - 0.035 + u * u * lerp(0.15, 0.05, t) + fold - 0.05 * t - at.chest[2])
      tag.push(4 + (Math.abs(u) > 0.93 ? 0.95 : 0), t)
      if (i && j) { const n = j * (U + 1) + i; idx.push(n - U - 2, n - U - 1, n - 1, n - U - 1, n, n - 1) }
    }
  }
  const sheet = (flip) => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.map((v, i) => (i % 3 === 2 && !flip ? v - 0.008 : v)), 3))
    g.setIndex(flip ? idx.toReversed() : idx)
    g.computeVertexNormals()
    stock(g, '#ffffff', FABRIC)
    return g.setAttribute('aTag', new THREE.Float32BufferAttribute(tag, 2))
  }
  return mergeGeometries([sheet(false), sheet(true)])
}

/* the cheetah at full stretch: long golden streaks rushing past its flanks */
function speedLines() {
  const r = seeded(66)
  const pos = []
  const flow = []
  for (let i = 0; i < 22; i++) {
    const a = r() * TAU
    const far = 0.75 + r() * 0.95
    const [x, y] = [Math.cos(a) * far, 1.25 + Math.sin(a) * far * 0.95]
    const [from, long, w, seed] = [-1.6 + r() * 1.6, 2.4 + r() * 2.8, 0.012 + r() * 0.022, r()]
    for (const [dx, dy] of [[w, 0], [0, w]]) for (const [k, t] of [[-1, 0], [1, 0], [-1, 1], [1, 0], [1, 1], [-1, 1]]) {
      pos.push(x + dx * k, y + dy * k, from + long * t)
      flow.push(t, seed)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 2))
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uA: { value: 0 }, uT: { value: 0 } },
    vertexShader: 'attribute vec2 aFlow; varying vec2 vF; void main(){ vF = aFlow; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uA; uniform float uT; varying vec2 vF;
      void main(){ float p = fract(vF.x*.7-uT*(2.2+vF.y*1.6)+vF.y*7.); float a = smoothstep(0.,.5,p)*smoothstep(1.,.86,p)*smoothstep(0.,.18,vF.x)*smoothstep(1.,.55,vF.x);
        gl_FragColor = vec4(mix(vec3(.62,.5,.33), vec3(.95,.9,.8), p)*a*uA*.26, 1.); }`,
  }))
  m.frustumCulled = false
  return m
}

/* paw prints of light that trot up and round the dog */
function pawTrail() {
  const r = 1.75
  const pos = []
  const uv = []
  const col = []
  const tint = ['#f0b51f', '#d8423c', '#3a7fd0', '#f4ead8'].map((k) => new THREE.Color(k).toArray())
  const n = 18
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU * 2
    const y = 0.35 + (i / n) * 2.5 + (i % 2 ? 0.2 : 0)
    const k = 0.24
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const at = (u, v) => [ca * r - sa * u * k, y + v * k, sa * r + ca * u * k]
    /* toes point the way they walk */
    for (const [u, v, s, t] of [[-1, -1, 0, 1], [1, -1, 0, 0], [1, 1, 1, 0], [-1, -1, 0, 1], [1, 1, 1, 0], [-1, 1, 1, 1]]) {
      pos.push(...at(u, v))
      uv.push(s, 1 - t)
      col.push(...tint[i % 4])
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, opacity: 0, map: canvasTexture(128, 128, (c, w) => {
    const r = seeded(31)
    c.shadowColor = '#ffffff'
    c.shadowBlur = 9
    c.globalAlpha = 0.72
    paw(c, w / 2, w / 2, w * 0.32, '#ffffff')
    c.shadowBlur = 0
    /* grains missing from the print, and grains strewn round it */
    for (let i = 0; i < 1500; i++) {
      const [x, y, k] = [r() * w, r() * w, 0.4 + r() * 1.5]
      c.globalCompositeOperation = i % 4 ? 'destination-out' : 'source-atop'
      c.globalAlpha = i % 4 ? 0.2 + r() * 0.45 : 0.5
      c.fillStyle = i % 8 ? '#ffffff' : '#d8d0c4'
      c.fillRect(x, y, k, k)
    }
    c.globalCompositeOperation = 'source-over'
    for (let i = 0; i < 90; i++) {
      const [a, d] = [r() * TAU, (0.24 + r() * 0.2) * w]
      c.globalAlpha = 0.25 + r() * 0.4
      c.fillRect(w / 2 + Math.cos(a) * d, w / 2 + Math.sin(a) * d, 1.4, 1.4)
    }
  }) }))
  m.frustumCulled = false
  return m
}

/* the wolf howls under a pale moon of its own */
function moonlight() {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, fog: false, opacity: 0,
    map: canvasTexture(512, 512, (c, w) => {
      const r = seeded(77)
      const halo = c.createRadialGradient(w / 2, w / 2, w * 0.2, w / 2, w / 2, w / 2)
      halo.addColorStop(0, 'rgba(196,212,240,.75)')
      halo.addColorStop(0.1, 'rgba(120,146,196,.5)')
      halo.addColorStop(0.4, 'rgba(62,84,136,.26)')
      halo.addColorStop(1, 'rgba(40,58,104,0)')
      c.fillStyle = halo
      c.fillRect(0, 0, w, w)
      const R = w * 0.215
      const pits = Array.from({ length: 150 }, () => {
        const [a, d] = [r() * TAU, Math.sqrt(r()) * 0.97]
        return [Math.cos(a) * d, Math.sin(a) * d, 0.018 + Math.pow(r(), 4) * 0.12, 0.5 + r() * 0.5]
      })
      const seas = [[-0.35, -0.35, 0.34], [0.05, -0.42, 0.24], [0.36, -0.22, 0.26], [-0.55, 0.08, 0.3], [0.42, 0.1, 0.2], [-0.2, 0.18, 0.24], [0.62, -0.02, 0.13]]
      const wave = (x, y) => Math.sin(x * 7 + Math.sin(y * 9) * 1.3) * Math.sin(y * 8 + Math.sin(x * 11) * 1.1)
      const img = c.getImageData(0, 0, w, w)
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
        const [x, y] = [(i - w / 2) / R, (j - w / 2) / R]
        const d = Math.hypot(x, y)
        if (d > 1.01) continue
        const fine = wave(x * 2.3 + 1, y * 2.3) * 0.5 + wave(x * 5.1, y * 5.1 + 2) * 0.3 + wave(x * 11, y * 11) * 0.2
        let sea = 0
        for (const [sx, sy, sr] of seas) sea = Math.max(sea, smooth(sr * 1.12, sr * 0.72, Math.hypot(x - sx, y - sy) + fine * 0.07))
        let v = 0.93 + fine * 0.05 - sea * 0.3
        for (const [px, py, pr, deep] of pits) {
          const [ex, ey] = [x - px, y - py]
          if (Math.abs(ex) > pr * 1.4 || Math.abs(ey) > pr * 1.4) continue
          const q = Math.hypot(ex, ey) / pr
          /* the far wall catches the light, the near one lies in shadow */
          if (q < 1.35) v += deep * 0.2 * Math.sin(clamp(q, 0, 1.35) / 1.35 * Math.PI) * ((ex * 0.7 + ey * 0.7) / pr) * (q < 1 ? 1 : -0.6)
        }
        v *= 0.62 + 0.38 * Math.pow(Math.max(0, 1 - d * d), 0.3)
        v *= 0.94 + 0.1 * clamp(-x * 0.6 - y * 0.6, -1, 1)
        const k = smooth(1.01, 0.985, d)
        const o = (i + j * w) * 4
        for (const [n, tone] of [[0, 250], [1, 247], [2, 238]]) img.data[o + n] = lerp(img.data[o + n], clamp(v, 0, 1.02) * tone, k)
        img.data[o + 3] = lerp(img.data[o + 3], 255, k)
      }
      c.putImageData(img, 0, 0)
      for (let i = 0; i < 60; i++) {
        const [x, y, k] = [w * (0.16 + r() * 0.68), w * (0.6 + (r() - 0.5) * 0.1), w * (0.03 + r() * 0.06)]
        const veil = c.createRadialGradient(0, 0, 0, 0, 0, k)
        veil.addColorStop(0, 'rgba(206,218,240,.13)')
        veil.addColorStop(1, 'rgba(206,218,240,0)')
        c.setTransform(2.6, 0, 0, 0.62, x, y)
        c.fillStyle = veil
        c.fillRect(-k, -k, k * 2, k * 2)
      }
      c.setTransform(1, 0, 0, 1, 0, 0)
    }),
  }))
  m.renderOrder = 2
  return m
}

/* which signature tricks turn level like a top; the others go over like a wheel */
const SPINS_FLAT = { dash: [2], rusty: [0, 2], blaze: [0, 2], tank: [2], coby: [0], croc: [1, 2], eagle: [2, 3], tamaraw: [0, 2, 3], chameleon: [2, 3] }

/* Bands that climb round the rider: sheets of river water, wisps of high wind, or silk in every colour.
   Each is torn by noise and thins out toward its ends. */
const RIBBONS = {
  croc: { n: 3, turns: 0.6, wide: 0.3, r: 1.85, glsl: `float f = n31(vec3(uv.x*16.-uT*5., uv.y*3., 2.)), e = smoothstep(0.,.3,uv.y)*smoothstep(1.,.62+.3*f,uv.y);
    a = e*smoothstep(.28,.62,f+.18)*.62; float foam = smoothstep(.6,.95,uv.y+f*.32); col = mix(vec3(.05,.24,.22), vec3(.86,.97,.93), foam*.85+.22*smoothstep(.55,.9,f)); a = mix(a, e*.6*smoothstep(.45,.65,f), foam)*.62;` },
  eagle: { n: 5, turns: 0.6, wide: 0.34, r: 1.9, glsl: `float f = n31(vec3(uv.x*9.-uT*4., uv.y*7., 5.));
    a = smoothstep(.0,.5,uv.y)*smoothstep(1.,.5,uv.y)*smoothstep(.35,.8,f)*.42; col = vec3(.9,.95,1.);` },
  chameleon: { n: 6, turns: 0.75, wide: 0.24, r: 1.6, glsl: `vec3 q = vec3(uv.x*46., uv.y*5., 1.); q.x += .5*mod(floor(q.y),2.); float d = length(fract(q.xy)-.5), r = h31(floor(q));
    a = smoothstep(.5,.34,d)*step(.3,r)*smoothstep(0.,.2,uv.y)*smoothstep(1.,.8,uv.y)*.72; vec3 hue = .5+.5*cos(6.2832*(uv.x*1.2-uT*.5+vK+vec3(0.,.33,.67))); col = hue*hue*(.7+.5*r)*(1.1-d);` },
}
function ribbons(kind) {
  const { n, turns, wide, r, glsl } = RIBBONS[kind]
  const pos = []
  const uv = []
  const own = []
  const idx = []
  const steps = 56
  for (let k = 0; k < n; k++) for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const a = (k / n) * TAU + t * TAU * turns
    const y = 0.15 + ((k * 0.618) % 1) * 0.7 + t * 1.7
    for (const v of [0, 1]) {
      const R = r * (1 + v * 0.16) + Math.sin(t * 9 + k) * 0.08
      pos.push(Math.cos(a) * R, y + v * wide, Math.sin(a) * R)
      uv.push(t, v)
      own.push(k / n)
    }
    if (i) { const m = (k * (steps + 1) + i) * 2; idx.push(m - 2, m, m - 1, m - 1, m, m + 1) }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('aK', new THREE.Float32BufferAttribute(own, 1))
  g.setIndex(idx)
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uA: { value: 0 }, uT: { value: 0 } },
    vertexShader: 'attribute float aK; varying vec2 vU; varying float vK; void main(){ vU = uv; vK = aK; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uA; uniform float uT; varying vec2 vU; varying float vK; ${NOISE_GLSL}
      void main(){ vec2 uv = vU; uv.x += vK*3.7; float a; vec3 col; ${glsl} a *= uA*smoothstep(0.,.22,vU.x)*smoothstep(1.,.6,vU.x); if (a < .01) discard; gl_FragColor = vec4(col, a);
      #include <colorspace_fragment>
      }`,
  }))
  m.frustumCulled = false
  return m
}

/* k: how strongly the spirit shows, from 0 to 1 */
function showSpirit(rig, k, time, camera, menu) {
  const m = rig.spirit
  if (!m) return
  m.visible = k > 0.02
  if (!m.visible) return
  if (rig.def.id === 'dash') {
    m.material.uniforms.uA.value = k
    m.material.uniforms.uT.value = time
    m.rotation.y = menu ? Math.PI : 0
  } else if (RIBBONS[rig.def.id]) {
    m.material.uniforms.uA.value = k
    m.material.uniforms.uT.value = time
    m.rotation.y = -time * (rig.def.id === 'croc' ? 3.6 : 2.6)
  } else if (rig.def.id === 'coby') {
    m.material.opacity = k * 0.85
    m.rotation.y = time * 3
  } else {
    /* above the head and ahead of the rider, so it never hides the trail */
    m.material.opacity = k * 0.9
    m.position.set(0, menu ? 2.9 : 5.1, menu ? -1.9 : -2.2)
    m.quaternion.copy(rig.root.quaternion).invert().multiply(camera.quaternion)
  }
}

/* Where the rim of a hat runs on each head: its height and depth above the root of the head and how far it leans
   (below 0 = higher in front), and how thick the coat under it is. press = how flat hair or a crest is pushed down.
   ear = the root of an ear; cap and wide = where a hat moves it: out to the side, down to just under the rim, turned
   outwards, and its size. back = a crest of feathers that lies down. droop = how much of a hanging brim is kept. */
const HAT_AT = {
  dash: { at: [0.174, -0.035], lean: -0.13, nap: 0.007, ear: [0.11, 0.2, -0.035], cap: [0.148, 0.142, 1.35, 1], wide: [0.15, 0.12, 1.65, 0.95] },
  rusty: { at: [0.222, -0.015], lean: -0.14, nap: 0.022, ear: [0.175, 0.262, -0.035], cap: [0.262, 0.172, 1.2, 0.95], wide: [0.26, 0.115, 1.7, 0.82] },
  blaze: { at: [0.192, -0.04], lean: -0.13, nap: 0.016, ear: [0.11, 0.2, -0.055], cap: [0.18, 0.15, 1.05, 1], wide: [0.182, 0.115, 1.75, 0.95] },
  tank: { at: [0.178, -0.055], lean: -0.1, nap: 0.018, press: 0.6 },
  coby: { at: [0.192, -0.035], lean: -0.14, nap: 0.007, ear: [0.14, 0.215, -0.04], cap: [0.168, 0.16, 0.15, 1], wide: [0.168, 0.135, 0.15, 1] },
  croc: { at: [0.153, -0.088], lean: -0.25, nap: 0.005, droop: 0.25 },
  eagle: { at: [0.185, -0.02], lean: -0.1, nap: 0.005, back: [1.4, 1.75] },
  tamaraw: { at: [0.195, -0.035], lean: -0.14, nap: 0.01 },
  chameleon: { at: [0.172, -0.08], lean: -0.3, nap: 0.005, press: 0.55 },
}
/* Puts on what is asked for and takes off the rest: { board, hat, fit, wheels }. */
function dressRig(rig, look, keep) {
  rig.axles.forEach((a) => { a.geometry = wheelsOf(rig.def, look.wheels) })
  const fit = FITS.indexOf(look.fit) + 1
  rig.wear.fit.value = fit
  rig.cape.visible = CAPED.includes(look.fit)
  const cutOf = HAT_CUT[look.hat]
  rig.wear.hat.value = !cutOf ? 0 : cutOf.shell ? 2 : cutOf.hug ? 1 : 1.3
  if (rig.hat.userData.id !== look.hat) {
    rig.hat.clear()
    rig.hat.userData = { id: look.hat }
    const made = look.hat && hatParts(look.hat, rig.def)
    rig.hat.visible = !!made
    const { at, lean, ear, cap, wide, back, press = 1 } = HAT_AT[rig.def.id]
    const shut = !!cutOf?.shell
    const tip = lean + (cutOf?.tip || 0)
    if (made) rig.hat.scale.setScalar(made.size)
    rig.hat.rotation.x = tip
    /* the head makes room under a closed hat, and comes back when it is off */
    const { rim, ears, tuck } = rig.wear.press
    rim.value.set(at[0] + rig.at[1], at[1] + rig.at[2], Math.tan(tip), shut ? made.reach : 0)
    const lid = shut || cutOf?.lid
    rig.wear.press.flat.value = lid ? press : 1
    const to = cutOf?.wide ? wide : cap
    if (ear) ears.value.set(ear[0], ear[1] + rig.at[1], ear[2])
    if (shut && to) tuck.value.set(to[0], to[1] + rig.at[1], to[2], to[3])
    else tuck.value.w = 0
    rig.crest = lid && back ? back[cutOf.wide || cutOf.lid ? 1 : 0] : 0
    if (made) {
      for (const g of [made.still, made.moving]) if (g) {
        const m = new THREE.Mesh(g, rig.gear)
        m.castShadow = true
        rig.hat.add(m)
      }
      rig.hat.userData.turn = made.turn
    }
  }
  const form = look.board ? deckForm(look.board) : null
  rig.deck.geometry = form ? form.deck : BOARDS[rig.def.id]
  rig.trim.visible = !!form
  if (form) rig.trim.geometry = form.trim
  const art = look.board ? deckArt(look.board, keep) : { map: animalParts(rig.def).art, light: null }
  if (rig.paint.map === art.map) return
  if (!rig.paint.emissiveMap !== !art.light) rig.paint.needsUpdate = true
  rig.paint.map = art.map
  rig.paint.emissiveMap = art.light
  rig.paint.emissive.set(art.light ? '#ffffff' : '#000000')
  rig.paint.emissiveIntensity = 1.15
}

function buildAnimal(def) {
  const { dims, at, solid, coat, art, straps, wheels } = animalParts(def)
  const root = new THREE.Group()
  const tilt = grp(root, 0, RIDE, 0)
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

  const dust = { value: 0 }
  const flex = { value: new THREE.Vector2() }
  const spots = def.id === 'dash' ? dims.hipY + 0.86 : 0
  const morph = { value: new THREE.Vector3() }
  const wear = { fit: { value: 0 }, hat: { value: 0 }, flex, grey: { value: 0 }, press: { rim: { value: new THREE.Vector4() }, ears: { value: new THREE.Vector3() }, tuck: { value: new THREE.Vector4() }, flat: { value: 1 } } }
  const gear = gearMaterial(dust, spots, def.id, morph, wear)
  const fur = coatMaterial(dust, spots, wear.grey, wear.press)
  /* a board from the shop keeps its colours */
  wear.deck = { value: 0 }
  const skin = (geo, mat) => {
    const m = new THREE.SkinnedMesh(geo, mat)
    m.bind(skeleton, new THREE.Matrix4())
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.2, 0), 3.6)
    root.add(m)
    return m
  }
  const body = skin(solid, gear)
  body.castShadow = body.receiveShadow = true
  body.customDepthMaterial = riderShadow(wear)
  let pelt = null
  if (coat) {
    const g = new THREE.InstancedBufferGeometry()
    for (const [k, a] of Object.entries(coat.attributes)) g.setAttribute(k, a)
    g.setIndex(coat.index)
    g.setAttribute('aLayer', LAYER_ORDER)
    g.instanceCount = FUR_LAYERS
    pelt = skin(g, fur)
    pelt.receiveShadow = true
  }

  const paint = new THREE.MeshStandardMaterial({ map: art, roughness: 0.22, metalness: 0.1, envMap: GEAR.envMap, envMapIntensity: 0.7 })
  paint.onBeforeCompile = (sh) => {
    drain(sh, wear.deck)
    sh.uniforms.uFlex = flex
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uFlex;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float tip = max(abs(position.z)-.3, 0.); transformed.y += (position.z < 0. ? uFlex.x : uFlex.y)*tip*tip; }')
  }
  const deck = new THREE.Mesh(BOARDS[def.id], paint)
  /* everything that stands out from a board of the Gold Shop */
  const trim = new THREE.Mesh(straps, gear)
  trim.visible = false
  const buckles = new THREE.Mesh(straps, gear)
  const axles = [-1, 1].map((end) => {
    const m = new THREE.Mesh(wheels, gear)
    m.position.set(0, TYRE - RIDE, end * AXLE_Z)
    m.rotation.order = 'ZYX'
    return m
  })
  for (const m of [deck, trim, buckles, ...axles]) {
    m.castShadow = !LEVEL || m === deck
    m.receiveShadow = true
    board.add(m)
  }

  const cape = new THREE.Mesh(animalParts(def).cape, gear)
  cape.castShadow = true
  cape.visible = false
  bone.chest.add(cape)
  const hat = new THREE.Group()
  hat.visible = false
  hat.position.set(0, ...HAT_AT[def.id].at)
  bone.head.add(hat)
  const rig = { at: at.head, crest: 0, deck, trim, wear, cape, hat, gear, paint, root, tilt, pivot, inner, char, board, axles, rolled: 0, whirl: 0, sunk: 0, def, dims, bone, dust, flex, morph, now: { ...POSE }, want: { ...POSE }, rate: {}, holdL: 0, holdR: 0, sway: new Float32Array(10), clock: null }
  rig.reach = (dims.hipY + dims.shoulder[1] + dims.elbow + dims.wrist) * dims.scale
  rig.detail = (dist, cap, shadow = true) => {
    body.castShadow = shadow || !LEVEL
    if (!pelt) return
    const n = dist < 12 ? cap : dist < 42 ? Math.min(FUR_BEST / 2, LEVEL ? cap : 99) : 0
    pelt.visible = n > 0
    pelt.geometry.instanceCount = n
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
  if (def.id === 'rusty') {
    /* the bamboo pole for the tail-whip */
    const cane = [new THREE.CylinderGeometry(0.036, 0.036, 2.3, 9)]
    for (let i = 0; i < 6; i++) cane.push(new THREE.TorusGeometry(0.037, 0.011, 5, 10).rotateX(Math.PI / 2).translate(0, i * 0.42 - 1.05, 0))
    rig.staff = new THREE.Mesh(mergeGeometries(cane), new THREE.MeshLambertMaterial({ color: '#8fb53a' }))
    rig.staff.castShadow = true
    rig.staff.visible = false
    char.add(rig.staff)
  }
  if (def.id === 'chameleon') {
    /* the tongue: a tapering cord with a sticky club at the end */
    const flesh = new THREE.MeshStandardMaterial({ color: '#ff4f6e', roughness: 0.18, envMap: GEAR.envMap, envMapIntensity: 0.6 })
    rig.tongue = new THREE.Group()
    rig.tongue.add(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.04, 1, 10).translate(0, 0.5, 0), flesh), new THREE.Mesh(new THREE.SphereGeometry(0.075, 16, 12).scale(1.1, 0.8, 1.1), flesh))
    rig.tongue.visible = false
    char.add(rig.tongue)
  }
  rig.vortex = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 0.7, 4.6, 20, 1, true), glow('#cddaf0', 0.55))
  rig.vortex.material.map = canvasTexture(256, 128, (c, w, h) => {
    c.fillStyle = '#000'
    c.fillRect(0, 0, w, h)
    const r = seeded(12)
    c.lineCap = 'round'
    for (let i = 0; i < 46; i++) {
      const [x, y, long, k] = [r() * w, r() * h * 1.6 - h * 0.1, 60 + r() * 150, 1 + Math.pow(r(), 2) * 9]
      for (const turn of [-w, 0]) for (const soft of [1, 0.6, 0.28]) {
        c.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.09})`
        c.lineWidth = k * soft
        c.beginPath()
        c.moveTo(x + turn, y)
        c.quadraticCurveTo(x + turn + long * 0.5, y - long * 0.16, x + turn + long, y - long * 0.36)
        c.stroke()
      }
    }
    const ends = c.createLinearGradient(0, 0, 0, h)
    for (const [at, dark] of [[0, 1], [0.3, 0], [0.75, 0], [1, 1]]) ends.addColorStop(at, `rgba(0,0,0,${dark})`)
    c.fillStyle = ends
    c.fillRect(0, 0, w, h)
  })
  rig.vortex.material.map.wrapS = THREE.RepeatWrapping
  rig.vortex.position.y = 1.7
  rig.vortex.visible = false
  inner.add(rig.vortex)
  rig.spirit = def.id === 'dash' ? speedLines() : def.id === 'blaze' ? moonlight() : def.id === 'coby' ? pawTrail() : RIBBONS[def.id] ? ribbons(def.id) : null
  if (rig.spirit) {
    rig.spirit.visible = false
    root.add(rig.spirit)
  }
  rig.aura = new THREE.Mesh(
    new THREE.IcosahedronGeometry(2.1, 3),
    new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uA: { value: 0 }, uT: { value: 0 }, uLow: { value: new THREE.Color(...({ dash: [0.8, 0.6, 0.32], blaze: [0.55, 0.66, 0.85], tank: [0.7, 0.45, 0.2], coby: [0.85, 0.5, 0.2], croc: [0.1, 0.45, 0.4], eagle: [0.6, 0.72, 0.9], tamaraw: [0.6, 0.42, 0.14], chameleon: [0.9, 0.2, 0.6] }[def.id] || [1, 0.35, 0.05])) }, uHigh: { value: new THREE.Color(...({ dash: [1, 0.92, 0.72], blaze: [0.94, 0.97, 1], tank: [1, 0.82, 0.5], coby: [1, 0.9, 0.6], croc: [0.75, 1, 0.92], eagle: [1, 0.98, 0.9], tamaraw: [1, 0.86, 0.45], chameleon: [0.4, 1, 0.7] }[def.id] || [1, 0.8, 0.3])) } },
      vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ vec4 m = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix*normal); vV = normalize(-m.xyz); vP = position; gl_Position = projectionMatrix*m; }`,
      fragmentShader: `uniform float uA; uniform float uT; uniform vec3 uLow; uniform vec3 uHigh; varying vec3 vN; varying vec3 vV; varying vec3 vP;
        void main(){ float f = abs(dot(vN,vV)); float shell = smoothstep(.02,.4,f)*smoothstep(1.,.45,f);
        vec3 p = vP; p.xy += .35*vec2(sin(p.z*2.1-uT*5.), cos(p.z*1.7-uT*4.3));
        float w = sin(p.x*4.6+sin(p.y*3.1+uT*1.3)*1.7)*sin(p.y*4.2+sin(p.x*2.7-uT)*1.5)*.5+.5; w *= .6+.4*sin(p.z*3.-uT*13.+p.x*2.);
        w = smoothstep(.42,.95,w); float a = shell*w*uA*.5; gl_FragColor = vec4(mix(uLow,uHigh,w)*a, a*.6); }`,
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
  bx: 0, by: 0, bz: 0, tipX: 0, tipY: 0, tipZ: 0, lx: 0.6, ly: -0.5, lz: 0.35, rx: 0.62, ry: -0.5, rz: 0.1, curl: 0.35, free: 0, prop: 0, lift: 0, cork: 0, slide: 0, wipe: 0, lids: 0, jaw: 0,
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
/* what the signature tricks hold on to: a rear wheel, or the edge of the deck */
const WHEEL_HOLD = { hand: 'R', at: [1, 0], wheel: true }

const V = Array.from({ length: 12 }, () => new THREE.Vector3())
const Q = Array.from({ length: 8 }, () => new THREE.Quaternion())
const M4 = Array.from({ length: 5 }, () => new THREE.Matrix4())
const EUL = new THREE.Euler()
const HALF_X = new THREE.Vector3()
const HANDS = { L: new THREE.Vector3(), R: new THREE.Vector3() }
const turn = (q, x, y, z, order = 'YXZ') => q.setFromEuler(EUL.set(x, y, z, order))
const NO_MOVES = []
const SHARE = [0, 0, 0, 0]
const UP_Y = new THREE.Vector3(0, 1, 0)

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
  dash: { k: 0.94, fold: 0.16, lx: 0.2, ly: -0.84, lz: 0.32, curl: 0.4 },
  rusty: { k: 0.9, fold: 0.2, lx: 0.24, ly: -0.62, lz: 0.5, curl: 0.7 },
  blaze: { k: 0.88, fold: 0.34, lx: 0.26, ly: -0.86, lz: 0.34, curl: 0.6 },
  tank: { k: 0.84, fold: 0.52, lx: 0.3, ly: -0.94, lz: 0.42, curl: 1.5 },
  coby: { k: 0.92, fold: 0.2, lx: 0.2, ly: -0.84, lz: 0.36, curl: 0.5 },
  croc: { k: 0.88, fold: 0.2, lx: 0.3, ly: -0.74, lz: 0.42, curl: 0.5 },
  eagle: { k: 0.96, fold: 0.06, lx: 0.12, ly: -0.94, lz: 0.02, curl: 0.2 },
  tamaraw: { k: 0.92, fold: 0.2, lx: 0.26, ly: -0.86, lz: 0.32, curl: 0.6 },
  chameleon: { k: 0.8, fold: 0.34, lx: 0.3, ly: -0.5, lz: 0.56, curl: 0.6 },
}
/* The little things animals do on their own, one after the other. */
function idle(want, id, time) {
  const c = time % 10
  if (id === 'dash') {
    /* sinks into a stalking crouch with the eyes locked ahead, shoulders rolling, then stretches, chirps and licks a paw */
    const stalk = within(c, 0.8, 3.8)
    const creep = Math.sin(time * 3.2)
    mixPose(want, { k: 0.66, fold: 0.86, nod: -0.4, gaze: 0, twist: creep * 0.16, side: creep * 0.05, lx: 0.3, ly: -0.62 + creep * 0.12, lz: 0.62, curl: 0.5, lids: 0.35 }, stalk)
    mixPose(want, { k: 1, fold: -0.2, nod: -0.4, gaze: Math.sin(time * 1.4) * 0.3, lx: 0.5, ly: 0.8, lz: 0.1, curl: -0.1, jaw: 0.8, lids: 0.9 }, within(c, 4.2, 5.8))
    want.jaw += Math.max(0, Math.sin(time * 13)) * 0.5 * within(c, 6, 6.8, 0.2)
    mixPose(want, { wipe: 1, nod: 0.2, fold: 0.2, roll: -0.14, lids: 0.75 }, within(c, 7, 9.6))
  } else if (id === 'rusty') {
    /* rears up with a paw in the air, as a panda does to reach the high bamboo, sniffs about, then washes its face */
    mixPose(want, { k: 1, fold: -0.08, nod: 0.02, gaze: 0, lx: 0.5, ly: 0.78, lz: 0.32, curl: 0.2, jaw: 0.35 }, within(c, 1, 3.8))
    want.nod += (Math.sin(time * 14) * 0.035 - 0.12) * within(c, 4, 5.8)
    mixPose(want, { wipe: 1, nod: 0.2, fold: 0.26, roll: -0.12, lids: 0.8 }, within(c, 6.2, 9.2))
  } else if (id === 'coby') {
    /* pants happily, cocks its head at a sound, barks twice, sits and offers a paw, shakes itself */
    want.jaw = 0.42 + Math.sin(time * 13) * 0.13
    const listen = within(c, 0.8, 3)
    mixPose(want, { roll: Math.sin(time * 1.9) > 0 ? 0.42 : -0.42, jaw: 0.02, lids: 1 }, listen)
    const bark = within(c, 3.3, 4.6, 0.2)
    want.jaw += Math.max(0, Math.sin(time * 14)) * 0.6 * bark
    want.nod -= Math.max(0, Math.sin(time * 14)) * 0.2 * bark
    mixPose(want, { k: 0.72, fold: 0.18, nod: -0.16, lx: 0.12, ly: 0.02 + Math.sin(time * 6) * 0.1, lz: 0.94, curl: 0.1, jaw: 0.5 }, within(c, 5, 7.7))
    const shake = within(c, 8.2, 9.3, 0.25)
    want.roll += Math.sin(time * 36) * 0.42 * shake
    want.twist += Math.sin(time * 36 + 1) * 0.24 * shake
  } else if (id === 'blaze') {
    /* stands over the pack with a level stare, shakes the dust out of the coat, howls */
    const shake = within(c, 1.4, 2.7, 0.25)
    const howl = within(c, 5, 8.4)
    want.jaw = 0.14 + 0.5 * within(c, 3, 4.8)
    want.nod += 0.1
    want.roll += Math.sin(time * 34) * 0.4 * shake + Math.sin(time * 0.8) * 0.12
    want.twist += Math.sin(time * 34 + 1) * 0.26 * shake
    want.side += Math.sin(time * 34 + 2) * 0.1 * shake
    mixPose(want, { nod: -1.05 + Math.sin(time * 5) * 0.03, gaze: 0.12, roll: 0, k: 0.96, fold: 0.02, lx: 0.24, ly: -0.9, lz: 0.2, jaw: 0.62, lids: 0.7 }, howl)
  } else if (id === 'croc') {
    /* waits without a blink, mouth wide open to cool off, then snaps it shut; sways that tail and stares */
    const gape = within(c, 0.8, 4.4)
    const snap = within(c, 4.45, 4.9, 0.1)
    mixPose(want, { nod: -0.42, gaze: 0.2, jaw: 1, k: 0.94, fold: 0.06, lids: 0.35 }, gape)
    mixPose(want, { nod: 0.16, jaw: 0, fold: 0.34 }, snap)
    mixPose(want, { gaze: Math.sin(time * 1.1) * 0.6, roll: Math.sin(time * 1.1) * 0.12, nod: 0.12, lids: 0.45, jaw: 0.12 + Math.max(0, Math.sin(time * 9)) * 0.12 }, within(c, 5.6, 9.2))
  } else if (id === 'eagle') {
    /* turns the head in quick jerks, preens a wing, then throws both open and beats them twice */
    const jerk = Math.sin(Math.floor(time * 1.6) * 12.9) * 0.75
    want.gaze = jerk
    want.roll = Math.sin(Math.floor(time * 1.6) * 5.3) * 0.22
    mixPose(want, { gaze: 1.15, nod: 0.62, roll: 0.3, lx: 0.4, ly: -0.8, lz: 0.2, jaw: Math.max(0, Math.sin(time * 16)) * 0.3 }, within(c, 2.2, 4.4))
    const beat = Math.sin(time * 7.5)
    mixPose(want, { k: 1, fold: 0.02, gaze: 0, roll: 0, nod: -0.16, lx: 0.97, ly: 0.3 + beat * 0.36, lz: 0.05, jaw: 0.6 }, within(c, 5.4, 8.6))
  } else if (id === 'tamaraw') {
    /* tosses the horns, snorts, chews, and lowers its head as if to charge */
    want.jaw = Math.max(0, Math.sin(time * 5.4)) * 0.3
    want.roll += Math.sin(time * 5.4) * 0.03
    mixPose(want, { nod: 0.75, fold: 0.62, k: 0.78, gaze: 0, twist: Math.sin(time * 6) * 0.12, jaw: 0, lids: 0.45 }, within(c, 1, 3.4))
    want.nod += Math.sin(time * 8) * 0.42 * within(c, 4, 5.4)
    want.roll += Math.sin(time * 8 + 1) * 0.3 * within(c, 4, 5.4)
    mixPose(want, { nod: -0.55, jaw: 0.85, k: 1, fold: 0 }, within(c, 6.4, 8.6))
  } else if (id === 'chameleon') {
    /* rocks to and fro like a leaf before every step, looks about in slow motion, tries a branch that is not there */
    const rock = Math.sin(time * 2.6)
    want.side += rock * 0.1
    want.hz += rock * 0.03
    want.gaze = Math.sin(time * 0.6) * 0.75
    const reach = within(c, 2, 5)
    mixPose(want, { lx: 0.12, ly: 0.12 + rock * 0.12, lz: 0.94, curl: 0.1 + Math.max(0, rock), gaze: 0.1 }, reach)
    mixPose(want, { nod: -0.36, jaw: 0.5, roll: 0.24, lids: 0.6 }, within(c, 6.2, 8.4))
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
  if (id === 'dash') {
    mixPose(want, { jaw: 0.35 + Math.max(0, Math.sin(t * 9)) * 0.5, nod: rank === 1 ? -0.3 : -0.36 }, 0.9)
  } else if (id === 'rusty') mixPose(want, { jaw: 0.3 + beat * 0.35 }, 1)
  else if (id === 'blaze') mixPose(want, { nod: -0.85, jaw: 0.65, lids: 0.6 }, within(t % 6.4, 0.6, 3.4))
  else if (id === 'coby') {
    mixPose(want, { jaw: 0.5 + Math.sin(t * 13) * 0.18, roll: Math.sin(t * 2.4) * 0.26 }, 0.9)
    want.jaw += Math.max(0, Math.sin(t * 14)) * 0.4 * within(t % 4, 0.4, 1.4, 0.2)
  }
  else if (id === 'croc') mixPose(want, { nod: -0.4, jaw: 0.55 + Math.max(0, Math.sin(t * 7)) * 0.45 }, within(t % 5, 0.4, 3.4))
  else if (id === 'eagle') mixPose(want, { jaw: 0.6, nod: -0.24, lx: 0.98, ly: 0.36 + Math.sin(t * 8) * 0.34, lz: 0.05 }, rank === 1 ? 0.55 : 0.9 * within(t % 5, 0.4, 3.4))
  else if (id === 'tamaraw') mixPose(want, { jaw: 0.8, nod: -0.5 + Math.sin(t * 7) * 0.2, roll: Math.sin(t * 3.5) * 0.25 }, within(t % 5, 0.4, 3.4))
  else if (id === 'chameleon') mixPose(want, { jaw: 0.4 + beat * 0.3, side: Math.sin(t * 5) * 0.16, roll: Math.sin(t * 5) * 0.2 }, 0.9)
  else {
    mixPose(want, { jaw: 0.9 }, within(t % 5, 0.4, 2.8))
    if (rank > 1) mixPose(want, { lx: 0.02, ly: -0.3, lz: 0.46 + Math.sin(t * 15) * 0.24, curl: 1.6, fold: 0, nod: -0.22, k: 1 }, within(t % 5, 0.4, 2.8))
  }
  if (id === 'blaze') want.jaw = Math.max(want.jaw, 0.26 + Math.sin(t * 5) * 0.08)
}

/* where the ankles go during the headspin, in the body's own space: a wide split, scissoring a little */
const STEPS_AT = { L: new THREE.Vector3(), R: new THREE.Vector3() }
function splitLegs(dims, share, time) {
  const leg = dims.l1 + dims.l2
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    const v = STEPS_AT[side].set(sg * 0.25, -0.95, 0)
    v.lerp(V[4].set(sg * 0.86, -0.5, sg * (0.1 + Math.sin(time * 5) * 0.14)), share)
    v.multiplyScalar(leg)
    v.x += sg * dims.hipW
    v.y += dims.hipY - 0.02
  }
  return STEPS_AT
}

/* The signature poses. Order: up, down, left, right. t is the clock, p how far the current set is (0 to 1). */
const LYING = { k: 1, hx: 0, hz: 0, fold: 0, twist: 0, side: 0, roll: 0, tipX: 0, tipY: 0, tipZ: 0, free: 1 }
const SIGNATURE = {
  dash: [
    /* prone on the deck, forelegs swept back like a sprinter in full flight */
    () => ({ ...LYING, yaw: Math.PI, gaze: Math.PI, nod: -1.35, lx: 0.42, ly: -0.88, lz: -0.12, rx: 0.42, ry: -0.88, rz: -0.12, curl: 0, jaw: 0.2 }),
    /* paws out to start and to spot the landing, a tight egg in between */
    (t, p) => {
      const flare = 1 - smooth(0.04, 0.24, p) * (1 - smooth(0.8, 0.98, p))
      return { ...BALL, k: lerp(0.5, 0.72, flare), fold: lerp(1, 0.35, flare), nod: -0.35, lx: lerp(0.4, 0.92, flare), ly: lerp(-0.5, 0.3, flare), lz: lerp(0.5, 0, flare), rx: lerp(0.4, 0.92, flare), ry: lerp(-0.5, 0.3, flare), rz: lerp(0.5, 0, flare), jaw: 0.5 }
    },
    /* on its back, hind paws in the air, forepaws paddling */
    (t) => ({ ...LYING, yaw: 0, gaze: 0, nod: 0.55, fold: 0.42, lx: 0.94, ly: 0.02 + Math.sin(t * 14) * 0.24, lz: 0.16, rx: 0.94, ry: 0.02 - Math.sin(t * 14) * 0.24, rz: 0.16, curl: 0, jaw: 0.8 }),
    /* balanced on both forepaws, back arched, hind legs open like scissors */
    (t) => ({ ...LYING, yaw: 0, gaze: 0, nod: -0.7, fold: -0.16, side: Math.sin(t * 5) * 0.06, lx: 0.26, ly: 0.96, lz: 0.06, rx: 0.26, ry: 0.96, rz: 0.06, curl: 0, jaw: 0.3 }),
  ],
  rusty: [
    /* headspin: legs in a split, arms out, the tail whirling on top */
    () => ({ ...LYING, yaw: 0, gaze: 0, nod: 0, lx: 0.9, ly: 0.3, lz: 0.1, rx: 0.9, ry: 0.3, rz: 0.1, curl: 0.1, jaw: 0.4 }),
    () => ({ ...BALL, k: 0.44, fold: 1.25, nod: 0.7, lx: 0.16, ly: -0.6, lz: 0.62, rx: 0.16, ry: -0.6, rz: 0.62, curl: 1.3, lids: 0.5 }),
    /* the pole held across the chest while the board whips round below */
    (t, p) => ({ ...LYING, k: 0.96, yaw: 0.2, gaze: 0.2, nod: 0.18, fold: 0.12, twist: Math.sin(p * Math.PI * 2) * 0.5, lx: 0.5, ly: 0.12, lz: 0.72, rx: 0.5, ry: 0.12, rz: 0.72, curl: 1.4, jaw: 0.5 }),
    /* folded over a rear wheel, the free arm thrown to the sky */
    () => ({ k: 0.5, hx: -0.1, fold: 0.95, side: 0.24, twist: 0.4, tipZ: 0.42, tipX: -0.34, lx: 0.5, ly: 0.86, lz: -0.1, nod: 0.1, curl: 0.15, jaw: 0.45 }),
  ],
  blaze: [
    () => ({ ...LYING, yaw: STANCE, fold: -0.12, gaze: STANCE, nod: -0.6, lx: 0.04, ly: -0.24, lz: 0.44, rx: 0.04, ry: -0.3, rz: 0.4, curl: 0.9, jaw: 0.75, lids: 0.6 }),
    () => ({ ...LYING, k: 0.92, yaw: STANCE, fold: 0.5, gaze: STANCE, twist: 0.2, nod: 0.5, lx: 0.88, ly: 0.12, lz: 0.3, rx: 0.88, ry: 0.22, rz: 0.05, curl: 0.2, jaw: 0.4 }),
    /* stretched out flat, one paw reaching ahead, sweeping round like a blade */
    () => ({ k: 0.94, hx: 0, fold: -0.12, side: 0, twist: 0.15, gaze: STANCE, nod: -0.4, lx: 0.3, ly: 0.93, lz: 0.1, rx: 0.5, ry: -0.75, rz: -0.2, curl: 0.2, jaw: 0.9 }),
    () => ({ k: 0.56, hx: -0.12, fold: 0.9, side: 0.05, twist: 0.4, tipZ: 0.3, tipY: -0.14, lx: 0.66, ly: 0.66, lz: -0.2, nod: 0.3, curl: 0.3, jaw: 0.55 }),
  ],
  coby: [
    /* bent right round after its own tail, jaws snapping */
    (t) => ({ k: 0.66, hx: 0, hz: 0, fold: 0.6, twist: 0.95, side: 0.5, gaze: 1.35, nod: 0.3, roll: 0.25, lx: 0.55, ly: -0.42, lz: -0.3, rx: 0.2, ry: -0.42, rz: 0.66, curl: 0.5, jaw: 0.5 + Math.sin(t * 22) * 0.35 }),
    /* curled up tight, a paw on the board */
    () => ({ ...BALL, k: 0.47, fold: 1.18, nod: 0.45, lx: 0.24, ly: -0.55, lz: 0.6, curl: 1.3, jaw: 0.35 }),
    /* flat out in the air like a hero, one paw ahead, the other along the ribs */
    (t) => ({ ...LYING, yaw: Math.PI, gaze: Math.PI, nod: -1.3, fold: -0.14, twist: Math.sin(t * 3) * 0.08, lx: 0.16, ly: 0.98, lz: 0.06, rx: 0.34, ry: -0.86, rz: 0.1, curl: 0.5, jaw: 0.55 }),
    /* one paw keeps the board, the other is offered for a shake */
    (t) => ({ k: 0.66, hx: -0.06, fold: 0.62, side: 0.05, twist: 0.45, tipZ: 0.2, lx: 0.3, ly: 0.4 + Math.sin(t * 13) * 0.24, lz: 0.8, nod: 0.05, curl: 0.05, jaw: 0.6 }),
  ],
  croc: [
    /* stretched out flat, legs tucked away, jaws clamped on whatever it caught: the roll does the rest */
    (t) => ({ ...LYING, yaw: Math.PI, gaze: Math.PI, nod: -1.42, lx: 0.3, ly: -0.86, lz: 0.2, rx: 0.3, ry: -0.86, rz: 0.2, curl: 0.9, jaw: 0.35 + Math.max(0, Math.sin(t * 9)) * 0.5, lids: 0.4 }),
    /* crouched low, the whole body wound up behind the tail */
    (t, p) => ({ k: 0.56, hx: -0.08, fold: 0.74, twist: 0.55 - 0.7 * p, side: 0.12, lx: 0.9, ly: 0.04, lz: 0.3, rx: 0.9, ry: 0.06, rz: -0.2, nod: 0.1, curl: 0.1, jaw: 0.7 }),
    /* upright in the air with the deck clamped in its jaws, shaking it */
    (t) => ({ ...LYING, k: 1, yaw: Math.PI, gaze: Math.PI, nod: -0.06, fold: 0.06, twist: Math.sin(t * 13) * 0.16, side: Math.sin(t * 13) * 0.05, lx: 0.62, ly: -0.52, lz: 0.4, rx: 0.62, ry: -0.52, rz: 0.4, curl: 1.1, jaw: 0.42, lids: 0.35 }),
    /* folded like a diver, then stretched out with the hands together */
    (t, p) => { const pike = Math.sin(clamp(p * 1.15, 0, 1) * Math.PI); return { k: lerp(0.86, 0.62, pike), hx: 0, fold: lerp(0.05, 1.3, pike), twist: 0.1, side: 0, nod: 0.25, lx: 0.1, ly: lerp(0.95, -0.2, pike), lz: lerp(0.24, 0.95, pike), rx: 0.1, ry: lerp(0.95, -0.2, pike), rz: lerp(0.24, 0.95, pike), curl: 0.05, jaw: 0.2 } },
  ],
  eagle: [
    /* wings folded back against the body, head first */
    (t) => ({ ...LYING, yaw: Math.PI, gaze: Math.PI, nod: -1.3, fold: -0.06, lx: 0.42, ly: -0.88, lz: -0.2 + Math.sin(t * 17) * 0.02, rx: 0.42, ry: -0.88, rz: -0.2 - Math.sin(t * 17) * 0.02, curl: 0.1, jaw: 0.25 }),
    /* one wing to the sky, one to the ground */
    (t) => ({ k: 0.9, hx: 0, fold: 0.05, twist: 0.2, side: Math.sin(t * 6) * 0.05, nod: 0.05, lx: 0.99, ly: 0.06, lz: 0.05, rx: 0.99, ry: 0.06, rz: 0.05, curl: 0, jaw: 0.5 }),
    /* great slow beats, the board hanging from its claws */
    (t) => { const beat = Math.sin(t * 8.5); return { k: 1, hx: 0, hz: 0, fold: 0.32, twist: 0, side: 0, yaw: Math.PI, gaze: Math.PI, nod: 0.12, lx: 0.96, ly: 0.26 + beat * 0.5, lz: 0.08 - beat * 0.1, rx: 0.96, ry: 0.26 + beat * 0.5, rz: 0.08 - beat * 0.1, curl: 0, jaw: 0.5 } },
    /* wrapped in its own wings, then flung wide open */
    (t, p) => { const o = smooth(0.52, 0.8, p); return { k: lerp(0.7, 1, o), hx: 0, fold: lerp(0.55, -0.12, o), twist: 0, side: 0, nod: lerp(0.5, -0.35, o), lx: lerp(0.02, 0.97, o), ly: lerp(-0.5, 0.42, o), lz: lerp(0.62, -0.06, o), rx: lerp(0.02, 0.97, o), ry: lerp(-0.5, 0.42, o), rz: lerp(0.62, -0.06, o), curl: 0, jaw: o * 0.8 } },
  ],
  tamaraw: [
    /* the deck whirls flat on the tips of the horns while the arms keep the balance */
    (t) => ({ ...LYING, k: 0.92, yaw: Math.PI, gaze: Math.PI, nod: 0.02, fold: 0.04, side: Math.sin(t * 5) * 0.05, lx: 0.86, ly: 0.3 + Math.sin(t * 7) * 0.1, lz: 0.2, rx: 0.86, ry: 0.3 - Math.sin(t * 7) * 0.1, rz: 0.2, curl: 0.3, jaw: 0.6 }),
    () => ({ ...BALL, k: 0.48, fold: 1.18, nod: 0.6, lx: 0.24, ly: -0.55, lz: 0.6, curl: 1.3, jaw: 0.1 }),
    /* up on both front hooves, hind legs lashing out */
    (t) => ({ ...LYING, yaw: 0, gaze: 0, nod: -0.62, fold: -0.1 + Math.sin(t * 8) * 0.16, side: Math.sin(t * 4) * 0.08, lx: 0.24, ly: 0.96, lz: 0.08, rx: 0.24, ry: 0.96, rz: 0.08, curl: 0.2, jaw: 0.8 }),
    /* rears up, then comes down with everything it weighs */
    (t, p) => { const blow = smooth(0.5, 0.78, p); return { k: lerp(0.72, 0.62, blow), hx: 0, fold: lerp(-0.3, 0.95, blow), twist: 0.4, side: 0, nod: lerp(-0.6, 0.55, blow), lx: 0.3, ly: lerp(0.72, -0.62, blow), lz: lerp(0.5, 0.5, blow), rx: 0.3, ry: lerp(0.72, -0.62, blow), rz: 0.5, curl: 1.4, jaw: lerp(1, 0.2, blow) } },
  ],
  chameleon: [
    /* leaning out after the tongue, both hands open */
    (t, p) => { const out = Math.sin(p * Math.PI); return { ...LYING, k: 0.82, yaw: Math.PI, gaze: Math.PI, nod: 0.05 + out * 0.1, fold: 0.3 + out * 0.3, lx: 0.72, ly: -0.1, lz: 0.4, rx: 0.72, ry: -0.1, rz: 0.4, curl: 0.1, jaw: 0.55 + out * 0.35 } },
    /* rolled up like a fern while the colours run */
    () => ({ ...BALL, k: 0.52, fold: 1.05, nod: 0.35, lx: 0.26, ly: -0.5, lz: 0.62, rx: 0.26, ry: -0.5, rz: 0.62, curl: 1.1, jaw: 0.1, lids: 0.3 }),
    /* swings by the tail from the board, arms dangling, eyes on the trail */
    (t) => ({ ...LYING, k: 1, yaw: 0, gaze: 0, nod: -0.5, fold: -0.1 + Math.sin(t * 4) * 0.12, lx: 0.5, ly: 0.72, lz: 0.3 + Math.sin(t * 5) * 0.2, rx: 0.5, ry: 0.72, rz: 0.3 - Math.sin(t * 5) * 0.2, curl: 0.1, jaw: 0.6 }),
    /* a slow bow with folded arms, and then it is not there */
    (t, p) => ({ k: 0.72, hx: 0, fold: 0.3 + Math.sin(p * Math.PI) * 0.2, twist: 0.1, side: 0, nod: 0.12, lx: -0.16, ly: -0.3, lz: 0.6, rx: -0.16, ry: -0.22, rz: 0.66, curl: 0.9, jaw: 0.1, lids: 0.75 * Math.sin(p * Math.PI) }),
  ],
  tank: [
    /* both fists rise overhead, the back bends, then everything hammers down */
    (t, p) => {
      const blow = smooth(0.42, 0.72, p)
      return { k: lerp(1, 0.6, blow), hx: 0, fold: lerp(-0.34, 1.05, blow), twist: 0.42, side: 0, nod: lerp(-0.5, 0.35, blow), lx: lerp(0.24, 0.12, blow), ly: lerp(0.94, -0.5, blow), lz: lerp(-0.16, 0.82, blow), rx: lerp(0.24, 0.12, blow), ry: lerp(0.94, -0.5, blow), rz: lerp(-0.16, 0.82, blow), curl: 1.7, jaw: 1 }
    },
    () => ({ ...BALL, k: 0.5, fold: 1.1, nod: 0.5, lx: 0.24, ly: -0.55, lz: 0.6, curl: 1.4 }),
    /* hangs by both hands from the board and swings beneath it as from a branch */
    (t, p) => ({ ...LYING, k: 0.98, yaw: 0, gaze: 0, nod: -0.25, fold: -0.08 + Math.sin(p * TAU + 0.6) * 0.3, lx: 0.3, ly: 0.93, lz: 0.08, rx: 0.3, ry: 0.93, rz: 0.08, curl: 1.1, jaw: 0.7 }),
    (t) => {
      const drum = Math.sin(t * 17)
      return { k: 0.92, hx: 0, fold: -0.18, twist: 0.42, side: drum * 0.06, nod: -0.38, lx: 0.1, ly: -0.26, lz: 0.5 + drum * 0.26, rx: 0.1, ry: -0.26, rz: 0.5 - drum * 0.26, curl: 1.5, jaw: 1 }
    },
  ],
}
/* where the free feet hang meanwhile, in the body's own space: writes to v and returns how far the toes point */
function hangFoot(v, id, move, sg, dims, t) {
  if (id === 'dash') {
    if (move === 0) { v.set(sg * dims.hipW * 0.72, dims.ankle - 0.05, -0.06); return 1.25 }
    if (move === 2) { v.set(sg * (dims.hipW + 0.1), dims.hipY * 0.62, 0.42 + sg * Math.sin(t * 9) * 0.08); return 0.1 }
    v.set(sg * (dims.hipW * 0.7 + 0.08), dims.ankle + 0.08, sg * (0.26 + Math.sin(t * 6) * 0.12))
    return 0.9
  }
  if (id === 'rusty') { v.set(sg * 0.25, dims.ankle + 0.26, sg * 0.1); return 0.45 }
  if (id === 'blaze') {
    if (move === 0) { v.set(sg * 0.1, dims.ankle + 0.03, sg * 0.02); return 0.95 }
    v.set(sg * 0.27, dims.ankle + 0.36, 0.16)
    return 0.15
  }
  if (id === 'coby') { v.set(sg * dims.hipW * 0.8, dims.ankle - 0.04, -0.05 + sg * Math.sin(t * 7) * 0.05); return 1.2 }
  if (id === 'croc') {
    if (move === 0) { v.set(sg * (dims.hipW + 0.05), dims.ankle + 0.02, -0.08); return 1.3 }
    v.set(sg * (dims.hipW + 0.03), dims.ankle + 0.1 + sg * Math.sin(t * 6) * 0.05, 0.12)
    return 0.7
  }
  if (id === 'eagle') { v.set(sg * dims.hipW, dims.ankle + 0.06, -0.02); return 1.25 }
  if (id === 'tamaraw') {
    if (move === 0) { v.set(sg * (dims.hipW + 0.04), dims.ankle + 0.1, sg * Math.sin(t * 6) * 0.14); return 0.5 }
    const kick = 0.5 + 0.5 * Math.sin(t * 8)
    v.set(sg * (dims.hipW + 0.1), dims.ankle + 0.3 - kick * 0.26, -0.34 + kick * 0.1)
    return 0.6 + kick * 0.6
  }
  if (id === 'chameleon') {
    if (move === 2) { v.set(sg * (dims.hipW + 0.12), dims.ankle + 0.3, 0.2 + sg * Math.sin(t * 5) * 0.12); return 0.6 }
    v.set(sg * (dims.hipW + 0.06), dims.ankle + 0.14, 0.06 + sg * Math.sin(t * 6) * 0.1)
    return 0.5
  }
  v.set(sg * 0.2, dims.ankle + 0.16, -0.12 + sg * Math.sin(t * 5) * 0.1)
  return 0.85
}

/* Pose a rig from a plain state object. */
function poseRig(rig, st) {
  if (rig.hat.visible || rig.cape.visible) {
    WEAR_TIME.value = st.time
    if (rig.hat.userData.turn) rig.hat.userData.turn(rig.hat.children.at(-1), st.time)
    /* what melts away takes its hat along */
    const gone = rig.morph.value.y > 0.4
    rig.hat.position.y = HAT_AT[rig.def.id].at[0] + (gone ? -99 : 0)
    rig.cape.position.y = gone ? -99 : 0
  }
  let clasp = 0
  const { char, board, axles, pivot, tilt, inner, dims, bone, now, want, rate, def } = rig
  const {
    time, speed = 0, stand = 0, cheer = 0, sad = 0, lean = 0, steer = 0, tuck = 0, charge = 0, pitch = 0, squash = 0,
    air = 0, level = air, airT = 9, pop = 0, ttl = 9, spin = 0, flip = 0, spinV = 0, flipV = 0, rise = 0, grab = -1, hold = 0,
    rail = 0, low = 0, slide = 0, uber = -1, moves = NO_MOVES, out = 0, fade = 1, crash = 0, wobble = 0, shove = 0, shoveDir = 1, rank = 0, show = 0,
  } = st
  const id = def.id
  const s = dims.scale
  const gap = rig.clock === null ? 1 : time - rig.clock
  const cut = gap < 0 || gap > 0.25
  const dt = cut ? 0.016 : gap
  rig.clock = time
  FUR_TIME.value = time

  /* uber counts sets: 0-1 the first, 1-2 the second, 2-3 the third, and moves tells which trick each one is;
     out is the way back onto the board */
  const live = uber >= 0 ? (1 - smooth(0, 1, out)) * fade : 0
  const w = smooth(0, 0.32, uber) * live
  const at = Math.min(moves.length - 1, Math.floor(uber))
  const p = clamp(uber - at + out * 0.4, 0, 1)
  const on = SHARE.fill(0)
  if (w > 0) moves.forEach((m, k) => { on[m] += w * ((k ? smooth(k, k + 0.28, uber) : 1) - (k < moves.length - 1 ? smooth(k + 1, k + 1.28, uber) : 0)) })
  /* turns are whole at the end of every set; one cut short finishes the nearest way round */
  const turns = (m, n) => {
    let a = 0
    moves.forEach((q, k) => {
      if (q !== m) return
      const done = clamp(uber - k, 0, 1)
      a += TAU * n * lerp(done, smooth(0, 1, done), 0.55)
    })
    return lerp(Math.ceil(a / TAU - 0.4) * TAU, a, live)
  }
  const dance = id === 'rusty' ? on[0] : 0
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
    if (id === 'dash') {
      /* flat out: chest low, head level, forelegs swept back along the ribs */
      mixPose(want, { fold: 1.12, nod: -0.16, lx: 0.34, ly: -0.5, lz: -0.6, rx: 0.34, ry: -0.5, rz: -0.6, curl: 0.3 }, tuck * 0.85)
      want.side += Math.sin(time * 6) * 0.04 * (1 - speed)
      want.jaw = 0.12 + 0.2 * speed
    } else if (id === 'coby') want.jaw = 0.34 + 0.2 * speed + Math.sin(time * 12) * 0.12
    else if (id === 'blaze') want.jaw = 0.2 + 0.24 * speed + Math.sin(time * 6) * 0.06
    else if (id === 'tank') {
      /* long arms hang low; a carve drags the knuckles through the dirt */
      mixPose(want, { lx: 0.5, ly: -0.86, lz: 0.36, rx: 0.5, ry: -0.86, rz: 0.2, curl: 1.5 }, 0.75 * Math.max(tuck, Math.abs(lean)))
      want.jaw = 0.1 + clamp(squash, 0, 1) * 0.8
    } else if (id === 'eagle') {
      /* the wings trail behind like a cape, and open a little to steer */
      mixPose(want, { lx: 0.5, ly: -0.72, lz: -0.42, rx: 0.5, ry: -0.72, rz: -0.42, curl: 0.1 }, 0.55 * tuck)
      mixPose(want, { lx: 0.96, ly: 0.02, lz: 0, rx: 0.96, ry: 0.02, rz: 0 }, Math.abs(lean) * 0.7)
    } else if (id === 'croc') want.jaw = 0.12 + 0.34 * speed * (0.6 + 0.4 * Math.sin(time * 5))
    else if (id === 'tamaraw') {
      /* head down, horns first */
      mixPose(want, { nod: 0.34 }, tuck)
      want.jaw = 0.1 + 0.2 * speed + clamp(squash, 0, 1) * 0.5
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
      if (id === 'dash') {
        /* all four legs reach out as in the long bound of a sprint */
        const run = Math.sin(time * 7) * 0.18
        mixPose(want, { lx: 0.8, ly: 0.14 + run, lz: 0.42, rx: 0.84, ry: 0.1 - run, rz: -0.2, curl: 0.1, jaw: 0.35 }, 0.8)
      } else if (id === 'rusty') mixPose(want, { lx: 0.86, ly: 0.2, lz: 0.3, rx: 0.8, ry: 0.32, rz: -0.05, curl: 0.2, jaw: 0.25 }, 0.8)
      else if (id === 'blaze' || id === 'coby') {
        /* the front paws still run a stride or two */
        const run = Math.sin(time * 6) * 0.14
        mixPose(want, { lx: 0.72, ly: 0.02 + run, lz: 0.5, rx: 0.78, ry: 0.1 - run, rz: 0, curl: 0.4, jaw: 0.5 }, 0.8)
      } else if (id === 'eagle') {
        /* wings wide, a few strong beats on the way up, then a glide */
        const beat = Math.sin(time * 10) * (0.12 + 0.3 * clamp(rise * 0.08, 0, 1))
        mixPose(want, { k: 0.74, fold: 0.34, lx: 0.98, ly: 0.14 + beat, lz: 0.04, rx: 0.98, ry: 0.14 + beat, rz: 0.04, curl: 0, jaw: 0.4 }, 0.95)
      } else if (id === 'chameleon') mixPose(want, { lx: 0.8, ly: 0.24, lz: 0.42, rx: 0.84, ry: 0.3, rz: 0.1, curl: 0.1, jaw: 0.4 }, 0.8)
      else mixPose(want, { lx: 0.84, ly: 0.06, lz: 0.34, rx: 0.86, ry: 0.2, rz: 0, curl: 1.2, jaw: 0.6 }, 0.8)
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
      SIGNATURE[id].forEach((pose, m) => {
        if (on[m] <= 0) return
        /* what comes later is laid on top, so each trick ends up with exactly its own share */
        let after = 0
        for (let k = m + 1; k < 4; k++) after += on[k]
        mixPose(want, pose(time, p), on[m] / Math.max(1e-6, 1 - after))
      })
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
  const roll = -lean * 0.36 + (wobble > 0 ? Math.sin(time * 12) * 0.16 * wobble : 0)
  tilt.rotation.set(pitch, -steer * 0.34 * (1 - level), roll)
  /* on a rail or a log the belly of the deck slides, with a wheel hanging down on either side */
  rig.sunk = damp(rig.sunk, low, 18, dt)
  tilt.position.y = lerp(RIDE, 0.1, rig.sunk) * (1 - now.prop) - 0.16 * down
  /* tyres: rolling at ground speed, freewheeling in the air; the trucks keep all four on the trail while the deck leans */
  rig.whirl = damp(rig.whirl, stand ? 0 : speed, air || rail ? 0.35 : 14, dt)
  rig.rolled = (rig.rolled + rig.whirl * 31 * dt) % TAU
  axles.forEach((m, i) => m.rotation.set(-rig.rolled, (i ? -1 : 1) * lean * -0.2 * (1 - level), -roll * (1 - level) * (1 - down)))
  inner.position.y = -1.15 + now.lift
  rig.flex.value.set(squash * 0.12 + (pop > 0 && airT < 0.3 ? 0.05 : 0), squash * 0.12 + (pop > 0 && airT < 0.2 ? 0.1 * pop : 0) + charge * 0.03)

  /* ---- board ---- */
  const breath = Math.sin(time * 2.4)
  board.position.set(now.bx, now.by, now.bz)
  turn(board.quaternion, now.tipX, now.tipY, now.tipZ)
  if (now.prop > 0.001) {
    board.position.lerp(V[0].set(-dims.side * s - 0.16, 1.6 + hop * 0.9, -0.22), now.prop)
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
  const [toUp, toDown, toLeft, toRight] = on
  const reach = dims.elbow + dims.wrist
  if (w > 0 && id === 'dash') {
    /* belly down or back down on the deck, or upside down on the forepaws */
    const flat = toUp + toLeft
    turn(char.quaternion, -STANCE * flat - Math.PI * toRight, 0, 0)
    char.position.set(0, 0.13 * (1 - flat - toRight) + 0.46 * toUp + 0.42 * toLeft + (rig.reach + dims.palm * s + 0.08) * toRight, 0.95 * flat)
    const whirl = turns(2, 2) + turns(3, 1)
    char.quaternion.premultiply(turn(Q[0], 0, whirl, 0))
    char.position.applyAxisAngle(UP_Y, whirl)
    pivot.rotation.z = turns(0, 1)
    pivot.rotation.x += turns(1, 2)
    inner.position.y += 0.62 * toUp + 0.35 * toDown + 0.3 * toLeft
  } else if (w > 0 && id === 'coby') {
    /* round after the tail; tumbling sideways; flying clear while the board flips below; a backflip with a handshake */
    pivot.rotation.y += turns(0, 2)
    pivot.rotation.z += turns(1, 2)
    pivot.rotation.x -= turns(3, 1)
    inner.position.y += 0.35 * toDown + 0.2 * toRight
    if (toLeft > 0) {
      char.quaternion.slerp(turn(Q[0], -STANCE, 0, 0), toLeft)
      char.position.lerp(V[0].set(0, 1.5, 0.95), toLeft)
      board.quaternion.slerp(turn(Q[0], 0, 0, turns(2, 2)), Math.min(1, toLeft * 4))
    }
  } else if (w > 0 && id === 'rusty') {
    turn(char.quaternion, -Math.PI * dance, turns(0, 1), 0)
    char.position.y += 0.5 * toLeft
    pivot.rotation.x -= turns(1, 1)
    pivot.rotation.y -= turns(3, 1)
    inner.position.y += 0.2 * toDown
    if (toLeft > 0) {
      board.position.y -= 0.16 * toLeft
      turn(Q[0], 0, -turns(2, 2), Math.sin(p * Math.PI) * 0.3 * toLeft)
      board.quaternion.premultiply(Q[0])
    }
  } else if (w > 0 && id === 'blaze') {
    /* the board orbits the body, or rolls over beneath it */
    const loose = toUp + toDown
    const a = turns(0, 1)
    if (loose > 0) {
      char.rotation.y = -a
      char.position.y += 1.35 * toUp + 0.9 * toDown
      board.position.lerp(V[0].set(Math.sin(a) * 2, 1.3 + Math.sin(a * 0.5) * 0.7, (1 - Math.cos(a)) * 0.4 + Math.cos(a) * 1.6), toUp)
      board.quaternion.slerp(turn(Q[0], 0, 0, turns(1, 2)), Math.min(1, toDown * 4)).slerp(turn(Q[0], Math.sin(a) * 0.5, a + STANCE, 0.75, 'XYZ'), toUp)
    }
    pivot.rotation.z += 1.12 * toLeft
    pivot.rotation.y += turns(2, 2) - turns(3, 1)
    pivot.rotation.x += turns(3, 1)
    inner.position.y += 0.3 * toLeft
    rig.vortex.visible = toUp + toLeft > 0
    rig.vortex.material.opacity = 0.2 * toUp + 0.12 * toLeft
    rig.vortex.rotation.y = -time * 7
  } else if (w > 0 && id === 'croc') {
    /* a death roll flat above the deck; a whirl behind the tail; the board in its jaws; a dive */
    turn(char.quaternion, -STANCE * toUp, 0, 0)
    char.position.set(0, 0.13 * (1 - toUp) + 0.46 * toUp, 0.95 * toUp)
    pivot.rotation.z += turns(0, 2)
    pivot.rotation.y += turns(1, 2) - turns(2, 1)
    pivot.rotation.x += turns(3, 1)
    inner.position.y += 0.62 * toUp + 0.25 * toDown + 0.5 * toLeft + 0.35 * toRight
    if (toLeft > 0) {
      const shake = Math.sin(time * 13) * 0.16
      board.position.lerp(V[0].set(Math.sin(time * 13) * 0.1, 2.02, -0.62), toLeft)
      board.quaternion.slerp(turn(Q[0], 0, STANCE + shake, 0.06), Math.min(1, toLeft * 1.5))
    }
  } else if (w > 0 && id === 'eagle') {
    /* a dive with the board spinning after it; a cartwheel on the wing; a flight; a cocoon that bursts open */
    pivot.rotation.z += turns(1, 1)
    pivot.rotation.y += turns(2, 1) - turns(3, 2)
    inner.position.y += 0.25 * toUp + 0.3 * toDown + (0.75 + Math.sin(time * 8.5) * 0.12) * toLeft + 0.35 * toRight
    if (toUp > 0) {
      const a = turns(0, 1)
      char.quaternion.slerp(turn(Q[0], -STANCE, 0, 0), toUp)
      char.position.lerp(V[0].set(0, 1.35, 0.95), toUp)
      pivot.rotation.z += a
      board.quaternion.slerp(turn(Q[0], 0, 0, turns(0, 1)), Math.min(1, toUp * 4))
    }
    if (toLeft > 0) turn(char.quaternion, -0.5 * toLeft, 0, 0)
  } else if (w > 0 && id === 'tamaraw') {
    /* the board on its horns; a cannonball; bucking on the front hooves; rearing up and stamping down */
    turn(char.quaternion, -Math.PI * toLeft, 0, 0)
    char.position.set(0, 0.13 * (1 - toLeft) + (rig.reach + dims.palm * s + 0.1) * toLeft, 0)
    const whirl = turns(2, 1)
    char.quaternion.premultiply(turn(Q[0], Math.sin(time * 8) * 0.16 * toLeft, whirl, 0))
    char.position.applyAxisAngle(UP_Y, whirl)
    pivot.rotation.x += turns(1, 2)
    pivot.rotation.y -= turns(3, 1)
    inner.position.y += 0.1 * toUp + 0.35 * toDown + 0.5 * Math.sin(smooth(0, 0.8, p) * Math.PI) * toRight
    if (toUp > 0) {
      board.position.lerp(V[0].set(0, dims.hipY * s * 0.92 + (dims.headY + 0.66) * s + 0.12, 0.02), toUp)
      board.quaternion.slerp(turn(Q[0], Math.sin(time * 9) * 0.05, turns(0, 2), Math.cos(time * 9) * 0.05), Math.min(1, toUp * 3))
    }
  } else if (w > 0 && id === 'chameleon') {
    /* the tongue throws the board out ahead and fetches it; a roll in every colour; hanging by the tail; gone */
    pivot.rotation.z += turns(1, 2)
    pivot.rotation.y += turns(3, 2)
    inner.position.y += 0.35 * toUp + 0.35 * toDown + 0.25 * toRight
    if (toUp > 0) {
      const out = Math.sin(clamp(p, 0, 1) * Math.PI)
      board.position.lerp(V[0].set(0, 0.5 + out * 0.7, -0.5 - out * 2.5), toUp)
      board.quaternion.slerp(turn(Q[0], 0.35 * out, turns(0, 1), 0), Math.min(1, toUp * 3))
    }
    if (toLeft > 0) {
      const swing = Math.sin(turns(2, 1)) * 0.75 * toLeft
      const high = 2.72
      board.position.lerp(V[0].set(0, high, 0), toLeft)
      board.quaternion.slerp(turn(Q[0], 0, STANCE, 0), toLeft)
      /* head down, turning about the point where the tail holds on */
      char.quaternion.slerp(turn(Q[0], Math.PI, 0, 0), toLeft)
      char.position.lerp(V[1].set(0, high - 0.93 + dims.hipY * s, 0.1), toLeft)
      Q[0].setFromAxisAngle(V[0].set(1, 0, 0), swing)
      char.position.sub(V[1].set(0, high, 0)).applyQuaternion(Q[0]).add(V[1])
      char.quaternion.premultiply(Q[0])
    }
  } else if (w > 0) {
    pivot.rotation.z += turns(1, 1)
    pivot.rotation.y -= turns(3, 1)
    inner.position.y += 0.45 * Math.sin(smooth(0, 0.7, p) * Math.PI) * toUp + 0.3 * toDown
    if (toLeft > 0) {
      /* the board stays level overhead while the body swings from its edges */
      const swing = Math.sin(turns(2, 1)) * 0.95 * toLeft
      const high = rig.reach * 0.97
      board.position.lerp(V[0].set(0, high + 0.1, 0), toLeft)
      board.rotation.x += swing * 0.12
      char.rotation.x = swing
      char.position.add(V[0].set(0, high, 0)).sub(V[1].set(0, high, 0).applyQuaternion(char.quaternion))
    }
  }

  hips.updateMatrix()
  chest.updateMatrix()
  const chestM = M4[0].multiplyMatrices(hips.matrix, chest.matrix)
  const chestQ = Q[3].copy(hips.quaternion).multiply(chest.quaternion)

  const step = dance > 0 ? splitLegs(dims, dance, time) : null
  if (step) {
    /* whatever is lowest touches the board: the back on the way over, then the crown of the head */
    const put = (v) => v.multiplyScalar(s).applyQuaternion(char.quaternion)
    const crown = put(V[0].set(0, 0.36, 0).applyQuaternion(head.quaternion).add(head.position).applyMatrix4(chestM))
    const back = put(V[1].set(0, 0.3, -0.24).applyMatrix4(chestM))
    let low = Math.min(crown.y, back.y, put(V[4].set(0, 0, -0.22).applyMatrix4(hips.matrix)).y, put(V[4].set(0, 0.3, 0.24).applyMatrix4(chestM)).y)
    for (const f of [step.L, step.R]) low = Math.min(low, put(V[4].copy(f)).y - 0.12 * s)
    back.lerp(crown, smooth(0.45, 0.95, dance))
    char.position.lerp(V[4].set(-back.x, 0.1 - low, -back.z), dance)
  }
  char.updateMatrix()
  board.updateMatrix()
  const toChar = M4[1].copy(char.matrix).invert()
  const deck = M4[2].multiplyMatrices(toChar, board.matrix)
  const deckQ = Q[4].copy(char.quaternion).invert().multiply(board.quaternion)

  /* ---- hands: find what each one should hold ---- */
  let cling = null
  if (grab >= 0 && !stand) {
    clasp = hold
    cling = HOLDS[grab]
  } else if ((id === 'tank' || id === 'coby' || id === 'tamaraw') && toDown > 0) {
    clasp = smooth(0.45, 0.9, toDown)
    cling = HOLDS[0]
  } else if (id === 'coby' && toRight > 0) {
    clasp = smooth(0.4, 0.85, toRight)
    cling = HOLDS[0]
  } else if (id === 'rusty' && toRight > 0) {
    clasp = smooth(0.4, 0.85, toRight)
    cling = WHEEL_HOLD
  } else if (id === 'blaze' && toRight > 0) {
    /* taps the edge three times on the way round */
    clasp = smooth(0.4, 0.85, toRight) * smooth(-0.1, 0.75, Math.sin(p * Math.PI * 6 - 0.6))
    cling = HOLDS[0]
  }
  const grip = { L: cling?.hand === 'L' ? clasp : 0, R: cling?.hand === 'R' ? clasp : 0 }
  for (const side of ['L', 'R']) {
    const key = `hold${side}`
    rig[key] = cut ? grip[side] : rig[key] + clamp(grip[side] - rig[key], -dt * 7, dt * 9)
  }
  const spot = { L: V[2], R: V[3] }
  const palm = { L: Q[5], R: Q[6] }
  if (cling) {
    const [sg, along] = cling.at
    const flat = cling.hand === 'L' ? 1 : -1
    const to = spot[cling.hand]
    if (cling.wheel) to.set(0.76 + dims.palm * s, TYRE - RIDE + 0.06, AXLE_Z - 0.04)
    else if (sg) to.set(sg * (HALF_W[id] - WAIST[id] + 0.03 + dims.thumb * s), 0.05 + dims.palm * s, along * s)
    else to.set(0, 0.3 + dims.palm * s, along - dims.thumb * s)
    to.applyMatrix4(deck)
    /* palm against the edge, fingers over it and hooked under the base */
    turn(palm[cling.hand], 0, sg ? (sg * flat > 0 ? 0 : Math.PI) : flat * STANCE, 0).premultiply(deckQ)
    /* still short? lean from the hips first, then sink a little, as a rider would */
    const from = V[0]
    const away = V[1]
    const short = () => {
      hips.updateMatrix()
      chestM.multiplyMatrices(hips.matrix, chest.matrix)
      from.set(dims.shoulder[0] * flat, dims.shoulder[1] - dims.chestY, 0).applyMatrix4(chestM)
      return away.copy(to).sub(from).length() - reach * 0.985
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
      if (step) { f.lerp(step[side], dance); toe = 0.9 * dance }
      else if (w > 0) on.forEach((share, m) => { if (share > 0) { const point = hangFoot(V[1], id, m, sg, dims, time); f.lerp(V[1], share); toe = lerp(toe, point, share) } })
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
  bone.jaw.rotation.x = now.jaw * ({ tank: 0.62, croc: 0.78, chameleon: 0.7 }[id] || 0.55)
  const dart = Math.sin(Math.floor(time * 0.9 + def.speed) * 12.9898) * 0.2
  const blink = smooth(0.05, 0.02, Math.abs(((time * 0.27 + def.air * 0.31) % 1) - 0.5)) * (1 - down) + down
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1
    bone[`eye${side}`].rotation.set(0.04, clamp(dart + (now.gaze - want.gaze) * -0.25, -0.3, 0.3), 0)
    bone[`lid${side}`].quaternion.setFromAxisAngle(V[0].set(Math.cos(dims.eye[3]), 0, -Math.sin(dims.eye[3]) * sg), Math.max(blink, now.lids) * 1.05)
    const flick = Math.pow(Math.max(0, Math.sin(time * 1.7 + sg * 2.3)), 40) * Math.sin(time * 38) * 0.35
    const loose = rig.crest ? 0.15 : rig.wear.press.tuck.value.w ? 0.5 : 1
    bone[`ear${side}`].rotation.set((flick - 0.42 * speed + clamp(rise * 0.02, -0.3, 0.3) + Math.sin(time * 15 + sg) * 0.05 * speed) * loose - rig.crest, 0, (sg * (0.1 * speed + Math.sin(time * 2.1 + sg * 2) * 0.03) + sad * -sg * 0.35) * loose)
  }

  /* ---- tail: each link chases the one before it ---- */
  const sway = rig.sway
  const wag = stand ? (sad ? 0.06 : cheer || id === 'coby' ? 0.6 : id === 'blaze' ? 0.16 : 0.22) : id === 'coby' ? 0.3 : 0.12
  const pushY = clamp(spinV * 0.1, -1, 1) + 0.75 * speed + lean * 0.35
  const pushX = clamp(rise * -0.03 + flipV * 0.09, -0.8, 0.8) - now.fold * 0.4 * (1 - stand)
  for (let i = 0; i < 5; i++) {
    const k = 1 - Math.exp(-(13 - i * 1.6) * dt)
    sway[i] += ((i ? sway[i - 1] : pushY) - sway[i]) * k
    sway[i + 5] += ((i ? sway[i + 4] : pushX) - sway[i + 5]) * k
    bone[`tail${i}`].rotation.set(sway[i + 5] * (i ? 0.2 : 0.6) + Math.sin(time * 4.1 - i * 0.9) * 0.05, sway[i] * (i ? 0.22 : 0.5) + Math.sin(time * (cheer || (stand && !sad && (id === 'blaze' || id === 'coby')) ? 10 : 3.4) - i * 0.8) * wag * (i ? 0.7 : 1), 0)
  }
  if (id === 'rusty') bone.tail0.rotation.x += stand ? -0.4 : 0.25
  if (id === 'eagle') {
    /* a tail of feathers does not wag: it tilts to steer, and lies flat in flight */
    bone.tail0.rotation.set(clamp(bone.tail0.rotation.x, -0.2, 0.2) + (stand ? 0.12 : 0.05) - 0.55 * air, bone.tail0.rotation.y * 0.4, lean * 0.4)
  }
  if (id === 'croc' && w > 0) {
    /* the tail: straight out behind the roll, or a whip */
    const stiff = Math.max(toUp, toDown)
    for (let i = 0; i < 5; i++) {
      const b = bone[`tail${i}`].rotation
      b.x = lerp(b.x, [toUp * -0.55 + toDown * 0.25, 0.1, 0.1, -0.05, -0.1][i], stiff)
      b.y = lerp(b.y, toDown * -0.26, stiff)
    }
  }
  if (id === 'chameleon') {
    for (let i = 1; i < 5; i++) bone[`tail${i}`].rotation.y *= 0.4
    if (toLeft > 0) {
      const hold = [-0.9, -0.31, -0.53, -0.68, 0.35]
      for (let i = 0; i < 5; i++) { const b = bone[`tail${i}`].rotation; b.x = lerp(b.x, hold[i], toLeft); b.y = lerp(b.y, 0, toLeft) }
    }
    rig.morph.value.set(Math.max(toDown, toRight * 0.55, 0.35 * toUp) * (w > 0 ? 1 : 0), 0.96 * toRight * smooth(0.12, 0.45, p) * (1 - smooth(0.74, 0.96, p)), time * 1.3)
    rig.tongue.visible = toUp > 0.1
    if (rig.tongue.visible) {
      rig.root.updateMatrixWorld(true)
      const from = char.worldToLocal(bone.head.localToWorld(V[0].set(0, -0.012, 0.2)))
      const to = char.worldToLocal(board.localToWorld(V[1].set(0, 0.1, 0)))
      const d = to.sub(from)
      const long = Math.max(0.05, d.length())
      rig.tongue.position.copy(from)
      rig.tongue.quaternion.setFromUnitVectors(UP_Y, d.normalize())
      rig.tongue.children[0].scale.set(1, long, 1)
      rig.tongue.children[1].position.y = long
      rig.tongue.scale.setScalar(smooth(0.1, 0.4, toUp))
    }
  }
  if (id === 'rusty') {
    if (dance > 0) {
      /* the tail sticks straight out from the hips and whips round like a rotor, inside a ring of light */
      const whip = smooth(0.35, 0.9, dance)
      bone.tail0.rotation.set(lerp(bone.tail0.rotation.x, -0.2, whip), lerp(bone.tail0.rotation.y, 0, whip), 0)
      bone.tail0.quaternion.premultiply(Q[0].setFromAxisAngle(UP_Y, rig.spun = ((rig.spun || 0) + dt * 15 * whip) % TAU))
      for (let i = 1; i < 5; i++) bone[`tail${i}`].rotation.set(0.05, -0.12 * whip, 0)
      rig.rotor.visible = whip > 0.02
      rig.rotor.material.opacity = 0.2 * whip
      rig.rotor.position.copy(hips.position)
    } else if (toDown > 0) for (let i = 1; i < 5; i++) bone[`tail${i}`].rotation.x += 0.45 * toDown
    rig.staff.visible = toLeft > 0.15
    if (rig.staff.visible) {
      /* the pole runs through both fists */
      rig.root.updateMatrixWorld(true)
      const a = char.worldToLocal(bone.gripL.getWorldPosition(V[0]))
      const b = char.worldToLocal(bone.gripR.getWorldPosition(V[1]))
      rig.staff.position.addVectors(a, b).multiplyScalar(0.5)
      rig.staff.quaternion.setFromUnitVectors(UP_Y, a.sub(b).normalize())
      rig.staff.scale.setScalar(smooth(0.15, 0.5, toLeft))
    }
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
  const long = kind === 1
  const w = woman ? 0.9 : 1
  const hem = 0.8
  /* light cotton creases round the waist */
  const floral = (x, y, z, q) => { const n = noise3(x * 19, y * 19, z * 19); mix(q, '#ffffff', smooth(0.6, 0.66, n) * 0.85); q.col.multiplyScalar(1 - 0.45 * smooth(0.4, 0.33, n)) }
  const cloth = (x, y, z) => fuzz(x * 0.7, y * 2.2, z * 0.7, 9) * 0.026 + fuzz(x, y, z, 24) * 0.008

  piece(P.jacket, 0.022, 0.036, {
    prims: [
      ball(0, 1.0, -0.004, 0.17 * w, 0.17, 0.122), ball(0, 1.2, 0, (woman ? 0.172 : 0.186), 0.17, 0.126), ball(0, 1.325, -0.006, 0.186 * w, 0.1, 0.112),
      ...both(ball(0.168 * w, 1.392, -0.008, 0.068, 0.054, 0.068), limb([0.05, 1.475, -0.022], [0.16 * w, 1.425, -0.014], 0.04, 0.046)),
      limb([0, 1.42, -0.006], [0, 1.5, -0.002], 0.072, 0.066, { k: 0.04 }),
    ],
    grow: 0.004, color: '#ffffff', surface: FABRIC, disp: cloth, clip: (x, y) => Math.max(hem - y, y - 1.485),
    paint: (x, y, z, q) => {
      /* a button placket, a printed shirt or the bands of a jersey */
      if (kind === 0 && z > 0) mix(q, '#ffffff', smooth(0.012, 0.006, Math.abs(Math.abs(x) - 0.03)) * 0.7)
      if (kind === 2) mix(q, '#ffffff', smooth(0.02, 0.012, Math.abs(y - 1.2)) + smooth(0.02, 0.012, Math.abs(y - 1.13)))
      if (kind === 3 && z > 0) mix(q, '#ffd21a', smooth(0.058, 0.05, Math.hypot(x, y - 1.27)))
      if (kind === 1) floral(x, y, z, q)
      if (y < hem + 0.02) q.col.multiplyScalar(0.7)
    },
  })
  piece(P.jacket, 0.023, 0.036, {
    prims: both(limb([0.198 * w, 1.388, -0.002], [0.235, 1.12, -0.006], 0.062, 0.051, { k: 0.025 }), limb([0.235, 1.12, -0.006], [0.245, 0.875, 0.012], 0.051, 0.041, { k: 0.025 })),
    grow: 0.008, color: '#ffffff', surface: FABRIC, disp: cloth, clip: (x, y) => 1.19 - y, paint: (x, y, z, q) => { if (y < 1.205) q.col.multiplyScalar(0.7) },
  }, onArm)
  piece(P.skin, 0.0195, 0.034, {
    prims: both(limb([0.21 * w, 1.32, -0.004], [0.235, 1.12, -0.006], 0.047, 0.041, { k: 0.02 }), limb([0.235, 1.12, -0.006], [0.246, 0.85, 0.012], 0.041, 0.028, { k: 0.02 })), color: '#ffffff', surface: SKIN,
  }, onArm)
  /* legs stand a little apart, cloth gathers over the knees and boots */
  piece(P.trousers, 0.026, 0.04, {
    prims: [ball(0, 0.88, -0.004, 0.156, 0.1, 0.116, { k: 0.02 }), ...both(limb([0.084, 0.86, 0], [0.104, 0.49, 0.018], 0.09, 0.062, { k: 0.012 }), limb([0.104, 0.49, 0.018], [0.122, 0.15, -0.012], 0.062, 0.07, { k: 0.012 }), ball(0.112, 0.35, -0.018, 0.064, 0.12, 0.064, { k: 0.02 }))],
    color: '#ffffff', surface: FABRIC, clip: (x, y) => (kind >= 3 ? 0.52 : kind === 1 ? 0.74 : -1) - y,
    disp: (x, y, z) => fuzz(x, y * 2, z, 10) * 0.026 + Math.sin(y * 105 + x * 22 + z * 16) * 0.005 * (smooth(0.32, 0.18, y) + smooth(0.09, 0.02, Math.abs(y - 0.5))),
    paint: (x, y, z, q) => { q.col.multiplyScalar(0.86 + 0.14 * smooth(0.02, 0.08, Math.abs(x))) },
  })
  if (kind === 1) piece(P.jacket, 0.024, 0.038, {
    prims: [limb([0, 1.0, 0], [0, 0.56, 0], 0.172, 0.21), limb([0, 0.6, 0], [0, 0.36, 0], 0.2, 0.225)], color: '#ffffff', surface: FABRIC, clip: (x, y) => Math.max(0.4 - y, y - 0.96),
    disp: (x, y, z) => Math.sin(Math.atan2(x, z) * 9) * 0.014 * smooth(0.9, 0.5, y) + fuzz(x, y, z, 10) * 0.016, paint: (x, y, z, q) => { floral(x, y, z, q); if (y < 0.43) q.col.multiplyScalar(0.65) },
  })
  const bare = kind === 1 || kind >= 3
  if (bare) {
    piece(P.skin, 0.02, 0.036, { prims: both(limb([0.103, 0.56, 0.016], [0.122, 0.1, -0.016], 0.052, 0.034), ball(0.112, 0.35, -0.02, 0.046, 0.11, 0.048, { k: 0.03 }), limb([0.123, 0.05, -0.04], [0.136, 0.04, 0.1], 0.036, 0.034)), color: '#ffffff', surface: SKIN, clip: (x, y) => 0.018 - y })
    piece(P.fixed, 0.016, 0.034, { prims: both(ball(0.131, 0.012, 0.035, 0.05, 0.018, 0.128), limb([0.095, 0.052, 0.06], [0.135, 0.085, 0.1], 0.011, 0.01), limb([0.135, 0.085, 0.1], [0.172, 0.045, 0.06], 0.01, 0.011)), color: kind === 1 ? '#d3142a' : '#1a62c8', surface: [0.6, 0, 0, 0] })
  } else piece(P.fixed, 0.021, 0.036, {
    prims: both(limb([0.122, 0.17, -0.018], [0.124, 0.07, -0.02], 0.06, 0.06), limb([0.124, 0.055, -0.045], [0.14, 0.048, 0.115], 0.054, 0.046), ball(0.141, 0.05, 0.12, 0.047, 0.044, 0.05)),
    color: ['#5a412f', '#6b5640', '#26272d', '#2b3440', '#4b4a4d'][kind], surface: [0.6, 0, 3, 0], clip: (x, y) => 0.002 - y,
    paint: (x, y, z, q) => {
      if (y < 0.03) mix(q, '#111216', 1)
      else if (z > 0.02 && Math.abs(Math.abs(x) - 0.13) < 0.018) mix(q, '#c9c2b4', Math.sin(z * 190 + y * 120) > 0.2 ? 0.6 : 0)
    },
  })
  const hand = [ball(0.247, 0.795, 0.014, 0.027, 0.048, 0.041), limb([0.243, 0.81, 0.045], [0.232, 0.765, 0.068], 0.0155, 0.013)]
  hand.push(...[-0.02, 0, 0.02, 0.039].map((z) => limb([0.247, 0.757, z], [0.234, 0.712, z * 1.05], 0.0135, 0.0115, { k: 0.01 })))
  piece(P.skin, 0.0155, 0.026, { prims: both(...hand), color: '#ffffff', surface: SKIN }, onArm)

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
      const warm = Math.max(smooth(0.026, 0.008, Math.hypot(ax - 0.041, y - 1.666)), smooth(0.02, 0.01, Math.hypot(x, y - 1.669)) * smooth(0.085, 0.098, z))
      mix(q, '#d98a70', warm * 0.16)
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
        else if (t < 0.7) c.set(['#3a2413', '#2e1c10', '#45301a', '#33241a', '#3a2616'][kind]).multiplyScalar(t > 0.6 ? 0.4 : 1)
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
    const tail = long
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
  const straw = (outline, color, tone) => {
    const geo = new THREE.LatheGeometry(outline.map(([x, y]) => new THREE.Vector2(x, y)), fine ? 26 : 14).scale(1, 1, 1.1).translate(0, 0, -0.014)
    out.push(dress(stock(geo, color, [0.75, 0, 0, 0], (x, y, z, c) => { c.multiplyScalar(0.84 + 0.2 * (Math.sin(Math.atan2(z, x) * 13) * Math.sin(y * 260) > 0)); tone?.(y, c) }), P.fixed, onHead))
  }
  if (kind === 0) straw([[0, 1.785], [0.1, 1.775], [0.25, 1.738], [0.253, 1.746], [0.2, 1.78], [0.16, 1.808], [0.12, 1.838], [0.08, 1.868], [0.05, 1.89], [0.02, 1.915], [0, 1.93]], '#cfa35a', (y, c) => { if (y > 1.88) c.multiplyScalar(0.55) })
  else if (kind === 1) straw([[0, 1.772], [0.1, 1.77], [0.215, 1.748], [0.22, 1.755], [0.16, 1.774], [0.106, 1.785], [0.105, 1.79], [0.104, 1.818], [0.102, 1.823], [0.092, 1.872], [0.06, 1.89], [0, 1.893]], '#ead09a', (y, c) => { if (y > 1.787 && y < 1.82) c.set('#d3142a') })
  else if (kind === 2) {
    piece(P.hat, 0.0125, 0.024, { prims: [ball(0, 1.73, -0.014, 0.079, 0.098, 0.097)], grow: 0.012, color: '#ffffff', surface: FABRIC, clip: (x, y, z) => 1.747 - y }, onHead)
    piece(P.hat, 0.0125, 0.024, { prims: [ball(0, 1.755, 0.115, 0.07, 0.013, 0.072, { t: [0.16, 0, 0] })], color: '#ffffff', surface: FABRIC, paint: (x, y, z, q) => q.col.multiplyScalar(0.72) }, onHead)
  } else if (kind === 4) piece(P.hat, 0.0125, 0.022, { prims: [ball(0, 1.72, -0.016, 0.079, 0.097, 0.095)], grow: 0.013, color: '#ffffff', surface: KNIT, clip: (x, y, z) => Math.abs(y - 1.733 - z * 0.22) - 0.027 }, onHead)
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
  const flag = new THREE.BoxGeometry(0.008, 0.2, 0.36, 1, 10, 12).translate(0, 0.42, 0.2)
  const fp = flag.attributes.position
  for (let i = 0; i < fp.count; i++) fp.setX(i, fp.getX(i) + Math.sin(fp.getZ(i) * 17) * 0.025)
  flag.computeVertexNormals()
  out.push(dress(mergeGeometries([
    stock(new THREE.CylinderGeometry(0.006, 0.006, 0.54, 6).translate(0, 0.57, 0.02), '#8a6a45', [0.7, 0, 0, 0]),
    stock(flag, '#ffffff', [0.8, 0, 0, 0], (x, y, z, c) => {
      const [u, t] = [(z - 0.02) / 0.36, (y - 0.42) / 0.1]
      if (u > 0.5 * (1 - Math.abs(t))) c.set(t > 0 ? FLAG.blue : FLAG.red)
      else if (Math.hypot((u - 0.16) * 1.8, t) < 0.24) c.set(FLAG.sun)
    }),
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
    if ((slot > 5.5 && slot < 6.5 && some(13.7) > .45) || (slot > 6.5 && slot < 7.5 && some(7.3) > .4) || (slot > 7.5 && slot < 8.5 && abs(style-3.) > .5) || (slot > 8.5 && (abs(style-2.) > .5 || some(5.1) > .9))) return vec3(0.);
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
    .replace('#include <color_vertex>', '#include <color_vertex>\nfloat slot = aRig.w, cut = fract(iMood.x*9.7); vec3 coat = cut < .28 && position.y > 1.25 ? iHat : cut > .8 && position.y < 1.06 && aRig.x == 0. ? iJacket*.3 : iJacket; vColor.rgb *= slot < .5 ? coat : slot < 1.5 ? iTrousers : slot < 2.5 ? iSkin : slot < 3.5 ? iHat : slot < 4.5 ? iHair : slot < 5.5 ? vec3(1.) : slot < 6.5 ? iHair : vec3(1.);')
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

const JACKETS = ['#d3142a', '#0a3fa8', '#ffd21a', '#ffffff', '#1a9a4a', '#ff7a1f', '#19a8c8', '#e84a8a', '#f4ead2', '#7a3aa8', '#23262e', '#a8d23a', '#c22a4a', '#2a6ad8']
const WEAR = {
  /* faded work shirts by the terraces */
  farm: { iJacket: ['#e8dcc0', '#6f86a4', '#8d9c6c', '#b89a6a', '#4f6f92', '#a4553f', '#d8c48e'], iTrousers: ['#4a4436', '#6a5a3e', '#2e3a4e', '#5a5f4a'] },
  /* house dresses, plain shirts and basketball shorts in front of the huts */
  barrio: { iJacket: ['#ff6a8a', '#19a8c8', '#ffd21a', '#ffffff', '#ff8a3a', '#7ac04a', '#c86ad8', '#f4ead2'], iTrousers: ['#d3142a', '#0a3fa8', '#23262e', '#3a5c8c', '#1a7a4a'] },
  /* the colours of the flag at the start and the finish */
  race: { iJacket: ['#d3142a', '#0a3fa8', '#ffd21a', '#ffffff', '#d3142a', '#0a3fa8'] },
  /* cream barong and dressed-up colours for the awarding */
  stage: { iJacket: ['#f7f0dc', '#f2e6c4', '#fbf6e8', '#d3142a', '#0a3fa8', '#ffd21a', '#e84a8a', '#1a9a4a'], iTrousers: ['#1b1c22', '#22304c', '#26416e'] },
}
const TROUSERS = ['#26416e', '#1b1c22', '#3a5c8c', '#8a7350', '#22304c', '#55585f', '#a08a64']
const SKINS = ['#d9a273', '#c98d5e', '#b87a4e', '#a5683f', '#935a36', '#e2b186']
const HATS = ['#d3142a', '#0a3fa8', '#ffd21a', '#ffffff', '#1c1d22', '#1a9a4a', '#ff7a1f']
const HAIRS = ['#14100e', '#1c1512', '#241a15', '#0f0d0d', '#33221a', '#8a8680']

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
      pick(WEAR[s.look]?.iJacket || JACKETS).toArray(data.iJacket.array, i * 3)
      pick(WEAR[s.look]?.iTrousers || TROUSERS).toArray(data.iTrousers.array, i * 3)
      pick(SKINS).toArray(data.iSkin.array, i * 3)
      pick(HATS).toArray(data.iHat.array, i * 3)
      pick(HAIRS).toArray(data.iHair.array, i * 3)
      const style = s.look === 'farm' ? [1, 4, 5, 4][Math.floor(rnd() * 4)] : s.look === 'race' && rnd() < 0.3 ? 2 : Math.floor(rnd() * 6)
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
      const level = Math.max(d < 5 ? 0 : d < pick(10, 7, 0) ? 1 : 2, pick(0, 1, 2))
      c.levels.forEach((m, i) => { m.visible = i === level && d < pick(230, 150, 100) })
      c.levels[2].castShadow = d < pick(16, 0, 0)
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
/* the same clean condensed face as the screens, from whatever the device has */
const DISPLAY = 'Bahnschrift, "Avenir Next Condensed", "Roboto Condensed", sans-serif-condensed, "Arial Narrow", "Segoe UI", sans-serif'

/* spectator stands left and right of the stage */
const STANDS = { x: 9.9, rows: 4, deep: 0.85, rise: 0.42, base: 0.3, from: -5.5, to: 2.6 }

function buildStage(parent, track) {
  const stage = grp(parent)
  track.point(PODIUM_S, 0, 0, stage.position)
  track.quat(PODIUM_S, stage.quaternion)
  const dark = solid('#0d3a9c')
  const deep = solid('#07205c')
  const cap = solid('#d6b45a')

  /* round deck with a lit rim */
  const deck = (r0, r1, h, y, mat) => add(stage, new THREE.CylinderGeometry(r0, r1, h, 44), mat, [0, y, 0.4], [1, 1, 0.6])
  deck(9.3, 9.7, 0.5, 0.22, dark)
  deck(9.42, 9.42, 0.1, 0.4, neon('#ffd21a', 0.6))
  add(stage, GEO.box, neon('#d3142a', 0.12), [0, 0.51, -3.4], [3.1, 0.05, 3.5])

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
  /* frame, lamps and a timber edge along the top */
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
      add(stage, GEO.box, neon(['#ffd21a', '#e8203a', '#ffffff', '#2a7bff'][i % 4], 0.7), mid(R - 0.33, 10.66), [len, 0.12, 0.08], [0, b, 0])
      add(stage, GEO.box, dark, mid(R, 1.2), [len, 0.44, 0.6], [0, b, 0])
      add(stage, GEO.box, cap, mid(R, 11.1), [len, 0.16, 0.74], [0, b, 0])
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
    const material = glow(['#ffe9a8', '#ffb0a0', '#ffffff', '#a8c8ff', '#ffe9a8'][i], 0.2)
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
      add(stage, GEO.box, solid(['#0a3fa8', '#ffffff', '#ffd21a', '#d3142a'][i]), [side * (STANDS.x - 0.42), 0.7, z], [0.1, 0.8, length / 4 - 0.12])
      add(stage, GEO.box, cap, [side * (STANDS.x - 0.42), 1.13, z], [0.18, 0.1, length / 4 - 0.06])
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
  const tints = ['#d3142a', '#2a6aff', '#ffd21a', '#ffd21a', '#e8203a', '#ffffff'].map((c) => new THREE.Color(c))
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
    c.font = `condensed 700 ${size}px ${DISPLAY}`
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
    const main = champion ? champion.color : '#ffd21a'
    const g = c.createRadialGradient(w / 2, h * 0.62, 40, w / 2, h * 0.62, w * 0.62)
    g.addColorStop(0, main)
    g.addColorStop(0.4, '#1450c8')
    g.addColorStop(1, '#061a52')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
    c.globalAlpha = 0.5
    sunburst(c, w / 2, h * 0.62, h * 0.52, '#ffd21a')
    c.globalAlpha = 1
    /* bunting along the top, the colours of the flag along the foot */
    for (let i = 0; i < 26; i++) poly(c, [[(i * w) / 26, 0], [((i + 0.9) * w) / 26, 0], [((i + 0.45) * w) / 26, 46]], ['#d3142a', '#ffd21a', '#ffffff', '#2a7bff', '#19b85a'][i % 5])
    for (const [y, k] of [[h - 36, '#2a6aff'], [h - 24, '#ffffff'], [h - 12, '#d3142a']]) { c.fillStyle = k; c.fillRect(0, y, w, 12) }
    for (const x of [0.1, 0.9]) for (const y of [0.3, 0.62]) star(c, w * x, h * y, 46, '#ffd21a')
    c.fillStyle = 'rgba(255,255,255,0.08)'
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
      ink(c, champion.name.toUpperCase(), w / 2, h * 0.29, 166, w * 0.8, '#ffe11a', 24)
      ink(c, 'MOUNTAIN CHAMPION', w / 2, h * 0.115, 50, w * 0.8, '#ffffff', 12)
    } else {
      ink(c, 'WILDBEAST', w / 2, h * 0.33, 210, w * 0.86, '#ffe11a', 26)
      ink(c, 'MOUNTAINBOARD', w / 2, h * 0.655, 134, w * 0.7, '#ffffff', 20)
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

/* What a particle looks like. Clouds billow, spread and tear apart; solid bits tumble; sparks and drops smear along their path. */
const PUFF = 0
const CLOD = 1
const FROND = 2
const BLADE = 3
const FIRE = 4
const SPARK = 5
const DROP = 6
/* what each animal sheds: grass, leaves, dew, earth, water, feathers, turf, paint */
const LOOSE = { dash: BLADE, rusty: FROND, blaze: DROP, tank: CLOD, coby: DROP, croc: DROP, eagle: FROND, tamaraw: CLOD, chameleon: DROP }
const GRAINS = [
  /* mode, first picture, pictures, drag, growth */
  { mode: 0, cell: 0, cells: 4, drag: 1.7, grow: 1 },
  { mode: 1, cell: 4, cells: 2, drag: 0.5, grow: 0 },
  { mode: 1, cell: 6, cells: 1, drag: 2.3, grow: 0 },
  { mode: 1, cell: 7, cells: 1, drag: 2, grow: 0 },
  { mode: 2, cell: 0, cells: 4, drag: 1.4, grow: 0.5 },
  { mode: 3, cell: 0, cells: 1, drag: 1.4, grow: 0 },
  { mode: 4, cell: 0, cells: 1, drag: 0.8, grow: 0 },
]
/* how fast the camera travels, so that the smear is the one a camera on the move would see */
const CAMERA_MOVE = { value: new THREE.Vector3() }

/* Eight small pictures: four clouds, two lumps of earth, a leaf and a blade of grass.
   Red and green hold the slope of the surface (for the sunlight), blue its shade, alpha how thick it is. */
const PICTURES = { value: null }
function particlePictures() {
  if (PICTURES.value) return PICTURES
  const N = 128
  const data = new Uint8Array(N * 4 * N * 2 * 4)
  const r = seeded(4711)
  const lattice = Array.from({ length: 1024 }, () => r())
  const noise = (x, y) => {
    const [i, j] = [Math.floor(x), Math.floor(y)]
    const [u, v] = [smooth(0, 1, x - i), smooth(0, 1, y - j)]
    const at = (a, b) => lattice[((a & 31) + (b & 31) * 32)]
    return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v)
  }
  const rough = (x, y) => noise(x, y) * 0.55 + noise(x * 2.1 + 9, y * 2.1) * 0.28 + noise(x * 4.3, y * 4.3 + 5) * 0.17
  for (let cell = 0; cell < 8; cell++) {
    const high = new Float32Array(N * N)
    const thick = new Float32Array(N * N)
    const shade = new Float32Array(N * N).fill(1)
    const balls = Array.from({ length: 30 }, (_, i) => {
      const a = r() * TAU
      const far = Math.sqrt(r()) * 0.33 * (i ? 1 : 0)
      return [Math.cos(a) * far, Math.sin(a) * far, i ? 0.08 + r() * 0.13 : 0.26]
    })
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const n = i + j * N
      const x = (i + 0.5) / N - 0.5
      const y = (j + 0.5) / N - 0.5
      if (cell < 4) {
        /* heaped billows with frayed edges */
        const g = rough(i * 0.055 + cell * 7, j * 0.055)
        const [wx, wy] = [x + (g - 0.5) * 0.1, y + (rough(j * 0.05, i * 0.05 + cell * 5) - 0.5) * 0.1]
        let h = 0
        let sum = 0
        for (const [bx, by, br] of balls) {
          const d = br * br - (wx - bx) ** 2 - (wy - by) ** 2
          if (d > 0) {
            h = Math.max(h, Math.sqrt(d) + br * 0.35)
            sum += d / (br * br)
          }
        }
        high[n] = h + g * 0.05
        thick[n] = clamp(sum * 0.42, 0, 1) * (0.5 + g * 0.8) * smooth(0.49, 0.38, Math.hypot(x, y))
        shade[n] = 0.72 + clamp(h * 1.1, 0, 0.28)
      } else if (cell < 6) {
        /* a broken lump: a few flat faces */
        const a = Math.atan2(y, x)
        const edge = 0.33 + (noise(Math.cos(a) * 1.7 + cell * 9 + 4, Math.sin(a) * 1.7 + 4) - 0.5) * 0.24
        const d = Math.hypot(x, y)
        high[n] = Math.min(0.2, (edge - d) * 0.9, 0.16 + x * 0.5 - y * 0.2, 0.17 - x * 0.35 + y * 0.45) + rough(i * 0.12, j * 0.12 + cell * 3) * 0.05
        thick[n] = smooth(edge, edge - 0.03, d)
        shade[n] = 0.7 + rough(i * 0.2 + cell, j * 0.2) * 0.5
      } else if (cell === 6) {
        /* a long pointed leaf, folded along its rib */
        const t = clamp((x + 0.45) / 0.9, 0, 1)
        const half = 0.15 * Math.pow(Math.sin(Math.pow(t, 0.75) * Math.PI), 0.9)
        const bend = y - (t - 0.5) ** 2 * 0.22
        high[n] = 0.2 - Math.abs(bend) * 0.9
        thick[n] = Math.abs(x) < 0.45 ? smooth(half, half - 0.018, Math.abs(bend)) : 0
        shade[n] = (Math.abs(bend) < 0.008 ? 1.25 : 0.88 + 0.12 * Math.sin((x - Math.abs(bend) * 0.8) * 150)) * 0.85
      } else {
        const t = clamp((x + 0.46) / 0.92, 0, 1)
        const bend = y - Math.sin(t * 2.2) * 0.16 + 0.08
        const half = 0.03 * (1 - t * 0.8)
        high[n] = 0.2 - Math.abs(bend)
        thick[n] = Math.abs(x) < 0.46 ? smooth(half + 0.012, half - 0.006, Math.abs(bend)) : 0
        shade[n] = 0.75 + t * 0.25
      }
    }
    const push = cell < 4 ? 9 : cell < 6 ? 34 : 40
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const n = i + j * N
      const dx = (high[j * N + Math.max(0, i - 1)] - high[j * N + Math.min(N - 1, i + 1)]) * push
      const dy = (high[Math.max(0, j - 1) * N + i] - high[Math.min(N - 1, j + 1) * N + i]) * push
      const l = Math.hypot(dx, dy, 1)
      const o = ((cell % 4) * N + i + (Math.floor(cell / 4) * N + j) * N * 4) * 4
      data[o] = (dx / l) * 127 + 128
      data[o + 1] = (dy / l) * 127 + 128
      data[o + 2] = clamp(shade[n] * 0.8, 0, 1) * 255
      data[o + 3] = clamp(thick[n], 0, 1) * 255
    }
  }
  const t = new THREE.DataTexture(data, N * 4, N * 2)
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  PICTURES.value = t
  return PICTURES
}

class Particles {
  constructor(max, hot) {
    this.max = max
    this.hot = hot
    this.i = 0
    this.pos = new Float32Array(max * 3)
    this.vel = new Float32Array(max * 3)
    this.col = new Float32Array(max * 4)
    this.info = new Float32Array(max * 4)
    this.size = new Float32Array(max)
    this.big = new Float32Array(max)
    this.life = new Float32Array(max)
    this.span = new Float32Array(max)
    this.grav = new Float32Array(max)
    this.base = new Float32Array(max)
    this.turn = new Float32Array(max)
    this.kind = new Uint8Array(max)
    const g = new THREE.BufferGeometry()
    for (const [name, list, n] of [['position', this.pos, 3], ['aVel', this.vel, 3], ['aColor', this.col, 4], ['aInfo', this.info, 4], ['aSize', this.size, 1]]) g.setAttribute(name, new THREE.BufferAttribute(list, n))
    this.uniforms = { uScale: { value: 600 }, uMap: particlePictures(), uMove: CAMERA_MOVE, uDay: hot ? { value: 1 } : SKY.day }
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `attribute vec4 aColor; attribute vec4 aInfo; attribute vec3 aVel; attribute float aSize; uniform float uScale; uniform vec3 uMove;
        varying vec4 vC; varying vec4 vTurn; varying vec2 vAge;
        void main(){
          if (aSize <= 0.) { gl_PointSize = 1.; gl_Position = vec4(2.,2.,2.,1.); return; }
          vec4 m = modelViewMatrix*vec4(position,1.); float z = max(.1,-m.z), px = aSize*uScale/z, mode = floor(aInfo.x/8.), thin = aInfo.w;
          vec2 turn = vec2(cos(aInfo.y), sin(aInfo.y));
          if (mode > 2.5) {
            vec3 b = m.xyz - mat3(modelViewMatrix)*(aVel-uMove)*.028;
            vec2 d = (m.xy/z - b.xy/max(.1,-b.z))*uScale; d.y = -d.y;
            float l = length(d); turn = l > .5 ? d/l : vec2(1.,0.);
            px = max(px, 1.6); l = min(l, px*8.+5.); thin = px/(px+l); px += l;
          }
          else if (mode > 1.5) {
            vec3 b = m.xyz - mat3(modelViewMatrix)*(aVel-uMove)*.12;
            vec2 d = (m.xy/z - b.xy/max(.1,-b.z))*uScale; d.y = -d.y;
            float l = length(d); turn = l > .5 ? d/l : vec2(0.,-1.);
            l = clamp(l, px*.35, px*1.5); thin = px/(px+l); px += l;
          }
          vC = aColor; vTurn = vec4(turn, thin, mode); vAge = vec2(aInfo.z, aInfo.x-mode*8.);
          gl_PointSize = min(px, 230.); gl_Position = projectionMatrix*m;
          /* a cloud has depth: bring it forward so that the ground does not slice it */
          if (mode < .5 || mode == 2.) { vec4 f = projectionMatrix*vec4(m.xy, min(m.z+aSize*.9, -.2), 1.); gl_Position.z = f.z/f.w*gl_Position.w; } }`,
      fragmentShader: `uniform sampler2D uMap; uniform float uDay; varying vec4 vC; varying vec4 vTurn; varying vec2 vAge;
        void main(){
          vec2 p = gl_PointCoord-.5, u = vTurn.xy, q = vec2(dot(p,u), dot(p,vec2(-u.y,u.x)));
          float mode = floor(vTurn.w+.5), a, cover = 1.; vec3 col = vC.rgb;
          if (mode > 2.5) {
            /* a bright head with a tail behind it */
            float w = vTurn.z*.5, d = length(vec2(q.x-clamp(q.x,-.5+w,.5-w), q.y))/w;
            a = smoothstep(1.,.15,d)*mix(smoothstep(-.5,.45,q.x), 1., vTurn.z);
            if (mode < 3.5) { col = mix(col, vec3(1.,.95,.82), smoothstep(.55,1.,a)*.75); cover = .6; }
            else { col *= .75+.5*a; a *= .8; }
          } else {
            if (mode > 1.5) q.y /= vTurn.z; else q.x /= vTurn.z; if (max(abs(q.x),abs(q.y)) > .49) discard;
            vec2 cell = vec2(mod(vAge.y,4.), floor(vAge.y/4.));
            vec4 t = texture2D(uMap, (cell+.5+q)/vec2(4.,2.));
            vec2 n = t.xy*2.-1.; float sun = dot(vec2(n.x*u.x-n.y*u.y, n.x*u.y+n.y*u.x), vec2(-.42,-.9));
            float shade = t.b*1.25;
            if (mode < .5) { a = min(1., 1.3*smoothstep(vAge.x*.45, vAge.x*.45+.72, t.a)); col *= shade*(.86+.36*sun); }
            else if (mode < 1.5) { a = t.a; col *= shade*(.86+.5*sun); }
            else {
              float heat = (t.a*.55+.55*smoothstep(.5,.05,length(q)))*smoothstep(-.52,.2,q.x)*(1.2-vAge.x*.95); a = smoothstep(.08,.75,heat); cover = .4;
              col = mix(vec3(.62,.045,.005), vec3(1.,.3,.025), smoothstep(.12,.55,heat)); col = mix(col, vec3(1.,.72,.2), smoothstep(.55,1.05,heat));
            }
          }
          if (mode != 2. && mode != 3.) col *= uDay;
          a *= vC.a; if (a < .01) discard; gl_FragColor = vec4(col,1.);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb*a, a*cover); }`,
    })
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
  }
  emit(x, y, z, vx, vy, vz, color, size, life, grav = 0, alpha = 1, kind = this.hot ? SPARK : size < 0.36 ? CLOD : PUFF) {
    if (kind === PUFF && SKY.wet.value > 0 && this.earth?.includes(color)) {
      /* wet earth does not blow away: it sprays */
      if (Math.random() < 0.25 + SKY.wet.value * 0.3) {
        kind = DROP
        size = rand(0.035, 0.085)
        life = rand(0.3, 0.6)
        grav = 13
        alpha = 0.75
        vy += rand(1, 3.2)
        color = this.water
      } else {
        size *= 0.8
        alpha *= 1 - SKY.wet.value * 0.65
      }
    }
    const i = this.i
    this.i = (i + 1) % this.max
    const k = GRAINS[kind]
    this.pos[i * 3] = x
    this.pos[i * 3 + 1] = y
    this.pos[i * 3 + 2] = z
    this.vel[i * 3] = vx
    this.vel[i * 3 + 1] = vy
    this.vel[i * 3 + 2] = vz
    this.col[i * 4] = color.r
    this.col[i * 4 + 1] = color.g
    this.col[i * 4 + 2] = color.b
    this.col[i * 4 + 3] = k.mode ? alpha : 0
    this.info[i * 4] = k.mode * 8 + k.cell + Math.floor(Math.random() * k.cells)
    this.info[i * 4 + 1] = Math.random() * TAU
    this.info[i * 4 + 2] = 0
    this.info[i * 4 + 3] = 1
    this.turn[i] = (Math.random() - 0.5) * (k.mode === 1 ? 17 : 1.8)
    this.kind[i] = kind
    this.base[i] = alpha
    this.big[i] = size
    this.size[i] = k.grow ? size * (1 - k.grow * 0.42) : size
    this.life[i] = this.span[i] = life
    this.grav[i] = grav
  }
  update(dt) {
    const drags = GRAINS.map((k) => Math.exp(-k.drag * dt))
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue
      this.life[i] -= dt
      if (this.life[i] <= 0) {
        this.size[i] = 0
        continue
      }
      const j = i * 3
      const n = i * 4
      const kind = this.kind[i]
      const drag = drags[kind]
      const age = 1 - this.life[i] / this.span[i]
      this.vel[j] *= drag
      this.vel[j + 1] = this.vel[j + 1] * drag - this.grav[i] * dt
      this.vel[j + 2] *= drag
      this.pos[j] += this.vel[j] * dt
      this.pos[j + 1] += this.vel[j + 1] * dt
      this.pos[j + 2] += this.vel[j + 2] * dt
      this.info[n + 1] += this.turn[i] * dt
      this.info[n + 2] = age
      if (kind === FROND || kind === BLADE) this.info[n + 3] = 0.3 + 0.7 * Math.abs(Math.cos(this.info[n + 1] * 1.6 + i))
      const { grow, mode } = GRAINS[kind]
      if (grow) this.size[i] = this.big[i] * (1 + grow * (Math.sqrt(age) * 0.95 - 0.42))
      this.col[n + 3] = this.base[i] * Math.min(1, (1 - age) * 1.6) * (mode ? 1 : Math.min(1, age * 9))
    }
    const a = this.points.geometry.attributes
    a.position.needsUpdate = a.aVel.needsUpdate = a.aColor.needsUpdate = a.aInfo.needsUpdate = a.aSize.needsUpdate = true
  }
  clear() {
    this.life.fill(0)
    this.size.fill(0)
  }
}

/* a flat ring that fades out on both sides */
function softRing() {
  const g = new THREE.RingGeometry(0.7, 1, 56, 4).rotateX(-Math.PI / 2)
  const p = g.attributes.position
  const col = new Float32Array(p.count * 4).fill(1)
  for (let i = 0; i < p.count; i++) {
    const t = (Math.hypot(p.getX(i), p.getZ(i)) - 0.7) / 0.3
    col[i * 4 + 3] = Math.max(0, Math.sin(Math.pow(clamp(t, 0, 1), 1.7) * Math.PI))
  }
  return g.setAttribute('color', new THREE.BufferAttribute(col, 4))
}

/* split earth: branching cracks with a lit edge, on a crushed patch */
function crackArt() {
  return canvasTexture(512, 512, (c, w) => {
    const r = seeded(905)
    const dent = c.createRadialGradient(w / 2, w / 2, 8, w / 2, w / 2, w * 0.3)
    dent.addColorStop(0, 'rgba(28,14,6,.75)')
    dent.addColorStop(0.45, 'rgba(38,20,9,.4)')
    dent.addColorStop(1, 'rgba(38,20,9,0)')
    c.fillStyle = dent
    c.fillRect(0, 0, w, w)
    const lines = []
    const run = (x, y, a, long, wide) => {
      for (let d = 0; d < long;) {
        const step = 7 + r() * 13
        a += (r() - 0.5) * 0.95
        const [nx, ny] = [x + Math.cos(a) * step, y + Math.sin(a) * step]
        const k = wide * (1 - d / long)
        lines.push([x, y, nx, ny, k + 0.5])
        if (r() < 0.2 && wide > 2.2) run(nx, ny, a + (r() > 0.5 ? 0.8 : -0.8), long * (0.25 + r() * 0.3), k * 0.55)
        ;[x, y] = [nx, ny]
        d += step
      }
    }
    for (let i = 0; i < 13; i++) run(w / 2, w / 2, (i / 13) * TAU + r() * 0.35, w * (0.26 + r() * 0.2), 4 + r() * 5)
    c.lineCap = 'round'
    for (const [dx, extra, paint] of [[1.8, 1.2, 'rgba(205,160,112,.5)'], [0, 1.4, 'rgba(48,24,10,.6)'], [0, 0, 'rgba(24,11,5,.92)']]) {
      c.strokeStyle = paint
      for (const [x, y, nx, ny, k] of lines) {
        c.lineWidth = k + extra
        c.beginPath()
        c.moveTo(x + dx, y + dx)
        c.lineTo(nx + dx, ny + dx)
        c.stroke()
      }
    }
  })
}

/* the prints of the left and right tyres, as two ribbons */
const SHOWN = 72
const COIN_M = new THREE.Matrix4()
const COIN_S = new THREE.Vector3()
const COIN_TO = new THREE.Vector3()
function coinMesh() {
  const parts = [new THREE.CylinderGeometry(0.5, 0.5, 0.1, 20).rotateX(Math.PI / 2), new THREE.TorusGeometry(0.5, 0.065, 6, 20)]
  const sun = new THREE.Shape()
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU
    const k = [0.36, 0.17, 0.15, 0.17][i % 4]
    sun[i ? 'lineTo' : 'moveTo'](Math.sin(a) * k, Math.cos(a) * k)
  }
  parts.push(new THREE.ExtrudeGeometry(sun, { depth: 0.15, bevelEnabled: false }).translate(0, 0, -0.075))
  const tones = ['#d98f0a', '#ffd34a', '#fff0a8']
  const geo = mergeGeometries(parts.map((p, i) => {
    const g = p.index ? p.toNonIndexed() : p
    g.deleteAttribute('uv')
    return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, k) => new THREE.Color(tones[i]).toArray()[k % 3]), 3))
  }))
  const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.24, envMap: GEAR.envMap, envMapIntensity: 1.1, emissive: '#6b3f00' }), SHOWN)
  m.frustumCulled = false
  m.count = 0
  return m
}

/* Every set of wheels in the Gold Shop is built in its own way. A wheel lies around the y axis here, about 0.285 in radius
   and 0.24 wide, and is then stood up; you can see right through between the spokes. */
const band = (pts, color, s, n = 30, shade) => stock(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n), color, s, shade)
const hoop = (r, w, y, color, s, n = 32) => stock(new THREE.TorusGeometry(r, w, 7, n).rotateX(Math.PI / 2).translate(0, y, 0), color, s)
const disc = (r0, r1, h, y, color, s, n = 24) => rod(r0, r1, h, color, s, n).translate(0, y, 0)
const ring = (n, make) => many(n, (i) => [make(i)].flat().map((g) => g.rotateY((i / n) * TAU)))
/* a flat spoke cut from a sheet, drawn with its foot at the hub and its tip along +x */
const spoke = (pts, deep, color, s, y = 0) => flat(pts, deep, color, s, (g) => g.rotateX(-Math.PI / 2).translate(0, y, 0))
/* an open tyre: outer face, side walls and the inside of the rim */
const tyreOf = (inner, r, half, color = '#23211f', s = RUBBER) => band([[inner, -half * 0.86], [inner + (r - inner) * 0.45, -half], [r * 0.95, -half * 0.84], [r, -half * 0.45], [r, half * 0.45], [r * 0.95, half * 0.84], [inner + (r - inner) * 0.45, half], [inner, half * 0.86], [inner, -half * 0.86]], color, s)
/* a small ball for lamps and rivets */
const bead = (x, y, z, r, color, s) => stock(new THREE.SphereGeometry(r, 7, 5).translate(x, y, z), color, s)
const WHEELS = {
  /* five licks of fire for spokes, and a tread of arrows */
  'rims-lava': () => [
    tyreOf(0.18, 0.258, 0.115),
    ...ring(14, (i) => [-1, 1].map((k) => stock(new THREE.BoxGeometry(0.036, 0.13, 0.04).rotateX(k * 0.62).translate(0.264, k * 0.052, 0), '#35302c', RUBBER))),
    ...twice((k) => [hoop(0.184, 0.014, k * 0.1, '#ff7a1a', shineBy(0.9)), disc(0.03, 0.06, 0.05, k * 0.1, '#ffd23a', GOLD, 16)]),
    ...ring(6, () => twice((k) => [spoke([[0.02, -0.035], [0.08, -0.06], [0.125, -0.05], [0.186, -0.012], [0.15, 0.0], [0.17, 0.045], [0.12, 0.025], [0.09, 0.055], [0.02, 0.035]], 0.02, '#ff3a10', shineBy(0.6), k * 0.082), spoke([[0.03, -0.014], [0.08, -0.03], [0.14, -0.014], [0.1, 0.012], [0.03, 0.014]], 0.026, '#ffc23a', shineBy(1.1), k * 0.082)])),
  ],
  /* the helm of a ship, rope around the side walls */
  'rims-sea': () => [
    tyreOf(0.17, 0.256, 0.112, '#1b2a33'),
    ...many(30, (i) => { const a = (i / 30) * TAU; return stock(new THREE.BoxGeometry(0.034, 0.05, 0.036), i % 2 ? '#24404c' : '#2f5664', RUBBER).translate(0.264, Math.sin(a * 5) * 0.07, 0).rotateY(a) }),
    ...twice((k) => [
      hoop(0.165, 0.021, k * 0.098, '#19a8d8', LACQUER), hoop(0.095, 0.013, k * 0.098, '#ffd24a', GOLD),
      ...many(26, (i) => stock(new THREE.SphereGeometry(0.019, 7, 5).scale(0.8, 0.7, 1.4).rotateX(0.5), '#e8d8b0', MATT).translate(0.222, k * 0.116, 0).rotateY((i / 26) * TAU)),
      ...ring(8, () => [rod(0.011, 0.015, 0.16, '#2fe0ff', LACQUER, 8).rotateZ(Math.PI / 2).translate(0.09, k * 0.098, 0), stock(new THREE.SphereGeometry(0.022, 8, 6), '#d8f8ff', LACQUER).translate(0.125, k * 0.098, 0)]),
      disc(0.035, 0.05, 0.05, k * 0.106, '#ffd24a', GOLD, 16),
    ]),
  ],
  /* a fat doughnut with ube icing and sprinkles */
  'rims-ube': () => [
    stock(new THREE.TorusGeometry(0.175, 0.11, 18, 44).rotateX(Math.PI / 2), '#c98a4a', [0.75, 0, 0, 0]),
    ...twice((k) => {
      const g = new THREE.TorusGeometry(0.175, 0.118, 14, 60, TAU).rotateX(Math.PI / 2)
      const p = g.attributes.position
      /* the icing runs down in waves, whatever lies below it stays inside the dough */
      for (let i = 0; i < p.count; i++) { const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]; const a = Math.atan2(z, x); const r = Math.hypot(x, z); if (y * k < 0.03 + 0.024 * Math.sin(a * 9) + 0.012 * Math.sin(a * 4)) { const q = 0.175 + (r - 0.175) * 0.8; p.setXYZ(i, Math.cos(a) * q, y * 0.8, Math.sin(a) * q) } }
      g.computeVertexNormals()
      return [stock(g, '#8a3ff0', [0.16, 0.05, 0, 0.14]), ...many(34, (i) => { const a = i * 2.4; const t = 0.25 + ((i * 0.618) % 1) * 2.1; return rod(0.011, 0.011, 0.044, ['#ffffff', '#ffd23a', '#ff6ab0', '#4fe0c8'][i % 4], LACQUER, 6).rotateX(Math.PI / 2).rotateY(i * 1.7).translate(0.175 + Math.cos(t) * 0.121, k * Math.sin(t) * 0.121, 0).rotateY(a) }), hoop(0.062, 0.016, k * 0.05, '#fff0d0', LACQUER), disc(0.04, 0.05, 0.05, k * 0.055, '#ffd23a', GOLD, 14)]
    }),
    ...ring(5, () => rod(0.016, 0.016, 0.06, '#fff0d0', LACQUER, 8).rotateZ(Math.PI / 2).translate(0.05, 0, 0)),
  ],
  /* an old roadster: crossed wire spokes, a white wall and a winged nut */
  'rims-gold': () => [
    tyreOf(0.196, 0.272, 0.1, '#201d1b'),
    ...[-0.05, 0, 0.05].map((y) => hoop(0.272, 0.012, y, '#35312d', RUBBER)),
    ...twice((k) => [
      band([[0.212, k * 0.092], [0.226, k * 0.106], [0.25, k * 0.096]], '#fff6e4', LACQUER), band([[0.25, k * 0.096], [0.226, k * 0.106], [0.212, k * 0.092]], '#fff6e4', LACQUER),
      hoop(0.198, 0.017, k * 0.092, '#ffc21a', GOLD, 40),
      ...ring(16, (i) => rod(0.0055, 0.0055, 0.2, '#ffd24a', GOLD, 5).rotateZ(Math.PI / 2).rotateY(i % 2 ? 0.55 : -0.55).translate(0.1, k * 0.05, i % 2 ? 0.045 : -0.045).rotateZ(k * 0.2)),
      disc(0.045, 0.045, 0.06, k * 0.09, '#ffc21a', GOLD, 18),
      ...ring(3, () => stock(new THREE.BoxGeometry(0.085, 0.03, 0.03).rotateZ(k * 0.3).translate(0.05, k * 0.125, 0), '#ffe08a', GOLD)),
      blob(0, k * 0.125, 0, 0.03, '#d3142a', GEM),
    ]),
  ],
  /* a lollipop: one thick twisted disc with gumballs set into its rim */
  'tire-candy': () => {
    const twist = (x, y, z, c) => { const a = Math.atan2(z, x) * 5 + Math.hypot(x, z) * 26; c.set('#ff3f96').lerp(TMP_C.set('#fff6fa'), smooth(-0.3, 0.3, Math.sin(a))) }
    const side = many(15, (i) => { const a = (i / 14) * Math.PI / 2; return [[0.25 * Math.sin(a) ** 0.9, 0.115 * Math.cos(a) ** 0.55]] })
    return [
      band([...side.map(([x, y]) => [x, -y]), ...side.slice(0, -1).reverse()], '#ffffff', [0.12, 0, 0, 0.1], 100, twist),
      ...many(20, (i) => twice((k) => blob(0.25, k * 0.038, 0, 0.037, ['#ff3a4a', '#ffd23a', '#3ad06a', '#3ab0ff', '#b86aff'][(i + (k > 0 ? 2 : 0)) % 5], GEM).rotateY(((i + (k > 0 ? 0.5 : 0)) / 20) * TAU))),
      /* a wrapped sweet for a hub */
      ...twice((k) => [blob(0, k * 0.12, 0, 0.05, '#3ad8c8', GEM, 0.7), ...ring(8, (i) => stock(new THREE.ConeGeometry(0.02, 0.055, 4).rotateZ(Math.PI / 2).scale(1, 0.4, 1).translate(0.065, k * 0.122, 0), i % 2 ? '#ffffff' : '#3ad8c8', LACQUER))]),
    ]
  },
  /* a bare drum with hooked talons, and five more for spokes */
  'tire-claw': () => [
    band([[0.17, -0.085], [0.222, -0.1], [0.236, -0.05], [0.228, 0], [0.236, 0.05], [0.222, 0.1], [0.17, 0.085], [0.17, -0.085]], '#2c3038', [0.45, 0.7, 0, 0]),
    ...[-0.072, 0, 0.072].flatMap((y, j) => ring(11, () => spoke([[0.215, -0.045], [0.262, -0.035], [0.292, 0.0], [0.298, 0.05], [0.274, 0.018], [0.244, 0.018], [0.215, 0.03]], 0.03, j === 1 ? '#eef3f8' : '#b8c4d0', CHROME, y)).map((g) => g.rotateY(j === 1 ? 0.285 : 0))),
    ...twice((k) => [
      hoop(0.18, 0.016, k * 0.085, '#8a96a4', CHROME),
      ...ring(5, () => spoke([[0.02, -0.04], [0.09, -0.05], [0.15, -0.02], [0.186, 0.05], [0.13, 0.03], [0.08, 0.025], [0.02, 0.04]], 0.03, '#c8d2dc', CHROME, k * 0.07)),
      stock(new THREE.ConeGeometry(0.05, 0.11, 8), '#eef3f8', CHROME).rotateX(k > 0 ? 0 : Math.PI).translate(0, k * 0.125, 0),
      ...ring(5, () => stock(new THREE.ConeGeometry(0.016, 0.05, 6), '#8a96a4', CHROME).rotateX(k > 0 ? 0 : Math.PI).translate(0.2, k * 0.11, 0)),
    ]),
  ],
  /* no hub worth mentioning: a thin black ring, hollow in the middle, drawn in light */
  'tire-neon': () => [
    tyreOf(0.222, 0.272, 0.096, '#14161f', [0.3, 0.4, 0, 0]),
    hoop(0.274, 0.01, 0, '#3affd0', shineBy(2), 44),
    ...twice((k) => [
      hoop(0.222, 0.016, k * 0.088, '#3affd0', shineBy(2), 44), hoop(0.25, 0.007, k * 0.094, '#ff4fd8', shineBy(2), 44),
      ...ring(18, (i) => stock(new THREE.BoxGeometry(0.01, 0.045, 0.04).rotateX(k * 0.5).translate(0.272, k * 0.05, 0), i % 2 ? '#ff4fd8' : '#3affd0', shineBy(1.8))),
      /* a triangle inside the ring, turning with it */
      ...ring(3, () => [rod(0.0085, 0.0085, 0.375, '#ff4fd8', shineBy(2), 6).rotateX(Math.PI / 2).translate(0.108, k * 0.05, 0), rod(0.006, 0.006, 0.1, '#eafffa', shineBy(1.6), 6).rotateZ(Math.PI / 2).translate(0.06, k * 0.05, 0)]),
      hoop(0.032, 0.01, k * 0.06, '#3affd0', shineBy(2), 18),
    ]),
    disc(0.03, 0.03, 0.13, 0, '#14161f', CHROME, 14),
  ],
  /* broken rock that only just holds together around the fire inside */
  'tire-lava': () => {
    const r = seeded(19)
    const stone = (k) => stock(new THREE.DodecahedronGeometry(k).scale(0.62 + r() * 0.25, 1, 1.1 + r() * 0.3).rotateX(r() * 3), ['#1a1210', '#2a1f1a', '#382a24'][Math.floor(r() * 3)], ROCK)
    return [
      band([[0.06, -0.08], [0.17, -0.094], [0.225, -0.076], [0.242, 0], [0.225, 0.076], [0.17, 0.094], [0.06, 0.08]], '#ff5a10', shineBy(1.5), 24, (x, y, z, c) => c.lerp(TMP_C.set('#ffc83a'), 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 7 + y * 30))),
      ...[-0.068, 0.0, 0.068].flatMap((y, j) => many(11, (i) => stone(0.05 + r() * 0.012).translate(0.248 - Math.abs(y) * 0.2, y, 0).rotateY(((i + j * 0.5) / 11) * TAU))),
      ...twice((k) => [
        ...many(7, (i) => stone(0.046 + r() * 0.012).rotateZ(Math.PI / 2).translate(0.155, k * 0.09, 0).rotateY(((i + 0.3 * k) / 7) * TAU)),
        stock(new THREE.DodecahedronGeometry(0.062), '#2a1f1a', ROCK).translate(0, k * 0.085, 0),
        ...ring(3, () => stock(new THREE.ConeGeometry(0.02, 0.09, 5), '#ffb03a', shineBy(1.8)).rotateX(k > 0 ? 0 : Math.PI).translate(0.075, k * 0.115, 0)),
      ]),
    ]
  },
  /* ---- bundles ---- */
  /* the eye of the dragon, ringed with gold and plated with scales */
  'tire-dragon': () => [
    tyreOf(0.19, 0.246, 0.112, '#141026', [0.45, 0.2, 0, 0]),
    ...[-0.07, 0, 0.07].flatMap((y, j) => ring(14, (i) => stock(new THREE.SphereGeometry(1, 8, 6).scale(0.02, 0.05, 0.05).rotateZ(0).rotateY(-0.42).translate(0.262, y, 0), (i + j) % 2 ? '#26b0b4' : '#6a4ae0', LACQUER)).map((g) => g.rotateY(j === 1 ? 0.224 : 0))),
    ...twice((k) => [
      hoop(0.188, 0.019, k * 0.1, '#ffc83a', GOLD, 36),
      ...ring(9, () => stock(new THREE.ConeGeometry(0.022, 0.07, 4).rotateZ(-Math.PI / 2 - k * 0.35).translate(0.222, k * 0.108, 0), '#ffe08a', GOLD)),
      stock(new THREE.SphereGeometry(0.178, 28, 12, 0, TAU, 0, Math.PI / 2).scale(1, 0.42, 1), '#ffb01a', [0.08, 0.1, 0, 0.75], (x, y, z, c) => { const r = Math.hypot(x, z); c.lerp(TMP_C.set('#ff3a10'), smooth(0.08, 0.17, r)).multiplyScalar(0.78 + 0.3 * Math.sin(Math.atan2(z, x) * 15) ** 2) }).applyMatrix4(new THREE.Matrix4().makeRotationX(k > 0 ? 0 : Math.PI)).translate(0, k * 0.062, 0),
      /* the slit and a spark of light */
      stock(new THREE.SphereGeometry(1, 14, 10).scale(0.15, 0.024, 0.034), '#0c0412', GEM).translate(0, k * 0.125, 0), blob(0.05, k * 0.138, 0.045, 0.02, '#ffffff', shineBy(1)),
    ]),
  ],
  /* a snowflake in a ring of ice, crystals for a tread */
  'tire-frost': () => [
    band([[0.2, -0.085], [0.235, -0.1], [0.252, -0.05], [0.252, 0.05], [0.235, 0.1], [0.2, 0.085], [0.2, -0.085]], '#8fd4f6', ICE, 24),
    ...[-0.058, 0.058].flatMap((y, j) => ring(15, (i) => crystal(0.058 + (i % 2) * 0.014, 0.03, ['#bfeaff', '#e4f8ff', '#6ab8ee'][i % 3]).rotateZ(-Math.PI / 2).translate(0.234, y, 0)).map((g) => g.rotateY(j * 0.21))),
    ...twice((k) => [
      hoop(0.205, 0.014, k * 0.09, '#eafaff', shineBy(0.7), 36),
      ...flakeOf(0.195, 0.03, '#ffffff', shineBy(0.55)).map((g) => g.rotateX(-Math.PI / 2).translate(0, k * 0.07, 0)),
      hexRod(0.05, 0.05, '#2a8ae8', GEM).translate(0, k * 0.085, 0), crystal(0.06, 0.032, '#e4f8ff').rotateX(k > 0 ? 0 : Math.PI).translate(0, k * 0.1, 0),
    ]),
    rod(0.03, 0.03, 0.15, '#6ab8ee', ICE, 6),
  ],
  /* from a ship's gun: oak spokes, iron bands, and a cannonball for a hub */
  'tire-pirate': () => [
    band([[0.19, -0.075], [0.25, -0.08], [0.25, 0.08], [0.19, 0.075], [0.19, -0.075]], '#7a4a20', WOOD, 32, (x, y, z, c) => { const q = (Math.atan2(z, x) / TAU + 1) * 8 % 1; if (q < 0.05) c.set('#2a1408'); else c.multiplyScalar(0.85 + 0.25 * Math.sin(y * 160 + q * 9) ** 2) }),
    ...[-0.055, 0.055].map((y) => band([[0.246, y - 0.026], [0.268, y - 0.026], [0.268, y + 0.026], [0.246, y + 0.026]], '#3a4048', [0.42, 0.7, 0, 0], 36)),
    ...[-0.055, 0.055].flatMap((y, j) => ring(12, () => stock(new THREE.SphereGeometry(0.02, 8, 6), '#ffc83a', GOLD).translate(0.27, y, 0)).map((g) => g.rotateY(j * 0.262))),
    ...ring(8, () => rod(0.019, 0.027, 0.15, '#c08a4a', WOOD, 9).rotateZ(Math.PI / 2).translate(0.125, 0, 0)),
    rod(0.06, 0.06, 0.15, '#5a3418', WOOD, 16),
    ...twice((k) => [
      band([[0.19, k * 0.076], [0.215, k * 0.084], [0.247, k * 0.08]], '#a8703a', WOOD, 32), band([[0.247, k * 0.08], [0.215, k * 0.084], [0.19, k * 0.076]], '#a8703a', WOOD, 32), hoop(0.062, 0.013, k * 0.074, '#ffc83a', GOLD, 20), blob(0, k * 0.085, 0, 0.05, '#1c1e24', [0.35, 0.7, 0, 0]),
      ...boneHead(0.03, 1).map((g) => g.scale(1, 1, 0.5).rotateX(-k * Math.PI / 2).translate(0, k * 0.132, 0.008)),
    ]),
  ],
  /* seven open cells in a striped, furry ring; honey in every second one */
  'tire-bee': () => [
    band([[0.196, -0.08], [0.24, -0.108], [0.272, -0.06], [0.28, 0], [0.272, 0.06], [0.24, 0.108], [0.196, 0.08], [0.196, -0.08]], '#ffffff', [0.47, 0, 0, 0.06], 96, (x, y, z, c) => c.set(Math.sin(Math.atan2(z, x) * 12) > 0 ? '#1c0f08' : '#ffc21a')),
    ...twice((k) => [
      hoop(0.2, 0.014, k * 0.082, '#ffae14', HONEY, 36),
      ...[[0, 0], ...many(6, (i) => [[Math.cos((i / 6) * TAU) * 0.124, Math.sin((i / 6) * TAU) * 0.124]])].flatMap(([x, z], i) => [
        stock(new THREE.TorusGeometry(0.064, 0.013, 6, 6).rotateX(Math.PI / 2), '#e0860a', LACQUER).translate(x, k * 0.055, z),
        ...(i % 2 || !i ? [hexRod(0.058, 0.03, i ? '#ffb41a' : '#ffd24a', HONEY).rotateY(Math.PI / 6).translate(x, k * 0.045, z)] : []),
      ]),
      blob(0, k * 0.065, 0, 0.034, '#1c0f08', GEM),
    ]),
  ],
  /* a sun of gold and red, feathers of every colour for a tread */
  'tire-bird': () => [
    tyreOf(0.19, 0.242, 0.108, '#0f4a5a', [0.45, 0.1, 0, 0.04]),
    ...[-0.062, 0.062].flatMap((y, j) => ring(14, (i) => stock(new THREE.SphereGeometry(1, 7, 5).scale(0.02, 0.056, 0.05).rotateX((j ? 1 : -1) * 0.5).rotateY(-0.35), ['#d3142a', '#ff7a1a', '#ffc21a', '#2fb04a', '#1f9ad8', '#6a3ad0', '#ffffff'][(i + j * 2) % 7], LACQUER).translate(0.258, y, 0)).map((g) => g.rotateY(j * 0.224))),
    ...twice((k) => [
      hoop(0.19, 0.02, k * 0.096, '#ffc83a', GOLD, 40),
      ...ring(8, () => [spoke([[0.06, -0.034], [0.18, 0], [0.06, 0.034]], 0.03, '#ffc83a', GOLD, k * 0.085), spoke([[0.05, -0.022], [0.14, 0], [0.05, 0.022]], 0.036, '#d3142a', LACQUER, k * 0.088)]),
      ...ring(8, () => spoke([[0.05, -0.016], [0.13, 0], [0.05, 0.016]], 0.026, '#fff0a8', GOLD, k * 0.085)).map((g) => g.rotateY(TAU / 16)),
      disc(0.062, 0.075, 0.05, k * 0.09, '#ffc83a', GOLD, 24), blob(0, k * 0.118, 0, 0.046, '#d3142a', GEM, 0.7), ...ring(8, () => bead(0.063, k * 0.117, 0, 0.011, '#fff0a8', GOLD)),
    ]),
  ],
  /* chrome dish, a painted star, a white wall and a ring of little lamps */
  'tire-jeep': () => [
    tyreOf(0.205, 0.272, 0.11, '#1c1a19'),
    ...ring(20, (i) => block(0.022, 0.062, 0.05, 0.274, i % 2 ? 0.045 : -0.045, 0, '#35302c', RUBBER)),
    ...twice((k) => [
      hoop(0.232, 0.013, k * 0.108, '#f4f0e6', LACQUER, 40), hoop(0.204, 0.017, k * 0.095, '#eef2f6', CHROME, 40),
      stock(new THREE.LatheGeometry([[0.2, 0.05], [0.16, 0.035], [0.1, 0.055], [0.05, 0.1], [0, 0.112]].map(([r, y]) => new THREE.Vector2(r, y)), 32), '#eef2f6', CHROME).applyMatrix4(new THREE.Matrix4().makeRotationX(k > 0 ? 0 : Math.PI)),
      stock(flat(starPts(0.165, 0.45, 5), 0.02, '#d3142a', LACQUER, (g) => g.rotateX(-Math.PI / 2).translate(0, k * 0.078, 0)), '#d3142a', LACQUER), stock(flat(starPts(0.11, 0.45, 5), 0.02, '#ffc21a', LACQUER, (g) => g.rotateX(-Math.PI / 2).translate(0, k * 0.09, 0)), '#ffc21a', LACQUER),
      ...ring(10, (i) => bead(0.184, k * 0.086, 0, 0.015, ['#ff3a3a', '#ffd23a', '#3aa8ff', '#3ad06a', '#ffffff'][i % 5], shineBy(1))),
      rod(k > 0 ? 0.012 : 0.05, k > 0 ? 0.05 : 0.012, 0.075, '#1f4ad0', LACQUER, 16).translate(0, k * 0.125, 0), blob(0, k * 0.162, 0, 0.02, '#eef2f6', CHROME),
    ]),
  ],
  /* a life ring with its rope, held by three paddles */
  'tire-surf': () => [
    ...ring(8, (i) => stock(new THREE.TorusGeometry(0.185, 0.1, 12, 7, TAU / 8).rotateX(Math.PI / 2), i % 2 ? '#ff4a2a' : '#fff8ea', [0.28, 0, 0, 0.06])),
    ...ring(8, (i) => stock(new THREE.TorusGeometry(0.104, 0.012, 4, 14), '#e0c080', WOOD).translate(0.185, 0, 0).rotateY(0.02 * (i % 2))),
    ...twice((k) => [
      pipe(Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * TAU; const q = Math.abs(Math.sin(a * 4)); return [Math.cos(a) * (0.245 - 0.012 * q), k * (0.088 + 0.022 * q), Math.sin(a) * (0.245 - 0.012 * q)] }), 0.01, '#e0c080', WOOD, true, 40),
      ...ring(3, (i) => [rod(0.012, 0.012, 0.17, '#a8703a', WOOD, 8).rotateZ(Math.PI / 2).translate(0.055, k * 0.045, 0), stock(new THREE.SphereGeometry(1, 12, 8).scale(0.055, 0.012, 0.034), ['#19a8d8', '#ffc21a', '#ff5a8a'][i], LACQUER).translate(0.1, k * 0.047, 0)]),
      ...many(5, (i) => stock(new THREE.SphereGeometry(1, 6, 4).scale(0.036, 0.012, 0.022).translate(0.036, 0, 0).rotateY((i / 5) * TAU), '#ffffff', LACQUER).translate(0, k * 0.072, 0)), blob(0, k * 0.08, 0, 0.022, '#ffc21a', LACQUER),
    ]),
    rod(0.022, 0.022, 0.13, '#a8703a', WOOD, 10),
  ],
  /* a woven basket for a tyre, bamboo for rims and spokes */
  'tire-banig': () => [
    band([[0.2, -0.084], [0.243, -0.1], [0.262, -0.05], [0.266, 0], [0.262, 0.05], [0.243, 0.1], [0.2, 0.084]], '#ffffff', [0.47, 0, 0, 0.05], 64, (x, y, z, c) => c.set('#f4e4b8')),
    /* strips that pass over and under each other */
    ...[-0.066, -0.022, 0.022, 0.066].flatMap((y, j) => many(24, (i) => ((i + j) % 2 ? [] : [block(0.016, 0.04, 0.07, 0.266 - Math.abs(y) * 0.12, y, 0, ['#d3202a', '#ffb52e', '#1f9a4a', '#6a2ab0'][(i / 2 + j * 2 | 0) % 4], [0.44, 0, 0, 0.06]).rotateY((i / 24) * TAU)]))),
    ...twice((k) => [
      hoop(0.222, 0.026, k * 0.092, '#d8a850', WOOD, 40), ...ring(10, () => stock(new THREE.TorusGeometry(0.027, 0.006, 4, 7), '#8a5a1a', WOOD).translate(0.222, k * 0.092, 0)),
      ...ring(6, () => [rod(0.015, 0.015, 0.19, '#e0b860', WOOD, 7).rotateZ(Math.PI / 2).translate(0.115, k * 0.06, 0), ...[0.085, 0.145].map((x) => rod(0.019, 0.019, 0.01, '#8a5a1a', WOOD, 7).rotateZ(Math.PI / 2).translate(x, k * 0.06, 0))]),
      stock(new THREE.CylinderGeometry(0.066, 0.066, 0.03, 24, 1), '#d3202a', [0.44, 0, 0, 0.06]).translate(0, k * 0.075, 0), ...ring(10, (i) => bead(0.052, k * 0.09, 0, 0.018, i % 2 ? '#ffb52e' : '#6a2ab0', [0.47, 0, 0, 0.06])), blob(0, k * 0.092, 0, 0.032, '#ffb52e', [0.47, 0, 0, 0.06]),
    ]),
    rod(0.03, 0.03, 0.14, '#a8703a', WOOD, 10),
  ],
}
function shopWheels(id) {
  const parts = twice((side) => WHEELS[id]().map((g) => g.rotateZ(Math.PI / 2).translate(side * 0.62, 0, 0)))
  parts.push(rod(0.024, 0.024, 1.1, '#c2c8d0', [0.3, 0.9, 0, 0], 8).rotateZ(Math.PI / 2))
  const g = mergeGeometries(parts.map((g) => (g.index ? g : g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)))))
  /* mud sticks to rubber and rock, not to sugar, metal or light */
  const { position, aMat } = g.attributes
  return g.setAttribute('aTag', new THREE.BufferAttribute(new Float32Array(position.count * 2).map((_, i) => (i % 2 || (aMat.getX(i / 2) > 0.48 && !aMat.getW(i / 2)) ? 0 : 6)), 2))
}

/* wheels from the shop, cut once and then shared */
const RIMS = {}
const wheelsOf = (def, id) => {
  const g = GOODS.find((q) => q.id === id)
  return g ? (RIMS[id] ??= shopWheels(id)) : animalParts(def).wheels
}

/* ---------- hats from the Gold Shop ----------
   Modelled around a rim with a radius of 1 at height 0, facing +z; every head has its own place and size for them.
   still = what stays put, moving + turn = what spins. */
const MATT = [0.82, 0, 0, 0]
const GOLD = [0.22, 0.85, 0, 0.12]
const GEM = [0.08, 0.2, 0, 0.45]
const lathe = (pts, color, s = MATT, n = 28, shade) => stock(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n), color, s, shade)
const blob = (x, y, z, r, color, s = MATT, squash = 1) => stock(new THREE.SphereGeometry(r, 14, 10).scale(1, squash, 1).translate(x, y, z), color, s)
const flat = (pts, deep, color, s, place) => {
  const shape = new THREE.Shape()
  pts.forEach(([x, y], i) => shape[i ? 'lineTo' : 'moveTo'](x, y))
  const g = place(new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: false }).translate(0, 0, -deep / 2))
  g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i))
  return stock(g, color, s)
}
const starPts = (R, q, n = 5) => Array.from({ length: n * 2 }, (_, i) => { const a = (i / n) * Math.PI + Math.PI / 2; const k = i % 2 ? R * q : R; return [Math.cos(a) * k, Math.sin(a) * k] })
const heartPts = (k) => Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * TAU; return [16 * Math.sin(a) ** 3 * k / 17, (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * k / 17] })
/* stands something flat on the surface of an upright cylinder, facing outwards */
const onSide = (a, r, y, lean = 0) => (g) => g.rotateX(lean).translate(0, y, r).rotateY(a)
/* a brim: under side, edge and upper side in one */
const brim = (from, to, y0, y1, thick = 0.05) => [[from, y0], [lerp(from, to, 0.5), lerp(y0, y1, 0.35)], [to, y1], [to + 0.03, y1 + thick / 2], [to, y1 + thick], [lerp(from, to, 0.5), lerp(y0, y1, 0.35) + thick]]
/* a bent, tapering cone, as on witches, wizards and Santa */
const pointed = (high, bend, color, s, wide = 1, shade) => {
  const g = new THREE.CylinderGeometry(0.05, wide, high, 26, 14, true).translate(0, high / 2, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) / high
    const wave = 1 + 0.035 * Math.sin(t * 24)
    p.setXYZ(i, p.getX(i) * wave + bend[0] * t * t, p.getY(i) - bend[2] * t * t * t, p.getZ(i) * wave + bend[1] * t * t)
  }
  g.computeVertexNormals()
  return stock(g, color, s, shade)
}
const tipOf = (high, bend) => [bend[0], high - bend[2], bend[1]]
const flowerOn = (a, r, y, k, petal, core) => [
  ...Array.from({ length: 5 }, (_, i) => { const q = (i / 5) * TAU; return stock(onSide(a, r, y, -0.35)(new THREE.SphereGeometry(k * 0.52, 9, 6).scale(1, 1, 0.42).translate(Math.cos(q) * k * 0.58, Math.sin(q) * k * 0.58, 0)), petal, MATT) }),
  stock(onSide(a, r, y, -0.35)(new THREE.SphereGeometry(k * 0.34, 9, 6).translate(0, 0, k * 0.16)), core, MATT),
]
const leafOn = (a, r, y, len, wide, color, up, s = MATT) => stock(new THREE.SphereGeometry(1, 9, 6).scale(wide, len, wide * 0.3).translate(0, len * 0.8, 0).rotateX(up).translate(0, y, r).rotateY(a), color, s)
const spinY = (m, t) => { m.rotation.y = t * 9 }

const SHOP_HATS = {
  'hat-snap': () => ({ still: [
    lathe([[0.99, 0], [1.04, 0.25], [1.0, 0.6], [0.78, 0.92], [0.4, 1.08], [0, 1.12]], '#14161c', FABRIC, 30, (x, y, z, c) => { if (z > 0.1 && Math.abs(Math.atan2(x, z)) < 0.95) c.set('#ff5a4a') }),
    blob(0, 1.13, 0, 0.09, '#ffd21a', FABRIC, 0.6),
    flat([[-0.94, 0], [-0.98, 0.55], [-0.8, 0.95], [-0.4, 1.12], [0.4, 1.12], [0.8, 0.95], [0.98, 0.55], [0.94, 0]], 0.06, '#14161c', FABRIC, (g) => g.rotateX(Math.PI / 2 + 0.06).translate(0, 0.06, 0.5)),
    flat([[-0.4, 0.3], [-0.26, 0.3], [-0.17, -0.06], [-0.06, 0.24], [0.06, 0.24], [0.17, -0.06], [0.26, 0.3], [0.4, 0.3], [0.24, -0.32], [0.1, -0.32], [0, -0.02], [-0.1, -0.32], [-0.24, -0.32]], 0.07, '#ffffff', FABRIC, (g) => {
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) {
        const [a, y] = [p.getX(i), p.getY(i) * 0.85 + 0.5]
        const r = 1.03 - Math.max(0, y - 0.45) * 0.32 + p.getZ(i)
        p.setXYZ(i, Math.sin(a) * r, y, Math.cos(a) * r)
      }
      return g
    }),
  ] }),
  'hat-bucket': () => ({ still: [
    lathe([...brim(1.0, 1.55, 0.06, -0.24), [1.02, 0.12], [0.9, 0.82], [0.8, 0.9], [0, 0.92]], '#6ab03a', FABRIC, 32, (x, y, z, c) => { const a = Math.atan2(x, z); if (Math.sin(a * 7 + y * 9) * Math.sin(y * 8 - a * 5) > 0.5) c.set('#ffe03a'); if (y > 0.13 && y < 0.3) c.set('#1f5a2a') }),
  ] }),
  'hat-salakot': () => ({ still: [
    lathe([[0.86, 0.02], [1.35, -0.12], [1.98, -0.34], [2.03, -0.3], [1.98, -0.25], [1.72, -0.05], [1.4, 0.18], [1.05, 0.42], [0.68, 0.64], [0.3, 0.8], [0, 0.86]], '#d8a850', MATT, 40, (x, y, z, c) => {
      const r = Math.hypot(x, z)
      const a = Math.atan2(x, z)
      if (r > 1.88) c.set('#5a3210')
      else if (r > 1.3 && r < 1.6) c.set(Math.sin(a * 20) > 0 ? '#8a1f14' : '#e8c070')
      else c.multiplyScalar(0.84 + 0.2 * Math.sin(a * 40))
    }),
    lathe([[0.34, 0.76], [0.32, 0.86], [0.15, 0.95], [0.12, 1.06], [0.2, 1.14], [0.1, 1.3], [0, 1.5]], '#ffc83a', GOLD, 18),
  ] }),
  'hat-prop': () => ({
    still: [
      lathe([[0.99, 0], [1.03, 0.22], [0.94, 0.55], [0.68, 0.83], [0.34, 0.97], [0, 1.0]], '#ffffff', FABRIC, 48, (x, y, z, c) => c.set(['#e8321f', '#ffd21a', '#1f7ae8', '#2fb04a'][Math.floor(((Math.atan2(x, z) / TAU + 1) % 1) * 8) % 4])),
      stock(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 8).translate(0, 1.14, 0), '#d8dee6', [0.25, 0.9, 0, 0]),
      flat([[-0.8, 0], [-0.82, 0.38], [-0.5, 0.74], [0, 0.86], [0.5, 0.74], [0.82, 0.38], [0.8, 0]], 0.06, '#e8321f', FABRIC, (g) => g.rotateX(Math.PI / 2 + 0.2).translate(0, 0.08, 0.62)),
    ],
    moving: [...[0, Math.PI].map((a) => stock(new THREE.SphereGeometry(1, 12, 6).scale(0.42, 0.03, 0.15).rotateX(0.45).translate(0.46, 1.32, 0).rotateY(a), a ? '#ffd21a' : '#e8321f', [0.3, 0, 0, 0.1])), blob(0, 1.33, 0, 0.09, '#ffffff')],
    turn: spinY,
  }),
  'hat-sun': () => ({
    still: [],
    moving: [
      stock(new THREE.TorusGeometry(1.5, 0.07, 8, 48), '#ffc21a', [0.2, 0.7, 0, 0.7]), stock(new THREE.TorusGeometry(1.24, 0.03, 6, 44), '#fff0a8', [0.2, 0.4, 0, 0.9]),
      ...Array.from({ length: 8 }, (_, i) => [[-0.17, 0.44], [0, 0.72], [0.17, 0.44]].map(([d, long]) => flat([[-0.08, 0], [0.08, 0], [0, long]], 0.05, d ? '#ffb01a' : '#ffd84a', [0.2, 0.5, 0, 0.8], (g) => g.translate(0, 1.56, 0).rotateZ((i / 8) * TAU + d)))).flat(),
    ],
    turn: (m, t) => { m.rotation.set(0.1, 0, t * 0.6); m.position.set(0, 0.35, -1.5) },
  }),
  'hat-crown': () => ({ still: [
    lathe([[0.9, -0.02], [1.04, -0.02], [1.08, 0.04], [1.04, 0.1], [1.04, 0.36], [1.08, 0.42], [1.04, 0.48], [0.92, 0.48], [0.9, -0.02]], '#ffc21a', GOLD, 40),
    ...Array.from({ length: 8 }, (_, i) => {
      const a = (i / 8) * TAU
      const big = i % 2 === 0
      return [
        flat([[-0.36, 0], [0.36, 0], [0.1, big ? 0.6 : 0.38], [0, big ? 0.86 : 0.56], [-0.1, big ? 0.6 : 0.38]], 0.09, '#ffc21a', GOLD, onSide(a, 1.0, 0.44, 0.12)),
        blob(Math.sin(a) * (big ? 1.12 : 1.07), big ? 1.32 : 1.02, Math.cos(a) * (big ? 1.12 : 1.07), big ? 0.12 : 0.09, big ? '#fff3c8' : '#ffc21a', GOLD),
        blob(Math.sin(a) * 1.06, 0.23, Math.cos(a) * 1.06, 0.1, ['#e8142f', '#1f6aff', '#19c46a', '#1f6aff'][i % 4], GEM),
        big && blob(Math.sin(a) * 1.05, 0.72, Math.cos(a) * 1.05, 0.085, '#e8142f', GEM),
      ].filter(Boolean)
    }).flat(),
    lathe([[0.94, 0.3], [0.86, 0.66], [0.5, 0.86], [0, 0.92]], '#a80f2a', FABRIC, 24),
  ] }),
  'hat-m1': () => ({ still: [
    lathe([[0.98, -0.05], [1.08, 0], [1.08, 0.34], [0.98, 0.4]], '#8a0f1c', FABRIC, 36, (x, y, z, c) => { const k = Math.sin(Math.atan2(x, z) * 14); if (Math.abs(k * 0.12 + 0.17 - y) < 0.06) c.set('#ffd21a') }),
    ...Array.from({ length: 15 }, (_, i) => {
      const a = ((i - 7) / 7) * 1.5
      const tone = ['#ff3a2a', '#ffd21a', '#19b8e8', '#ff7a1a', '#3ac84a'][i % 5]
      const len = 2.5 - Math.abs(i - 7) * 0.13
      return feather([Math.sin(a) * 0.95, 0.15, -0.1 - Math.cos(a) * 0.35 + 0.25], [Math.sin(a) * 0.85, Math.cos(a) * 0.95 + 0.25, -0.3], [Math.cos(a), -Math.sin(a), 0], len, 0.24, { paint: (t, u, c) => { c.set(tone); if (t > 0.8) c.set('#ffffff'); else if (t > 0.68) c.set('#14161c') } })
    }),
    ...Array.from({ length: 9 }, (_, i) => { const a = ((i - 4) / 4) * 1.15; return blob(Math.sin(a) * 1.08, 0.46, Math.cos(a) * 1.08, 0.13, i % 2 ? '#ffd21a' : '#19b8e8', GOLD) }),
    stock(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 20).rotateX(Math.PI / 2).translate(0, 0.3, 1.12), '#ffc83a', GOLD),
  ] }),
  'hat-m2': () => ({ still: [
    stock(new THREE.TorusGeometry(1.02, 0.07, 8, 30, Math.PI), '#ff3a7a', FABRIC),
    ...[-1, 1].flatMap((k) => [
      ...Array.from({ length: 7 }, (_, i) => stock(new THREE.TorusGeometry(0.07, 0.022, 6, 12).rotateX(Math.PI / 2 + 0.2).translate(k * (0.42 + i * 0.045), 1.0 + i * 0.09, 0), '#d8dee6', [0.25, 0.9, 0, 0])),
      flat(heartPts(0.42), 0.2, '#ff2a4a', [0.18, 0.05, 0, 0.3], (g) => g.rotateZ(-k * 0.25).translate(k * 0.78, 1.95, 0)),
    ]),
  ] }),
  'hat-m3': () => ({ still: [
    lathe([[0.98, -0.02], [1.02, 0.2], [0.9, 0.55], [0, 0.62]], '#1a2a6a', FABRIC),
    stock(new THREE.BoxGeometry(2.3, 0.08, 2.3).rotateY(Math.PI / 4).translate(0, 0.68, 0), '#22348a', FABRIC),
    blob(0, 0.74, 0, 0.1, '#ffd21a', GOLD, 0.6),
    stock(new THREE.CylinderGeometry(0.03, 0.03, 1.35, 6).rotateZ(Math.PI / 2).translate(0.66, 0.75, 0).rotateY(-0.5), '#ffd21a', GOLD),
    stock(new THREE.CylinderGeometry(0.03, 0.03, 0.6, 6).translate(1.33, 0.45, 0).rotateY(-0.5), '#ffd21a', GOLD),
    stock(new THREE.CylinderGeometry(0.05, 0.12, 0.42, 10).translate(1.33, 0.02, 0).rotateY(-0.5), '#ffc21a', FABRIC),
  ] }),
  'hat-m4': () => ({ still: [
    lathe([...brim(1.0, 2.15, 0.04, -0.14), [1.02, 0.1], [0.96, 0.62], [0.74, 0.86], [0, 0.9]], '#e8c878', MATT, 44, (x, y, z, c) => { const r = Math.hypot(x, z); c.multiplyScalar(0.86 + 0.16 * Math.sin(r * 40 + y * 40) * Math.sin(Math.atan2(x, z) * 34)); if (y > 0.12 && y < 0.36 && r < 1.03) c.set('#ff5a7a') }),
    ...flowerOn(0.9, 1.04, 0.3, 0.36, '#ffffff', '#ffd21a'), ...flowerOn(1.35, 1.04, 0.24, 0.26, '#ff9a3a', '#ffe06a'),
  ] }),
  'hat-m5': () => ({ still: [
    stock(new THREE.TorusGeometry(1.03, 0.09, 8, 36).rotateX(Math.PI / 2).translate(0, 0.1, 0), '#3a8a3a', MATT),
    ...Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * TAU; return [...flowerOn(a, 1.06, 0.16 + (i % 2) * 0.08, i % 2 ? 0.3 : 0.38, ['#ff5a9a', '#ffffff', '#ffb01a', '#c07aff', '#ff4a4a'][i % 5], i % 5 === 2 ? '#a8480a' : '#ffd84a'), leafOn(a + 0.28, 1.0, 0.12, 0.26, 0.13, '#4aa04a', i % 2 ? 0.9 : 2)] }).flat(),
  ] }),
  'hat-m6': () => ({ still: [
    lathe([...brim(0.98, 1.55, 0.02, 0.06), [1.0, 0.1], [0.96, 0.8], [1.08, 1.6], [1.04, 1.66], [0, 1.68]], '#ffffff', FABRIC, 48, (x, y, z, c) => {
      if (y < 0.12 && Math.hypot(x, z) > 1.03) return c.set('#0a3fa8')
      if (y < 0.42) return c.set('#0a3fa8')
      c.set(Math.sin(Math.atan2(x, z) * 10) > 0 ? '#d3142a' : '#ffffff')
    }),
    ...[[0, 0.42], ...Array.from({ length: 8 }, (_, i) => [(i / 8) * TAU, 0.62])].map(([a, long], i) => (i ? flat([[-0.09, 0.2], [0.09, 0.2], [0, long]], 0.06, '#ffc21a', GOLD, (g) => g.rotateZ(a).translate(0, 0.95, 1.05)) : stock(new THREE.CylinderGeometry(0.27, 0.27, 0.12, 24).rotateX(Math.PI / 2).translate(0, 0.95, 1.05), '#ffc21a', GOLD))),
  ] }),
  'hat-m7': () => {
    const n = 8
    const g = new THREE.ConeGeometry(2.5, 0.85, n, 1, true).toNonIndexed().translate(0, 2.0, 0)
    const inside = g.clone()
    const p = inside.attributes.position.array
    for (let i = 0; i < p.length; i += 9) for (let k = 0; k < 3; k++) [p[i + k], p[i + 3 + k]] = [p[i + 3 + k], p[i + k]]
    inside.computeVertexNormals()
    for (const q of [g, inside]) q.setIndex(Array.from({ length: q.attributes.position.count }, (_, i) => i))
    const panel = (x, y, z, c) => c
    const dye = (q) => { stock(q, '#ffffff', [0.4, 0, 0, 0], panel); const col = q.attributes.color; for (let i = 0; i < col.count; i++) { const c = new THREE.Color(Math.floor(i / 3) % 2 ? '#ffd21a' : '#1f8ae8'); if (q === inside) c.multiplyScalar(0.6); c.toArray(col.array, i * 3) } return q }
    return { still: [
      dye(g), dye(inside),
      lathe([[0.98, 0], [1.05, 0.03], [1.05, 0.24], [0.98, 0.27]], '#d3142a', FABRIC),
      stock(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8).translate(0, 1.55, 0), '#d8dee6', [0.25, 0.9, 0, 0]),
      ...[0, 1, 2, 3].map((i) => stock(new THREE.CylinderGeometry(0.035, 0.035, 1.24, 6).translate(0, 0.6, 0).rotateX(-0.98).translate(0, 0.16, 1.0).rotateY((i / 4) * TAU + 0.785), '#d8dee6', [0.25, 0.9, 0, 0])),
      blob(0, 2.46, 0, 0.1, '#d3142a'),
    ] }
  },
  'hat-m8': () => ({ still: [
    lathe([[0.94, -0.04], [1.08, 0.12], [1.12, 0.5], [0.98, 0.92], [0.6, 1.18], [0, 1.24]], '#f0a81f', MATT, 40, (x, y, z, c) => { const a = Math.atan2(x, z); const [p, q] = [Math.sin(a * 7 + y * 9), Math.sin(a * 7 - y * 9)]; if (Math.min(Math.abs(p), Math.abs(q)) < 0.24) c.set('#a8620f'); else if (p * q > 0.6) c.set('#ffd05a') }),
    ...[0, 1, 2].flatMap((k) => Array.from({ length: 9 - k * 2 }, (_, i) => { const a = (i / (9 - k * 2)) * TAU + k * 0.4; return feather([Math.sin(a) * 0.2, 1.12, Math.cos(a) * 0.2], [Math.sin(a) * (0.75 - k * 0.27), 1, Math.cos(a) * (0.75 - k * 0.27)], [Math.cos(a), 0, -Math.sin(a)], 1.15 + k * 0.32, 0.16, { bend: -0.12, slim: 0.5, paint: (t, u, c) => c.set('#1f7a3a').lerp(new THREE.Color('#9ad84a'), t) }) })),
  ] }),
  'hat-m9': () => ({ still: [
    stock(new THREE.TorusGeometry(1.04, 0.045, 8, 40).rotateX(Math.PI / 2).translate(0, 0.08, 0), '#ffc21a', GOLD),
    ...[-1, 1].flatMap((k) => Array.from({ length: 9 }, (_, i) => { const a = k * (Math.PI - 0.25 - i * 0.29); return [0.75, 2.05].map((up) => leafOn(a, 1.05, 0.1, 0.3, 0.13, i % 2 ? '#ffd84a' : '#f0a81a', up, GOLD).rotateY(0)) }).flat()),
    ...[-0.2, 0.2].map((a) => blob(Math.sin(a) * 1.06, 0.14, Math.cos(a) * 1.06, 0.09, '#fff0b8', GOLD)),
  ] }),
  'hat-m10': () => ({ still: [
    lathe([...brim(0.96, 2.0, 0.02, -0.1), [1.0, 0.06]], '#241434', FABRIC, 36),
    pointed(2.7, [0.55, -0.75, 0.5], '#2c1840', FABRIC),
    lathe([[1.0, 0.08], [1.03, 0.1], [0.95, 0.36], [0.9, 0.38]], '#ff7a1a', FABRIC),
    flat([[-0.24, -0.18], [0.24, -0.18], [0.24, 0.18], [-0.24, 0.18]], 0.1, '#ffc21a', GOLD, (g) => g.rotateX(-0.12).translate(0, 0.24, 1.0)),
    flat([[-0.13, -0.09], [0.13, -0.09], [0.13, 0.09], [-0.13, 0.09]], 0.12, '#241434', FABRIC, (g) => g.rotateX(-0.12).translate(0, 0.24, 1.01)),
  ] }),
  'hat-m11': () => {
    const bend = [-0.3, -0.5, 0.2]
    const tip = tipOf(3, bend)
    return { still: [
      pointed(3, bend, '#1f2a8a', FABRIC, 1.02, (x, y, z, c) => { if (y < 0.24) c.set('#ffc21a') }),
      ...[[0, 0.72, 0.34], [0.95, 1.05, 0.26], [-0.9, 1.0, 0.28], [2.1, 0.7, 0.3], [-2.1, 0.75, 0.3], [3.1, 1.2, 0.3], [0.2, 1.65, 0.24], [-1.6, 1.7, 0.2], [1.7, 1.75, 0.2]].map(([a, y, k]) => { const t = y / 3; return flat(starPts(k, 0.42), 0.06, '#ffe88a', [0.4, 0, 0, 1.1], (g) => onSide(a, 1.02 * (1 - t * 0.95) + 0.02, y, -0.32)(g).translate(bend[0] * t * t, 0, bend[1] * t * t)) }),
      flat(starPts(0.36, 0.42), 0.12, '#fff0a8', [0.3, 0, 0, 1.2], (g) => g.translate(tip[0], tip[1] + 0.2, tip[2])),
    ] }
  },
  'hat-m12': () => {
    const bend = [1.15, -0.5, 1.15]
    const tip = tipOf(2.5, bend)
    return { still: [
      pointed(2.5, bend, '#d3142a', FABRIC, 1.02),
      ...Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * TAU; return blob(Math.sin(a) * 1.05, 0.1, Math.cos(a) * 1.05, 0.23, i % 2 ? '#ffffff' : '#eef3f7', KNIT) }),
      blob(...tip, 0.3, '#ffffff', KNIT),
    ] }
  },
  /* ---- bundles ---- */
  /* a helm of scales with the horns and the crest of the dragon, and the moon on its brow */
  'hat-dragon': () => ({ still: [
    lathe([[0.99, -0.02], [1.06, 0.03], [1.04, 0.24], [0.95, 0.56], [0.69, 0.85], [0.35, 0.99], [0, 1.03]], '#1a8a96', LACQUER, 44, (x, y, z, c) => { const a = Math.atan2(x, z); c.lerp(TMP_C.set('#6a3ad0'), 0.5 + 0.5 * Math.sin(a * 11) * Math.cos(y * 17)); if (y < 0.1) c.set('#ffc83a') }),
    ...[0.86, 0.7, 0.52, 0.34, 0.17].flatMap((y, j) => { const n = [8, 13, 17, 20, 21][j]; return many(n, (i) => stock(onSide(((i + (j % 2) / 2) / n) * TAU, [0.55, 0.79, 0.93, 1, 1.03][j], y, [-1.05, -0.8, -0.5, -0.28, -0.14][j])(new THREE.ConeGeometry(0.19, 0.34, 6).scale(1, 1, 0.3).rotateX(Math.PI - 0.16)), ['#1a8a96', '#26b0b4', '#3a6ad0'][(i * 2 + j) % 3], LACQUER)) }),
    ...twice((d) => [
      taper([[d * 0.72, 0.5, 0.25], [d * 1.25, 0.85, 0.1], [d * 1.5, 1.5, -0.5], [d * 1.2, 2.1, -1.05]], 0.24, 0.03, '#ffc83a', GOLD, 26),
      ...[0.28, 0.46, 0.62].map((t) => { const p = new THREE.CatmullRomCurve3([[d * 0.72, 0.5, 0.25], [d * 1.25, 0.85, 0.1], [d * 1.5, 1.5, -0.5], [d * 1.2, 2.1, -1.05]].map((q) => new THREE.Vector3(...q))); const at = p.getPointAt(t); const way = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.getTangentAt(t)); return stock(new THREE.TorusGeometry(0.24 * (1 - t * 0.875) + 0.012, 0.028, 6, 18).applyQuaternion(way).translate(at.x, at.y, at.z), '#8a4ae8', LACQUER) }),
      /* brows */
      taper([[d * 0.1, 0.18, 1.1], [d * 0.45, 0.36, 1.08], [d * 0.85, 0.5, 0.82]], 0.09, 0.03, '#ffc83a', GOLD, 12),
    ]),
    ...many(6, (i) => { const a = 0.55 - i * 0.42; return stock(new THREE.ConeGeometry(0.2, 0.62 - Math.abs(i - 2) * 0.07, 4).scale(0.32, 1, 1).translate(0, 0.26, 0).rotateX(a - 0.35), i % 2 ? '#ff5a7a' : '#d8244a', LACQUER).translate(0, 0.35 + 0.66 * Math.cos(a * 0.95), 0.9 * Math.sin(a)) }),
    blob(0, 0.3, 1.1, 0.17, '#fff2c0', shineBy(1.3)), stock(new THREE.TorusGeometry(0.19, 0.04, 8, 22).translate(0, 0.3, 1.1), '#ffc83a', GOLD),
  ] }),
  /* a crown that grew out of the frost */
  'hat-frost': () => ({ still: [
    lathe([[0.96, -0.04], [1.08, 0], [1.12, 0.14], [1.06, 0.3], [0.98, 0.32], [0.96, -0.04]], '#a8dcf8', ICE, 12),
    ...many(13, (i) => { const a = (i / 13) * TAU; const front = Math.max(0, Math.cos(a)); const h = (i % 2 ? 0.62 : 0.95) + front * (i % 2 ? 0.3 : 0.55); return crystal(h, 0.13 + h * 0.045, ['#bfeaff', '#8fd4f6', '#e4f8ff'][i % 3]).rotateX(0.2).translate(0, 0.14, 1.02).rotateY(a) }),
    ...many(13, (i) => crystal(0.3, 0.08, '#e4f8ff').rotateX(0.85).translate(0, 0.14, 1.06).rotateY(((i + 0.5) / 13) * TAU)),
    ...flakeOf(0.3, 0.06, '#ffffff', shineBy(0.7)).map((g) => g.translate(0, 0.3, 1.2)), hexRod(0.11, 0.12, '#2a8ae8', GEM).rotateX(Math.PI / 2).translate(0, 0.3, 1.22),
    ...many(16, (i) => blob(Math.sin((i / 16) * TAU) * 1.06, -0.02, Math.cos((i / 16) * TAU) * 1.06, 0.13, i % 2 ? '#ffffff' : '#e8f4fb', KNIT)),
  ] }),
  /* three corners, gold braid, a bone emblem and a long red plume */
  'hat-pirate': () => {
    const way = (a) => Math.pow((1 + Math.cos(3 * a)) / 2, 1.4)
    const edge = (a) => { const p = way(a); const r = lerp(1.42, 2.02, p); return [Math.sin(a) * r, lerp(1.02, 0.34, p), Math.cos(a) * r] }
    const felt = new THREE.LatheGeometry([[1, 0.02], [1.15, 0], [1.3, 0.1], [1.45, 0.3], [1.5, 0.42], [1.42, 0.42], [1.28, 0.2], [1.12, 0.09], [1, 0.1]].map(([r, y]) => new THREE.Vector2(r, y)), 72)
    const p = felt.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      const r = Math.hypot(x, z)
      const a = Math.atan2(x, z)
      const t = clamp((r - 1.02) / 0.46, 0, 1)
      const to = edge(a)
      const far = lerp(r, Math.hypot(to[0], to[2]), t * t)
      p.setXYZ(i, Math.sin(a) * far, lerp(y, to[1] + (y > 0.41 && r < 1.46 ? 0.02 : 0), Math.pow(t, 1.3)), Math.cos(a) * far)
    }
    felt.computeVertexNormals()
    return { still: [
      lathe([[0.99, 0], [1.03, 0.2], [0.97, 0.62], [0.76, 0.9], [0.4, 1], [0, 1.02]], '#2a2036', [0.6, 0, 0, 0], 34), stock(felt, '#352844', [0.6, 0, 0, 0]),
      pipe(many(60, (i) => [edge((i / 60) * TAU)]), 0.045, '#ffc83a', GOLD, true, 120),
      lathe([[1.035, 0.13], [1.07, 0.16], [1.06, 0.3], [1.02, 0.33]], '#c8202a', FABRIC, 34),
      ...[...boneHead(0.25, 1), ...twice((d) => [rod(0.045, 0.045, 0.86, '#f4ead0', LACQUER, 8).rotateZ(d * 1.05).translate(0, -0.2, -0.05), ...twice((e) => twice((u) => blob(d * e * 0.38, -0.2 - e * 0.22 + u * 0.05, -0.05, 0.065, '#f4ead0', LACQUER)))])].map((g) => g.rotateX(-0.16).translate(0, 0.66, 1.05)),
      ...twice((d) => feather([d > 0 ? -1.12 : -1.02, 0.45, 0.1], [-0.5, 0.75, -0.8], [0.6, 0, -0.6], d > 0 ? 2.3 : 1.8, 0.3, { bend: -0.55, slim: 0.9, paint: (t, u, c) => c.set(d > 0 ? '#e8283a' : '#ffb02a').lerp(new THREE.Color('#ffffff'), smooth(0.75, 1, t) * 0.5) })),
      blob(-1.1, 0.45, 0.15, 0.13, '#ffc83a', GOLD),
    ] }
  },
  /* a fuzzy striped cap with feelers, and its best friend flying rounds */
  'hat-bee': () => ({
    still: [
      ...[['#ffc21a', [[0.99, 0], [1.04, 0.14], [1.045, 0.26]]], ['#1c0f08', [[1.045, 0.26], [1.03, 0.4], [0.97, 0.53]]], ['#ffc21a', [[0.97, 0.53], [0.88, 0.69], [0.74, 0.83]]], ['#1c0f08', [[0.74, 0.83], [0.58, 0.94], [0.4, 1.01]]], ['#ffc21a', [[0.4, 1.01], [0.22, 1.05], [0, 1.07]]]].map(([tone, pts]) => lathe(pts, tone, [0.47, 0, 0, 0.1], 34)),
      ...many(20, (i) => blob(Math.sin((i / 20) * TAU) * 1.02, 0.04, Math.cos((i / 20) * TAU) * 1.02, 0.15, '#fff0c0', KNIT)),
      ...twice((d) => [taper([[d * 0.35, 0.95, 0.25], [d * 0.45, 1.5, 0.35], [d * 0.8, 1.85, 0.75], [d * 0.95, 1.75, 1.05]], 0.055, 0.04, '#1c0f08', LACQUER, 18), blob(d * 0.96, 1.73, 1.08, 0.15, '#ffc21a', shineBy(0.25))]),
    ],
    moving: [
      stock(new THREE.SphereGeometry(0.17, 16, 12).scale(1.45, 1, 1), '#ffc21a', KNIT, (x, y, z, c) => c.set(Math.sin(x * 26 + 0.6) > 0.1 ? '#1c0f08' : '#ffc21a')), blob(0.27, 0.03, 0, 0.12, '#ffc21a', KNIT),
      ...twice((d) => [blob(0.35, 0.06, d * 0.06, 0.035, '#14100c', GEM), stock(new THREE.SphereGeometry(1, 12, 8).scale(0.13, 0.02, 0.26).rotateX(-d * 0.5).translate(-0.02, 0.24, d * 0.24), '#dff4ff', [0.1, 0.1, 0, 0.5])]),
      stock(new THREE.ConeGeometry(0.035, 0.12, 8).rotateZ(Math.PI / 2), '#1c0f08', LACQUER).translate(-0.29, 0, 0),
    ].map((g) => g.translate(0, 1.55, -1.45)),
    turn: (m, t) => { m.rotation.y = -t * 1.7; m.position.y = Math.sin(t * 3.1) * 0.12 },
  }),
  /* a small volcano with lava running down its sides, throwing rocks */
  'hat-lava': () => {
    const side = [[0.99, 0], [1.09, 0.06], [1.05, 0.28], [0.93, 0.62], [0.74, 1.0], [0.56, 1.36], [0.5, 1.5], [0.41, 1.5], [0.34, 1.36], [0, 1.34]]
    const wallAt = (y) => { let i = 1; while (side[i + 1][1] < y && i < 5) i++; const [[r0, y0], [r1, y1]] = [side[i], side[i + 1]]; return lerp(r0, r1, clamp((y - y0) / (y1 - y0), 0, 1)) }
    return {
      still: [
        lathe(side, '#2a1d18', ROCK, 44, (x, y, z, c) => { const a = Math.atan2(x, z); c.lerp(TMP_C.set(y > 1.1 ? '#5a2a18' : '#4a3a30'), 0.5 + 0.5 * Math.sin(a * 9 + y * 5) * Math.sin(a * 5 - y * 11)) }),
        ...many(15, (i) => stock(new THREE.DodecahedronGeometry(0.17 + (i % 3) * 0.035).scale(1, 0.75, 0.8).rotateY(i * 1.9), ['#241813', '#3a2a22', '#4a382e'][i % 3], ROCK).translate(Math.sin((i / 15) * TAU) * 1.07, 0.07, Math.cos((i / 15) * TAU) * 1.07)),
        ...[[0, 0.14, 0.13], [1.05, 0.5, 0.09], [-0.95, 0.3, 0.11], [2.1, 0.2, 0.12], [-2.1, 0.55, 0.09], [3.1, 0.15, 0.12]].map(([a, low, w]) => taper(Array.from({ length: 6 }, (_, i) => { const y = lerp(1.52, low, i / 5); const r = wallAt(y) + 0.005; const q = a + Math.sin(i * 1.7 + a) * 0.12; return [Math.sin(q) * r, y, Math.cos(q) * r] }), w * 0.75, w, '#ff3400', shineBy(0.85), 20, (x, y, z, c) => c.lerp(TMP_C.set('#ffc83a'), smooth(0.5, 1.5, y)))),
        lathe([[0.43, 1.42], [0.3, 1.47], [0, 1.5]], '#ffc23a', shineBy(1.5), 20),
      ],
      moving: many(7, (i) => { const a = i * 2.4; const r = 0.12 + (i % 3) * 0.15; return stock(new THREE.DodecahedronGeometry(0.11 - (i % 3) * 0.022), i % 2 ? '#ff6a1a' : '#ffb52e', shineBy(1.3)).translate(Math.sin(a) * r, 1.62 + (i % 4) * 0.17, Math.cos(a) * r) }),
      turn: (m, t) => { const k = (t * 0.9) % 1; m.rotation.y = t * 1.3; m.position.y = Math.sin(k * Math.PI) * 0.34 - 0.12; m.scale.setScalar(0.86 + 0.14 * Math.sin(k * Math.PI)) },
    }
  },
  /* the head of the legendary bird: golden beak, red comb and a fan of plumes */
  'hat-bird': () => ({ still: [
    lathe([[0.99, 0], [1.05, 0.2], [1.02, 0.5], [0.84, 0.84], [0.46, 1.06], [0, 1.12]], '#0f7a5a', [0.42, 0.1, 0, 0.06], 48, (x, y, z, c) => { const a = Math.atan2(x, z); const row = Math.floor(y * 7); const q = Math.abs(((a / TAU) * 18 + row * 0.5 + 40) % 1 - 0.5); c.set(['#d3142a', '#ff8a1a', '#ffc83a', '#17a868', '#0f7a8a', '#1f4ad0', '#1f4ad0', '#1f4ad0'][Math.min(7, row)]).multiplyScalar(0.72 + 0.6 * q) }),
    lathe([[1.0, -0.03], [1.1, 0.02], [1.1, 0.13], [1.02, 0.17]], '#ffc83a', GOLD, 40),
    taper([[0, 0.5, 0.86], [0, 0.56, 1.22], [0, 0.44, 1.52], [0, 0.18, 1.66]], 0.27, 0.03, '#ffc21a', GOLD, 18),
    ...twice((d) => [
      blob(d * 0.47, 0.64, 0.88, 0.2, '#ffffff', LACQUER), blob(d * 0.51, 0.65, 1.02, 0.105, '#14100c', GEM), blob(d * 0.49, 0.7, 1.11, 0.03, '#ffffff', shineBy(0.8)),
      stock(new THREE.TorusGeometry(0.21, 0.04, 7, 20).rotateY(d * 0.45), '#ffc83a', GOLD).translate(d * 0.48, 0.64, 0.92),
      taper([[d * 0.98, 0.25, 0.3], [d * 1.35, 0.5, 0.05], [d * 1.38, 0.95, -0.25], [d * 1.08, 1.05, -0.4]], 0.11, 0.03, '#ffc83a', GOLD, 18), blob(d * 1.05, 0.25, 0.28, 0.13, '#d3142a', GEM),
    ]),
    ...many(5, (i) => { const a = 0.72 - i * 0.34; return blob(0, 0.28 + 0.9 * Math.cos(a), 0.94 * Math.sin(a), 0.2 - Math.abs(i - 1.6) * 0.022, '#e8142f', LACQUER, 1.35) }),
    ...many(11, (i) => {
      const a = ((i - 5) / 5) * 1.25
      const tone = ['#d3142a', '#ff7a1a', '#ffc21a', '#2fb04a', '#1f9ad8', '#6a3ad0'][Math.abs(i - 5)]
      return [feather([Math.sin(a) * 0.5, 0.75, -0.62], [Math.sin(a) * 0.95, Math.cos(a) + 0.15, -0.55], [Math.cos(a), -Math.sin(a), 0], 1.75 - Math.abs(i - 5) * 0.09, 0.2, { bend: -0.16, slim: 0.9, paint: (t, u, c) => { c.set(tone); if (t > 0.72) c.set(Math.abs(u) < 0.5 && t < 0.9 ? '#1f2a8a' : '#ffd24a') } })]
    }),
  ] }),
  /* a driver's cap with the whole jeepney parked on top */
  'hat-jeep': () => ({ still: [
    lathe([[0.99, 0], [1.04, 0.25], [1.0, 0.6], [0.78, 0.92], [0.4, 1.08], [0, 1.12]], '#f4f0e6', LACQUER, 160, (x, y, z, c) => { const q = ((Math.atan2(x, z) / TAU) * 8 + 8.5) % 1; if (y < 0.1) c.set('#1f4ad0'); else if (q < 0.28) c.set('#d3142a'); else if (q < 0.4) c.set('#ffc21a') }),
    flat([[-0.94, 0], [-0.98, 0.45], [-0.78, 0.8], [-0.4, 0.94], [0.4, 0.94], [0.78, 0.8], [0.98, 0.45], [0.94, 0]], 0.07, '#d3142a', LACQUER, (g) => g.rotateX(Math.PI / 2 + 0.1).translate(0, 0.07, 0.52)),
    block(0.96, 0.36, 1.5, 0, 1.3, -0.22, '#eef2f6', CHROME), block(0.66, 0.26, 0.56, 0, 1.27, 0.74, '#d3142a', LACQUER), block(0.5, 0.05, 0.5, 0, 1.42, 0.76, '#ffc21a', LACQUER),
    block(0.88, 0.34, 1.34, 0, 1.63, -0.26, '#16263a', [0.08, 0.3, 0, 0.12]), block(1.04, 0.08, 1.56, 0, 1.84, -0.24, '#ffc21a', LACQUER), block(1.08, 0.05, 1.6, 0, 1.79, -0.24, '#d3142a', LACQUER),
    ...twice((d) => [
      ...many(4, (i) => block(0.06, 0.34, 0.07, d * 0.45, 1.63, 0.4 - i * 0.44, '#eef2f6', CHROME)),
      block(0.03, 0.09, 1.48, d * 0.49, 1.4, -0.22, '#d3142a', LACQUER), block(0.03, 0.07, 1.48, d * 0.49, 1.28, -0.22, '#1f4ad0', LACQUER), block(0.03, 0.06, 1.48, d * 0.49, 1.18, -0.22, '#ffc21a', LACQUER),
      ...[0.72, -0.62].map((z) => rod(0.21, 0.21, 0.15, '#1c1a19', RUBBER, 18).rotateZ(Math.PI / 2).translate(d * 0.46, 1.14, z)), ...[0.72, -0.62].map((z) => rod(0.1, 0.1, 0.18, '#eef2f6', CHROME, 12).rotateZ(Math.PI / 2).translate(d * 0.46, 1.14, z)),
      blob(d * 0.25, 1.3, 1.03, 0.095, '#fff4c0', shineBy(1.1)), stock(new THREE.TorusGeometry(0.1, 0.022, 6, 16), '#eef2f6', CHROME).translate(d * 0.25, 1.3, 1.05),
      rod(0.014, 0.014, 0.85, '#eef2f6', CHROME, 6).rotateZ(-d * 0.25).translate(d * 0.52, 1.86, 0.5), flat([[0, 0.14], [0.36, 0], [0, -0.14]], 0.025, d > 0 ? '#ff3a5a' : '#2fd06a', FABRIC, (g) => g.rotateY(Math.PI / 2).translate(d * 0.62, 2.18, 0.5)),
      rod(0.02, 0.02, 1.4, '#eef2f6', CHROME, 6).rotateX(Math.PI / 2).translate(d * 0.46, 1.95, -0.24),
    ]),
    ...many(5, (i) => block(0.03, 0.2, 0.03, (i - 2) * 0.07, 1.27, 1.03, '#eef2f6', CHROME)), block(0.8, 0.07, 0.07, 0, 1.13, 1.06, '#eef2f6', CHROME),
    /* the silver horse on the bonnet */
    blob(0, 1.52, 0.82, 0.07, '#eef2f6', CHROME), taper([[0, 1.48, 0.72], [0, 1.58, 0.84], [0, 1.72, 0.94]], 0.05, 0.04, '#eef2f6', CHROME, 8), blob(0, 1.72, 0.99, 0.055, '#eef2f6', CHROME),
  ] }),
  /* a breaking wave, with a surfboard stuck in it */
  'hat-surf': () => {
    const line = new THREE.CatmullRomCurve3([[-0.72, 0.62], [-1.02, 1.05], [-0.92, 1.72], [-0.38, 2.2], [0.35, 2.28], [0.95, 1.95], [1.2, 1.42], [0.86, 1.66], [0.42, 1.84], [-0.02, 1.7], [-0.2, 1.38], [-0.02, 1.12], [0.36, 0.98], [0.62, 0.72]].map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'catmullrom', 0.5)
    const curl = flat(line.getPoints(60).map((p) => [p.x, p.y]), 1.3, '#19a8d8', LACQUER, (g) => {
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) * (1 - 0.34 * smooth(0.9, 2.3, p.getY(i))) * (1 - 0.3 * Math.abs(p.getX(i)) ** 2 * 0.6))
      return g.rotateY(-Math.PI / 2)
    })
    return { still: [
      lathe([[0.99, 0], [1.05, 0.2], [1.02, 0.5], [0.84, 0.82], [0.46, 1.02], [0, 1.08]], '#1f8ad0', LACQUER, 40, (x, y, z, c) => { const a = Math.atan2(x, z); c.lerp(TMP_C.set('#3ae0e8'), smooth(0, 0.9, y)); if (Math.abs(((y * 3.4 + Math.sin(a * 6) * 0.16) % 1) - 0.5) < 0.09) c.set('#e8ffff') }),
      stock(curl, '#19a8d8', [0.12, 0.05, 0, 0.16], (x, y, z, c) => { c.lerp(TMP_C.set('#4af0e8'), smooth(0.7, 2.1, y)); if (Math.abs(((y * 2.2 + z * 1.3 + 9) % 1) - 0.5) < 0.07) c.lerp(TMP_C.set('#ffffff'), 0.6); c.lerp(TMP_C.set('#ffffff'), smooth(0.72, 1.02, z)) }),
      ...many(9, (i) => blob((i - 4) * 0.105, 1.47 + Math.sin(i * 2.3) * 0.07, 1.06 + Math.cos(i * 1.7) * 0.08, 0.13 + (i % 3) * 0.03, '#ffffff', [0.5, 0, 0, 0.2])),
      ...many(20, (i) => blob(Math.sin((i / 20) * TAU) * 1.04, 0.03 + (i % 2) * 0.05, Math.cos((i / 20) * TAU) * 1.04, 0.15 + (i % 3) * 0.02, '#ffffff', [0.5, 0, 0, 0.15])),
      stock(new THREE.SphereGeometry(1, 20, 16).scale(0.24, 0.92, 0.05), '#ffc21a', LACQUER, (x, y, z, c) => { if (Math.abs(x) < 0.05) c.set('#ffffff'); else if (Math.abs(y - 0.2) < 0.13) c.set('#ff4a3a') }).rotateZ(-0.42).rotateY(0.5).translate(0.82, 1.45, -0.42),
      ...flowerOn(-0.75, 1.05, 0.34, 0.34, '#ff5a8a', '#ffe06a'),
    ] }
  },
  /* a dark cap with a glowing visor, headphones and a crest of light */
  'hat-neon': () => {
    const lit = (x, y, z, c) => c.lerp(TMP_C.set('#ff4fd8'), smooth(-0.8, 0.8, x))
    return { still: [
      lathe([[0.99, 0], [1.04, 0.25], [1.0, 0.56], [0.8, 0.86], [0.42, 1.04], [0, 1.09]], '#171a2c', [0.3, 0.35, 0, 0.03], 40),
      stock(new THREE.CylinderGeometry(1.1, 1.16, 0.36, 36, 1, true, -1.18, 2.36).translate(0, 0.21, 0), '#2fe8ff', [0.1, 0.2, 0, 0.75], lit),
      ...[[1.18, 0.03], [1.12, 0.4]].map(([r, y]) => pipe(Array.from({ length: 13 }, (_, i) => { const a = lerp(-1.2, 1.2, i / 12); return [Math.sin(a) * r, y, Math.cos(a) * r] }), 0.04, '#e8f4ff', CHROME)),
      ...[0.13, 0.22, 0.31].map((y) => pipe(Array.from({ length: 9 }, (_, i) => { const a = lerp(-0.7, 0.7 - y, i / 8); return [Math.sin(a) * 1.16, y, Math.cos(a) * 1.16] }), 0.014, '#ffffff', shineBy(1.2))),
      ...twice((d) => [
        rod(0.4, 0.34, 0.24, '#23273c', [0.3, 0.4, 0, 0.03], 24).rotateZ(-d * Math.PI / 2).translate(d * 1.14, 0.3, -0.12), stock(new THREE.TorusGeometry(0.3, 0.04, 8, 28).rotateY(Math.PI / 2), d > 0 ? '#ff4fd8' : '#3affd0', shineBy(1.8)).translate(d * 1.28, 0.3, -0.12),
        flat([[-0.1, 0.16], [0.16, 0], [-0.1, -0.16]], 0.05, d > 0 ? '#ff4fd8' : '#3affd0', shineBy(1.8), (g) => g.rotateY(-Math.PI / 2).translate(d * 1.28, 0.3, -0.12)),
        rod(0.024, 0.016, 0.7, '#e8f4ff', CHROME, 8).rotateX(-0.35).translate(d * 1.2, 0.9, -0.28), blob(d * 1.2, 1.26, -0.41, 0.06, d > 0 ? '#ff4fd8' : '#3affd0', shineBy(1.8)),
      ]),
      pipe(Array.from({ length: 15 }, (_, i) => { const a = lerp(-1.45, 1.45, i / 14); return [Math.sin(a) * 1.16, 0.1 + Math.cos(a) * 1.08, -0.12] }), 0.075, '#23273c', [0.3, 0.4, 0, 0.03]),
      ...many(7, (i) => { const a = 0.82 - i * 0.36; return stock(new THREE.ConeGeometry(0.2, 0.86 - Math.abs(i - 2.5) * 0.09, 4).scale(0.26, 1, 1).translate(0, 0.36, 0).rotateX(a - 0.4), '#3affd0', shineBy(1.3)).translate(0, 0.22 + 0.84 * Math.cos(a), 0.9 * Math.sin(a)) }).map((g, i) => stock(g, i % 2 ? '#ff4fd8' : '#3affd0', shineBy(1.3))),
    ] }
  },
  /* a mat folded into a sun, with tassels all round */
  'hat-banig': () => {
    const tones = ['#d3202a', '#ffb52e', '#1f9a4a', '#6a2ab0', '#f4e4b8']
    const line = new THREE.CatmullRomCurve3([[0.96, 0.02], [1.3, -0.05], [1.7, -0.1], [2.1, -0.1], [2.14, -0.06], [2.1, -0.02], [1.9, 0], [1.7, 0.01], [1.5, 0.05], [1.3, 0.1], [1.15, 0.16], [1.02, 0.28], [0.95, 0.5], [0.84, 0.74], [0.66, 0.96], [0.44, 1.14], [0.2, 1.28], [0, 1.34]].map(([r, y]) => new THREE.Vector3(r, y, 0)))
    const rows = 36
    let g = new THREE.LatheGeometry(line.getSpacedPoints(rows).map((q) => new THREE.Vector2(Math.max(0, q.x), q.y)), 64)
    const p = g.attributes.position
    const out = (a) => 1 + 0.16 * (1 - 2 * Math.abs(((a / TAU) * 8 + 8.5) % 1 - 0.5) * 2)
    for (let i = 0; i < p.count; i++) { const [x, z] = [p.getX(i), p.getZ(i)]; const r = Math.hypot(x, z); const k = lerp(1, out(Math.atan2(x, z)), smooth(1.1, 2.1, r)); p.setX(i, x * k); p.setZ(i, z * k) }
    g.computeVertexNormals()
    /* one colour for every strip */
    g = stock(g.toNonIndexed(), '#f4e4b8', [0.55, 0, 0, 0.05])
    const c = new THREE.Color()
    for (let q = 0; q < g.attributes.color.count; q++) {
      const cell = Math.floor(q / 6)
      const [u, v] = [Math.floor(cell / rows), cell % rows]
      c.set(tones[Math.floor((Math.abs((u % 8) - 3.5) + Math.abs(((v + 1) % 8) - 3.5)) / 1.6) % 5]).multiplyScalar((u + v) % 2 ? 1 : 0.74).toArray(g.attributes.color.array, q * 3)
    }
    return { still: [
      g,
      pipe(Array.from({ length: 96 }, (_, i) => { const a = (i / 96) * TAU; const r = 2.13 * out(a); return [Math.sin(a) * r, -0.06, Math.cos(a) * r] }), 0.05, '#c98a2a', WOOD, true, 192),
      lathe([[1.0, 0.24], [1.07, 0.27], [1.05, 0.4], [0.98, 0.43]], '#6a2ab0', FABRIC, 40),
      ...many(8, (i) => { const a = (i / 8) * TAU; const r = 2.46; const at = [Math.sin(a) * r, Math.cos(a) * r]; return [blob(at[0], -0.1, at[1], 0.12, tones[i % 4], KNIT), stock(new THREE.CylinderGeometry(0.05, 0.12, 0.42, 9), tones[(i + 1) % 4], KNIT).translate(at[0], -0.36, at[1])] }),
      blob(0, 1.4, 0, 0.2, '#d3202a', KNIT), ...many(7, (i) => blob(Math.sin((i / 7) * TAU) * 0.22, 1.31, Math.cos((i / 7) * TAU) * 0.22, 0.11, '#ffb52e', KNIT)),
    ] }
  },
}
/* How each hat meets a head. c = how high the inside reaches, shell = its outline [radius, height] where the head has to fit in;
   without a shell it is open on top. wide = ears go under the brim. */
const HAT_CUT = {
  'hat-snap': { c: 1.1, shell: [[1, 0], [1.04, 0.25], [1, 0.6], [0.78, 0.92], [0.4, 1.06], [0, 1.1]] },
  'hat-bucket': { c: 0.9, wide: 1, tip: -0.06, shell: [[1, 0], [1.02, 0.12], [0.9, 0.8], [0.8, 0.88], [0, 0.9]] },
  'hat-salakot': { c: 0.84, wide: 1, tip: -0.13, shell: [[1.5, 0], [1.05, 0.4], [0.68, 0.62], [0.3, 0.78], [0, 0.84]] },
  'hat-prop': { c: 0.98, shell: [[1, 0], [1.03, 0.22], [0.94, 0.54], [0.68, 0.81], [0.34, 0.95], [0, 0.98]] },
  'hat-crown': { c: 0.9, shell: [[1, 0], [1.02, 0.3], [0.86, 0.64], [0.5, 0.84], [0, 0.9]] },
  'hat-lava': { c: 1.3, shell: [[1, 0], [1.03, 0.28], [0.91, 0.61], [0.72, 0.98], [0.5, 1.28], [0, 1.3]] }, 'hat-bird': { c: 1.09, shell: [[1, 0], [1.03, 0.2], [1, 0.49], [0.82, 0.82], [0.44, 1.03], [0, 1.09]] },
  'hat-jeep': { c: 1.1, shell: [[1, 0], [1.04, 0.25], [1, 0.6], [0.78, 0.92], [0.4, 1.06], [0, 1.1]] }, 'hat-surf': { c: 1.05, shell: [[1, 0], [1.03, 0.2], [1, 0.49], [0.82, 0.8], [0.44, 1], [0, 1.05]] },
  'hat-neon': { c: 1.07, shell: [[1, 0], [1.03, 0.25], [0.98, 0.55], [0.78, 0.84], [0.4, 1.02], [0, 1.07]] }, 'hat-banig': { c: 1.28, wide: 1, tip: -0.1, shell: [[1.1, 0], [1, 0.28], [0.93, 0.5], [0.82, 0.73], [0.42, 1.1], [0, 1.28]] },
  'hat-dragon': { c: 1, shell: [[1, 0], [1.02, 0.24], [0.93, 0.56], [0.67, 0.83], [0.33, 0.97], [0, 1]] }, 'hat-frost': { c: 1 },
  'hat-pirate': { c: 0.98, wide: 1, shell: [[1, 0], [1.01, 0.2], [0.95, 0.61], [0.74, 0.87], [0.38, 0.97], [0, 0.98]] },
  'hat-bee': { c: 1.04, shell: [[1, 0], [1.02, 0.2], [1, 0.42], [0.88, 0.67], [0.58, 0.92], [0.28, 1.01], [0, 1.04]] },
  'hat-m1': { c: 1 }, 'hat-m2': { c: 1, hug: 1 }, 'hat-m5': { c: 1 }, 'hat-m7': { c: 0.9, lid: 1 }, 'hat-m9': { c: 1 },
  'hat-m3': { c: 0.6, shell: [[1, 0], [1.02, 0.2], [0.9, 0.53], [0, 0.6]] },
  'hat-m4': { c: 0.88, wide: 1, tip: -0.06, shell: [[1, 0], [1.02, 0.1], [0.96, 0.6], [0.74, 0.84], [0, 0.88]] },
  'hat-m6': { c: 1.6, wide: 1, shell: [[1, 0], [0.96, 0.8], [1.05, 1.55], [0, 1.6]] },
  'hat-m8': { c: 1.22, shell: [[0.97, 0], [1.1, 0.5], [0.96, 0.9], [0.58, 1.16], [0, 1.22]] },
  'hat-m10': { c: 1.6, wide: 1, shell: [[1, 0], [0.9, 0.27], [0.4, 1.6]] },
  'hat-m11': { c: 1.8, shell: [[1, 0], [0.9, 0.3], [0.4, 1.8]] },
  'hat-m12': { c: 1.5, shell: [[1, 0], [0.88, 0.3], [0.4, 1.5]] },
}
/* A head measured in the plane of the rim: how far the skull reaches in every direction, level by level. */
const MEASURED = {}
const [TURNS, LEVELS, RISE] = [48, 26, 0.02]
const measure = (def, tip, lid) => (MEASURED[def.id + tip + lid] ??= (() => {
  const { at: [oy, oz], nap } = HAT_AT[def.id]
  const press = (lid && HAT_AT[def.id].press) || 1
  const lean = HAT_AT[def.id].lean + tip
  const list = animalParts(def).dims.skull.filter((q) => !q.cut).map((q) => (q.t ? { ...q, inv: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...q.t))).elements } : q))
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)]
  const inside = (x, v, f) => {
    const z = oz + v * sin + f * cos
    let y = oy + v * cos - f * sin
    y += Math.max(0, y - oy + (z - oz) * Math.tan(lean)) * (1 / press - 1)
    let d = 1e3
    for (const q of list) {
      const e = primDistance(q, x, y, z)
      const k = q.k ?? 0.07
      const h = Math.max(k - Math.abs(d - e), 0) / k
      d = Math.min(d, e) - h * h * k * 0.25
    }
    return d < nap
  }
  const far = []
  let top = 0
  for (let j = 0; j < LEVELS; j++) {
    const row = []
    for (let i = 0; i < TURNS; i++) {
      const a = (i / TURNS) * TAU
      let r = 0.34
      while (r > 0 && !inside(Math.sin(a) * r, j * RISE, Math.cos(a) * r)) r -= 0.005
      row.push(Math.max(0, r))
      if (r > 0) top = j * RISE
    }
    far.push(row)
  }
  return { far, top: top + 0.008 }
})())
/* evens out a ring of distances without ever cutting into it */
const ease = (ring) => {
  let out = ring
  for (let n = 0; n < 5; n++) out = out.map((v, i) => (out[(i + TURNS - 1) % TURNS] + v * 2 + out[(i + 1) % TURNS]) / 4)
  const more = Math.max(...out.map((v, i) => ring[i] - v))
  return out.map((v) => v + Math.max(0, more))
}
const around = (ring, a) => {
  const q = (((a / TAU) % 1) + 1) % 1 * TURNS
  const i = Math.floor(q)
  return lerp(ring[i % TURNS], ring[(i + 1) % TURNS], q - i)
}
/* Gives a hat the outline of a head: returns its size and what it does to a point of the hat. */
const tailor = (id, def) => {
  const { c, shell, hug, tip = 0, lid } = HAT_CUT[id]
  const { droop = 1 } = HAT_AT[def.id]
  const { far, top } = measure(def, tip, !!(shell || lid))
  const rim = ease(far[0].map((v, i) => Math.max(v, far[1][i])))
  const size = rim.reduce((sum, v) => sum + v, 0) / TURNS
  const lift = hug ? (top + 0.012) / size - c : Math.max(0, (top + 0.006) / size - c)
  /* wider where the skull would come through the side */
  let wall = rim
  if (shell) {
    const wide = (y) => {
      let i = 1
      while (i < shell.length - 1 && shell[i][1] < y) i++
      const [[r0, y0], [r1, y1]] = [shell[i - 1], shell[i]]
      return Math.max(0.3, lerp(r0, r1, clamp((y - y0) / (y1 - y0), 0, 1)))
    }
    wall = ease(rim.map((v, i) => {
      let w = v
      for (let j = 1; j * RISE < top; j++) w = Math.max(w, Math.min(size * 1.5, (far[j][i] + 0.004) / wide((j * RISE) / (size + (lift * size) / c))))
      return w
    }))
  }
  const shape = ([x, y, z]) => {
    const r = Math.hypot(x, z)
    const a = Math.atan2(x, z)
    const ring = lerp(around(rim, a), around(wall, a), smooth(0, 0.35, y)) / size
    const k = r > 1e-5 ? (Math.min(r, 1) * ring + Math.max(0, r - 1)) / r : 1
    return [x * k, (y < 0 ? y * droop : y) + lift * clamp(y / c, 0, 1), z * k]
  }
  return { size, lift, shape, reach: Math.max(...wall) }
}
/* bends the points of a shape and turns its normals along */
const reshape = (g, shape) => {
  const p = g.attributes.position
  const n = g.attributes.normal
  const [N, T, B] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const e = 0.01
  for (let i = 0; i < p.count; i++) {
    const at = [p.getX(i), p.getY(i), p.getZ(i)]
    N.fromBufferAttribute(n, i)
    T.set(Math.abs(N.y) > 0.9 ? 1 : 0, Math.abs(N.y) > 0.9 ? 0 : 1, 0).cross(N).normalize()
    B.crossVectors(N, T)
    const to = shape(at)
    const u = shape([at[0] + T.x * e, at[1] + T.y * e, at[2] + T.z * e])
    const v = shape([at[0] + B.x * e, at[1] + B.y * e, at[2] + B.z * e])
    T.set(u[0] - to[0], u[1] - to[1], u[2] - to[2])
    B.set(v[0] - to[0], v[1] - to[1], v[2] - to[2])
    T.cross(B).normalize()
    if (T.dot(N) < 0) T.negate()
    p.setXYZ(i, ...to)
    n.setXYZ(i, T.x, T.y, T.z)
  }
  return g
}
const HATTED = {}
const hatParts = (id, def) => (HATTED[id + def.id] ??= (() => {
  const { still, moving, turn } = SHOP_HATS[id]()
  const fit = HAT_CUT[id] ? tailor(id, def) : { size: measure(def).far[0].reduce((sum, v) => sum + v, 0) / TURNS, reach: 0 }
  const whole = (list) => {
    if (!list?.length) return null
    const g = mergeGeometries(list.map((q) => (q.index ? q : q.setIndex(Array.from({ length: q.attributes.position.count }, (_, i) => i)))))
    return g.setAttribute('aTag', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).map((_, i) => (i % 2 ? 0 : 6)), 2))
  }
  const [body, spin] = [whole(still), whole(moving)]
  if (body && fit.shape) reshape(body, fit.shape)
  if (spin && fit.lift) spin.translate(0, fit.lift, 0)
  return { still: body, moving: spin, size: fit.size, reach: fit.reach, turn: turn && ((m, t) => m && turn(m, t)) }
})())

class Trail {
  constructor(n = 80) {
    this.n = n
    this.pos = new Float32Array(n * 12)
    const idx = []
    for (let i = 0; i < n - 1; i++) for (const k of [0, 2]) {
      const a = i * 4 + k
      idx.push(a, a + 1, a + 4, a + 1, a + 5, a + 4)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setIndex(idx)
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#2e1708', transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }))
    this.mesh.frustumCulled = false
    this.last = -1e9
  }
  reset(p) {
    for (let i = 0; i < this.n * 4; i++) p.toArray(this.pos, i * 3)
    this.mesh.geometry.attributes.position.needsUpdate = true
    this.last = -1e9
  }
  push(s, p, right, up, width) {
    const fresh = s - this.last > 0.9
    if (fresh) {
      this.pos.copyWithin(12, 0, (this.n - 1) * 12)
      this.last = s
    }
    ;[-0.62 - width, -0.62 + width, 0.62 - width, 0.62 + width].forEach((x, i) => {
      this.pos[i * 3] = p.x + right.x * x + up.x * 0.06
      this.pos[i * 3 + 1] = p.y + right.y * x + up.y * 0.06
      this.pos[i * 3 + 2] = p.z + right.z * x + up.z * 0.06
    })
    this.mesh.geometry.attributes.position.needsUpdate = true
  }
}

/* ---------- boost trails from the Gold Shop ----------
   Each has a body of its own behind the rear wheels, and solid little things that fly off it:
   walls of flame, twisted paper streamers, a carpet of gold, forked lightning, a ribbon of seven colours. */
const WAKE_ROWS = 30
const WAKE_COLS = 7
const WAKE_STEP = 0.24
const wakeCoin = () => {
  const g = mergeGeometries([new THREE.CylinderGeometry(1, 1, 0.16, 18).rotateX(Math.PI / 2).toNonIndexed(), new THREE.TorusGeometry(0.94, 0.13, 6, 18).toNonIndexed(), ...[-1, 1].map((k) => new THREE.ExtrudeGeometry(new THREE.Shape(starPts(0.62, 0.45).map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.1, bevelEnabled: false }).translate(0, 0, k * 0.08 - 0.05))].map((q) => { q.deleteAttribute('uv'); return q }))
  return g
}
const cutOut = (pts, deep) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: deep, bevelEnabled: false }).translate(0, 0, -deep / 2)
/* place(k, u, lane, s, t): sideways, up; k runs from the wheels (0) to the end (1), u across from -1 to 1 */
const WAKES = {
  'trail-fire': {
    code: 0, lanes: 2, long: 5.4, rate: 26, tones: ['#ff5a10', '#ffb02a', '#ff8a1a'], fall: -2.6, size: [0.07, 0.15], life: [0.3, 0.6], up: [1.2, 3], wide: 1.4,
    place: (k, u, lane, s, t) => { const y = (u + 1) / 2; return [lane * (0.6 + y * 0.62 * (0.4 + k)) + Math.sin(s * 2.6 - t * 7) * 0.1 * k, 0.02 + y * (0.55 + 0.85 * Math.sin(Math.min(1, k * 1.6 + 0.16) * Math.PI * 0.72))] },
    bit: () => new THREE.LatheGeometry([[0, -1], [0.42, -0.55], [0.5, -0.1], [0.28, 0.6], [0, 1.5]].map(([r, y]) => new THREE.Vector2(r, y)), 7), look: 'glow',
  },
  'trail-fiesta': {
    code: 1, lanes: 2, long: 6.4, rate: 30, tones: ['#ff3a5a', '#ffd21a', '#2fd06a', '#3aa8ff', '#ff7ad0', '#ffffff'], fall: 3, size: [0.11, 0.18], life: [0.7, 1.2], up: [1.6, 4], wide: 2.2,
    place: (k, u, lane, s, t) => { const a = s * 2.3 * lane + lane; const r = 0.1 + k * 0.34; return [lane * 0.62 + Math.cos(a) * r + Math.sin(a * 0.5) * u * 0.14, 0.34 + k * 0.45 + Math.sin(a) * r + Math.cos(a * 0.5) * u * 0.14] },
    bit: () => cutOut([[-0.8, 1], [0.8, 1], [0.8, -0.5], [0.4, -0.15], [0, -1], [-0.4, -0.15], [-0.8, -0.5]], 0.07), look: 'paper',
  },
  'trail-gold': {
    code: 2, lanes: 1, long: 6, rate: 20, tones: ['#ffc83a', '#ffd95a', '#ffb81a'], fall: 11, size: [0.085, 0.14], life: [0.6, 1.05], up: [2.4, 5.2], wide: 2.1,
    place: (k, u, lane, s, t) => [u * (0.74 - k * 0.3) + Math.sin(s * 1.1 - t * 2.6) * 0.14 * k, 0.07 + k * 0.5 + Math.sin(s * 1.7 - t * 5 + u * 1.6) * 0.1 * (0.3 + k)],
    bit: wakeCoin, look: 'metal',
  },
  'trail-storm': {
    code: 3, lanes: 3, long: 5.6, rate: 24, tones: ['#bfe4ff', '#6ab4ff', '#ffffff'], fall: 0, size: [0.16, 0.34], life: [0.1, 0.22], up: [0.2, 1.4], wide: 1.6,
    place: (k, u, lane, s, t) => {
      /* the bolt jumps to another path fifteen times a second */
      const row = Math.round(k * 15)
      const q = Math.floor(t * 15)
      const jag = (n) => { const h = Math.sin(row * 127.1 + q * 311.7 + lane * 74.7 + n * 19.3) * 43758.5453; return (h - Math.floor(h)) * 2 - 1 }
      const far = Math.min(1, k * 5)
      return [lane * (0.6 + k * 0.3) + jag(0) * 0.3 * far + u * 0.17, (lane ? 0.3 : 0.95) + jag(1) * 0.3 * far + u * 0.1]
    },
    bit: () => cutOut([[0.1, 1], [0.5, 1], [0.16, 0.25], [0.5, 0.25], [-0.3, -1], [-0.06, -0.1], [-0.4, -0.1]], 0.12), look: 'glow',
  },
  'trail-rainbow': {
    code: 4, lanes: 1, long: 7, rate: 18, tones: ['#ff5a6a', '#ffb02a', '#fff05a', '#5ae07a', '#5ab8ff', '#b07aff'], fall: 0.6, size: [0.09, 0.17], life: [0.6, 1.1], up: [0.8, 2.6], wide: 1.9,
    place: (k, u, lane, s, t) => [u * (0.78 + k * 0.24), 0.1 + (1 - u * u) * 0.16 + Math.sin(s * 1.25 - t * 4.4) * 0.24 * k + k * k * 0.9],
    bit: () => cutOut(starPts(1, 0.5), 0.3), look: 'paper',
  },
  /* ---- bundles ---- */
  /* a dragon made of moonlight swims behind the board */
  'trail-dragon': {
    code: 5, lanes: 1, long: 7, rate: 16, tones: ['#c8a0ff', '#6ae0ff', '#fff0b8'], fall: 0.3, size: [0.09, 0.17], life: [0.6, 1.1], up: [0.6, 2.2], wide: 1.8,
    place: (k, u, lane, s, t) => {
      const r = 0.36 * Math.pow(1 - k, 0.55) * Math.min(1, 0.35 + k * 6) + 0.015
      const a = u * 2.75
      return [Math.sin(s * 1.35 - t * 4.2) * 0.62 * Math.min(1, k * 2.4) + Math.sin(a) * r, 0.42 + Math.sin(s * 1.7 - t * 3.3) * 0.2 * k + k * 0.55 + Math.cos(a) * r]
    },
    bit: () => cutOut([...many(11, (i) => { const a = 0.95 + (i / 10) * (TAU - 1.9); return [[Math.cos(a), Math.sin(a)]] }), ...many(9, (i) => { const a = -1.5 - (i / 8) * (TAU - 3); return [[0.62 + Math.cos(a) * 0.815, Math.sin(a) * 0.815]] })], 0.22), look: 'glow',
  },
  /* walls of ice shoot up where the wheels have been */
  'trail-frost': {
    code: 6, lanes: 2, long: 6.2, rate: 24, tones: ['#ffffff', '#d8f2ff', '#a8dcff'], fall: 0.9, size: [0.09, 0.17], life: [0.7, 1.3], up: [0.8, 2.6], wide: 1.7,
    place: (k, u, lane, s, t) => {
      const y = (u + 1) / 2
      const q = s / (WAKE_STEP * 2)
      const n = Math.sin((Math.floor(q + 0.01) + lane * 7) * 127.1) * 43758.5453
      const h = n - Math.floor(n)
      const up = (0.1 + (1 - Math.abs(((q + 0.01) % 1 + 1) % 1 - 0.5) * 2 < 0.4 ? 0 : 0.45 + h * 0.85)) * Math.min(1, k * 7)
      return [lane * (0.6 + k * 0.16) + y * (h - 0.35) * 0.5 * lane, 0.01 + y * up]
    },
    bit: () => mergeGeometries([0, 1, 2].map((i) => new THREE.BoxGeometry(0.2, 2, 0.16).rotateZ((i / 3) * Math.PI))), look: 'paper',
  },
  /* a breaking wave that washes up gold */
  'trail-pirate': {
    code: 7, lanes: 1, long: 6.6, rate: 17, tones: ['#ffc83a', '#ffd95a', '#ffb81a'], fall: 10, size: [0.08, 0.13], life: [0.6, 1.05], up: [2.4, 5], wide: 2,
    place: (k, u, lane, s, t) => [u * (0.78 + k * 0.62), 0.05 + Math.pow(Math.abs(u), 1.6) * (0.25 + 0.6 * Math.sin(Math.min(1, k * 2.2) * Math.PI * 0.62)) * (1 - k * 0.75) + Math.sin(s * 2.3 - t * 6 + u * 2) * 0.07 * (1 - k * 0.4)],
    bit: wakeCoin, look: 'metal',
  },
  /* a river of honey, and the swarm that follows it */
  'trail-bee': {
    code: 8, lanes: 1, long: 6.2, rate: 15, tones: ['#ffffff'], fall: -0.5, size: [0.12, 0.19], life: [0.8, 1.4], up: [0.7, 2.2], wide: 1.6,
    place: (k, u, lane, s, t) => [u * (0.66 - k * 0.16 + Math.sin(s * 2.1) * 0.1) + Math.sin(s * 0.9 - t * 2.4) * 0.22 * k, 0.07 + (1 - u * u) * 0.1 + k * 0.34 + Math.sin(s * 1.5 - t * 3.6) * 0.1 * k],
    bit: () => beeBit(), look: 'paper', buzz: true,
  },
  /* a river of lava that throws rocks */
  'trail-lava': {
    code: 9, lanes: 1, long: 6.8, rate: 18, tones: ['#ff5a10', '#ffb02a', '#ff8a1a'], fall: 10, size: [0.09, 0.17], life: [0.6, 1.05], up: [3, 5.6], wide: 2,
    place: (k, u, lane, s, t) => [u * (0.72 + k * 0.2 + Math.sin(s * 1.7) * 0.12) + Math.sin(s * 0.8) * 0.12 * k, 0.05 + (1 - u * u) * (0.12 + 0.1 * Math.sin(s * 2.1 - t * 3)) * Math.min(1, k * 5)],
    bit: () => new THREE.DodecahedronGeometry(0.85), look: 'glow',
  },
  /* strings of party flags on both sides */
  'trail-jeep': {
    code: 10, lanes: 2, long: 6.8, rate: 20, tones: ['#ff3a5a', '#ffd21a', '#2fd06a', '#3aa8ff', '#ffffff'], fall: 4, size: [0.1, 0.17], life: [0.7, 1.2], up: [1.6, 4], wide: 2.1,
    place: (k, u, lane, s, t) => { const y = (u + 1) / 2; return [lane * (0.66 + k * 0.5) + Math.sin(s * 1.6 - t * 6) * (0.05 + 0.12 * (1 - y)) * (0.3 + k), 0.16 + k * 0.5 + y * 0.56 + Math.sin(s * 1.1 - t * 2.4) * 0.12 * k] },
    bit: () => cutOut(starPts(1, 0.45), 0.24), look: 'paper',
  },
  /* two waves curl away from the board, and fish leap out of them */
  'trail-surf': {
    code: 11, lanes: 2, long: 6.6, rate: 11, tones: ['#ff8a3a', '#ffd21a', '#ff5a8a', '#eafcff'], fall: 9, size: [0.14, 0.22], life: [0.6, 1], up: [3, 5.2], wide: 2,
    place: (k, u, lane, s, t) => {
      const r = (0.1 + 0.36 * Math.min(1, k * 2.6)) * (1 - k * 0.5) * (1 + 0.14 * Math.sin(s * 1.9 - t * 4))
      const a = -Math.PI / 2 - ((u + 1) / 2) * 4.3
      return [lane * (0.72 + k * 0.42 + r * 0.5 + Math.cos(a) * r), r + 0.02 + Math.sin(a) * r]
    },
    bit: () => cutOut([[0, 1.1], [0.3, 0.7], [0.42, 0.2], [0.3, -0.35], [0.1, -0.7], [0.5, -1.2], [0, -1.02], [-0.5, -1.2], [-0.1, -0.7], [-0.3, -0.35], [-0.42, 0.2], [-0.3, 0.7]], 0.22), look: 'paper',
  },
  /* two walls of light */
  'trail-neon': {
    code: 12, lanes: 2, long: 7, rate: 22, tones: ['#3affd0', '#ff4fd8', '#6ab4ff'], fall: 0.4, size: [0.06, 0.13], life: [0.5, 0.95], up: [0.6, 2.4], wide: 1.6,
    place: (k, u, lane) => [lane * (0.62 + k * 0.1), 0.03 + ((u + 1) / 2) * 0.72 * Math.min(1, k * 7)],
    bit: () => mergeGeometries([0, 1, 2].flatMap((n) => many(4, (i) => { const g = new THREE.BoxGeometry(2, 0.2, 0.2).translate(0, i % 2 ? 0.9 : -0.9, i > 1 ? 0.9 : -0.9); return n ? (n > 1 ? g.rotateY(Math.PI / 2) : g.rotateZ(Math.PI / 2)) : g }))), look: 'glow',
  },
  /* a mat that unrolls behind the board and comes apart into its strips */
  'trail-banig': {
    code: 13, lanes: 1, long: 6.8, rate: 22, tones: ['#d3202a', '#ffb52e', '#1f9a4a', '#6a2ab0', '#f4e4b8'], fall: 2.4, size: [0.08, 0.14], life: [0.8, 1.3], up: [1.2, 3.2], wide: 1.9,
    place: (k, u, lane, s, t) => [u * 0.8 + Math.sin(s * 0.7 - t * 2) * 0.12 * k, 0.1 + k * 0.42 + Math.sin(s * 1.7 - t * 4.6) * 0.15 * (0.25 + k) + u * u * 0.06],
    bit: () => new THREE.BoxGeometry(1.5, 0.16, 1.5), look: 'paper',
  },
}
const beeBit = () => {
  const dyed = (g, color, shade) => { const q = stock(g.toNonIndexed(), color, MATT, shade); q.deleteAttribute('aMat'); return q }
  return mergeGeometries([
    dyed(new THREE.SphereGeometry(0.62, 12, 9).scale(1, 0.82, 1.5), '#ffc21a', (x, y, z, c) => c.set(Math.sin(z * 7.5 + 0.8) > 0.15 ? '#1c0f08' : '#ffc21a')), dyed(new THREE.SphereGeometry(0.42, 10, 8).translate(0, 0.05, -1.05), '#ffc21a'),
    ...twice((d) => [dyed(new THREE.SphereGeometry(0.13, 7, 6).translate(d * 0.24, 0.12, -1.36), '#14100c'), dyed(new THREE.SphereGeometry(1, 10, 6).scale(0.95, 0.07, 0.42).rotateZ(d * 0.5).translate(d * 0.85, 0.85, 0), '#e8f8ff')]),
  ])
}
class Wake {
  constructor() {
    this.group = new THREE.Group()
    this.group.visible = false
    const n = 3 * WAKE_ROWS * WAKE_COLS
    this.pos = new Float32Array(n * 3)
    this.at = new Float32Array(n * 3)
    const idx = []
    for (let l = 0; l < 3; l++) for (let i = 0; i < WAKE_ROWS - 1; i++) for (let j = 0; j < WAKE_COLS - 1; j++) {
      const a = (l * WAKE_ROWS + i) * WAKE_COLS + j
      idx.push(a, a + 1, a + WAKE_COLS, a + 1, a + WAKE_COLS + 1, a + WAKE_COLS)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3))
    g.setAttribute('aAt', new THREE.BufferAttribute(this.at, 3))
    g.setIndex(idx)
    this.uniforms = { uT: { value: 0 }, uA: { value: 0 }, uKind: { value: 0 } }
    this.body = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec3 aAt; varying vec3 vAt; void main(){ vAt = aAt; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float uT; uniform float uA; uniform int uKind; varying vec3 vAt;
        float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float n2(vec2 x){ vec2 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
        void main(){
          float k = vAt.x, u = vAt.y, s = vAt.z, end = smoothstep(1., .55, k), a = 1., cover = 1.; vec3 c;
          if (uKind == 0) {
            /* tongues that climb, lean back and tear off */
            float y = (u+1.)*.5, t = uT*4.6;
            float n = n2(vec2(s*2.1+y*1.3, y*1.9-t))*.62 + n2(vec2(s*5.2, y*4.6-t*1.7))*.38;
            float top = (.3+.85*n2(vec2(s*1.7, uT*2.2)))*(.55+.45*end);
            float heat = (top-y)*1.5 + (n-.5)*1.15;
            a = smoothstep(.02, .3, heat)*end;
            c = mix(vec3(.8,.05,.0), vec3(1.,.28,.015), smoothstep(.05,.4,heat)); c = mix(c, vec3(1.,.74,.2), smoothstep(.42,.9,heat)); c = mix(c, vec3(1.,.95,.7), smoothstep(.95,1.4,heat));
            cover = .5;
          } else if (uKind == 1) {
            /* crinkled paper in broad stripes, with a pale border */
            float b = mod(floor(s*1.6), 5.);
            c = b < 1. ? vec3(1.,.05,.12) : b < 2. ? vec3(1.,.6,.01) : b < 3. ? vec3(.02,.6,.14) : b < 4. ? vec3(.03,.32,1.) : vec3(1.,.16,.6);
            if (abs(u) > .74) c = vec3(1.,.96,.86);
            c *= .78+.22*sin(s*46.)+.12*u; a = smoothstep(1., .8, k);
          } else if (uKind == 2) {
            /* gold leaf: folds that catch the light, and glitter */
            float fold = .5+.5*sin(s*3.1-uT*5.+u*3.), edge = smoothstep(1., .72, abs(u)+.22*n2(vec2(s*3., uT)));
            vec2 p = vec2(s*9., u*6.), i = floor(p); float z = h2(i), tw = pow(.5+.5*sin(uT*(5.+z*9.)+z*40.), 6.);
            float dotty = smoothstep(.34, .05, length(fract(p)-.5))*step(.45, z)*tw;
            c = mix(vec3(.72,.3,.01), vec3(1.,.72,.12), fold) + vec3(1.,.9,.55)*dotty*1.6;
            a = edge*end*(.52+.34*fold) + dotty*end; a = min(a, 1.);
          } else if (uKind == 3) {
            float d = abs(u), core = smoothstep(.2, .05, d), halo = exp(-d*d*9.);
            c = mix(vec3(.1,.34,1.), vec3(.86,.95,1.), core); a = max(core, halo*.5)*end*(.72+.28*h2(vec2(floor(uT*22.), floor(s)))); cover = .35;
          } else if (uKind == 5) {
            /* scales of moonlight, a burning crest, a golden belly */
            float across = u*2.75, light = .5+.5*cos(across-.5), v = s*5.2, row = floor(v), x = fract(u*5.+.5*mod(row, 2.))-.5, y = fract(v);
            float scale = smoothstep(0., .25, 1.05-2.2*x*x-y); c = mix(vec3(.03,.34,.5), vec3(.36,.1,.95), .5+.5*sin(s*.9+across))*(.35+.65*scale)*(.45+.9*light);
            c = mix(c, vec3(1.,.7,.2)*(.55+.45*light), smoothstep(.66, .74, abs(u))*(.5+.5*step(.2, y)));
            float crest = smoothstep(.13, .05, abs(u))*(.55+.45*sin(s*14.)); c += vec3(1.,.35,.75)*crest*1.3 + vec3(.5,.75,1.)*pow(light, 6.)*.35;
            a = end*.93; cover = .9;
          } else if (uKind == 6) {
            float y = (u+1.)*.5, f = fract(s*2.0833+.01), face = step(.5, f);
            c = mix(vec3(.07,.34,.82), vec3(.72,.92,1.), y*y*.8+face*.22); c += vec3(1.)*(smoothstep(.07, .0, abs(f-.5))*.5+smoothstep(.9, 1., y)*.5+pow(.5+.5*sin(s*3.-uT*6.), 16.)*.35);
            a = end*(.9-.25*y); cover = .9;
          } else if (uKind == 7) {
            float n = n2(vec2(s*2.4-uT*2.2, u*3.))*.6+n2(vec2(s*6.+uT*1.5, u*8.))*.4, rim = pow(abs(u), 2.4);
            float foam = smoothstep(.62, .8, n*.75+rim*.62+.16*smoothstep(.25, 0., k)); c = mix(vec3(.0,.13,.34), vec3(.02,.62,.72), n*.7+rim*.45);
            c += vec3(.5,.9,1.)*pow(n, 6.)*1.2; c = mix(c, vec3(.94,1.,1.), foam); a = end*mix(.86, .97, foam)*smoothstep(1., .9, abs(u)+.16*n); cover = .95;
          } else if (uKind == 8) {
            /* thick and glossy, with the comb showing through; the edge runs in drops */
            float drop = abs(u)+.3*n2(vec2(s*2.3, 3.))-.02; vec2 q = vec2(s*3.2, u*2.8); q.y += .5*mod(floor(q.x), 2.); vec2 f = abs(fract(q)-.5); float wall = smoothstep(.36, .5, max(f.x, f.y*.86+f.x*.5));
            float shine = pow(.5+.5*sin(s*2.2-uT*4.+u*2.5), 10.); c = mix(vec3(1.,.5,.02), vec3(.72,.22,.0), wall*.75+.3*smoothstep(.5, 1., drop)); c += vec3(1.,.9,.6)*(shine*.55+.35*smoothstep(.2, .0, abs(u+.35)));
            a = end*smoothstep(1., .93, drop)*.95; cover = .95;
          } else if (uKind == 9) {
            /* black crust adrift on the glow */
            float n = n2(vec2(s*1.7+uT*.5, u*2.4))*.6+n2(vec2(s*4.4+uT*.8, u*6.))*.4, crust = smoothstep(.47, .58, n+k*.2-.05), hot = n2(vec2(s*3.-uT*1.4, u*4.));
            c = mix(vec3(1.,.2,.0), vec3(1.,.72,.16), hot); c = mix(c, vec3(.07,.03,.022)+vec3(.5,.06,.0)*smoothstep(.62, .5, n+k*.2-.05), crust);
            a = end*smoothstep(1., .9, abs(u)+.22*n); cover = .96;
          } else if (uKind == 10) {
            float y = (u+1.)*.5, q = s*1.9, f = abs(fract(q)-.5)*2., i = mod(floor(q), 5.), flag = smoothstep(.0, .05, y*.96-f)*step(y, .93), rope = smoothstep(.9, .94, y);
            c = i < 1. ? vec3(1.,.04,.1) : i < 2. ? vec3(1.,.62,.01) : i < 3. ? vec3(.02,.58,.16) : i < 4. ? vec3(.02,.3,1.) : vec3(1.,.16,.6);
            c = mix(c, vec3(1.,.97,.88), smoothstep(.12, .09, abs(y*.96-f-.14))); c = mix(c*(.8+.25*y), vec3(.95,.9,.8), rope); a = max(flag, rope)*smoothstep(1., .8, k);
          } else if (uKind == 11) {
            float y = (u+1.)*.5, n = n2(vec2(s*3., y*5.-uT*2.6)), foam = smoothstep(.66, .86, y*.82+n*.3), streak = smoothstep(.72, .9, n2(vec2(s*7.+y*2., y*2.5-uT*2.)));
            c = mix(vec3(.0,.22,.52), vec3(.05,.86,.84), y*.9+.2*n); c = mix(c, vec3(.75,1.,1.), streak*.55); c = mix(c, vec3(1.), foam); a = end*mix(.9, .97, foam)*smoothstep(1.02, .96, y+.1*n*step(.9, y)); cover = .95;
          } else if (uKind == 12) {
            float y = (u+1.)*.5, edge = smoothstep(.1, .0, 1.-y)+smoothstep(.06, .0, y), grid = max(smoothstep(.06, .02, abs(fract(s*1.6)-.5)), smoothstep(.07, .03, abs(fract(y*4.)-.5)*.8)), run = pow(.5+.5*sin(s*2.2+uT*9.), 8.);
            c = mix(vec3(.03,1.,.82), vec3(1.,.1,.75), smoothstep(-.35, .35, sin(s*.75))); c += vec3(.7)*edge; a = end*clamp(.2+.16*y+grid*.45+edge+run*.3, 0., 1.); cover = .5;
          } else if (uKind == 13) {
            vec2 q = vec2(s*7., (u+1.)*6.), i = floor(q), f = fract(q); float over = mod(i.x+i.y, 2.), lie = over > .5 ? f.y : f.x; vec2 m = vec2(mod(i.x, 12.)-5.5, i.y-5.5); float d = floor((abs(m.x)+abs(m.y))/2.2);
            c = d < 1. ? vec3(.86,.04,.04) : d < 2. ? vec3(1.,.55,.03) : d < 3. ? vec3(.04,.48,.18) : d < 4. ? vec3(.34,.07,.6) : vec3(.95,.84,.56);
            float rim = step(.9, abs(u)); c = mix(c, vec3(1.,.6,.06), rim)*(.62+.38*sin(lie*3.1416)); a = smoothstep(.0, .12, (1.-k)*1.9-h2(i)); a *= 1.-rim*step(.55, fract(s*9.))*step(.95, abs(u));
          } else {
            float b = floor((u+1.)*3.4999);
            c = b < 1. ? vec3(.34,.06,.85) : b < 2. ? vec3(.05,.12,.95) : b < 3. ? vec3(.02,.5,1.) : b < 4. ? vec3(.04,.72,.16) : b < 5. ? vec3(1.,.82,.03) : b < 6. ? vec3(1.,.3,.01) : vec3(1.,.02,.07);
            float sheen = pow(.5+.5*sin(s*1.9-uT*7.), 8.); c = mix(c, vec3(1.), sheen*.45);
            a = end*.9*smoothstep(1., .97, abs(u));
          }
          a *= uA; if (a < .01) discard; gl_FragColor = vec4(c,1.);
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb*a, a*cover); }`,
    }))
    this.body.frustumCulled = false
    this.body.renderOrder = 2
    this.group.add(this.body)
    this.bits = {}
    this.fly = Array.from({ length: 34 }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Euler(), w: 0, t: 0, life: 1, k: 1 }))
    this.next = 0
    this.owed = 0
    this.power = 0
    this.run = 0
    this.past = []
  }
  clear() {
    this.past.length = 0
    this.power = this.owed = 0
    this.fly.forEach((b) => { b.t = 0 })
    this.group.visible = false
  }
  /* the solid things of one kind, made when they are first needed */
  flock(id) {
    return (this.bits[id] ??= (() => {
      const w = WAKES[id]
      const m = w.look === 'metal' ? new THREE.MeshStandardMaterial({ metalness: 0.6, roughness: 0.25, envMap: GEAR.envMap, envMapIntensity: 1.1, emissive: '#5a3400' })
        : w.look === 'glow' ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, emissive: '#2a2420', vertexColors: !!w.buzz })
      const mesh = new THREE.InstancedMesh(w.bit(), m, this.fly.length)
      mesh.frustumCulled = false
      this.fly.forEach((_, i) => mesh.setColorAt(i, TMP_C.set(w.tones[i % w.tones.length])))
      this.group.add(mesh)
      return mesh
    })())
  }
  /* P stands on the ground under the board, F points ahead, R to the right, N up; drift: how fast the ground slides by on its own */
  update(dt, id, on, P, F, R, N, v, time, drift = 0) {
    if (id !== this.id) { this.clear(); this.id = id }
    const w = WAKES[id]
    this.power = damp(this.power, w && on ? 1 : 0, on ? 9 : 5, dt)
    if (!w || this.power < 0.02) { if (this.group.visible) this.clear(); return }
    this.group.visible = true
    /* where the wheels have been */
    const { past } = this
    const tail = TMP_V.copy(P).addScaledVector(F, -AXLE_Z - 0.16)
    if (past.length && past[0].p.distanceTo(tail) > 7) past.length = 0
    for (const h of past) h.p.addScaledVector(F, -drift * dt)
    if (!past.length) past.push({ p: tail.clone(), r: R.clone(), n: N.clone(), s: this.run })
    const gap = past[0].p.distanceTo(tail)
    const from = past[0]
    for (let i = 1; i <= Math.floor(gap / WAKE_STEP); i++) {
      const h = past.length >= WAKE_ROWS ? past.pop() : { p: new THREE.Vector3(), r: new THREE.Vector3(), n: new THREE.Vector3() }
      h.p.copy(from.p).lerp(tail, (i * WAKE_STEP) / gap)
      h.r.copy(R)
      h.n.copy(N)
      this.run = h.s = this.run + WAKE_STEP
      past.unshift(h)
    }
    const live = past[0].p.distanceTo(tail)
    let n = 0
    for (let l = 0; l < 3; l++) {
      const lane = w.lanes === 1 ? 0 : [-1, 1, 0][l]
      for (let i = 0; i < WAKE_ROWS; i++) {
        const h = past[Math.min(past.length, i) - 1] || { p: tail, r: R, n: N, s: this.run + live }
        const k = l < w.lanes ? Math.min(1, (this.run + live - h.s) / w.long) : 1
        for (let j = 0; j < WAKE_COLS; j++) {
          const u = (j / (WAKE_COLS - 1)) * 2 - 1
          const [x, y] = l < w.lanes ? w.place(k, u, lane, h.s, time) : [0, 0]
          this.pos[n] = h.p.x + h.r.x * x + h.n.x * y
          this.pos[n + 1] = h.p.y + h.r.y * x + h.n.y * y
          this.pos[n + 2] = h.p.z + h.r.z * x + h.n.z * y
          this.at[n] = k
          this.at[n + 1] = u
          this.at[n + 2] = h.s
          n += 3
        }
      }
    }
    const a = this.body.geometry.attributes
    a.position.needsUpdate = a.aAt.needsUpdate = true
    this.uniforms.uT.value = time % 300
    this.uniforms.uA.value = this.power
    this.uniforms.uKind.value = w.code
    /* what flies off */
    const flock = this.flock(id)
    for (const k in this.bits) this.bits[k].visible = k === id
    this.owed = on ? Math.min(3, this.owed + w.rate * dt) : 0
    for (; this.owed >= 1; this.owed--) {
      const b = this.fly[this.next = (this.next + 1) % this.fly.length]
      const side = (Math.random() > 0.5 ? 0.6 : -0.6) + rand(-0.15, 0.15)
      b.p.copy(tail).addScaledVector(R, side).addScaledVector(N, rand(0.1, 0.45)).addScaledVector(F, -rand(0, 0.7))
      b.v.copy(F).multiplyScalar(v * 0.78 - drift * 0.6).addScaledVector(R, rand(-w.wide, w.wide)).addScaledVector(N, rand(...w.up))
      b.q.set(rand(0, TAU), rand(0, TAU), rand(0, TAU))
      b.w = rand(5, 13) * (Math.random() > 0.5 ? 1 : -1)
      b.t = b.life = rand(...w.life)
      b.k = rand(...w.size)
    }
    this.fly.forEach((b, i) => {
      b.t -= dt
      if (b.t > 0) {
        b.v.addScaledVector(N, -w.fall * dt)
        b.p.addScaledVector(b.v, dt)
        /* flames stand upright, everything else tumbles */
        if (w.buzz) { b.q.set(0.2, Math.atan2(-b.v.x, -b.v.z) + Math.sin(b.t * b.w) * 0.4, Math.sin(b.t * b.w * 2) * 0.3) } else if (w.code) { b.q.x += b.w * dt; b.q.y += b.w * 0.7 * dt } else b.q.set(0, 0, b.w * 0.03)
      }
      const size = b.t > 0 ? b.k * Math.min(1, (b.t / b.life) * 2.4) : 0
      COIN_M.makeRotationFromEuler(b.q).scale(COIN_S.setScalar(size)).setPosition(b.p)
      flock.setMatrixAt(i, COIN_M)
    })
    flock.instanceMatrix.needsUpdate = true
  }
}

/* ============================================================================
   NATURE
   Heavy detail (mountains, clouds, soil and grass, distant trees) is rendered once
   into textures when the game starts, so it costs almost nothing per frame.
============================================================================ */

const FOG = '#cfe0e6'

const FIELD_GLSL = `
  float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  vec3 noised(vec2 x){ vec2 i = floor(x), f = fract(x), u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
    float a = hash21(i), b = hash21(i+vec2(1,0)), c = hash21(i+vec2(0,1)), d = hash21(i+vec2(1,1));
    return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y, du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx)); }`

/* Draw something once and keep the result as a mip-mapped texture. */
function bakeTexture(renderer, w, h, scene, camera, { srgb = false, repeat = false, samples = 0, clear = '#000000', anisotropy = 4, type = THREE.UnsignedByteType } = {}) {
  const colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace
  const first = new THREE.WebGLRenderTarget(w, h, { samples, colorSpace, type, generateMipmaps: !samples, minFilter: samples ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter })
  const oldColor = renderer.getClearColor(new THREE.Color())
  const oldAlpha = renderer.getClearAlpha()
  const draw = (target, sc, cam) => {
    target.texture.wrapS = target.texture.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping
    target.texture.anisotropy = anisotropy
    renderer.setRenderTarget(target)
    renderer.setClearColor(clear, 0)
    renderer.clear()
    if (!LEVEL) return renderer.render(sc, cam)
    /* a phone may give up on one long job, so it gets the picture in strips */
    const auto = renderer.autoClear
    renderer.autoClear = false
    target.scissorTest = true
    const strip = Math.ceil(w / 8)
    for (let x = 0; x < w; x += strip) {
      target.scissor.set(x, 0, strip, h)
      renderer.setRenderTarget(target)
      renderer.render(sc, cam)
      renderer.getContext().flush()
    }
    target.scissorTest = false
    renderer.autoClear = auto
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

/* ---------- the ruins of Cagsawa: all that the volcano left of a church is its bell tower ---------- */
const RUIN = { geo: null, mat: null }
function cagsawa() {
  if (RUIN.geo) return RUIN
  const r = seeded(1814)
  const parts = []
  const put = (g, tone) => {
    const q = g.index ? g.toNonIndexed() : g
    const n = q.attributes.position.count
    const col = new Float32Array(n * 3)
    const p = q.attributes.position
    const c = new THREE.Color()
    for (let i = 0; i < n; i++) { tone(c, p.getX(i), p.getY(i), p.getZ(i)); c.toArray(col, i * 3) }
    q.setAttribute('color', new THREE.BufferAttribute(col, 3))
    parts.push(q)
  }
  /* darker toward the ground and under every ledge */
  const stone = (k = 1) => (c, x, y) => c.setRGB(0.92 * k, 0.9 * k, 0.86 * k).multiplyScalar(0.72 + 0.28 * smooth(0, 9, y))
  /* a wall w wide and h high with an arched opening, so that the sky shows through the tower */
  const wall = (w, h, deep, y, out, turnY, hole) => {
    const s = new THREE.Shape()
    s.moveTo(-w / 2, 0)
    for (const [x, v] of [[w / 2, 0], [w / 2, h], [-w / 2, h]]) s.lineTo(x, v)
    if (hole) {
      const [a, b, from] = hole
      const p = new THREE.Path()
      p.moveTo(-a, from)
      p.lineTo(-a, from + b)
      p.absarc(0, from + b, a, Math.PI, 0, true)
      p.lineTo(a, from)
      s.holes.push(p)
    }
    put(new THREE.ExtrudeGeometry(s, { depth: deep, bevelEnabled: false, curveSegments: 7 }).translate(0, y, out - deep).rotateY(turnY), stone())
  }
  const storey = (w, h, deep, y, holes) => [0, 1, 2, 3].forEach((i) => wall(i % 2 ? w - deep * 2 : w, h, deep, y, w / 2, i * Math.PI / 2, holes[i]))
  const ledge = (w, y, h = 0.26) => put(new THREE.BoxGeometry(w, h, w).translate(0, y, 0), stone(1.12))
  storey(5.6, 5.2, 0.85, 0, [[0.72, 1.1, 1.5], null, [0.72, 1.1, 1.5], null])
  ledge(5.95, 5.25, 0.34)
  storey(4.3, 4, 0.7, 5.4, [[0.62, 1.5, 0.5], [0.62, 1.5, 0.5], [0.62, 1.5, 0.5], [0.62, 1.5, 0.5]])
  ledge(4.62, 9.45)
  storey(3.9, 2.9, 0.65, 9.55, [[0.52, 0.95, 0.6], [0.52, 0.95, 0.6], [0.52, 0.95, 0.6], [0.52, 0.95, 0.6]])
  ledge(4.2, 12.5)
  /* what is left of the dome, open on one side */
  const dome = new THREE.SphereGeometry(1.95, 14, 7, 0, TAU, 0, Math.PI / 2).scale(1, 1.12, 1).translate(0, 12.6, 0)
  const dp = dome.attributes.position
  for (let i = 0; i < dp.count; i++) { const cutoff = 14.1 + dp.getX(i) * 0.42 + (r() - 0.5) * 0.2; dp.setY(i, Math.min(dp.getY(i), cutoff)) }
  put(dome, stone(0.95))
  /* the stump of the church wall that leaned against it */
  const lean = new THREE.Shape()
  for (const [i, [x, y]] of [[0, 0], [7.6, 0], [7.2, 1.1], [6.1, 1.4], [5.6, 2.3], [4.4, 2.5], [3.9, 3.5], [2.2, 3.7], [1.6, 4.5], [0, 4.7]].entries()) lean[i ? 'lineTo' : 'moveTo'](x, y)
  put(new THREE.ExtrudeGeometry(lean, { depth: 1, bevelEnabled: false }).translate(2.7, 0, -2.4), stone(0.92))
  for (let i = 0; i < 15; i++) {
    const [a, d, k] = [r() * TAU, 3.7 + r() * 3.4, 0.35 + r() * 0.75]
    put(new THREE.BoxGeometry(k * 1.4, k, k).rotateX((r() - 0.5) * 0.7).rotateY(r() * 3).translate(Math.cos(a) * d, k * 0.25, Math.sin(a) * d), stone(0.8 + r() * 0.3))
  }
  /* ferns and creepers have moved in */
  const bush = (x, y, z, k) => {
    const g = new THREE.IcosahedronGeometry(k, 2)
    const p = g.attributes.position
    const tint = 0.75 + r() * 0.5
    for (let i = 0; i < p.count; i++) {
      const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)]
      const m = 0.72 + noise3(a * 4.5 + x * 7, b * 4.5 + y, c * 4.5 + z * 5) * 0.62
      p.setXYZ(i, a * m + x, b * m * 0.8 + y, c * m + z)
    }
    g.computeVertexNormals()
    g.attributes.uv.array.fill(0.004)
    put(g, (c, px, py) => c.setRGB(0.42, 0.8, 0.16).multiplyScalar(tint * (0.55 + 0.75 * smooth(-k, k, py - y))))
  }
  for (let i = 0; i < 16; i++) { const a = r() * TAU; bush(Math.cos(a) * (1.2 + r() * 0.8), 12.9 + r() * 1.3 + Math.cos(a) * 0.35, Math.sin(a) * (1.2 + r() * 0.8), 0.42 + r() * 0.42) }
  for (let i = 0; i < 9; i++) { const a = r() * TAU; const s = 2.45 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); bush(Math.cos(a) * s, 5.55 + r() * 0.25, Math.sin(a) * s, 0.34 + r() * 0.34) }
  for (let i = 0; i < 7; i++) bush(2.9 + r() * 5, 0.5 + r() * 3.2 * (1 - i / 9), -1.8 + r() * 0.9, 0.4 + r() * 0.4)
  for (let i = 0; i < 9; i++) { const a = r() * TAU; bush(Math.cos(a) * 3.6, 0.2, Math.sin(a) * 3.6, 0.5 + r() * 0.5) }
  parts.forEach((g) => { for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k) })
  RUIN.geo = mergeGeometries(parts)
  RUIN.geo.computeBoundingSphere()
  RUIN.mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: canvasTexture(512, 512, (c, w, h) => {
    /* rough courses of dark volcanic stone; the very first pixels stay white for the leaves */
    c.fillStyle = '#5d564c'
    c.fillRect(0, 0, w, h)
    const rows = 11
    for (let j = 0; j < rows; j++) {
      const y = (j / rows) * h
      let x = -r() * 60
      while (x < w) {
        const long = 30 + r() * 62
        const v = 96 + r() * 74
        c.fillStyle = `rgb(${v | 0},${(v * 0.965) | 0},${(v * 0.9) | 0})`
        c.beginPath()
        c.roundRect(x + 2, y + 2 + r() * 2, long - 4, h / rows - 5, 5)
        c.fill()
        c.fillStyle = 'rgba(255,248,230,.16)'
        c.fillRect(x + 5, y + 4, long - 11, 3)
        c.fillStyle = 'rgba(20,14,8,.24)'
        c.fillRect(x + 4, y + h / rows - 9, long - 9, 4)
        x += long
      }
    }
    for (let i = 0; i < 2600; i++) { c.fillStyle = r() > 0.5 ? 'rgba(30,24,18,.2)' : 'rgba(240,232,214,.16)'; const k = 1 + r() * 3.4; c.fillRect(r() * w, r() * h, k, k) }
    for (let i = 0; i < 26; i++) {
      const [x, y, k] = [r() * w, r() * h, 14 + r() * 40]
      const g = c.createRadialGradient(x, y, 0, x, y, k)
      const tone = i % 3 ? '62,74,30' : '26,22,18'
      g.addColorStop(0, `rgba(${tone},.4)`)
      g.addColorStop(1, `rgba(${tone},0)`)
      c.fillStyle = g
      c.fillRect(x - k, y - k, k * 2, k * 2)
    }
    c.fillStyle = '#ffffff'
    c.fillRect(0, h - 10, 10, 10)
  }) })
  RUIN.mat.map.wrapS = RUIN.mat.map.wrapT = THREE.RepeatWrapping
  const uv = RUIN.geo.attributes.uv
  /* walls are measured in metres: one picture covers four and a half */
  for (let i = 0; i < uv.count; i++) if (uv.getX(i) !== 0.004 && Math.max(Math.abs(uv.getX(i)), Math.abs(uv.getY(i))) > 0) uv.setXY(i, uv.getX(i) / 4.5 + 0.1, uv.getY(i) / 4.5 + 0.1)
  return RUIN
}

/* ---------- mountains: an eroded range, lit and shadowed, unrolled into a panorama ---------- */

const PEAK_LOW = -0.25
const PEAK_HIGH = 0.42

/* Mayon: the most even cone there is. It stands a little to one side, so that the whole of it can be seen. */
const VOLCANO = { x: 205, z: -865, high: 262, foot: 720 }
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
      float hills = -96. + rise*(64.+150.*swell*swell+pow(max(a,0.),1.35)*(34.+30.*swell));
      /* the volcano: a smooth curve from a small crater down to a very wide skirt, combed by shallow gullies */
      vec2 q = w-vec2(${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)}); float far = length(q), k = max(0., 1.-far/${VOLCANO.foot.toFixed(1)});
      float ang = atan(q.y,q.x), gully = (noised(vec2(ang*15., far*.004)).x-.5)*13. + (noised(vec2(ang*41., far*.009+3.)).x-.5)*5.;
      float cone = -96. + ${(VOLCANO.high + 96).toFixed(1)}*(pow(k,2.12)-.05*smoothstep(.962,.985,k)) + gully*smoothstep(.02,.4,k)*smoothstep(1.,.82,k) + (noised(vec2(ang*3.,5.)).x-.5)*9.*smoothstep(.93,.97,k);
      return max(mix(hills, -96., smoothstep(.12,.34,k)), cone); }`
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
        vec3 rock = mix(vec3(.13,.075,.05), vec3(.33,.2,.12), strata*.65+fine*.35);
        /* ash and old lava round the crater */
        float ash = smoothstep(120.,215.,h+(grain-.5)*70.);
        rock = mix(rock, mix(vec3(.075,.06,.055), vec3(.2,.155,.135), strata*.45+fine*.55), ash);
        vec3 col = rock;
        float meadow = smoothstep(232.,140.,h+(grain-.5)*90.)*smoothstep(.26,.5,n.y);
        col = mix(col, mix(vec3(.06,.13,.02), vec3(.17,.25,.05), fine), meadow*.92);
        float wood = smoothstep(150.,40., h+(grain-.5)*80.)*smoothstep(.3,.5,n.y)*smoothstep(.34,.62,noised(w*1.3).x+noised(w*.05).x*.35);
        col = mix(col, vec3(.026,.07,.022), wood*.8);
        /* Mayon wears ash and old lava above, pale tongues of it running down between the ridges, and forest below */
        vec2 q = w-vec2(${VOLCANO.x.toFixed(1)}, ${VOLCANO.z.toFixed(1)}); float far = length(q), k = max(0., 1.-far/${VOLCANO.foot.toFixed(1)}), ang = atan(q.y,q.x);
        if (k > .13) {
          /* streams of ash wander as they run down, and split */
          ang += (noised(q*.013).x-.5)*.34 + (noised(q*.045+9.).x-.5)*.11;
          float run = noised(vec2(ang*7., far*.006)).x, thin = mix(noised(vec2(ang*30., far*.022)).x, noised(q*.11).x, .45);
          vec3 stone = mix(vec3(.115,.125,.15), vec3(.23,.235,.265), thin*.6+fine*.4);
          stone = mix(stone, vec3(.36,.35,.36), smoothstep(.54,.76,run)*(.3+.7*thin)*smoothstep(.98,.8,k)*smoothstep(.3,.55,k)*.85);
          stone = mix(stone, vec3(.2,.135,.11), smoothstep(.86,.97,k)*.7);
          vec3 green = mix(vec3(.05,.105,.035), vec3(.125,.2,.06), fine*.6+thin*.4);
          float line = .56+(thin-.5)*.16+(grain-.5)*.12-smoothstep(.56,.74,run)*.17;
          col = mix(green, stone, smoothstep(line-.07, line+.07, k));
        }
        float sun = max(dot(n,L),0.)*shade;
        vec3 lit = col*(vec3(2.05,1.72,1.32)*sun + mix(vec3(.3,.22,.18),vec3(.42,.5,.66),n.y*.5+.5)*.95);
        float r = length(w);
        float haze = 1.-exp(-max(r-330.,0.)*.0011); haze = mix(haze, 1., smoothstep(70.,-55.,h)*.96);
        gl_FragColor = vec4(mix(lit, uFog, clamp(haze,0.,1.)), 1.); }`,
  })
  const scene = new THREE.Scene()
  const mesh = new THREE.Mesh(geo, mat)
  mesh.frustumCulled = false
  scene.add(mesh)
  const w = Math.min(pick(6144, 3072, 2048), renderer.capabilities.maxTextureSize)
  const out = bakeTexture(renderer, w, Math.round(w * 0.125), scene, new THREE.Camera(), { srgb: true, samples: pick(4, 2, 0), clear: '#c9ae8c' })
  geo.dispose()
  mat.dispose()
  return out
}

/* ---------- ground: normals for the ridden trail (rg) and for turf (ba), and a second sheet with
   their colouring: soil grit (r), blades of grass (g), pebbles (b) and, in the last channel, the shade of
   each pebble, or how deep a crack in the clay is ---------- */

const SOIL_TILE = 12

const SOIL_PX = pick(1536, 1024, 512)
const SOIL_GLSL = `varying vec2 vP;
    float hash21(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
    float tn(vec2 p, vec2 per){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      float a = hash21(mod(i,per)), b = hash21(mod(i+vec2(1,0),per)), c = hash21(mod(i+vec2(0,1),per)), d = hash21(mod(i+vec2(1,1),per));
      return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
    float n(vec2 p, float x, float y){ return tn(p*vec2(x,y), vec2(x,y)); }
    /* scattered stones: how far inside the nearest one, 0 outside */
    vec2 stones(vec2 p, float per, float share){ vec2 q = p*per, i = floor(q); float best = 0., tone = 0.;
      for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = i+vec2(x,y), k = mod(c,vec2(per)); float h = hash21(k+7.); if (h > share) continue;
        vec2 at = c+.2+.6*vec2(hash21(k+31.), hash21(k+57.)); vec2 d = (q-at)*vec2(1.,.75+.5*hash21(k+83.)); float w = 1.-length(d)/(.16+.3*h/share); if (w > best) { best = w; tone = hash21(k+113.); } }
      return vec2(min(best,1.), tone); }
    /* sun-baked clay: the gaps between crooked plates, only where the ground has dried out */
    float cracks(vec2 p, float per){ vec2 q = p*per+vec2(n(p,24.,24.),n(p+.5,24.,24.))*.8, i = floor(q); float a = 9., b = 9.;
      for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = i+vec2(x,y), k = mod(c,vec2(per)); float d = length(q-c-.15-.7*vec2(hash21(k+3.), hash21(k+41.))); if (d < a) { b = a; a = d; } else b = min(b, d); }
      return smoothstep(.055,.0,b-a)*smoothstep(.56,.74,n(p+.21,4.,3.)*.65+n(p+.6,11.,9.)*.35)*(.45+.55*n(p,33.,31.)); }
    /* dead needles and bits of bark, thin strokes lying every way */
    float litter(vec2 p, float per){ vec2 q = p*per, i = floor(q); float best = 0.;
      for (int y = -1; y < 2; y++) for (int x = -1; x < 2; x++) { vec2 c = i+vec2(x,y), k = mod(c,vec2(per)); float t = hash21(k+19.)*6.283; vec2 d = q-c-vec2(hash21(k+5.), hash21(k+23.)); d = mat2(cos(t),sin(t),-sin(t),cos(t))*d;
        best = max(best, smoothstep(.07,.03,abs(d.y))*smoothstep(.62,.5,abs(d.x))); }
      return best; }
    /* a tyre rut: two shoulders and the print of the knobs */
    float rut(vec2 p, float at, float phase){ float x = at+.055*sin(6.28318*(p.y+phase))+.02*sin(6.28318*(2.*p.y+phase*3.));
      float d = (fract(p.x-x+.5)-.5)*${SOIL_TILE}., a = abs(d), inside = smoothstep(.17,.1,a);
      float knobs = step(.45, fract(p.y*72.+step(0.,d)*.5))*smoothstep(.13,.1,a)*smoothstep(.015,.035,a);
      return -inside*.07+knobs*.03+smoothstep(.12,0.,abs(a-.21))*.04; }
    float blades(vec2 p){ vec2 q = p+vec2(n(p,9.,9.),n(p+.5,9.,9.))*.03; return n(q,190.,46.)*.5+n(q+.3,120.,150.)*.3+n(q,260.,90.)*.2; }`

function bakeSoil(renderer) {
  const draw = (body) => {
    const pass = screenPass(`${SOIL_GLSL} void main(){ ${body} }`)
    const out = bakeTexture(renderer, SOIL_PX, SOIL_PX, pass.scene, pass.camera, { repeat: true, anisotropy: 4 })
    pass.dispose()
    return out
  }
  /* rg: height of the trail and of the turf */
  const shape = screenPass(`${SOIL_GLSL} void main(){ vec2 p = vP; float worn = smoothstep(.4,.66, n(p,5.,3.)*.6+n(p+.37,13.,9.)*.4);
    float trail = n(p,11.,7.)*.12 + n(p,26.,40.)*.045 + n(p,70.,64.)*.03*(.4+worn) + n(p,190.,180.)*.014
      + sqrt(stones(p,52.,.16).x)*.04 + sqrt(stones(p+.4,21.,.06).x)*.085 + sqrt(stones(p+.7,120.,.2).x)*.014 - cracks(p,54.)*.03
      + rut(p,.12,.1)+rut(p,.31,.55)+rut(p,.55,.3)+rut(p,.8,.8);
    float turf = n(p,6.,6.)*.36 + n(p,22.,24.)*.16 + blades(p)*.075 + sqrt(stones(p+.2,17.,.08).x)*.12 + litter(p,46.)*.02;
    gl_FragColor = vec4(trail, turf, 0., 1.); }`)
  const height = bakeTexture(renderer, SOIL_PX, SOIL_PX, shape.scene, shape.camera, { repeat: true, type: renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType })
  shape.dispose()
  const slope = screenPass(`uniform sampler2D uHigh; varying vec2 vP; void main(){ float e = 1./${SOIL_PX}.; vec2 x = vec2(e,0.), y = vec2(0.,e);
    vec4 d = vec4(textureLod(uHigh,vP+x,0.).rg-textureLod(uHigh,vP-x,0.).rg, textureLod(uHigh,vP+y,0.).rg-textureLod(uHigh,vP-y,0.).rg)/(2.*e*${SOIL_TILE}.);
    gl_FragColor = clamp(d.xzyw*.5,-.5,.5)+.5; }`, { uHigh: { value: height.texture } })
  const relief = bakeTexture(renderer, SOIL_PX, SOIL_PX, slope.scene, slope.camera, { repeat: true })
  slope.dispose()
  height.dispose()
  return {
    relief,
    grain: draw(`float rut4 = min(min(rut(vP,.12,.1),rut(vP,.31,.55)),min(rut(vP,.55,.3),rut(vP,.8,.8)));
      float soil = n(vP,5.,4.)*.3 + n(vP,16.,13.)*.2 + n(vP,60.,54.)*.22 + n(vP,200.,190.)*.28 + rut4*2.2;
      float grass = mix(.75*blades(vP)+.35*n(vP,24.,26.), .92, litter(vP,46.)*.55);
      vec2 a = stones(vP+.4,21.,.06), b = stones(vP,52.,.16); float big = smoothstep(0.,.14,a.x), small = smoothstep(.0,.25,b.x)*.85;
      gl_FragColor = vec4(soil, grass, max(small, big), big > .05 ? a.y : small > .05 ? b.y : 1.-cracks(vP,54.));`),
  }
}

function groundMaterial({ relief, grain }) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRelief = { value: relief.texture }
    sh.uniforms.uGrain = { value: grain.texture }
    sh.uniforms.uTime = FUR_TIME
    sh.uniforms.uWet = SKY.wet
    sh.uniforms.uRain = SKY.rain
    sh.uniforms.uTone = SKY.tone
    sh.uniforms.uFlash = SKY.flash
    /* aCover = [ridden trail, bare rock]; whatever is neither is grass */
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSide; attribute vec2 aCover; varying vec3 vSide; varying vec3 vPlace; varying vec2 vSoil; varying vec2 vCover;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSide = normalMatrix*aSide; vPlace = position; vSoil = uv; vCover = aCover;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWet; uniform float uRain; uniform vec3 uTone; uniform float uFlash; float pool = 0.; vec2 rings = vec2(0.);\nuniform sampler2D uRelief; uniform sampler2D uGrain; varying vec3 vSide; varying vec3 vPlace; varying vec2 vSoil; varying vec2 vCover;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        /* walls take their texture along the face, everything else from above */
        vec2 lay = vCover.y > .5 ? vec2(vSoil.y, vPlace.y/${SOIL_TILE}.) : vSoil;
        vec4 grit = texture2D(uGrain, lay); vec3 wide = texture2D(uGrain, lay*.137+.31).rgb;
        /* right under the camera a finer grain takes over, so the soil never turns into a blur */
        float closeUp = smoothstep(17., 5., vViewPosition.z);
        float dust = closeUp > 0. ? (texture2D(uGrain, lay*4.7+.17).r-.5)*closeUp : 0.;
        /* grass creeps over the edge of the trail in tufts, and rock breaks through it in patches */
        float path = smoothstep(.36, .6, vCover.x + (grit.g-.5)*.5 + (wide.g-.5)*.7);
        float bare = smoothstep(.4, .6, vCover.y + (wide.r-.5)*.9);
        vec3 soil = diffuseColor.rgb*(.5 + grit.r*1.04 + (wide.r-.5)*.75 + dust*.8);
        /* damp hollows are darker and redder, high spots are bleached and dusty */
        soil *= mix(vec3(.66,.58,.54), vec3(1.), smoothstep(.3,.5,wide.r+(grit.r-.5)*.3));
        soil = mix(soil, vec3(.36,.225,.13)*(.55+.9*grit.r+dust), smoothstep(.54,.74,wide.r+(grit.r-.5)*.25)*.55);
        float plate = 1.-step(.08, grit.b);
        soil *= 1.-(1.-grit.a)*plate*.6;
        /* pebbles: grey granite, red sandstone and pale quartz */
        vec3 pebble = mix(vec3(.17,.15,.135), vec3(.33,.17,.095), smoothstep(.25,.5,grit.a)); pebble = mix(pebble, vec3(.46,.38,.29), smoothstep(.62,.9,grit.a));
        soil = mix(soil, pebble*(.55+.75*grit.r+dust), grit.b*.82);
        vec3 grass = diffuseColor.rgb*(.17 + grit.g*1.4 + dust*.35)*(.7+wide.g*.6);
        grass = mix(grass, vec3(.42,.34,.1)*(.4+grit.g), smoothstep(.5,.76,wide.r)*.6); grass *= vec3(1.02,.89,1.12);
        /* bare humus with rust-coloured needles shows through where the turf is thin, and all along its edge */
        float thin = max(smoothstep(.5,.3,wide.g+(grit.g-.5)*.35), smoothstep(.95,.62,path)*smoothstep(.0,.34,path));
        grass = mix(grass, mix(vec3(.055,.034,.018), vec3(.3,.15,.055), smoothstep(.5,.9,grit.g))*(.6+grit.r*.8), thin*.8);
        /* sandstone in level beds */
        float bed = vPlace.y*.62 + wide.r*3.2, layer = .5+.5*sin(bed*1.9+sin(bed*.61)*2.2);
        vec3 stone = mix(vec3(.2,.085,.045), vec3(.55,.31,.18), layer*.75+grit.r*.25)*(.45+grit.r*.95);
        diffuseColor.rgb = mix(mix(grass, soil, path), stone, bare);
        if (uWet > 0.) {
          pool = smoothstep(.45-.12*(1.-uWet), .27-.12*(1.-uWet), wide.r+(grit.r-.5)*.05+grit.b*.1)*path*(1.-bare)*smoothstep(80.,45.,vViewPosition.z);
          diffuseColor.rgb *= mix(1., mix(.78,.56,path), uWet);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.085,.05,.03), pool*.72);
          float close = smoothstep(34., 12., vViewPosition.z)*uRain;
          if (close > 0.) for (int i = 0; i < 2; i++) {
            /* each drop opens one ring and is gone */
            vec2 q = vPlace.xz*(1.5+float(i)*.7)+float(i)*3.7, c = floor(q); vec3 h = fract(vec3(c.xyx)*vec3(.1031,.1030,.0973)); h += dot(h, h.yzx+33.33);
            float t = uTime*1.5+fract((h.x+h.y)*h.z), age = fract(t); vec2 o = fract(vec2((h.x+h.z)*h.y, (h.y+h.z)*h.x)+floor(t)*vec2(.37,.61))*.5+.25;
            vec2 d = fract(q)-o; float l = length(d)+1e-4, w = (l-age*.24)*34.;
            rings += d/l*sin(w)*exp(-w*w*.12)*(1.-age)*close;
          }
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (uWet > 0.) {
          /* a film of water everywhere, a mirror in the puddles */
          float graze = 1.-max(dot(normal, normalize(vViewPosition)), 0.), film = pow(graze, 4.);
          reflectedLight.directDiffuse += (uTone*1.05+vec3(.45,.5,.6)*uFlash)*(film*(.16*path+.03)*uWet*(1.-bare) + pool*(.1+.62*pow(graze, 2.6)) + pool*(rings.x+rings.y)*.35);
        }`)
      .replace('#include <normal_fragment_maps>', `
        vec3 flat_ = normal;
        vec4 near = texture2D(uRelief, lay), away = texture2D(uRelief, lay*.173+.31);
        vec2 slope = (mix(near.zw, near.xy, path)-.5)*2. + (away.zw-.5)*mix(1.5,.8,path);
        vec3 side = normalize(vSide-normal*dot(vSide,normal)), along = cross(normal, side);
        normal = normalize(normal - (side*slope.x + along*slope.y)*(1.05+bare*.4) + vec3(0.,(layer-.5)*.55*bare,0.));
        if (uWet > 0.) normal = normalize(mix(normal, flat_, pool*.94) + (side*rings.x+along*rings.y)*(.12+pool*.3));`)
  }
  return m
}

/* ---------- conifers ---------- */

const LOOKS_PX = pick(512, 384, 256)
const TREE_H = 7.4
const TREE_W = 5.4

/* One sheet for everything that grows: ringed trunk along the bottom, above it a coconut frond, a banana leaf and
   a spray of broad leaves, each lying on its side with the stem on the left. */
const LEAF = { frond: [0.248, 0.122], banana: [0.502, 0.112], spray: [0.81, 0.17] }
function leafTexture() {
  return canvasTexture(1024, 1024, (c, w) => {
    const r = seeded(515)
    const stroke = (color, wide, ...p) => {
      c.strokeStyle = color
      c.lineWidth = wide
      c.beginPath()
      c.moveTo(p[0], p[1])
      c.quadraticCurveTo(p[2], p[3], p[4], p[5])
      c.stroke()
    }
    /* frond: a hundred narrow leaflets a side, folded back along the rib */
    c.lineCap = 'round'
    for (const pass of [0, 1]) for (let i = 0; i < 104; i++) for (const side of [-1, 1]) {
      const t = (i + r() * 0.5) / 104
      const x = 30 + t * 930
      const long = 122 * Math.pow(Math.sin(Math.PI * (0.16 + 0.8 * t)), 0.6) * (0.86 + r() * 0.14)
      const back = 34 + 70 * t
      const g = 92 + r() * 66 + pass * 22
      stroke(r() < 0.05 ? '#a88f3c' : `rgb(${g * 0.62 | 0},${g | 0},${g * 0.2 | 0})`, pass ? 4.5 : 9, x, 770, x + back * 0.35, 770 + side * long * 0.6, Math.min(1016, x + back), 770 + side * long)
    }
    stroke('#b9b45a', 9, 0, 770, 500, 770, 985, 770)
    stroke('#8a8a3a', 3, 0, 774, 500, 774, 985, 773)
    /* banana: one wide blade with parallel veins, torn at the edge by the wind */
    const edge = (t) => 108 * Math.pow(Math.sin(Math.PI * Math.pow(0.03 + 0.96 * t, 0.86)), 0.42)
    const leaf = c.createLinearGradient(0, 398, 0, 622)
    for (const [at, color] of [[0, '#5f9a24'], [0.42, '#86bd38'], [0.5, '#d4de8a'], [0.58, '#7fb733'], [1, '#568f20']]) leaf.addColorStop(at, color)
    c.fillStyle = leaf
    c.beginPath()
    c.moveTo(20, 510)
    for (let i = 0; i <= 90; i++) c.lineTo(20 + i * 11, 510 - edge(i / 90))
    for (let i = 90; i >= 0; i--) c.lineTo(20 + i * 11, 510 + edge(i / 90))
    c.fill()
    for (let i = 0; i < 230; i++) {
      const x = 30 + r() * 970
      const side = r() > 0.5 ? 1 : -1
      stroke(r() > 0.5 ? 'rgba(40,86,16,.34)' : 'rgba(196,226,120,.3)', 1.4 + r() * 1.6, x, 510, x + 14, 510 + side * 55, x + 26, 510 + side * 110)
    }
    c.globalCompositeOperation = 'destination-out'
    for (let i = 0; i < 26; i++) {
      const x = 90 + r() * 860
      const side = r() > 0.5 ? 1 : -1
      const deep = 40 + r() * 52
      c.beginPath()
      c.moveTo(x + 24, 510 + side * 116)
      c.lineTo(x + 24 - deep * 0.2, 510 + side * (112 - deep))
      c.lineTo(x + 36 + r() * 10, 510 + side * 116)
      c.fill()
    }
    c.globalCompositeOperation = 'source-over'
    stroke('#dfe6a0', 9, 0, 510, 500, 510, 1000, 510)
    /* spray: glossy pointed leaves crowding round a few twigs */
    for (let i = 0; i < 330; i++) {
      const t = Math.sqrt(r())
      const a = (r() - 0.5) * 2.1
      const x = 130 + Math.cos(a) * t * 760
      const y = clamp(195 + Math.sin(a) * t * 200, 44, 346)
      const turn = a * 0.8 + (r() - 0.5) * 1.5
      const g = 70 + r() * 88
      const long = 40 + r() * 34
      c.save()
      c.translate(x, y)
      c.rotate(turn)
      c.fillStyle = r() < 0.05 ? '#a0803a' : `rgb(${g * 0.62 | 0},${g | 0},${g * 0.26 | 0})`
      c.beginPath()
      c.moveTo(-long, 0)
      c.quadraticCurveTo(0, -17, long, 0)
      c.quadraticCurveTo(0, 17, -long, 0)
      c.fill()
      c.strokeStyle = 'rgba(214,232,150,.45)'
      c.lineWidth = 1.6
      c.beginPath()
      c.moveTo(-long, 0)
      c.lineTo(long, 0)
      c.stroke()
      c.restore()
    }
    /* trunk: pale grey with the scars old fronds leave behind */
    c.fillStyle = '#8f8270'
    c.fillRect(0, 922, w, 102)
    for (let x = 0; x < w; x += 15 + r() * 9) {
      c.fillStyle = 'rgba(52,42,32,.62)'
      c.fillRect(x, 922, 3 + r() * 3, 102)
      c.fillStyle = 'rgba(214,204,184,.34)'
      c.fillRect(x + 6, 922, 5, 102)
    }
    for (let i = 0; i < 900; i++) {
      c.fillStyle = ['rgba(60,48,38,.3)', 'rgba(196,186,166,.26)', 'rgba(104,112,74,.24)'][i % 3]
      c.fillRect(r() * w, 922 + r() * 100, 6 + r() * 26, 1.5 + r() * 2)
    }
  })
}

/* Builds a plant from trunks, leaves that bend under their own weight, and nuts. */
function sprout(seed) {
  const r = seeded(seed)
  const pos = []
  const nor = []
  const uv = []
  const col = []
  const idx = []
  const put = (x, y, z, u, v, shade, nx, ny, nz, tint = [1, 1, 1]) => {
    pos.push(x, y, z)
    const l = Math.hypot(nx, ny, nz) || 1
    nor.push(nx / l, ny / l, nz / l)
    uv.push(u, v)
    col.push(shade * tint[0], shade * tint[1], shade * tint[2])
    return pos.length / 3 - 1
  }
  return {
    r,
    /* spine(t) gives the middle of the trunk, girth(t) its radius */
    trunk(spine, girth, tint, rows = 8, N = 8, wrap = 3) {
      const first = pos.length / 3
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU
        const t = j / rows
        const [x, y, z] = spine(t)
        put(x + Math.cos(a) * girth(t), y, z + Math.sin(a) * girth(t), t * wrap, 0.012 + (i / N) * 0.072, lerp(0.72, 1.02, t), Math.cos(a), 0.12, Math.sin(a), tint)
        if (j < rows && i < N) {
          const k = first + j * (N + 1) + i
          idx.push(k, k + N + 1, k + 1, k + 1, k + N + 1, k + N + 2)
        }
      }
    },
    /* a leaf leaving at angle el above the horizon and curving down by bend on the way */
    leaf([x, y, z], a, el, bend, len, wide, fold, [mid, half], tint, { n = 5, roll = 0, from = 0.7, to = 1.2 } = {}) {
      const [ca, sa] = [Math.cos(a), Math.sin(a)]
      const first = pos.length / 3
      let out = 0
      let up = 0
      for (let i = 0; i <= n; i++) {
        const u = i / n
        const e = el - bend * u * u
        const w = wide * (u < 0.04 ? 0.7 : 1)
        for (const side of [-1, 0, 1]) {
          const h = -Math.abs(side) * w * fold + side * w * roll
          put(x + ca * (out - Math.sin(e) * h) - sa * side * w, y + up + Math.cos(e) * h, z + sa * (out - Math.sin(e) * h) + ca * side * w,
            0.012 + u * 0.975, mid + side * half, lerp(from, to, u), ca * 0.5 - sa * side * 0.45, 0.85, sa * 0.5 + ca * side * 0.45, tint)
        }
        out += (Math.cos(e) * len) / n
        up += (Math.sin(e) * len) / n
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
        const k = first + i * 3 + j
        idx.push(k, k + 1, k + 3, k + 1, k + 4, k + 3)
      }
    },
    nut(x, y, z, k, tint) {
      const g = new THREE.IcosahedronGeometry(k, 1)
      const p = g.attributes.position
      for (let i = 0; i < p.count; i++) idx.push(put(x + p.getX(i), y + p.getY(i) * 1.2, z + p.getZ(i), 0.5, 0.05, 0.9 + (p.getY(i) / k) * 0.35, p.getX(i), p.getY(i), p.getZ(i), tint))
    },
    done() {
      const g = new THREE.BufferGeometry()
      for (const [name, list, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, n))
      g.setIndex(idx)
      return g
    },
  }
}

/* a coconut palm: ringed trunk swung by the wind, a full crown and a bunch of nuts */
function palm(seed, lean, high) {
  const p = sprout(seed)
  const { r } = p
  const spine = (t) => [lean * Math.pow(t, 1.7), t * high - 0.3, lean * 0.3 * Math.sin(t * 3)]
  p.trunk(spine, (t) => (t === 0 ? 0.25 : t < 0.2 ? 0.165 : lerp(0.14, 0.085, t)), [1, 0.98, 0.94], 9, 8, 4)
  const [x, y, z] = spine(1)
  const n = 23
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1)
    const own = 0.9 + r() * 0.24
    /* the oldest fronds hang down and turn to straw */
    const tint = i < 2 ? [1.75, 1.05, 0.95] : [own * lerp(1.1, 0.95, t), own, own]
    p.leaf([x, y + 0.02, z], i * 2.4 + r() * 0.3, lerp(-0.42, 1.28, Math.pow(t, 0.8)) + (r() - 0.5) * 0.16, lerp(0.95, 1.75, t), 2.15 + r() * 0.5, 0.36, 0.55, LEAF.frond, tint, { n: 6, roll: (r() - 0.5) * 0.5 })
  }
  for (let i = 0; i < 8; i++) {
    const a = i * 0.8 + r() * 0.4
    p.nut(x + Math.cos(a) * 0.2, y - 0.14 - r() * 0.16, z + Math.sin(a) * 0.2, 0.115, i % 3 ? [0.95, 1.15, 0.34] : [1.5, 0.92, 0.3])
  }
  return p.done()
}
/* a mango tree: short trunk, forking boughs, a dense round crown */
function mango(seed) {
  const p = sprout(seed)
  const { r } = p
  p.trunk((t) => [Math.sin(t * 2) * 0.12, t * 3.6 - 0.3, 0], (t) => (t === 0 ? 0.42 : lerp(0.27, 0.14, t)), [0.7, 0.6, 0.5], 5, 9, 1)
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05
    const y = 1.7 + (i % 3) * 0.42
    p.trunk((t) => [Math.cos(a) * t * 1.5, y + t * 1.7, Math.sin(a) * t * 1.5], (t) => lerp(0.11, 0.04, t), [0.66, 0.57, 0.48], 2, 5, 1)
  }
  for (let i = 0; i < 128; i++) {
    const up = 1 - ((i + 0.5) / 128) * 1.55
    const a = i * 2.39996
    const flat = Math.sqrt(Math.max(0, 1 - up * up))
    const k = 0.78 + noise3(Math.cos(a) * flat * 2 + 9, up * 2 + seed, Math.sin(a) * flat * 2) * 0.42
    const own = 0.72 + r() * 0.42
    p.leaf([Math.cos(a) * flat * 1.72 * k, 4.55 + up * 1.85 * k, Math.sin(a) * flat * 1.72 * k], a + (r() - 0.5) * 1.2, up * 0.9 + (r() - 0.5) * 0.7, 0.75, 1.05, 0.46, 0.28, LEAF.spray, [own, own, own * 0.9], { n: 2, roll: (r() - 0.5) * 1.3, from: lerp(0.42, 0.8, up * 0.5 + 0.5), to: lerp(0.72, 1.3, up * 0.5 + 0.5) })
  }
  return p.done()
}
/* a clump of banana plants */
function banana(seed) {
  const p = sprout(seed)
  const { r } = p
  for (const [bx, bz, high] of [[0, 0, 2.7], [0.55, 0.35, 2], [-0.42, 0.48, 1.5]]) {
    const tip = [bx * 1.5, high, bz * 1.5]
    p.trunk((t) => [lerp(bx, tip[0], t), t * high - 0.2, lerp(bz, tip[2], t)], (t) => lerp(0.17, 0.08, t), [0.92, 1.12, 0.56], 3, 7, 1)
    for (let i = 0; i < 9; i++) {
      const old = i < 1
      p.leaf(tip, i * 2.4 + bx * 5, lerp(0.05, 1.35, i / 8), lerp(1.2, 1.5, r()), high * (0.72 + r() * 0.16), 0.36, 0.3, LEAF.banana, old ? [1.5, 0.95, 0.7] : [0.95 + r() * 0.2, 1, 0.9], { n: 6, roll: (r() - 0.5) * 0.7, from: 0.8, to: 1.12 })
    }
  }
  return p.done()
}
/* a stand of bamboo arching out in every direction */
function bamboo(seed) {
  const p = sprout(seed)
  const { r } = p
  for (let i = 0; i < 17; i++) {
    const a = i * 2.4
    const base = 0.1 + r() * 0.42
    const reach = 0.5 + r() * 1.5
    const high = 5.2 + r() * 1.9
    const at = (t) => [Math.cos(a) * (base + reach * t * t * t), t * high * (1 - 0.1 * t * t) - 0.2, Math.sin(a) * (base + reach * t * t * t)]
    p.trunk(at, (t) => lerp(0.05, 0.014, t), [0.92 + r() * 0.3, 1.2, 0.46], 6, 5, 2)
    for (let k = 0; k < 7; k++) {
      const t = 0.42 + k * 0.095
      const own = 0.95 + r() * 0.35
      p.leaf(at(t), a + (r() - 0.5) * 3, 0.2 + r() * 0.4, 1.1, 0.95 + r() * 0.3, 0.3, 0.3, LEAF.spray, [own * 1.15, own * 1.1, own * 0.7], { n: 2, roll: (r() - 0.5) * 1.2 })
    }
  }
  return p.done()
}

const UNDERSIDE = 'if (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03,.06,.014), .42);'
const DITHER = 'float dither = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715))));'
const FOLIAGE_NORMAL = 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'

/* no two trees are quite the same green: each takes a tint from where it stands */
const TREE_TINT = 'vec3 treeTint(vec2 p){ vec3 q = fract(vec3(p.xyx)*.137); q += dot(q,q.yzx+19.19); vec2 h = fract((q.xx+q.yz)*q.zy); return mix(vec3(.74,.86,.92), vec3(1.2,1.1,.78), h.x)*(.86+.3*h.y); }'
/* sunlight coming through the leaves when the sun is behind them */
const SHINE = `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
        { float back = pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.), 3.); reflectedLight.directDiffuse += diffuseColor.rgb*vec3(1.05,1.15,.45)*back*.5; }
        #endif`
const TREE_KINDS = 5
/* what grows at a spot: groves of one kind rather than an even mix */
const species = (u, v, r) => {
  const grove = noise3(u * 0.013, v * 0.02, 31) + (r - 0.5) * 0.34
  return grove > 0.62 ? 2 : grove > 0.57 ? 3 : grove > 0.47 ? 0 : grove > 0.36 ? 1 : grove > 0.27 ? 4 : 3
}

/* Five sculpted plants up close; beyond that, camera-facing pictures of the same trees, lit with stored normals. */
function treeKit(renderer) {
  const map = leafTexture()
  map.wrapS = THREE.RepeatWrapping
  const shapes = [palm(21, 0.55, 5.6), palm(88, -0.95, 5.9), mango(35), banana(62), bamboo(17)]
  const near = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.45, alphaToCoverage: true })
  near.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = FUR_TIME
    sh.uniforms.uGust = SKY.gust
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float iGone; varying float vGone; varying vec3 vTint; uniform float uTime; uniform float uGust;\n' + TREE_TINT)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vGone = iGone;
        #ifdef USE_INSTANCING
          vTint = treeTint(instanceMatrix[3].xz);
        #else
          vTint = vec3(1.);
        #endif
        float bend = (length(position.xz)*.012+position.y*.004)*(1.+uGust*2.4);
        transformed.y += sin(uTime*1.7+position.x*2.+position.z*3.)*bend; transformed.x += sin(uTime*1.1+position.y*.6)*bend + uGust*position.y*(.05+.03*sin(uTime*2.3+position.x*.4));`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGone; varying vec3 vTint;')
      .replace('#include <map_fragment>', `${DITHER} if (dither < vGone) discard;\n#include <map_fragment>\n${UNDERSIDE}\nif (vMapUv.y > .11) diffuseColor.rgb *= vTint;`)
      .replace('#include <lights_fragment_end>', SHINE)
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
  const looksN = TREE_KINDS * 2
  for (let i = 0; i < looksN; i++) {
    const m = new THREE.Mesh(shapes[i % TREE_KINDS], paint)
    m.position.x = (i + 0.5) * TREE_W
    m.rotation.y = i * 1.9
    scene.add(m)
  }
  const cam = new THREE.OrthographicCamera(0, TREE_W * looksN, TREE_H + 0.2, -0.3, 0.1, 40)
  cam.position.z = 20
  const looks = bakeTexture(renderer, LOOKS_PX * 5, LOOKS_PX, scene, cam, { srgb: true, samples: pick(4, 4, 2), clear: '#4c6a24' })
  mode.value = 1
  const normals = bakeTexture(renderer, LOOKS_PX * 5, LOOKS_PX, scene, cam, { samples: pick(4, 4, 2), clear: '#80c0c0' })
  paint.dispose()

  const far = new THREE.MeshLambertMaterial({ map: looks.texture, alphaTest: 0.34, alphaToCoverage: true })
  far.onBeforeCompile = (sh) => {
    sh.uniforms.uNormals = { value: normals.texture }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 iSpot; attribute vec3 iLook; varying vec3 vTint; varying float vGone; varying vec3 vAcross; varying vec3 vToward;\n' + TREE_TINT)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = vec2((uv.x+iLook.y)*${1 / looksN}, uv.y);`)
      .replace('#include <begin_vertex>', `vGone = iLook.z; vTint = treeTint(iSpot.xz); vToward = normalize(vec3(cameraPosition.x-iSpot.x, 0., cameraPosition.z-iSpot.z)); vAcross = vec3(vToward.z, 0., -vToward.x);
        vec3 transformed = iSpot.xyz + vAcross*position.x*iSpot.w + vec3(0., position.y*iLook.x, 0.);`)
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uNormals; varying vec3 vTint; varying float vGone; varying vec3 vAcross; varying vec3 vToward;')
      .replace('#include <map_fragment>', `${DITHER} if (dither >= vGone) discard;\n#include <map_fragment>\ndiffuseColor.rgb *= vTint;`)
      .replace('#include <lights_fragment_end>', SHINE)
      .replace('#include <normal_fragment_begin>', `float faceDirection = 1.; vec3 leaf = texture2D(uNormals, vMapUv).xyz*2.-1.;
        vec3 normal = normalize((viewMatrix*vec4(vAcross*leaf.x+vec3(0.,leaf.y,0.)+vToward*leaf.z, 0.)).xyz); vec3 nonPerturbedNormal = normal;`)
  }
  return { shapes, near, far, looks, normals }
}

/* trees: [{ p, k, tall, turn, kind }]. Each frame the closest are drawn in full, the rest as pictures. */
function plantForest(parent, kit, trees, from, to, reach) {
  const near0 = from * pick(1, 0.42, 0.2)
  const near1 = to * pick(1, 0.42, 0.22)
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
    mesh.castShadow = !LEVEL
    mesh.receiveShadow = true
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

/* ---------- boulders: a rounded polyhedron with weathered faces; grain, cracks and moss come from the shader ---------- */

function boulderGeometry(seed) {
  const r = seeded(seed)
  const planes = Array.from({ length: 17 }, () => {
    const n = new THREE.Vector3(r() * 2 - 1, r() * 1.7 - 0.7, r() * 2 - 1).normalize()
    return { n, d: 0.72 + r() * 0.3 }
  })
  const src = new THREE.IcosahedronGeometry(1, pick(6, 4, 3))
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
      vec3 stone = mix(vec3(.2,.1,.06), vec3(.56,.36,.24), broad*.55+mid*.45)*(.7+.6*grit)*(1.-crack*.7);
      stone = mix(stone, vec3(.34,.32,.2), smoothstep(.62,.78,n31(vRock*2.1+9.))*.5);
      cover *= smoothstep(.38,.62,broad);
      diffuseColor.rgb = mix(stone, mix(vec3(.13,.2,.035), vec3(.27,.33,.08), grit), cover*.85);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = bumped(normal, -vViewPosition, (mid*.16+grit*.035-crack*.09+cover*(.05+grit*.03))*smoothstep(75.,30.,vViewPosition.z));`)
}

/* ---------- sky: blue overhead, warm haze low down and a few fair-weather clouds, unrolled into one picture ---------- */

function bakeSky(renderer) {
  const c = (hex) => ({ value: new THREE.Color(hex) })
  const pass = screenPass(`varying vec2 vP; uniform vec3 a,b,c,d; ${FIELD_GLSL}
    float puff(vec2 p){ float s = 0., k = .5; for (int i = 0; i < 6; i++) { s += k*noised(p).x; p = mat2(.8,.6,-.6,.8)*p*2.07+3.1; k *= .5; } return s; }
    void main(){ float az = (vP.x*2.-1.)*3.14159265, el = vP.y*1.5707963, y = sin(el);
      vec3 k = mix(d, c, smoothstep(-.02,.1,y)); k = mix(k, b, smoothstep(.07,.34,y)); k = mix(k, a, smoothstep(.28,.85,y));
      vec3 v = vec3(cos(az)*cos(el), y, sin(az)*cos(el)); vec2 p = v.xz/(y+.16)*1.25+4.;
      float n = puff(p), up = puff(p+vec2(-.09,.05)), cloud = smoothstep(.5,.68,n)*smoothstep(.05,.2,y)*smoothstep(1.,.6,y);
      vec3 body = mix(vec3(1.,.985,.95), vec3(.66,.7,.8), smoothstep(.02,.16,up-.52)*.75);
      gl_FragColor = vec4(mix(k, body, cloud*.92), 1.); }`, { a: c('#1a5fc4'), b: c('#4f9fe8'), c: c('#b4dcf2'), d: c(FOG) })
  const out = bakeTexture(renderer, 2048, 512, pass.scene, pass.camera, { srgb: true })
  pass.dispose()
  return out
}

/* the same sky with the lid on: low grey cloud, stored as its brightness against the horizon (0.8 = the same) */
function bakeClouds(renderer) {
  const pass = screenPass(`varying vec2 vP; ${FIELD_GLSL}
    float puff(vec2 p){ float s = 0., k = .5; for (int i = 0; i < 6; i++) { s += k*noised(p).x; p = mat2(.8,.6,-.6,.8)*p*2.07+3.1; k *= .5; } return s; }
    void main(){ float az = (vP.x*2.-1.)*3.14159265, el = vP.y*1.5707963, y = sin(el);
      vec3 v = vec3(cos(az)*cos(el), y, sin(az)*cos(el)); vec2 p = v.xz/(y+.22)*1.1+9.;
      vec2 q = p + 1.4*vec2(puff(p*.7), puff(p*.7+5.2)); float n = puff(q), up = puff(q+vec2(-.12,.07));
      float body = .8*(.62 + .62*smoothstep(.25,.75,n) - .55*smoothstep(-.02,.13,up-n)*.6);
      gl_FragColor = vec4(vec3(mix(.8, body, smoothstep(.0,.2,y))), 1.); }`)
  const out = bakeTexture(renderer, 2048, 512, pass.scene, pass.camera)
  pass.dispose()
  return out
}

function buildNature(renderer) {
  const peaks = bakePeaks(renderer)
  const soil = bakeSoil(renderer)
  const heaven = bakeSky(renderer)
  const clouds = bakeClouds(renderer)
  const trees = treeKit(renderer)
  return {
    peaks: peaks.texture, heaven: heaven.texture, clouds: clouds.texture, ground: groundMaterial(soil), trees, boulders: [3, 14, 59].map(boulderGeometry),
    dispose: () => [peaks, heaven, clouds, soil.relief, soil.grain, trees.looks, trees.normals].forEach((t) => t.dispose()),
  }
}

function buildSky({ peaks, heaven, clouds }, calm = true) {
  const g = new THREE.Group()
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(1000, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uMap: { value: heaven }, uClouds: { value: clouds }, uCover: calm ? { value: 0 } : SKY.cover, uTone: SKY.tone, uFlash: SKY.flash, uDrift: SKY.drift },
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      /* a fixed level of detail, so no seam shows where the picture meets itself */
      fragmentShader: `uniform sampler2D uMap; uniform sampler2D uClouds; uniform float uCover; uniform vec3 uTone; uniform float uFlash; uniform float uDrift; varying vec3 vD;
        void main(){ vec3 v = normalize(vD); float up = asin(clamp(v.y,.002,.998))*.63661977;
          vec3 c = textureLod(uMap, vec2(atan(v.z,v.x)*.15915494+.5, up), 0.).rgb;
          if (uCover > 0.) {
            /* the whole ceiling slides past overhead */
            float a = uDrift; vec2 w = mat2(cos(a),sin(a),-sin(a),cos(a))*v.xz;
            float k = textureLod(uClouds, vec2(atan(w.y,w.x)*.15915494+.5, up), 0.).r*1.25;
            c = mix(c, uTone*k + vec3(.5,.56,.7)*uFlash*k*k, uCover);
          }
          gl_FragColor = vec4(c, 1.);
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
  const az = Math.atan2(VOLCANO.z, VOLCANO.x)
  const el = Math.atan(VOLCANO.high / Math.hypot(VOLCANO.x, VOLCANO.z))
  const plume = new THREE.Mesh(new THREE.PlaneGeometry(330, 165).translate(143, 70, 0), new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
    map: canvasTexture(512, 256, (c) => {
      const r = seeded(8)
      for (let i = 0; i < 150; i++) {
        const t = Math.pow(r(), 0.8)
        const x = 34 + t * 400
        const y = 238 - Math.pow(t, 0.55) * 150 + (r() - 0.5) * (12 + t * 90)
        const k = 7 + t * 46 + r() * 10
        const lit = 222 + r() * 33 | 0
        const puff = c.createRadialGradient(x, y - k * 0.2, 0, x, y, k)
        puff.addColorStop(0, `rgba(${lit},${lit},${lit},${0.34 * (1 - t * 0.75)})`)
        puff.addColorStop(1, `rgba(${lit - 26},${lit - 22},${lit - 12},0)`)
        c.fillStyle = puff
        c.fillRect(x - k, y - k, k * 2, k * 2)
      }
    }),
  }))
  plume.position.set(Math.cos(az) * Math.cos(el) * 880, Math.sin(el) * 880 - 6, Math.sin(az) * Math.cos(el) * 880)
  plume.lookAt(0, plume.position.y, 0)
  plume.frustumCulled = false
  plume.renderOrder = -8
  g.add(plume)
  g.userData = { range, plume }
  return g
}

/* Rain: a box of falling streaks that travels with the camera. Each streak is smeared by its own fall and by the
   speed of the camera, the way a lens would see it. */
const RAIN_MAX = 4200
function buildRain() {
  const seed = new Float32Array(RAIN_MAX * 12)
  const end = new Float32Array(RAIN_MAX * 8)
  const idx = new Uint16Array(RAIN_MAX * 6)
  for (let i = 0; i < RAIN_MAX; i++) {
    const at = [Math.random(), Math.random(), Math.random()]
    for (let k = 0; k < 4; k++) {
      seed.set(at, i * 12 + k * 3)
      end.set([k % 2 ? 1 : -1, k > 1 ? 1 : 0], i * 8 + k * 2)
    }
    idx.set([0, 1, 2, 1, 3, 2].map((k) => k + i * 4), i * 6)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(seed, 3))
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 2))
  g.setIndex(new THREE.BufferAttribute(idx, 1))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uFall: { value: new THREE.Vector3() }, uSpeed: { value: new THREE.Vector3(0, -20, 0) }, uCam: { value: new THREE.Vector3() }, uMove: CAMERA_MOVE, uTone: SKY.tone, uFlash: SKY.flash, uA: { value: 0 }, uPx: { value: 0.001 } },
    vertexShader: `attribute vec2 aEnd; uniform vec3 uFall; uniform vec3 uSpeed; uniform vec3 uCam; uniform vec3 uMove; uniform float uPx; varying float vA; varying vec2 vE;
      void main(){ vec3 box = vec3(40.,24.,40.), q = position*box + uFall*(.85+.3*fract(position.x*37.));
        q = mod(q-uCam, box) - box*.5 + uCam;
        vec3 a = (viewMatrix*vec4(q,1.)).xyz, b = a - mat3(viewMatrix)*(uSpeed-uMove*.55)*.028;
        float z = -max(a.z,b.z); vec2 run = b.xy/max(.1,-b.z)-a.xy/max(.1,-a.z); vec2 side = length(run) > 1e-5 ? normalize(vec2(-run.y,run.x)) : vec2(1.,0.);
        vec3 p = mix(a, b, aEnd.y); float wide = max(.0105, uPx*-p.z*.7);
        p.xy += side*aEnd.x*wide; vE = aEnd;
        vA = smoothstep(1.4,4.,z)*smoothstep(20.,12.,z)*min(1., .0105/(uPx*-p.z*.7)*1.6+.3);
        gl_Position = projectionMatrix*vec4(p,1.); if (z < 1.) gl_Position = vec4(2.,2.,2.,1.); }`,
    fragmentShader: `uniform vec3 uTone; uniform float uFlash; uniform float uA; varying float vA; varying vec2 vE;
      void main(){ float a = (1.-vE.x*vE.x)*smoothstep(0.,.25,vE.y)*smoothstep(1.,.6,vE.y)*vA*uA;
        gl_FragColor = vec4(mix(uTone, vec3(1.), .5)*(1.+uFlash*.6), a);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = 6
  g.setDrawRange(0, 0)
  return mesh
}

/* a fork of lightning coming down into the valley, drawn afresh for every strike */
function buildBolt() {
  const max = 90
  const pos = new THREE.BufferAttribute(new Float32Array(max * 18), 3)
  const g = new THREE.BufferGeometry().setAttribute('position', pos)
  const m = new THREE.MeshBasicMaterial({ color: '#eef3ff', transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide })
  const mesh = new THREE.Mesh(g, m)
  mesh.frustumCulled = false
  mesh.renderOrder = -7
  const strike = (az) => {
    let n = 0
    const dir = (a, e) => [Math.cos(a) * Math.cos(e) * 940, Math.sin(e) * 940, Math.sin(a) * Math.cos(e) * 940]
    const run = (a, e, to, wide, forks) => {
      const steps = Math.max(3, Math.round((e - to) / 0.03))
      const lean = rand(-0.012, 0.012)
      for (let i = 0; i < steps && n < max; i++) {
        const a2 = a + lean + rand(-0.02, 0.02)
        const e2 = e - (e - to) / (steps - i)
        const w = wide * (1 - (i / steps) * 0.55)
        const [p, q, r, s] = [dir(a - w, e), dir(a + w, e), dir(a2 - w * 0.95, e2), dir(a2 + w * 0.95, e2)]
        ;[p, q, r, q, s, r].forEach((v, k) => pos.setXYZ(n * 6 + k, ...v))
        n++
        if (forks && Math.random() < 0.3) run(a2, e2, e2 - rand(0.08, 0.2), wide * 0.45, false)
        a = a2
        e = e2
      }
    }
    run(az, rand(0.4, 0.5), rand(-0.17, -0.09), 0.0034, true)
    g.setDrawRange(0, n * 6)
    pos.needsUpdate = true
  }
  g.setDrawRange(0, 0)
  return { mesh, strike }
}

/* pollen and dust drifting through the sunlight */
function buildMotes() {
  const n = 320
  const p = new Float32Array(n * 3)
  for (let i = 0; i < p.length; i++) p[i] = Math.random() * 60
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(p, 3))
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uScale: { value: 600 } },
    vertexShader: `uniform float uT; uniform vec3 uCam; uniform float uScale; varying float vA;
      void main(){ vec3 q = position + vec3(sin(uT*.5+position.y)*1.2+uT*.8, sin(uT*.7+position.x)*.8, cos(uT*.4+position.x)*1.2);
      q = mod(q-uCam, 60.) - 30. + uCam; vec4 m = viewMatrix*vec4(q,1.); vA = smoothstep(30.,16.,length(q-uCam))*smoothstep(1.,4.,-m.z)*(.55+.45*sin(uT*2.+position.z*5.));
      gl_PointSize = .1*uScale/max(.5,-m.z); gl_Position = projectionMatrix*m; }`,
    fragmentShader: 'varying float vA; void main(){ float d = length(gl_PointCoord-.5); gl_FragColor = vec4(1.,.9,.66, smoothstep(.5,.05,d)*vA*.6); }',
  })
  const pts = new THREE.Points(g, m)
  pts.frustumCulled = false
  return pts
}

/* ============================================================================
   COURSE BUILDER
============================================================================ */

/* Standing grass along both sides of the trail. Every tuft is a handful of curved blades; the shader lets them
   sway, and shrinks them away with distance so they never pop. */
const TUFT_REACH = 62
const BLADES = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
BLADES.onBeforeCompile = (sh) => {
  sh.uniforms.uTime = FUR_TIME
  sh.uniforms.uGust = SKY.gust
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uGust;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      vec3 root = instanceMatrix[3].xyz; float away = distance(root, cameraPosition), tall = transformed.y;
      transformed *= smoothstep(${TUFT_REACH}., ${TUFT_REACH - 24}., away);
      transformed.xz += vec2(sin(uTime*2.1+root.x*.6+root.z*.4), cos(uTime*1.7+root.z*.7))*tall*tall*(.16+uGust*.2)+vec2(uGust*tall*tall*.5,0.);`)
  sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
}
function tuftGeometry(seed) {
  const r = seeded(seed)
  const pos = []
  const nor = []
  const col = []
  const idx = []
  for (let b = 0; b < 11; b++) {
    const a = r() * TAU
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    const base = 0.05 + r() * 0.13
    const high = 0.3 + r() * 0.42
    const bend = 0.08 + r() * 0.3
    const wide = 0.014 + r() * 0.013
    const k = pos.length / 3
    for (let i = 0; i <= 2; i++) {
      const t = i / 2
      const out = base + bend * t * t
      for (const side of i === 2 ? [0] : [-1, 1]) {
        pos.push(ca * out - sa * wide * side * (1 - t * 0.45), high * (t - 0.22 * t * t * bend * 3), sa * out + ca * wide * side * (1 - t * 0.45))
        nor.push(ca * 0.35, 0.94, sa * 0.35)
        const shade = lerp(0.34, 1.25, t) * (0.85 + (b % 3) * 0.12)
        col.push(shade, shade, shade * 0.9)
      }
    }
    idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2, k + 2, k + 3, k + 4)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  return g
}
/* spots: a function that returns a place for the next tuft, or null to leave it out */
function growTufts(parent, spots, tries, seed) {
  const r = seeded(seed)
  const list = []
  for (let i = 0; i < tries * pick(1, 0.5, 0.25); i++) { const p = spots(r); if (p) list.push(p) }
  const mesh = new THREE.InstancedMesh(TUFTS[seed % TUFTS.length], BLADES, list.length)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const v = new THREE.Vector3()
  list.forEach((p, i) => {
    const k = 0.95 + r() * r() * 1.5
    m.compose(p, q.setFromEuler(e.set((r() - 0.5) * 0.3, r() * TAU, (r() - 0.5) * 0.3)), v.set(k, k * (0.8 + r() * 0.5), k))
    mesh.setMatrixAt(i, m)
    /* mostly fresh, some of it gone to straw */
    const dry = r()
    TMP_C.set('#4c7a14').lerp(DRY, dry > 0.8 ? 0.75 : dry * 0.3).multiplyScalar(0.8 + r() * 0.4)
    mesh.setColorAt(i, TMP_C)
  })
  mesh.receiveShadow = true
  mesh.computeBoundingSphere()
  parent.add(mesh)
  return mesh
}
const DRY = new THREE.Color('#b39a48')
const TUFTS = [3, 8, 15].map(tuftGeometry)

/* What the surprises look like: one maker per kind, each returning an object that can move or vanish on its own. */
function surprises(track, g, { single, orb, box, bark, ringed, nature }) {
  const mystery = new THREE.MeshBasicMaterial({ map: canvasTexture(256, 256, (c, w) => {
    c.fillStyle = '#e0a85c'
    c.fillRect(0, 0, w, w)
    const g = seeded(9)
    for (let i = 0; i < 240; i++) { c.fillStyle = g() > 0.5 ? 'rgba(120,70,20,.12)' : 'rgba(255,230,180,.16)'; c.fillRect(0, g() * w, w, 1) }
    /* packing tape, stripes in the colours of the flag, and the big question */
    c.fillStyle = 'rgba(255,240,200,.72)'
    c.fillRect(104, 0, 48, w)
    for (const [y, color] of [[0, '#0a3fa8'], [17, '#ffffff'], [27, '#d3142a'], [212, '#d3142a'], [229, '#ffffff'], [239, '#0a3fa8']]) { c.fillStyle = color; c.fillRect(0, y, w, 17) }
    sign(c, '?', w / 2, 118, 150, '#ffe11a', '#a3101f', 200)
    sign(c, 'BALIKBAYAN BOX', w / 2, 194, 32, '#ffffff', '#0a2f7a', 240)
  }) })
  const r = seeded(404)
  /* a coconut as tall as a rider's chest: husk with three ridges, stringy fibres, a cap of leaves */
  const husk = new THREE.SphereGeometry(0.92, 26, 18)
  {
    const p = husk.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
      const k = 1 + 0.07 * Math.cos(Math.atan2(z, x) * 3) * (1 - Math.abs(y)) + (noise3(x * 3, y * 3, z * 3) - 0.5) * 0.06
      p.setXYZ(i, x * k, y * 1.1 * k, z * k)
    }
    husk.computeVertexNormals()
  }
  const briar = [
    [husk, '#8a9a34', 0, 0, 0],
    ...Array.from({ length: 34 }, () => { const a = r() * TAU; const y = (r() - 0.5) * 1.5; const k = Math.sqrt(Math.max(0.05, 1 - (y / 1.02) ** 2)) * 0.95; return [new THREE.BoxGeometry(0.035, 0.3 + r() * 0.4, 0.02), r() > 0.5 ? '#6b5a26' : '#b8a54a', Math.cos(a) * k, y, Math.sin(a) * k, 0, -a + Math.PI / 2, 0] }),
    ...Array.from({ length: 6 }, (_, i) => [new THREE.ConeGeometry(0.17, 0.42, 4).translate(0, 0.21, 0), i % 2 ? '#7a5a2a' : '#9a7a3a', Math.cos(i * 1.05) * 0.14, 0.95, Math.sin(i * 1.05) * 0.14, Math.sin(i * 1.05) * 1.2, 0, -Math.cos(i * 1.05) * 1.2]),
  ]
  return {
    slide: (o) => {
      const m = new THREE.Mesh(nature.boulders[Math.round(o.s) % 3].clone().translate(0, -0.72, 0).scale(1, 1.12, 1.08), STONE)
      m.castShadow = true
      return m
    },
    fell: () => {
      const tree = new THREE.Group()
      const stem = new THREE.CylinderGeometry(0.36, 0.78, FELL.true - 1.6, 14, 8).translate(0, FELL.true / 2 - 0.8, 0)
      /* the rings of the bark run round the trunk */
      const uv = stem.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i))
      const trunk = new THREE.Mesh(stem, bark)
      const cap = new THREE.Mesh(new THREE.CircleGeometry(0.78, 14).rotateX(Math.PI / 2), ringed)
      const crown = new THREE.Mesh(nature.trees.shapes[0].clone().translate(-0.55, -5.3, 0).scale(1.12, 1.12, 1.12).translate(0, FELL.true - 1.8, 0), nature.trees.near)
      for (const m of [trunk, cap, crown]) { m.castShadow = m.receiveShadow = true; tree.add(m) }
      return tree
    },
    geyser: (o) => {
      /* a crusted mound around a dark throat, with a bright ring to aim for */
      const m = single([
        [new THREE.ConeGeometry(2.1, 0.7, 16, 1, true).translate(0, 0.35, 0), '#c9a878', 0, 0, 0],
        [new THREE.CylinderGeometry(0.62, 0.62, 0.1, 14), '#1c100a', 0, 0.52, 0],
        ...Array.from({ length: 11 }, (_, i) => [orb(0.26 + r() * 0.16, 0.6), i % 2 ? '#e2c79a' : '#a37d52', Math.cos(i * 0.571) * (0.85 + r() * 0.2), 0.42, Math.sin(i * 0.571) * (0.85 + r() * 0.2)]),
      ])
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.3, 2.85, 34).rotateX(-Math.PI / 2).translate(0, 0.14, 0), glow('#3df0ff', 0.7))
      track.point(o.s, o.x, profile(o.s, o.x), ring.position)
      track.quat(o.s, ring.quaternion)
      g.add(ring)
      return m
    },
    swing: (o) => {
      /* the gantry stands still; what comes back is the log on its ropes, hung by its pivot */
      for (const sx of [-1, 1]) {
        const post = add(g, GEO.tube, solid('#6e4526'), [0, 0, 0], [0.62, SWING.top + 3, 0.62])
        track.point(o.s, sx * 18.6, SWING.top / 2 + 0.3, post.position)
        track.quat(o.s, post.quaternion)
      }
      const beam = add(g, GEO.tube, solid('#8a5a32'), [0, 0, 0], [0.5, 50, 0.5])
      track.point(o.s, 0, SWING.top, beam.position)
      track.quat(o.s, beam.quaternion).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2))
      const swing = new THREE.Group()
      const log = new THREE.CylinderGeometry(0.72, 0.72, 6.6, 14).rotateZ(Math.PI / 2)
      const parts = single([
        ...[-2.4, 2.4].map((x) => [new THREE.CylinderGeometry(0.055, 0.055, SWING.rope, 6), '#c9ab7a', x, -SWING.rope / 2, 0]),
        ...[-2.4, 2.4].map((x) => [new THREE.TorusGeometry(0.76, 0.07, 6, 18).rotateY(Math.PI / 2), '#c9ab7a', x, -SWING.rope, 0]),
        [log, '#8a5230', 0, -SWING.rope, 0],
        ...[-3.1, -1.1, 0, 1.1, 3.1].map((x, i) => [new THREE.CylinderGeometry(0.745, 0.745, 0.36, 16).rotateZ(Math.PI / 2), ['#0a3fa8', '#ffffff', '#ffd21a', '#ffffff', '#d3142a'][i], x, -SWING.rope, 0]),
      ])
      parts.castShadow = true
      swing.add(parts)
      return swing
    },
    weed: () => { const m = single(briar); m.castShadow = true; return m },
    crate: () => new THREE.Mesh(box(1.9, 1.9, 1.9), mystery),
  }
}

/* Rice terraces: flat fields one above the other, some green, some flooded and mirroring the sky, held by banks of earth. */
function growRice(track, g) {
  const field = (wet) => {
    const map = canvasTexture(512, 512, (c, w) => {
      const r = seeded(wet ? 71 : 72)
      if (wet) {
        const sky = c.createLinearGradient(0, 0, w, w)
        ;['#a9c9dc', '#dcebf0', '#8fb7cf', '#c4dde6', '#a9c9dc'].forEach((k, i) => sky.addColorStop(i / 4, k))
        c.fillStyle = sky
      } else c.fillStyle = '#4f8f1c'
      c.fillRect(0, 0, w, w)
      if (wet) for (let i = 0; i < 60; i++) { c.fillStyle = `rgba(255,255,255,${r() * 0.2})`; c.fillRect(r() * w, r() * w, 40 + r() * 120, 1 + r() * 2) }
      /* seedlings set out by hand, in rows */
      for (let y = 8; y < w; y += wet ? 32 : 16) for (let x = 6; x < w; x += wet ? 26 : 10) for (let k = 0; k < (wet ? 4 : 6); k++) {
        const g = 110 + r() * 100
        c.strokeStyle = `rgb(${g * 0.72 | 0},${g | 0},${g * 0.18 | 0})`
        c.lineWidth = 1.6
        c.beginPath()
        const [px, py] = [x + (r() - 0.5) * 5, y + (r() - 0.5) * 4]
        c.moveTo(px, py)
        c.lineTo(px + (r() - 0.5) * 12, py - 7 - r() * 9)
        c.stroke()
      }
    })
    map.wrapS = map.wrapT = THREE.RepeatWrapping
    return new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: wet ? 0.3 : 0.1 })
  }
  const rice = field(false)
  const flood = field(true)
  const bank = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })
  const blades = canvasTexture(512, 128, (c, w, h) => {
    const r = seeded(73)
    for (let i = 0; i < 420; i++) {
      const x = r() * w
      const g = 120 + r() * 110
      c.strokeStyle = r() < 0.16 ? '#d8b84a' : `rgb(${g * 0.7 | 0},${g | 0},${g * 0.2 | 0})`
      c.lineWidth = 2.4 + r() * 2
      c.beginPath()
      c.moveTo(x, h)
      c.quadraticCurveTo(x + (r() - 0.5) * 8, h * 0.5, x + (r() - 0.5) * 44, r() * h * 0.45)
      c.stroke()
    }
  })
  blades.wrapS = THREE.RepeatWrapping
  const stalks = new THREE.MeshLambertMaterial({ map: blades, side: THREE.DoubleSide, alphaTest: 0.4, alphaToCoverage: true })
  const v = new THREE.Vector3()
  for (const p of PADDIES) {
    const lists = { rice: [[], []], flood: [[], []], bank: [[], []], stalks: [[], []] }
    const quad = ([pos, extra], corners, extras) => (p.side > 0 ? [0, 2, 1, 1, 2, 3] : [0, 1, 2, 1, 3, 2]).forEach((i) => { pos.push(...corners[i]); extra.push(...extras[i]) })
    /* the lip of a terrace wanders a little along the hill */
    const lip = (s, i) => STEP.from + i * STEP.run + Math.sin(s * 0.055 + i * 1.3) * 0.75 + (noise3(s * 0.045, i * 3.1, p.a) - 0.5) * 1.7
    const at = (s, a, h) => track.point(s, p.side * a, h - (1 - paddyAt(clamp(s, p.a + 0.1, p.b - 0.1), p.side * 30)) * 8, v).toArray()
    const [low, high, turf] = ['#b08a5c', '#9cc044', '#c6e650'].map((k) => new THREE.Color(k).toArray())
    for (let i = 0; i < STEP.levels; i++) {
      const h = STEP.base + i * STEP.rise
      const drop = i ? STEP.rise : 2.9
      for (let s = p.a; s < p.b - 1; s += 5) {
        const e = Math.min(p.b, s + 5)
        const [a0, a1] = [lip(s, i), lip(e, i)]
        const [b0, b1] = [lip(s, i + 1) + 0.25, lip(e, i + 1) + 0.25]
        /* fields are parted by low dykes every so often */
        const wet = noise3(Math.floor((s + i * 23) / 45) * 7.7, i * 5.3, p.a) > 0.52
        const tile = 0.24
        quad(lists[wet ? 'flood' : 'rice'], [at(s, a0 + 0.3, h), at(e, a1 + 0.3, h), at(s, b0, h), at(e, b1, h)], [[s * tile, a0 * tile], [e * tile, a1 * tile], [s * tile, b0 * tile], [e * tile, b1 * tile]])
        quad(lists.bank, [at(s, a0 - 0.35, h - drop), at(e, a1 - 0.35, h - drop), at(s, a0, h + 0.16), at(e, a1, h + 0.16)], [low, low, high, high])
        quad(lists.bank, [at(s, a0, h + 0.16), at(e, a1, h + 0.16), at(s, a0 + 0.42, h + 0.02), at(e, a1 + 0.42, h + 0.02)], [turf, turf, high, high])
        /* standing rice along the lip, and another row behind it */
        for (const [back, tall] of [[0.42, 0.62], [1.5, 0.7]]) quad(lists.stalks, [at(s, a0 + back, h), at(e, a1 + back, h), at(s, a0 + back + 0.08, h + tall), at(e, a1 + back + 0.08, h + tall)], [[s * 0.3, 0], [e * 0.3, 0], [s * 0.3, 1], [e * 0.3, 1]])
        if ((s - p.a + i * 23) % 45 < 5) quad(lists.bank, [at(s, a0, h + 0.17), at(s + 0.7, a0, h + 0.17), at(s, b0, h + 0.17), at(s + 0.7, b0, h + 0.17)], [turf, turf, turf, turf])
      }
    }
    for (const [name, [pos, extra]] of Object.entries(lists)) {
      if (!pos.length) continue
      const geo = new THREE.BufferGeometry()
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      if (name === 'bank') geo.setAttribute('color', new THREE.Float32BufferAttribute(extra, 3))
      else geo.setAttribute('uv', new THREE.Float32BufferAttribute(extra, 2))
      geo.computeVertexNormals()
      /* one soft normal for each kind of surface: fields face the sky, banks lean out over the trail */
      const n = geo.attributes.normal
      const { R } = track.frame((p.a + p.b) / 2, TMP_FRAME)
      const face = v.copy(R).multiplyScalar(-p.side * (name === 'bank' ? 0.75 : name === 'stalks' ? 0.3 : 0)).add(UP_Y).normalize()
      for (let i = 0; i < n.count; i++) n.setXYZ(i, face.x, face.y, face.z)
      const m = new THREE.Mesh(geo, { rice, flood, stalks, bank }[name])
      m.receiveShadow = true
      m.userData.live = true
      g.add(m)
    }
  }
}

/* ---------- barangays: nipa huts, jeepneys, a sari-sari store, a carabao, a ring to shoot hoops and bunting over the trail ---------- */
const FLAG = { blue: '#0a3fa8', red: '#d3142a', sun: '#ffd21a', white: '#ffffff' }
/* the sun of the flag: eight bundles of rays round a disc */
function sunburst(c, x, y, k, color) {
  c.fillStyle = color
  oval(c, x, y, k * 0.46, k * 0.46, color)
  for (let i = 0; i < 8; i++) for (const [off, long, wide] of [[0, 1, 0.09], [-0.2, 0.84, 0.05], [0.2, 0.84, 0.05]]) {
    const a = (i / 8) * TAU + off
    const [ca, sa] = [Math.cos(a), Math.sin(a)]
    poly(c, [[x + ca * k * 0.5 - sa * k * wide, y + sa * k * 0.5 + ca * k * wide], [x + ca * k * long, y + sa * k * long], [x + ca * k * 0.5 + sa * k * wide, y + sa * k * 0.5 - ca * k * wide]], color)
  }
}
function pinoyFlag(c, w, h) {
  c.fillStyle = FLAG.blue
  c.fillRect(0, 0, w, h / 2)
  c.fillStyle = FLAG.red
  c.fillRect(0, h / 2, w, h / 2)
  poly(c, [[0, 0], [h * 0.866, h / 2], [0, h]], FLAG.white)
  sunburst(c, h * 0.29, h / 2, h * 0.17, FLAG.sun)
  for (const [x, y] of [[0.08, 0.13], [0.08, 0.87], [0.72, 0.5]]) star(c, h * x, h * y, h * 0.05, FLAG.sun)
}
function star(c, x, y, k, color, inner = 0.42, turn = -Math.PI / 2) {
  poly(c, Array.from({ length: 10 }, (_, i) => { const a = turn + (i * Math.PI) / 5; const r = i % 2 ? k * inner : k; return [x + Math.cos(a) * r, y + Math.sin(a) * r] }), color)
}
/* the words a jeepney or a shop wears: bright fill, dark outline, a hard shadow */
function sign(c, text, x, y, size, fill, line, wide) {
  c.font = `italic ${size}px ${IMPACT}`
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = size * 0.2
  c.strokeStyle = line
  c.strokeText(text, x + size * 0.05, y + size * 0.06, wide)
  c.fillStyle = fill
  c.fillText(text, x, y, wide)
}

const JEEPS = [
  { name: 'KING OF THE ROAD', route: 'MAYON - LEGAZPI', body: '#d3142a', trim: '#ffd21a', dark: '#0a3fa8' },
  { name: 'SKY RIDER', route: 'BANAUE - BAGUIO', body: '#0a56c2', trim: '#ffffff', dark: '#d3142a' },
  { name: 'MAMA MIA', route: 'QUIAPO - CUBAO', body: '#0f9a4c', trim: '#ffd21a', dark: '#b3125e' },
]
/* A jeepney, nose towards -z, wheels on y = 0: [painted panels, everything plain] */
function jeepney({ name, route, body, trim, dark }) {
  const plain = []
  const box = (w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) => plain.push([new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz])
  const tube = (r, l, x, y, z, color, rx = 0, rz = 0, sides = 14) => plain.push([new THREE.CylinderGeometry(r, r, l, sides), color, x, y, z, rx, 0, rz])
  const chrome = '#dfe6ec'
  /* chassis, cabin floor, roof with its rack, posts between the open windows */
  box(1.5, 0.22, 6.3, 0, 0.62, 0, '#1b1d22')
  box(2.02, 0.12, 4.5, 0, 0.8, 0.95, '#2a2d34')
  box(2.16, 0.13, 4.75, 0, 2.62, 0.9, trim)
  box(2.0, 0.08, 4.5, 0, 2.72, 0.9, body)
  for (const x of [-1, 1]) {
    for (const z of [-1.3, -0.45, 0.45, 1.35, 2.25, 3.12]) box(0.07, 0.78, 0.09, x * 1.0, 2.2, z, chrome)
    box(0.16, 0.12, 4.5, x * 0.62, 1.22, 1.0, '#a3202c')
    box(0.05, 0.36, 4.4, x * 0.86, 1.62, 1.05, '#a3202c')
    for (const y of [2.86, 3.0]) tube(0.025, 4.4, x * 0.98, y, 0.9, chrome, Math.PI / 2, 0, 6)
    for (let z = -1.2; z < 3.2; z += 0.72) tube(0.022, 0.3, x * 0.98, 2.86, z, chrome, 0, 0, 6)
    /* fenders, running boards, lamps, mirrors, a chrome horse on the hood */
    box(0.52, 0.12, 1.25, x * 0.84, 1.13, -2.28, dark)
    box(0.52, 0.5, 0.1, x * 0.84, 0.92, -2.9, dark, 0.3)
    box(0.36, 0.08, 1.5, x * 1.02, 0.6, -0.95, chrome)
    tube(0.17, 0.16, x * 0.62, 1.32, -3.0, chrome, Math.PI / 2)
    tube(0.13, 0.03, x * 0.62, 1.32, -3.09, '#fff6d0', Math.PI / 2)
    tube(0.07, 0.06, x * 0.84, 1.24, -2.86, '#ff8a1f', Math.PI / 2)
    box(0.05, 0.3, 0.2, x * 1.24, 1.98, -1.5, chrome)
    tube(0.018, 0.34, x * 1.1, 1.84, -1.45, chrome, 0, Math.PI / 2, 5)
    for (const z of [-2.18, 2.1]) {
      plain.push([new THREE.TorusGeometry(0.33, 0.135, 10, 20).rotateY(Math.PI / 2), '#17181b', x * 0.86, 0.46, z, 0, 0, 0])
      tube(0.25, 0.16, x * 0.9, 0.46, z, chrome, 0, Math.PI / 2)
      tube(0.09, 0.2, x * 0.93, 0.46, z, trim, 0, Math.PI / 2)
    }
  }
  /* the long nose: hood, grille with bars, bumper */
  box(1.12, 0.6, 1.45, 0, 1.24, -2.2, body)
  box(1.04, 0.1, 1.42, 0, 1.58, -2.2, trim)
  box(0.98, 0.62, 0.08, 0, 1.2, -2.95, chrome)
  for (let i = 0; i < 7; i++) box(0.05, 0.52, 0.05, -0.36 + i * 0.12, 1.2, -3.0, '#30343c')
  box(2.0, 0.2, 0.16, 0, 0.66, -3.16, chrome)
  box(2.0, 0.2, 0.16, 0, 0.66, 3.3, chrome)
  box(2.0, 0.55, 0.1, 0, 1.55, -1.42, body)
  box(1.88, 0.62, 0.04, 0, 2.16, -1.4, '#9fc4d8', -0.12)
  box(0.06, 0.66, 0.08, 0, 2.16, -1.42, chrome, -0.12)
  for (const x of [-0.3, 0, 0.3]) {
    plain.push([new THREE.ConeGeometry(0.05, 0.2, 7), chrome, x, 1.73, -2.72, 0, 0, 0])
    plain.push([new THREE.SphereGeometry(0.055, 8, 6), x ? '#ff2e88' : '#ffd21a', x, 1.86, -2.72, 0, 0, 0])
  }
  for (const [x, y, z, w, h, d, k] of [[-0.5, 3.0, 0.3, 0.8, 0.5, 0.9, '#c49a5a'], [0.42, 2.96, 1.3, 0.9, 0.42, 0.7, '#4d7da8'], [-0.3, 2.94, 2.1, 0.7, 0.4, 0.7, '#8fae3a']]) box(w, h, d, x, y, z, k)
  /* the hand-painted sides */
  const art = canvasTexture(1024, 256, (c, w, h) => {
    c.fillStyle = body
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 5; i++) poly(c, [[0, h - 14 - i * 15], [w * 0.62, h - 40 - i * 24], [w, h - 10 - i * 8], [w, h - 1 - i * 8], [w * 0.62, h - 29 - i * 24], [0, h - 5 - i * 15]], [trim, dark, '#ffffff', '#19b8f0', '#ff8a1f'][i])
    sunburst(c, 110, 118, 92, trim)
    for (let i = 0; i < 7; i++) star(c, 250 + i * 118, 30, 17, i % 2 ? '#ffffff' : trim)
    sign(c, name, w * 0.6, h * 0.46, 92, '#ffffff', '#1a0f2e', 700)
    c.fillStyle = '#dfe6ec'
    c.fillRect(0, 0, w, 9)
    c.fillRect(0, h - 9, w, 9)
  })
  const plates = canvasTexture(512, 256, (c, w) => {
    c.fillStyle = dark
    c.fillRect(0, 0, w, 128)
    sign(c, name, w / 2, 68, 64, trim, '#140a24', 470)
    c.fillStyle = '#fff7d6'
    c.fillRect(0, 128, w, 128)
    sign(c, route, w / 2, 194, 56, FLAG.red, '#ffffff', 470)
  })
  const flat = (w, h, x, y, z, ry, [u0, v0, u1, v1], rx = 0) => {
    const g = new THREE.PlaneGeometry(w, h).rotateX(rx).rotateY(ry).translate(x, y, z)
    const uv = g.attributes.uv
    for (let i = 0; i < 4; i++) uv.setXY(i, lerp(u0, u1, uv.getX(i)), lerp(v0, v1, uv.getY(i)))
    return g
  }
  return {
    plain,
    art: [mergeGeometries([-1, 1].map((x) => flat(4.65, 0.98, x * 1.075, 1.36, 0.92, x * Math.PI / 2, [0, 0, 1, 1]))), art],
    plates: [mergeGeometries([flat(2.0, 0.42, 0, 2.86, -1.55, Math.PI, [0, 0.5, 1, 1]), flat(1.5, 0.3, 0, 1.78, -1.5, Math.PI, [0, 0, 1, 0.5]), flat(1.96, 0.9, 0, 1.36, 3.24, 0, [0, 0.5, 1, 1])]), plates],
  }
}

/* A water buffalo, head towards -z. */
function carabao() {
  const hide = '#4b4441'
  const legs = [[-0.36, -0.78], [0.36, -0.7], [-0.36, 0.86], [0.36, 0.78]]
  return sculpt({
    prims: [
      ball(0, 1.12, 0.1, 0.56, 0.55, 1.12), ball(0, 1.24, -0.72, 0.46, 0.5, 0.5), ball(0, 1.18, 0.95, 0.48, 0.46, 0.46), limb([0, 1.26, -1.0], [0, 1.3, -1.5], 0.32, 0.23),
      ball(0, 1.32, -1.62, 0.2, 0.24, 0.26), limb([0, 1.26, -1.7], [0, 1.04, -2.08], 0.17, 0.13), ...both(limb([0.18, 1.42, -1.55], [0.46, 1.36, -1.46], 0.05, 0.1)),
      ...legs.flatMap(([x, z]) => [limb([x, 0.95, z], [x, 0.5, z + 0.05], 0.2, 0.11), limb([x, 0.5, z + 0.05], [x, 0.05, z], 0.1, 0.12)]), limb([0, 1.38, 1.36], [0.08, 0.6, 1.5], 0.05, 0.035), ball(0.08, 0.5, 1.5, 0.06, 0.13, 0.06),
      ...both(...chain([[0.13, 1.5, -1.6], [0.5, 1.56, -1.52], [0.8, 1.66, -1.22], [0.78, 1.78, -0.88]], [0.09, 0.085, 0.06, 0.02])),
    ],
    cell: 0.055, color: hide, disp: (x, y, z) => fuzz(x, y, z, 5) * 0.04,
    paint: (x, y, z, s) => {
      mix(s, '#7b6a58', smooth(0.62, 0.3, y) * 0.8)
      mix(s, '#8a7565', smooth(0.12, -0.1, Math.abs(z + 2.05) - 0.06) * smooth(1.2, 1.0, y) * 0.6)
      mix(s, '#24201f', smooth(1.45, 1.6, y) * smooth(0.12, 0.2, Math.abs(x)) * smooth(-0.8, -0.9, z))
      if (Math.hypot(Math.abs(x) - 0.165, y - 1.38, z + 1.76) < 0.05) mix(s, '#0b0909', 1)
      s.col.multiplyScalar(1 + fuzz(x, y, z, 22) * 0.4)
    },
  })
}

function growBarrios(track, g) {
  const thatch = canvasTexture(256, 256, (c, w) => {
    const r = seeded(33)
    c.fillStyle = '#a07c48'
    c.fillRect(0, 0, w, w)
    for (let row = 0; row < 7; row++) {
      for (let i = 0; i < 190; i++) {
        const x = r() * w
        const y = row * 37
        c.strokeStyle = ['#c9a566', '#8a6634', '#b08c50', '#6f5029', '#d8b878'][i % 5]
        c.lineWidth = 1 + r() * 1.8
        c.beginPath()
        c.moveTo(x, y)
        c.lineTo(x + (r() - 0.5) * 7, y + 34 + r() * 14)
        c.stroke()
      }
      c.fillStyle = 'rgba(52,32,12,.4)'
      c.fillRect(0, row * 37 + 33, w, 4)
    }
  })
  /* split bamboo woven in a herringbone */
  const sawali = canvasTexture(256, 256, (c, w) => {
    const r = seeded(34)
    c.fillStyle = '#b88f52'
    c.fillRect(0, 0, w, w)
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const up = (x + y) % 4 < 2
      const tone = 0.82 + r() * 0.34
      c.fillStyle = up ? `rgb(${214 * tone | 0},${172 * tone | 0},${104 * tone | 0})` : `rgb(${172 * tone | 0},${128 * tone | 0},${70 * tone | 0})`
      c.fillRect(x * 16 + 1, y * 16 + 1, 14, 14)
      c.fillStyle = 'rgba(60,36,12,.3)'
      for (let k = 4; k < 14; k += 4) up ? c.fillRect(x * 16 + k, y * 16 + 1, 1, 14) : c.fillRect(x * 16 + 1, y * 16 + k, 14, 1)
    }
  })
  for (const t of [thatch, sawali]) t.wrapS = t.wrapT = THREE.RepeatWrapping
  const roofMat = new THREE.MeshLambertMaterial({ map: thatch, side: THREE.DoubleSide })
  const wallMat = new THREE.MeshLambertMaterial({ map: sawali, side: THREE.DoubleSide })
  const shop = new THREE.MeshLambertMaterial({ map: canvasTexture(512, 256, (c, w) => {
    c.fillStyle = FLAG.red
    c.fillRect(0, 0, w, 128)
    c.fillStyle = FLAG.sun
    c.fillRect(0, 0, w, 10)
    c.fillRect(0, 118, w, 10)
    sign(c, 'SARI-SARI STORE', w / 2, 66, 74, '#ffffff', '#5a0712', 480)
    /* rows of sachets and jars on the shelves */
    const r = seeded(6)
    c.fillStyle = '#3a2413'
    c.fillRect(0, 128, w, 128)
    for (let row = 0; row < 3; row++) for (let i = 0; i < 26; i++) {
      c.fillStyle = ['#ff3b5c', '#19b8f0', '#ffd21a', '#2fbf5a', '#ffffff', '#ff8a1f', '#8a4dff'][Math.floor(r() * 7)]
      c.fillRect(6 + i * 19.5, 134 + row * 40, 15, 25 + r() * 8)
      c.fillStyle = 'rgba(255,255,255,.6)'
      c.fillRect(8 + i * 19.5, 140 + row * 40, 11, 5)
    }
  }), side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.12 })
  const cloth = new THREE.MeshLambertMaterial({ map: canvasTexture(256, 128, pinoyFlag), side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.12 })
  const craft = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })
  const buffalo = carabao()
  const jeeps = JEEPS.map((j) => {
    const { plain, art, plates } = jeepney(j)
    const m = bakeMeshes(plain.map(([geo, color, x, y, z, rx, ry, rz]) => { const p = new THREE.Mesh(geo, solid(color)); p.position.set(x, y, z); p.rotation.set(rx, ry, rz); return p }), false)
    return [[m.geometry, craft], ...[art, plates].map(([geo, map]) => [geo, new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.16 })])]
  })
  const put = (parent, geo, material) => {
    const m = new THREE.Mesh(geo, material)
    m.castShadow = m.receiveShadow = true
    m.userData.live = true
    parent.add(m)
    return m
  }
  /* houses stand upright however steep the trail; carts and jeepneys lie with the ground */
  const upright = (s, x, turn) => {
    const o = grp(g)
    track.point(s, x, profile(s, x), o.position)
    const { F } = track.frame(s, TMP_FRAME)
    o.rotation.y = Math.atan2(-F.x, -F.z) + turn
    return o
  }
  const lying = (s, x, turn) => {
    const o = grp(g)
    track.point(s, x, profile(s, x), o.position)
    track.quat(s, o.quaternion).multiply(Q[0].setFromAxisAngle(UP_Y, turn))
    return o
  }
  const rod = (o, material, p, [a, long, b], r) => add(o, GEO.tube, material, p, [a * 0.55, long, b * 0.55], r)
  const cane = solid('#c9a955')
  const old = solid('#8a6a3a')
  const green = solid('#8fae3a')
  /* a hipped roof with deep eaves */
  const roof = (w, d, y, high, ridge) => {
    const [a, b] = [w / 2, d / 2]
    const faces = [
      [[-a, y, b], [a, y, b], [ridge, y + high, 0], [-ridge, y + high, 0]], [[a, y, -b], [-a, y, -b], [-ridge, y + high, 0], [ridge, y + high, 0]],
      [[a, y, b], [a, y, -b], [ridge, y + high, 0], [ridge, y + high, 0]], [[-a, y, -b], [-a, y, b], [-ridge, y + high, 0], [-ridge, y + high, 0]],
    ]
    const pos = []
    const uv = []
    for (const f of faces) for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...f[i])
      uv.push((f === faces[0] || f === faces[1] ? f[i][0] : f[i][2]) * 0.34, f[i][1] * 0.42)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.computeVertexNormals()
    return geo
  }
  const board = (w, h, x, y, z, ry = 0, rx = 0, k = 0.5) => {
    const geo = new THREE.PlaneGeometry(w, h).rotateX(rx).rotateY(ry).translate(x, y, z)
    const uv = geo.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w * k, uv.getY(i) * h * k)
    return geo
  }
  const hut = (s, x, turn, store) => {
    const o = upright(s, x, turn)
    const [w, d, floor, h] = store ? [4, 3, 0.75, 2.3] : [4.8, 3.8, 1.55, 2.1]
    for (const px of [-1, 0, 1]) for (const pz of [-1, 1]) rod(o, px ? cane : old, [px * (w / 2 - 0.1), (floor + h) / 2 - 1, pz * (d / 2 - 0.1)], [0.17, floor + h + 2, 0.17])
    add(o, GEO.box, old, [0, floor - 0.06, 0], [w + 0.35, 0.14, d + 0.35])
    for (const pz of [-1, 1]) rod(o, cane, [0, floor + h, pz * d / 2], [0.14, w + 0.6, 0.14], [0, 0, Math.PI / 2])
    const walls = []
    const front = d / 2
    if (store) {
      walls.push(board(w, 0.95, 0, floor + 0.48, front), board(0.7, h, -w / 2 + 0.35, floor + h / 2, front), board(0.7, h, w / 2 - 0.35, floor + h / 2, front))
      add(o, GEO.box, cane, [0, floor + 0.98, front + 0.2], [w - 0.9, 0.08, 0.5])
      const uvOf = (geo, v0, v1) => { const uv = geo.attributes.uv; for (let i = 0; i < 4; i++) uv.setY(i, lerp(v0, v1, uv.getY(i))); return geo }
      put(o, mergeGeometries([uvOf(new THREE.PlaneGeometry(w - 0.1, 0.82).translate(0, floor + h + 0.12, front + 0.72), 0.5, 1), uvOf(new THREE.PlaneGeometry(w - 1.2, 1.3).translate(0, floor + 1.68, front - 0.5), 0, 0.5)]), shop)
    } else {
      /* two windows propped open and a doorway with a ladder */
      walls.push(board(w, 0.8, 0, floor + 0.4, front), board(w, 0.35, 0, floor + h - 0.17, front), ...[-w / 2 + 0.3, w / 2 - 0.3, 0.25].map((px) => board(px === 0.25 ? 0.5 : 0.6, h, px, floor + h / 2, front)))
      for (const px of [-0.95, 1.2]) {
        walls.push(board(1.25, 0.95, px, floor + h - 0.52, front + 0.46, 0, -1.05))
        rod(o, cane, [px, floor + 1.12, front + 0.42], [0.04, 0.95, 0.04], [0.95, 0, 0])
      }
      add(o, GEO.box, solid('#2a190c'), [0, floor + h / 2, 0], [w - 0.4, h - 0.2, 0.1])
      for (const k of [-0.32, 0.32]) rod(o, cane, [w / 2 + 0.55, floor / 2 - 0.1, k], [0.08, floor + 0.7, 0.08], [0, 0, 0.42])
      for (let i = 0; i < 4; i++) rod(o, old, [w / 2 + 0.92 - i * 0.2, 0.2 + i * 0.42, 0], [0.06, 0.7, 0.06], [Math.PI / 2, 0, 0])
      for (let i = 0; i < 4; i++) add(o, GEO.bit, solid(['#ff3b7a', '#ffffff', '#ff8a1f', '#ffd21a'][i]), [-w / 2 + 0.5 + i * 0.5, floor + 0.86, front + 0.16], 0.17)
    }
    walls.push(board(w, h, 0, floor + h / 2, -d / 2), board(d, h, -w / 2, floor + h / 2, 0, Math.PI / 2), board(d, h, w / 2, floor + h / 2, 0, Math.PI / 2))
    put(o, mergeGeometries(walls), wallMat)
    put(o, roof(w + (store ? 1.5 : 1.9), d + (store ? 1.7 : 1.9), floor + h - 0.25, store ? 1.5 : 2.3, store ? 1.4 : 0.9), roofMat)
    rod(o, old, [0, floor + h + (store ? 1.24 : 2.03), 0], [0.2, store ? 2.9 : 1.9, 0.2], [0, 0, Math.PI / 2])
  }
  const jeep = (s, x, turn, k) => {
    const o = lying(s, x, turn)
    for (const [geo, material] of jeeps[k % 3]) put(o, geo, material)
  }
  const hoop = (s, x, turn) => {
    const o = upright(s, x, turn)
    rod(o, cane, [0, 1.8, 0], [0.2, 4.6, 0.2])
    add(o, GEO.box, solid('#f4ead2'), [0, 3.7, 0.16], [1.8, 1.15, 0.08])
    add(o, GEO.box, solid(FLAG.blue), [0, 3.5, 0.21], [0.7, 0.5, 0.03])
    add(o, GEO.box, solid('#f4ead2'), [0, 3.5, 0.23], [0.56, 0.36, 0.03])
    const ring = add(o, new THREE.TorusGeometry(0.27, 0.03, 6, 18), solid('#ff5a1f'), [0, 3.26, 0.52])
    ring.rotation.x = Math.PI / 2
    add(o, new THREE.CylinderGeometry(0.26, 0.17, 0.42, 10, 1, true), solid('#ffffff', { side: THREE.DoubleSide }), [0, 3.04, 0.52])
  }
  const flag = (s, x) => {
    const o = upright(s, x, 0)
    rod(o, solid('#e9edf0'), [0, 4.2, 0], [0.11, 9, 0.11])
    add(o, GEO.bit, solid('#ffd21a'), [0, 8.75, 0], 0.17)
    const sheet = new THREE.PlaneGeometry(3, 1.5, 14, 1).translate(1.55, 7.8, 0)
    const p = sheet.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.6) * 0.17 * Math.min(1, p.getX(i)))
    sheet.computeVertexNormals()
    put(o, sheet, cloth)
  }
  const fence = (s, x, long) => {
    const o = lying(s, x, 0)
    for (let i = 0; i <= long / 0.55; i++) rod(o, i % 3 ? cane : green, [0, 0.42, i * 0.55 - long / 2], [0.09, 1.25 + (i % 4) * 0.08, 0.09])
    for (const y of [0.4, 0.8]) rod(o, old, [0.05, y, 0], [0.07, long + 0.3, 0.07], [Math.PI / 2, 0, 0])
  }
  /* what stands where: metres along the trail, metres from its middle, turn */
  for (const { s, side, i } of BARRIOS) {
    const inward = -side * Math.PI / 2
    hut(s - 14, side * 30, inward + 0.2 * side)
    hut(s + 1, side * 27.4, inward, true)
    hut(s + 15, side * 31, inward - 0.25 * side)
    jeep(s - 5.5 + (i % 3) * 14, side * 21.7, i % 2 ? 0.06 : Math.PI - 0.05, i)
    if (i % 2) hoop(s + 9, side * 26.6, inward)
    else {
      const o = lying(s + 9.5, side * 25.6, side * 0.9)
      put(o, buffalo, new THREE.MeshLambertMaterial({ vertexColors: true }))
    }
    flag(s - 7.5, side * 25)
    fence(s - 17, side * 23.6, 9)
    fence(s + 20, side * 23.6, 8)
    /* a pair of drums, a pile of coconuts and potted plants by the shop */
    const o = lying(s + 1, side * 23.6, 0)
    add(o, new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14), solid('#1c62b8'), [side * 1.2, 0.47, 2.6])
    add(o, new THREE.CylinderGeometry(0.34, 0.34, 0.95, 14), solid('#c23a22'), [side * 1.5, 0.47, 3.4])
    for (let k = 0; k < 9; k++) add(o, GEO.bit, solid(k % 3 ? '#8fae3a' : '#a87a35'), [side * 0.8 + (k % 3) * 0.34, k > 5 ? 0.5 : 0.19, -2.6 - Math.floor((k % 6) / 3) * 0.36], 0.23)
  }
  /* bunting over the trail, five strings to a barangay: little flags sagging between bamboo poles */
  const pos = []
  const col = []
  const tints = [FLAG.red, FLAG.blue, FLAG.sun, FLAG.white, '#19b85a', '#ff5aa0'].map((k) => new THREE.Color(k).toArray())
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const lines = [...[...new Set(BARRIOS.map(({ s }) => s))].flatMap((s) => [-18, -9, 0, 9, 18].map((d) => s + d)), 14, 24, FINISH - 44, FINISH - 32, FINISH - 20, FINISH + 16, FINISH + 28]
  lines.forEach((s, n) => {
    for (const x of [-1, 1]) {
      const pole = upright(s, x * 19.4, 0)
      rod(pole, green, [0, 7.6, 0], [0.2, 17, 0.2])
    }
    const skew = n % 2 ? 2.4 : -2.4
    const hang = (u, out) => track.point(s + skew * u, u * 19.4, lerp(15.6, 12.7, 1 - u * u), out)
    for (let i = 0; i < 46; i++) {
      hang((i / 46) * 2 - 1, a)
      hang(((i + 0.86) / 46) * 2 - 1, b)
      const drop = 0.95 + (i % 2) * 0.12
      const sway = Math.sin(i * 1.9 + n) * 0.22
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, (a.x + b.x) / 2 + sway * 0.4, (a.y + b.y) / 2 - drop, (a.z + b.z) / 2 + sway)
      const tint = tints[(i + n) % 6]
      col.push(...tint, ...tint, ...tint)
      hang(((i + 1) / 46) * 2 - 1, b)
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, b.x, b.y - 0.05, b.z)
      col.push(0.8, 0.75, 0.6, 0.8, 0.75, 0.6, 0.8, 0.75, 0.6)
    }
  })
  const per = 46 * 6 * 3
  for (let i = 0; i < lines.length; i += 5) {
    const strip = new THREE.BufferGeometry()
    strip.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(i * per, (i + 5) * per), 3))
    strip.setAttribute('color', new THREE.Float32BufferAttribute(col.slice(i * per, (i + 5) * per), 3))
    strip.computeVertexNormals()
    /* sunlight glows through the plastic from either side */
    const m = new THREE.Mesh(strip, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }))
    m.userData.live = true
    g.add(m)
  }
  return { jeeps, buffalo }
}

/* bamboo bridges on tall legs, with a green river and outrigger boats below */
function buildBridges(track, g) {
  const slats = canvasTexture(512, 512, (c, w, h) => {
    const r = seeded(58)
    c.fillStyle = '#3a2710'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 16; i++) {
      const y = i * 32
      const tone = 0.8 + r() * 0.35
      const cane = c.createLinearGradient(0, y, 0, y + 30)
      for (const [at, k] of [[0, 0.5], [0.3, 1.1], [0.55, 0.95], [1, 0.42]]) cane.addColorStop(at, `rgb(${206 * k * tone | 0},${168 * k * tone | 0},${88 * k * tone | 0})`)
      c.fillStyle = cane
      c.fillRect(0, y, w, 30)
      /* joints of the cane, and wear */
      for (let x = r() * 90; x < w; x += 78 + r() * 40) {
        c.fillStyle = 'rgba(70,44,14,.75)'
        c.fillRect(x, y + 1, 3, 28)
        c.fillStyle = 'rgba(255,236,180,.35)'
        c.fillRect(x + 3, y + 2, 2, 26)
      }
      for (let k = 0; k < 26; k++) {
        c.fillStyle = `rgba(${r() > 0.5 ? '96,62,24' : '240,214,150'},${0.08 + r() * 0.2})`
        c.fillRect(r() * w, y + r() * 28, 14 + r() * 60, 1 + r() * 2)
      }
    }
    /* lashings along the beams underneath */
    for (const x of [40, 168, 296, 424]) for (let y = 0; y < h; y += 32) { c.fillStyle = 'rgba(48,30,12,.7)'; c.fillRect(x, y + 4, 9, 24); c.fillStyle = 'rgba(226,196,130,.5)'; c.fillRect(x + 2, y + 6, 2, 20) }
  })
  slats.wrapS = slats.wrapT = THREE.RepeatWrapping
  const deck = new THREE.MeshLambertMaterial({ map: slats, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const ripples = canvasTexture(512, 512, (c, w) => {
    const r = seeded(91)
    c.fillStyle = '#2f7f7a'
    c.fillRect(0, 0, w, w)
    for (let i = 0; i < 900; i++) {
      const [x, y, k] = [r() * w, r() * w, 12 + r() * 56]
      const light = r()
      c.strokeStyle = light > 0.86 ? 'rgba(240,252,250,.5)' : light > 0.45 ? 'rgba(120,196,190,.22)' : 'rgba(12,62,66,.24)'
      c.lineWidth = light > 0.86 ? 1.2 : 2 + r() * 4
      for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, w], [0, -w]]) {
        c.beginPath()
        c.moveTo(x + dx - k / 2, y + dy)
        c.quadraticCurveTo(x + dx, y + dy + (light - 0.5) * 9, x + dx + k / 2, y + dy)
        c.stroke()
      }
    }
  })
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping
  const water = new THREE.MeshPhongMaterial({ map: ripples, specular: '#9fc6c4', shininess: 70 })
  const v = new THREE.Vector3()
  const cane = solid('#c7a64e')
  const old = solid('#8d6d38')
  const sheet = (ss, xs, at, uvOf, material) => {
    const pos = []
    const uv = []
    const idx = []
    ss.forEach((s, i) => xs.forEach((x, j) => {
      at(s, x)
      pos.push(v.x, v.y, v.z)
      uv.push(...uvOf(s, x))
      const a = i * xs.length + j
      if (i && j) idx.push(a - xs.length - 1, a - xs.length, a - 1, a - xs.length, a, a - 1)
    }))
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.setIndex(idx)
    geo.computeVertexNormals()
    const m = new THREE.Mesh(geo, material)
    m.receiveShadow = true
    m.userData.live = true
    g.add(m)
  }
  const steps = (a, b, d) => Array.from({ length: Math.round((b - a) / d) + 1 }, (_, i, l = Math.round((b - a) / d)) => lerp(a, b, i / l))
  const stick = (a, b, k, material) => {
    const m = add(g, GEO.tube, material, [0, 0, 0], [k, a.distanceTo(b), k])
    m.position.copy(a).lerp(b, 0.5)
    m.quaternion.setFromUnitVectors(UP_Y, b.clone().sub(a).normalize())
  }
  for (const { a, b } of BRIDGES) {
    let level = Infinity
    for (let s = a; s <= b; s += 4) for (const x of [-18, 0, 18]) level = Math.min(level, track.point(s, x, 0, v).y)
    level -= 5
    sheet(steps(a + 1.5, b - 1.5, 6), [-84, -60, -40, -24, 0, 24, 40, 60, 84], (s, x) => { track.point(s, x, 0, v).y = level }, (s, x) => [spread(s, x) / 22, s / 22], water)
    sheet(steps(a + 3, b - 3, 3), [-18.3, -16, -8, 0, 8, 16, 18.3], (s, x) => track.point(s, x, profile(s, x) + 0.07, v), (s, x) => [spread(s, x) / 9, s / 5], deck)
    for (const side of [-1, 1]) {
      const rail = (s, h) => track.point(s, side * 18.15, profile(s, side * 18.15) + h)
      const posts = steps(a + 4, b - 4, 5.4)
      posts.forEach((s, i) => {
        stick(rail(s, -0.6), rail(s, 1.75), 0.12, i % 2 ? old : cane)
        if (!i) return
        for (const h of [0.75, 1.45]) stick(rail(posts[i - 1], h), rail(s, h), 0.075, cane)
        /* legs standing in the river, braced crosswise */
        const [p, q] = [track.point(posts[i - 1], side * 19.2, -0.4), track.point(s, side * 19.2, -0.4)]
        const [pd, qd] = [p.clone().setY(level - 2), q.clone().setY(level - 2)]
        stick(q, qd, 0.2, i % 2 ? cane : old)
        stick(p, qd, 0.1, old)
        stick(q, pd, 0.1, old)
      })
    }
    /* bangka: a slim hull with an outrigger on either side */
    for (const [n, x, turn] of [[0.3, 42, 0.5], [0.62, -36, -0.3], [0.5, 58, 1.2]]) {
      const o = grp(g)
      track.point(lerp(a, b, n), x, 0, o.position).y = level + 0.1
      o.rotation.y = Math.PI / 2 + turn
      const paint = solid(['#f4f0e4', '#1a62e0', '#e8b21a'][Math.round(Math.abs(x)) % 3])
      const hull = new THREE.SphereGeometry(1, 16, 10, 0, TAU, Math.PI / 2, Math.PI / 2)
      add(o, hull, solid('#ffffff', { side: THREE.DoubleSide }), [0, 0.62, 0], [0.62, 0.78, 4.6])
      add(o, new THREE.TorusGeometry(1, 0.06, 5, 24).rotateX(Math.PI / 2), paint, [0, 0.62, 0], [0.62, 1, 4.6])
      for (const z of [-1.5, 1.5]) add(o, GEO.tube, cane, [0, 0.86, z], [0.05, 5.4, 0.05], [0, 0, Math.PI / 2])
      for (const sx of [-1, 1]) add(o, GEO.tube, cane, [sx * 2.6, 0.18, 0], [0.09, 5.6, 0.09], [Math.PI / 2, 0, 0])
      add(o, GEO.box, paint, [0, 1.95, 0.4], [1.3, 0.06, 2.4])
      for (const [px, pz] of [[-0.5, -0.7], [0.5, -0.7], [-0.5, 1.5], [0.5, 1.5]]) add(o, GEO.tube, cane, [px, 1.3, pz], [0.035, 1.3, 0.035])
    }
  }
  return ripples
}

/* a tunnel through a shoulder of rock, lit by ribs of amber and cyan */
const CAVE = STONE.clone()
CAVE.side = THREE.DoubleSide
CAVE.onBeforeCompile = (sh) => {
  STONE.onBeforeCompile(sh)
  sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', 'diffuseColor.rgb *= vTop < -.05 ? .42 : .8;\n#include <normal_fragment_maps>')
}
function buildTunnel(track, g, { a, b }) {
  const rows = 26
  const around = 30
  const wall = (s, t, out) => {
    const c = Math.cos(t)
    const up = Math.pow(Math.sin(t), 0.72)
    const rough = noise3(s * 0.19, c * 3.1 + 8, up * 3 + out) - 0.5
    const end = Math.min(s - a, b - s)
    const k = out ? 3.4 + 6 * noise3(s * 0.07 + 9, c * 1.7 + 4, 3) + rough * 3 - 2.2 * smooth(8, 0, end) : rough * 1.7
    return track.point(s, c * (20.6 + k), up * (15.2 + k * 0.9) - 1.6)
  }
  const pos = []
  const quad = (p, q, r, s) => [p, q, r, q, s, r].forEach((v) => pos.push(v.x, v.y, v.z))
  const at = (i) => lerp(a, b, i / rows)
  const turn = (j) => (j / around) * Math.PI
  for (let i = 0; i < rows; i++) for (let j = 0; j < around; j++) {
    quad(wall(at(i), turn(j), 0), wall(at(i), turn(j + 1), 0), wall(at(i + 1), turn(j), 0), wall(at(i + 1), turn(j + 1), 0))
    quad(wall(at(i), turn(j + 1), 1), wall(at(i), turn(j), 1), wall(at(i + 1), turn(j + 1), 1), wall(at(i + 1), turn(j), 1))
  }
  for (let j = 0; j < around; j++) {
    quad(wall(a, turn(j), 1), wall(a, turn(j + 1), 1), wall(a, turn(j), 0), wall(a, turn(j + 1), 0))
    quad(wall(b, turn(j), 0), wall(b, turn(j + 1), 0), wall(b, turn(j), 1), wall(b, turn(j + 1), 1))
  }
  const loose = new THREE.BufferGeometry()
  loose.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const geo = mergeVertices(loose, 0.01)
  geo.computeVertexNormals()
  const rock = new THREE.Mesh(geo, CAVE)
  rock.castShadow = rock.receiveShadow = rock.userData.live = true
  g.add(rock)
  for (let s = a + 5, i = 0; s < b; s += 11, i++) {
    const pts = Array.from({ length: 19 }, (_, j) => {
      const t = lerp(0.12, Math.PI - 0.12, j / 18)
      return track.point(s, Math.cos(t) * 19.4, Math.pow(Math.sin(t), 0.72) * 14.1 - 1.6)
    })
    g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 36, 0.17, 5), neon(i % 2 ? '#19d3ff' : '#ffb020', 1.5)))
  }
}

/* warning boards on both sides well ahead of each surprise, and hazard stripes where it will strike */
function buildSigns(track, g, patch) {
  const kinds = ['slide', 'fell', 'geyser', 'swing']
  const board = canvasTexture(1024, 256, (c) => {
    kinds.forEach((kind, i) => {
      c.save()
      c.translate(i * 256 + 128, 128)
      c.fillStyle = '#14100c'
      c.beginPath(); c.moveTo(0, -126); c.lineTo(126, 0); c.lineTo(0, 126); c.lineTo(-126, 0); c.fill()
      c.fillStyle = '#ffb61a'
      c.beginPath(); c.moveTo(0, -112); c.lineTo(112, 0); c.lineTo(0, 112); c.lineTo(-112, 0); c.fill()
      c.fillStyle = c.strokeStyle = '#14100c'
      c.lineWidth = 11
      c.lineCap = 'round'
      const disc = (x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill() }
      const line = (...p) => { c.beginPath(); p.forEach(([x, y], n) => (n ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke() }
      if (kind === 'slide') { c.beginPath(); c.moveTo(-66, 44); c.lineTo(-66, -34); c.lineTo(-36, -20); c.lineTo(-14, 44); c.fill(); disc(4, -36, 17); disc(34, 2, 15); disc(14, 36, 12); line([-66, 48], [66, 48]) }
      if (kind === 'fell') { line([-58, 48], [58, 48]); c.lineWidth = 17; line([-46, 42], [38, -12]); c.lineWidth = 9; line([2, 10], [-2, -20]); line([22, -2], [22, -34]); line([22, -4], [50, 8]); line([4, 10], [32, 24]) }
      if (kind === 'geyser') { line([-52, 48], [52, 48]); line([0, 40], [0, -44]); line([-26, -18], [0, -48], [26, -18]); line([-26, 34], [-40, -4]); line([26, 34], [40, -4]) }
      if (kind === 'swing') { line([-60, -46], [60, -46]); c.lineWidth = 7; line([-10, -44], [-34, 18]); line([22, -44], [-2, 28]); c.lineWidth = 24; line([-46, 14], [12, 38]) }
      c.restore()
    })
  })
  const faces = []
  const seen = new Set()
  const post = solid('#7a5230')
  const stripes = []
  for (const [s, x, kind] of SURPRISES) {
    const cell = kinds.indexOf(kind)
    if (cell < 0) continue
    if (kind === 'slide') patch(s - 2, 0, 27, 4, () => 0.07, null, 3, stripes)
    if (kind === 'fell') patch(s - 1.6, x * (FELL.from - FELL.long / 2 - 1.2), FELL.long - 3.4, 3.2, () => 0.07, null, 3, stripes)
    if (kind === 'swing') patch(s - 1.8, 0, 17, 3.6, () => 0.07, null, 3, stripes)
    const key = kind + Math.round(s / 60)
    if (seen.has(key)) continue
    seen.add(key)
    for (const side of [-1, 1]) {
      const at = s - 92
      const h = profile(at, side * 19.4)
      const face = new THREE.PlaneGeometry(3.3, 3.3)
      const uv = face.attributes.uv
      for (let i = 0; i < 4; i++) uv.setX(i, (uv.getX(i) + cell) / 4)
      const q = track.quat(at)
      face.applyQuaternion(q)
      const p = track.point(at, side * 19.4, h + 3.9)
      faces.push(face.translate(p.x, p.y, p.z))
      const leg = add(g, GEO.tube, post, [0, 0, 0], [0.1, 4, 0.1])
      track.point(at - 0.1, side * 19.4, h + 1.8, leg.position)
      leg.quaternion.copy(q)
    }
  }
  g.add(new THREE.Mesh(mergeGeometries(faces), new THREE.MeshBasicMaterial({ map: board, alphaTest: 0.5 })))
  const zebra = canvasTexture(512, 64, (c, w, h) => {
    for (let i = -1; i < 16; i++) {
      c.fillStyle = i % 2 ? 'rgba(20,14,10,.55)' : 'rgba(255,176,26,.8)'
      c.beginPath(); c.moveTo(i * 36, h); c.lineTo(i * 36 + 36, h); c.lineTo(i * 36 + 72, 0); c.lineTo(i * 36 + 36, 0); c.fill()
    }
  })
  g.add(new THREE.Mesh(mergeGeometries(stripes), new THREE.MeshLambertMaterial({ map: zebra, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })))
}

function buildCourse(track, nature) {
  const g = new THREE.Group()
  const v = new THREE.Vector3()
  const rnd = seeded(4242)

  /* one continuous surface: the ridden trail in the middle, turf and canyon walls on both sides */
  const half = [0, 3, 6, 9, 11.5, 13.5, 14.8, 16, 17.8, 19.5, 21, 23, 25, 26.8, 28.4, 30, 31.6, 33.2, 34.8, 36.4, 38, 39.6, 41.4, 43.5, 47, 51.5, 57, 63.5, 70, 77, 84]
  const xs = [...half.slice(1).reverse().map((x) => -x), ...half]
  const rows = Math.floor((S1 - S0) / 3)
  const across = xs.length
  const pos = []
  const uv = []
  const col = []
  const side = []
  const cover = []
  const idx = []
  const earth = new THREE.Color('#85583f')
  const clay = new THREE.Color('#78350f')
  const grass = new THREE.Color('#4a8a12')
  const meadow = new THREE.Color('#74ab20')
  for (let i = 0; i <= rows; i++) {
    const s = Math.min(S1 - 0.1, S0 + i * 3)
    const { R } = track.frame(s, TMP_FRAME)
    const [rx, ry, rz] = [R.x, R.y, R.z]
    /* the walls of the half-pipe are dug out of bare earth */
    const dug = pipeAt(s) * 4.5
    xs.forEach((x, j) => {
      const h = profile(s, x)
      track.point(s, x, h, v)
      pos.push(v.x, v.y, v.z)
      uv.push(spread(s, x) / SOIL_TILE, s / SOIL_TILE)
      side.push(rx, ry, rz)
      const a = Math.abs(x)
      const ridden = Math.max(1 - smooth(14.2 + dug, 20.5 + dug, a), a > 14 ? barrioAt(s, x) * (1 - smooth(27, 35, a)) * 0.92 : 0)
      const steep = Math.abs(profile(s, x + 0.9) - profile(s, x - 0.9)) / 1.8
      cover.push(ridden, a > 21 ? smooth(1.15, 2.1, steep) : 0)
      const tone = clamp(noise3(s * 0.05, x * 0.07, 3) * 1.5 - 0.3, 0, 1)
      TMP_C.copy(earth).lerp(clay, tone * 0.4)
      if (ridden < 0.75) TMP_C.lerp(grass.clone().lerp(meadow, tone), smooth(0.75, 0.25, ridden))
      col.push(TMP_C.r, TMP_C.g, TMP_C.b)
      if (i < rows && j < across - 1) {
        const k = i * across + j
        idx.push(k, k + 1, k + across, k + 1, k + across + 1, k + across)
      }
    })
  }
  const land = new THREE.BufferGeometry()
  for (const [name, list, n] of [['position', pos, 3], ['uv', uv, 2], ['color', col, 3], ['aSide', side, 3], ['aCover', cover, 2]]) land.setAttribute(name, new THREE.Float32BufferAttribute(list, n))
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
    const mesh = new THREE.Mesh(piece, nature.ground)
    mesh.receiveShadow = true
    g.add(mesh)
  }

  /* the ruins stand on the shoulder of the hill, upright whatever the slope */
  const RUINS = [[118, 33, 1.12, -0.5], [2440, -34, 1.05, 0.7], [4600, 34, 1.15, -0.4]]
  for (const [s, x, k, turned] of RUINS) {
    const { geo, mat } = cagsawa()
    const m = new THREE.Mesh(geo, mat)
    const low = Math.min(...[-5, 0, 5].flatMap((a) => [-4, 0, 5].map((b) => track.point(s + a, x + b, profile(s + a, x + b), v).y)))
    track.point(s, x, 0, m.position)
    m.position.y = low - 0.2
    m.scale.setScalar(k)
    const { F } = track.frame(s, TMP_FRAME)
    m.rotation.y = Math.atan2(F.x, F.z) + Math.PI + turned
    m.castShadow = m.receiveShadow = true
    g.add(m)
  }
  /* forest and boulders */
  const mat4 = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const sc = new THREE.Vector3()
  const trees = []
  for (let tries = 0; trees.length < 5000 && tries < 23800; tries++) {
    const s = S0 + 10 + rnd() * (S1 - S0 - 40)
    const x = (rnd() > 0.5 ? 1 : -1) * (25.5 + Math.pow(rnd(), 1.25) * 56)
    if (noise3(s * 0.03 + 5, x * 0.045, 9) < 0.3 + rnd() * 0.2) continue
    if (Math.abs(profile(s, x + 1.4) - profile(s, x - 1.4)) > 3.4) continue
    if ((inTunnel(s, 5) && Math.abs(x) < 40) || bridgeAt(s) > 0.01) continue
    if ((barrioAt(s, x) > 0.1 && Math.abs(x) < 38) || RUINS.some((k) => Math.abs(s - k[0] + 5) < 15 && Math.abs(x - k[1]) < 13) || (paddyAt(s, x) > 0 && Math.abs(x) < STEP.from + STEP.run * STEP.levels + 2)) continue
    const p = track.point(s, x, profile(s, x) - 0.12)
    trees.push({ p, s, k: 0.75 + rnd() * rnd() * 1.35, tall: 0.95 + rnd() * 0.45, turn: rnd() * TAU, kind: species(s, x, rnd()), leanX: (rnd() - 0.5) * 0.07, leanZ: (rnd() - 0.5) * 0.07 })
  }
  for (let s = S0 + 30, k = 0; s < FINISH + 90; s += 7 + rnd() * 13, k++) {
    const side = k % 2 ? 1 : -1
    const x = side * (21.2 + rnd() * 3.4)
    if ((s > -30 && s < 46) || Math.abs(s - FINISH) < 86 || inTunnel(s, 12) || bridgeAt(s - 5) > 0 || bridgeAt(s + 5) > 0 || barrioAt(s, x) > 0 || pipeAt(s) > 0.05 || RUINS.some((k) => k[1] * x > 0 && Math.abs(s - k[0] + 8) < 20)) continue
    if (paddyAt(s, x) > 0 && rnd() < 0.62) continue
    trees.push({ p: track.point(s, x, profile(s, x) - 0.12), s, k: 1.25 + rnd() * 0.6, tall: 1 + rnd() * 0.32, turn: rnd() * TAU, kind: rnd() < 0.86 ? (rnd() > 0.5 ? 0 : 1) : 3, leanX: (rnd() - 0.5) * 0.16, leanZ: (rnd() - 0.5) * 0.16 })
  }
  /* in riding order, so near trees are drawn first and hide the ones behind them cheaply */
  trees.sort((a, b) => a.s - b.s).forEach((t, i) => { t.look = t.kind + (i % 2) * TREE_KINDS })
  const forest = plantForest(g, nature.trees, trees, 42, 54, 420)
  for (let from = S0 + 10, n = 0; from < S1 - 30; from += 200, n++) {
    const rocks = new THREE.InstancedMesh(nature.boulders[n % 3], STONE, 14)
    for (let i = 0; i < 14; i++) {
      const s = from + rnd() * 196
      const out = rnd()
      const x = (rnd() > 0.5 ? 1 : -1) * (23.5 + out * 44)
      const k = barrioAt(s, x) > 0 || (paddyAt(s, x) > 0 && Math.abs(x) > 24) ? 0 : 0.45 + rnd() * (0.9 + out * 2.1)
      track.point(s, x, profile(s, x) - 0.75 * k, v)
      mat4.compose(v, q.setFromEuler(e.set((rnd() - 0.5) * 0.5, rnd() * TAU, (rnd() - 0.5) * 0.5)), sc.set(k * (0.85 + rnd() * 0.4), k * (0.8 + rnd() * 0.5), k))
      rocks.setMatrixAt(i, mat4)
    }
    rocks.castShadow = rocks.receiveShadow = true
    rocks.computeBoundingSphere()
    g.add(rocks)
  }

  /* tufts of grass, thickest right at the edge of the trail */
  for (let from = S0 + 40, n = 0; from < FINISH + 90; from += 26, n++) {
    for (const side of [-1, 1]) growTufts(g, (r) => {
      const s = from + r() * 26
      const x = side * (17.2 + pipeAt(s) * 4.4 + Math.pow(r(), 2.1) * 16)
      if (noise3(s * 0.21, x * 0.24, 6) < 0.4 || Math.abs(profile(s, x + 0.7) - profile(s, x - 0.7)) > 1.9) return null
      if (inTunnel(s, 3) || bridgeAt(s) > 0.02) return null
      if (barrioAt(s, x) > 0.35 && Math.abs(x) > 18.6) return null
      return track.point(s, x, profile(s, x) - 0.05)
    }, 560, n * 2 + (side > 0 ? 1 : 0))
  }

  growRice(track, g)
  const town = growBarrios(track, g)
  const river = buildBridges(track, g)

  /* rocks strewn along both edges of the trail */
  for (let from = S0 + 20, n = 0; from < FINISH - 60; from += 130, n++) {
    const small = new THREE.InstancedMesh(nature.boulders[(n + 1) % 3], STONE, 22)
    for (let i = 0; i < 22; i++) {
      const s = from + rnd() * 128
      const x = (rnd() > 0.5 ? 1 : -1) * (19.3 + rnd() * 4.5)
      const k = barrioAt(s, x) > 0.2 ? 0 : 0.1 + rnd() * rnd() * 0.42
      track.point(s, x, profile(s, x) - 0.35 * k, v)
      mat4.compose(v, q.setFromEuler(e.set((rnd() - 0.5) * 0.7, rnd() * TAU, (rnd() - 0.5) * 0.7)), sc.set(k * (0.8 + rnd() * 0.5), k * (0.7 + rnd() * 0.5), k))
      small.setMatrixAt(i, mat4)
    }
    small.receiveShadow = true
    small.computeBoundingSphere()
    g.add(small)
  }

  /* wooden stakes with a reflector mark the edges */
  const count = Math.floor((FINISH + 40) / 16)
  const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.13, 1.9, 7).translate(0, 0.95, 0), solid('#7a5230'), count * 2)
  const bulb = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.135, 0.135, 0.34, 7).translate(0, 1.55, 0), new THREE.MeshBasicMaterial({ color: '#ffffff' }), count * 2)
  for (let i = 0; i < count; i++) {
    for (const side of [0, 1]) {
      const s = i * 16 + 4
      const x = side ? 18.7 : -18.7
      mat4.compose(track.point(s, x, profile(s, x) - 0.1, v), track.quat(s, q), sc.set(1, 1, 1))
      const k = i * 2 + side
      post.setMatrixAt(k, mat4)
      bulb.setMatrixAt(k, mat4)
      bulb.setColorAt(k, TMP_C.set(side ? '#19d3ff' : '#ffb020'))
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

  /* ramps: planks nailed across, with worn painted arrows, on a timber frame packed with dirt */
  const planks = (paint, seed) => canvasTexture(512, 512, (c, w, h) => {
    const r = seeded(seed)
    const n = 11
    for (let i = 0; i < n; i++) {
      const y = (i * h) / n
      const tone = 0.78 + r() * 0.42
      c.fillStyle = `rgb(${178 * tone | 0},${122 * tone | 0},${70 * tone | 0})`
      c.fillRect(0, y, w, h / n)
      for (let k = 0; k < 26; k++) {
        c.strokeStyle = `rgba(${r() > 0.4 ? '70,38,14' : '255,220,170'},${0.08 + r() * 0.18})`
        c.lineWidth = 0.8 + r() * 1.8
        const at = y + r() * (h / n)
        c.beginPath()
        c.moveTo(0, at)
        c.bezierCurveTo(w * 0.3, at + (r() - 0.5) * 9, w * 0.7, at + (r() - 0.5) * 9, w, at)
        c.stroke()
      }
    }
    if (paint) {
      c.globalAlpha = 0.86
      c.strokeStyle = paint
      sunburst(c, w / 2, h * 0.86, 62, paint)
      c.lineWidth = 46
      for (let i = -1; i <= 2; i++) {
        const y = (i * h) / 2
        c.beginPath()
        c.moveTo(w * 0.14, y + 168)
        c.lineTo(w * 0.5, y + 36)
        c.lineTo(w * 0.86, y + 168)
        c.stroke()
      }
      c.globalAlpha = 1
    }
    for (let i = 0; i < n; i++) {
      const y = (i * h) / n
      c.fillStyle = 'rgba(38,20,8,0.85)'
      c.fillRect(0, y, w, 3.5)
      for (const x of [0.04, 0.35, 0.65, 0.96]) {
        c.beginPath()
        c.arc(x * w, y + h / n / 2, 4, 0, TAU)
        c.fill()
      }
      for (let k = 0; k < 40; k++) {
        c.fillStyle = `rgba(${120 + r() * 30 | 0},${78 + r() * 20 | 0},${46 + r() * 14 | 0},${0.12 + r() * 0.3})`
        c.fillRect(r() * w, y + r() * (h / n), 4 + r() * 26, 1 + r() * 3)
      }
    }
  })
  const deckOf = (paint, seed) => {
    const map = planks(paint, seed)
    map.wrapT = THREE.RepeatWrapping
    return new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.1, side: THREE.DoubleSide })
  }
  const decks = { kicker: deckOf('#ffb020', 5), table: deckOf('#19d3ff', 9), hip: deckOf('#d6f04a', 13) }
  const wallMat = solid('#7a4e2b', { side: THREE.DoubleSide })
  const beamMat = solid('#a8713f')
  const lipMat = neon('#ffb020', 0.55)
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
      /* uprights and a top rail, proud of the side wall */
      for (let d = 2.5; d < r.len; d += 2.5) {
        const h = rampHeight(r, r.s + d)
        if (h < 0.5) continue
        const beam = new THREE.Mesh(new THREE.BoxGeometry(0.2, h, 0.24), beamMat)
        track.point(r.s + d, x + sx * 0.06, profile(r.s + d, x) + h / 2 - 0.06, beam.position)
        track.quat(r.s + d, beam.quaternion)
        g.add(beam)
      }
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
    const lip = new THREE.Mesh(new THREE.BoxGeometry(r.w * WIDER, 0.22, 0.3), lipMat)
    track.point(lipOf(r), r.x, r.h + 0.1 + profile(end, r.x), lip.position)
    track.quat(lipOf(r), lip.quaternion)
    g.add(lip)
    for (const sx of [-1, 1]) {
      const flag = grp(g)
      const fx = r.x + sx * (r.w / 2 + 0.6)
      track.point(lipOf(r), fx, profile(r.s, fx), flag.position)
      track.quat(r.s, flag.quaternion)
      add(flag, GEO.tube, solid('#8a5c36'), [0, r.h * 0.5 + 1.4, 0], [0.08, r.h + 2.8, 0.08])
      add(flag, GEO.box, neon(sx < 0 ? '#ff8a1f' : '#19d3ff', 0.6), [sx * 0.75, r.h + 2.1, 0], [1.4, 1.1, 0.06])
    }
  }

  /* turbo strips: glowing amber with cyan arrows racing along them */
  const padTex = chevrons('#ff9d0a', '#3df0ff', 2)
  padTex.wrapT = THREE.RepeatWrapping
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, polygonOffset: true, polygonOffsetFactor: -4 })
  const padHalo = glow('#ffa21a', 0.42)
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
  const rust = [solid('#a4552a'), solid('#8a4322'), solid('#6d3319')]
  const legMat = solid('#5b4030')
  const bark = new THREE.MeshLambertMaterial({ map: canvasTexture(256, 256, (c, w, h) => {
    const r = seeded(77)
    c.fillStyle = '#93836c'
    c.fillRect(0, 0, w, h)
    for (let i = 0; i < 700; i++) {
      c.fillStyle = ['rgba(70,54,40,.34)', 'rgba(206,194,170,.3)', 'rgba(108,116,74,.24)', 'rgba(120,96,70,.4)'][i % 4]
      c.fillRect(r() * w, r() * h, 3 + r() * 9, 4 + r() * 26)
    }
    /* scars where the fronds fell off */
    for (let x = 0; x < w; x += 21.33) {
      c.fillStyle = 'rgba(58,44,32,.5)'
      for (let y = 0; y < h; y += 4) c.fillRect(x + Math.sin(y * 0.0982) * 0.9 + r() * 0.8, y, 3.2, 4)
      c.fillStyle = 'rgba(214,202,178,.26)'
      for (let y = 0; y < h; y += 4) c.fillRect(x + 4 + Math.sin(y * 0.0982) * 0.9 + r() * 0.8, y, 3, 4)
    }
  }) })
  bark.map.wrapS = bark.map.wrapT = THREE.RepeatWrapping
  bark.map.repeat.set(9, 2)
  const ringed = new THREE.MeshLambertMaterial({ map: canvasTexture(256, 256, (c, w) => {
    const r = seeded(12)
    c.fillStyle = '#5a2c17'
    c.fillRect(0, 0, w, w)
    for (let k = 118; k > 3; k -= 3 + r() * 4) {
      c.fillStyle = ['#d99a63', '#c5814c', '#e2ab76', '#b87443'][Math.floor(r() * 4)]
      c.beginPath()
      c.ellipse(128, 128, k, k * (0.96 + r() * 0.05), r(), 0, TAU)
      c.fill()
    }
  }) })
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
  const wood = solid('#c98f58')
  for (const r of RAILS) {
    if (r.kind === 'log' || r.kind === 'giant') {
      /* a fallen coconut palm; the giant one is wider and sawn flat for riding */
      const giant = r.kind === 'giant'
      const thick = giant ? 1.42 : 0.86
      const mid = giant ? r.h - 1.06 : r.h - thick
      const trunk = tube(r, r.a, r.b, thick, bark, mid - r.h, 16)
      trunk.receiveShadow = true
      for (const [s, turn] of [[r.a, 0], [r.b, Math.PI]]) {
        const cap = new THREE.Mesh(new THREE.CircleGeometry(thick, 22), ringed)
        track.point(s, railX(r, s), mid, cap.position)
        track.quat(s, cap.quaternion).multiply(q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn))
        g.add(cap)
      }
      if (giant) {
        const len = r.b - r.a
        for (let i = 0; i < 12; i++) {
          const s = r.a + (len * (i + 0.5)) / 12
          const top = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.14, len / 12 + 0.12), i % 2 ? wood : beamMat)
          track.point(s, r.x0, r.h - 0.07, top.position)
          track.quat(s, top.quaternion)
          g.add(top)
        }
        patch(r.a - 2.6, r.x0, 2.5, 2.7, (t) => t * r.h, decks.kicker, 3)
      }
      /* stubs of broken branches */
      for (let s = r.a + 6; s < r.b - 4; s += 7.5) {
        const k = Math.round(s) % 2 ? 1 : -1
        const stub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.16, 1.2, 6).translate(0, 0.6, 0), rust[2])
        track.point(s, railX(r, s) + k * thick * 0.8, mid + 0.1, stub.position)
        track.quat(s, stub.quaternion).multiply(q.setFromEuler(e.set(0.4, 0, -k * 1.2)))
        g.add(stub)
      }
      continue
    }
    /* a canyon guardrail on its posts: a round top edge to grind on, over two folded steel ribs */
    tube(r, r.a, r.b, 0.13, rust[0], -0.12, 7)
    tube(r, r.a, r.b, 0.16, rust[1], -0.46, 5)
    tube(r, r.a, r.b, 0.15, rust[0], -0.78, 5)
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.2, 2.2), rust[1])
    track.point(r.a - 0.8, r.x0, r.h * 0.5, foot.position)
    track.quat(r.a, foot.quaternion).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.75))
    g.add(foot)
    for (let s = r.a + 1; s < r.b; s += 5) {
      const h = railH(r, s)
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, h - 0.1, 0.2), legMat)
      track.point(s, railX(r, s), (h - 0.1) / 2 - 0.2, leg.position)
      track.quat(s, leg.quaternion)
      g.add(leg)
    }
  }

  /* half-pipe coping: a bright line along each rim, and flags where the wall is tall enough to launch from */
  for (const p of PIPES) {
    for (const side of [-1, 1]) {
      const pts = []
      for (let s = p.a; s <= p.b; s += 6) pts.push(track.point(s, side * 16.4, profile(s, side * 16.4) + 0.1))
      const line = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.13, 5), neon(side < 0 ? '#ffb020' : '#19d3ff', 0.7))
      g.add(line)
    }
  }

  /* the crew chalks a line over the crest of every roller */
  const dye = ['#ffe2b0', '#ffb020'].map((color) => new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.6, polygonOffset: true, polygonOffsetFactor: -3 }))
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
    tree: () => new THREE.Mesh(nature.trees.shapes[3], nature.trees.near),
    fence: () => {
      /* a bamboo fence, lashed at every crossing */
      const cane = (r, l) => new THREE.CylinderGeometry(r, r, l, 8)
      return single([
        ...[-4, -2, 0, 2, 4].map((x, i) => [cane(0.11, 1.95), i % 2 ? '#a9b04a' : '#c7a64e', x, 0.72, -0.14]),
        ...[0.38, 0.84, 1.3].map((y, i) => [cane(0.095, 8.7), ['#d8b95c', '#b7b04c', '#cfa94a'][i], 0, y, 0.03, 0, 0, Math.PI / 2 + (i - 1) * 0.012]),
        ...[-3, -1, 1, 3].map((x) => [cane(0.07, 1.5), '#8f9a3c', x, 0.82, 0.14, 0, 0, x > 0 ? 0.5 : -0.5]),
        ...[-4, -2, 0, 2, 4].flatMap((x) => [0.38, 0.84, 1.3].map((y) => [box(0.2, 0.24, 0.32), '#5e4424', x, y, -0.04, 0, 0, 0.7])),
        ...[-3.4, -2, -0.6, 0.8, 2.2, 3.5].map((y, i) => [cane(0.104, 0.05), '#8c7434', y, 1.3 - (i % 3) * 0.46, 0.03, 0, 0, Math.PI / 2]),
      ])
    },
    hay: () => {
      /* sacks of rice stacked like bricks, each with a printed band */
      const sack = new THREE.SphereGeometry(1, 16, 12)
      const p = sack.attributes.position
      const puff = (v, k) => Math.sign(v) * Math.pow(Math.abs(v), k)
      for (let i = 0; i < p.count; i++) p.setXYZ(i, puff(p.getX(i), 0.42) * 0.62, puff(p.getY(i), 0.6) * 0.27, puff(p.getZ(i), 0.45) * 0.4)
      sack.computeVertexNormals()
      const band = sack.clone().scale(0.34, 1.03, 1.03)
      const mouth = new THREE.BoxGeometry(0.07, 0.14, 0.62)
      return single([[-0.64, 0.26, -0.42], [0.64, 0.26, -0.42], [-0.62, 0.26, 0.44], [0.66, 0.26, 0.44], [-0.6, 0.76, 0.02], [0.62, 0.76, -0.02], [0, 1.26, 0], [-0.03, 1.75, 0.02]].flatMap(([x, y, z], i) => {
        const turn = [0.05, -0.06, 0.1, -0.04, 0.12, -0.1, 0.2, 1.5][i]
        const [c, s] = [Math.cos(turn), Math.sin(turn)]
        return [[sack, i % 3 === 1 ? '#e6d6b0' : '#f4eee0', x, y, z, 0, turn, 0], [band, ['#d3142a', '#0a3fa8', '#1a9a4a', '#d3142a'][i % 4], x, y, z, 0, turn, 0], ...[-0.63, 0.63].map((d) => [mouth, '#d8c69a', x + c * d, y, z - s * d, 0, turn, 0])]
      }))
    },
    ball: () => {
      /* a runaway boulder */
      const m = new THREE.Mesh(nature.boulders[1].clone().translate(0, -0.72, 0).scale(1, 1.12, 1.08), STONE)
      return m
    },
    gate: (o) => single([-1, 1].flatMap((side) => {
      const c = o.s % 36 < 18 ? '#e8203a' : '#1a62e0'
      return [
        [new THREE.CylinderGeometry(0.07, 0.07, 3.1, 7), '#8a5c36', side * 3.2, 1.4, 0],
        [box(1.1, 1.25, 0.05), c, side * 3.8, 2.1, 0], [box(1.1, 0.3, 0.06), '#ffffff', side * 3.8, 2.1, 0], [box(0.3, 0.3, 0.08), '#ffd21a', side * 3.8, 2.1, 0, 0, 0, Math.PI / 4], [orb(0.13), c, side * 3.2, 3, 0],
      ]
    })),
  }
  make.jeep = (o) => {
    const m = new THREE.Group()
    for (const [geo, material] of town.jeeps[Math.abs(Math.round(o.x / 4.8)) % 3]) {
      const part = new THREE.Mesh(geo, material)
      part.castShadow = part.receiveShadow = true
      m.add(part)
    }
    return m
  }
  make.carabao = () => new THREE.Mesh(town.buffalo, craft)
  Object.assign(make, surprises(track, g, { single, orb, box, bark, ringed, nature }))
  const hazards = OBSTACLES.map((o) => {
    const m = make[o.kind](o)
    if (o.kind === 'fence' || o.kind === 'hay' || o.kind === 'gate' || o.kind === 'jeep' || o.kind === 'carabao' || o.wakes) track.quat(o.s, m.quaternion)
    else m.rotation.y = o.s
    track.point(o.s, o.x, profile(o.s, o.x) + ({ ball: 1.85, rock: -0.2, tree: -0.2 }[o.kind] || 0), m.position)
    if (o.kind === 'tree') m.scale.setScalar(0.72)
    m.castShadow = m.receiveShadow = m.userData.live = true
    g.add(m)
    m.traverse((k) => { k.userData.live = true })
    return { ...o, mesh: m, base: m.quaternion.clone(), spin: new THREE.Quaternion(), passed: false, t: -1, off: false, h: 0, vh: 0 }
  })

  /* arches and banners */
  const banner = (text, bg, fg, checker) => new THREE.MeshBasicMaterial({
    map: canvasTexture(1380, 160, (c, w, h) => {
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
      if (checker) {
        for (let x = 0; x < 44; x++) for (let y = 0; y < 5; y++) {
          c.fillStyle = (x + y) % 2 ? '#ffffff' : '#170f3d'
          c.fillRect(x * 32, y * 32, 32, 32)
        }
        c.fillStyle = bg
        c.fillRect(w / 2 - 270, 0, 540, h)
      }
      if (!checker) {
        for (const [y, color] of [[0, '#0a3fa8'], [9, '#ffffff'], [142, '#ffffff'], [151, '#d3142a']]) { c.fillStyle = color; c.fillRect(0, y, w, 9) }
        for (const x of [86, w - 86]) sunburst(c, x, h / 2, 62, fg)
      }
      c.fillStyle = fg
      c.font = `condensed 700 112px ${DISPLAY}`
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(text, w / 2, h / 2 + 6, checker ? 480 : 1090)
    }),
  })
  const lanterns = []
  const arch = (s, material, color) => {
    for (const x of [-14.6, -8, 8, 14.6]) lanterns.push([s, x])
    const a = grp(g)
    track.point(s, 0, 0, a.position)
    track.quat(s, a.quaternion)
    for (const sx of [-1, 1]) {
      for (const [dx, dz, k] of [[0, 0.3, '#a9b04a'], [-0.42, -0.2, '#8f9a3c'], [0.42, -0.2, '#c2ae52']]) add(a, GEO.tube, solid(k), [sx * 18.5 + dx, 9, dz], [0.4, 23, 0.4])
      for (let y = 1; y < 18; y += 4) add(a, GEO.tube, neon(color, 0.35), [sx * 18.5, y, 0], [1.02, 0.5, 1.02])
      add(a, GEO.tube, solid('#b5a84c'), [sx * 15.4, 14.4, 0], [0.32, 6.4, 0.32], [0, 0, sx * -0.75])
    }
    add(a, GEO.box, solid('#5a371d'), [0, 18.5, 0], [38.6, 5.2, 1])
    for (const y of [15.8, 21.2]) add(a, GEO.tube, solid('#c2ae52'), [0, y, 0], [0.42, 41, 0.42], [0, 0, Math.PI / 2])
    const face = new THREE.Mesh(new THREE.PlaneGeometry(36, 4.6), material)
    face.position.set(0, 18.5, 0.56)
    a.add(face)
    const rear = face.clone()
    rear.rotation.y = Math.PI
    rear.position.z = -0.56
    a.add(rear)
    a.scale.x = spread(s, 18.5) / 18.5
    return a
  }
  arch(6, banner('WILDBEAST MOUNTAINBOARD', '#d9480f', '#ffe11a'), '#ffe11a')
  arch(650, banner('GO BIG', '#19d3ff', '#170f3d'), '#19d3ff')
  arch(1050, banner('GET WILD', '#9dff2e', '#170f3d'), '#9dff2e')
  arch(1432, banner('HOLD ON', '#ffe11a', '#170f3d'), '#ffe11a')
  arch(2274, banner('FULL SPEED', '#ffe11a', '#170f3d'), '#ffe11a')
  arch(1980, banner('HALF-PIPE', '#ffb020', '#170f3d'), '#ffb020')
  arch(2378, banner('GO BIG', '#19d3ff', '#170f3d'), '#19d3ff')
  arch(2838, banner('BIG AIR', '#d9480f', '#ffe11a'), '#ff6a1a')
  arch(3030, banner('SURPRISE CANYON', '#7a2bf0', '#ffe11a'), '#ffb020')
  arch(3730, banner('HALF-PIPE', '#ffb020', '#170f3d'), '#ffb020')
  arch(2988, banner('HALFWAY', '#ffe11a', '#170f3d'), '#ffe11a')
  arch(4038, banner('BIG AIR', '#d9480f', '#ffe11a'), '#ff6a1a')
  arch(4256, banner('BAMBOO BRIDGE', '#0f9a4c', '#ffe11a'), '#9dff2e')
  arch(4444, banner('FIESTA TOWN', '#d3142a', '#ffe11a'), '#ffb020')
  arch(4686, banner('RICE TERRACES', '#9dff2e', '#170f3d'), '#9dff2e')
  arch(5108, banner('HALF-PIPE', '#ffb020', '#170f3d'), '#ffb020')
  arch(5574, banner('RIVER RUN', '#19d3ff', '#170f3d'), '#19d3ff')
  arch(5838, banner('LAST JUMP', '#d9480f', '#ffe11a'), '#ff6a1a')
  for (const t of TUNNELS) buildTunnel(track, g, t)
  buildSigns(track, g, patch)
  arch(FINISH, banner('FINISH', '#d3142a', '#ffffff', true), '#ffd21a')
  /* parol: a glowing five-pointed star in a ring, with two paper tails */
  const paper = []
  const shade = []
  const tri = (a, b, c, color) => { paper.push(...a, ...b, ...c); const k = new THREE.Color(color); for (let i = 0; i < 3; i++) shade.push(k.r, k.g, k.b) }
  const tip = (i, r) => [Math.cos(Math.PI / 2 + (i * Math.PI) / 5) * r, Math.sin(Math.PI / 2 + (i * Math.PI) / 5) * r, 0]
  for (const z of [0.34, -0.34]) for (let i = 0; i < 10; i++) tri([0, 0, z], tip(i, i % 2 ? 0.44 : 1.12), tip(i + 1, i % 2 ? 1.12 : 0.44), i % 2 ? '#ffd21a' : '#ff4a2a')
  for (let i = 0; i < 24; i++) {
    const [p0, p1, q0, q1] = [[i, 1.14], [i + 1, 1.14], [i, 1.27], [i + 1, 1.27]].map(([k, r]) => [Math.cos((k / 24) * TAU) * r, Math.sin((k / 24) * TAU) * r, 0])
    tri(p0, q0, p1, i % 4 < 2 ? '#ffffff' : '#19c85a')
    tri(q0, q1, p1, i % 4 < 2 ? '#ffffff' : '#19c85a')
  }
  for (const x of [-0.72, 0.72]) for (let i = 0; i < 5; i++) tri([x - 0.2 + i * 0.1, -0.95, 0], [x - 0.12 + i * 0.1, -0.95, 0], [x * 1.12 - 0.2 + i * 0.1, -2.3 + (i % 2) * 0.24, 0.1], ['#ff4a2a', '#ffd21a', '#2a7bff', '#ff5aa0', '#19c85a'][i])
  const parol = new THREE.BufferGeometry()
  parol.setAttribute('position', new THREE.Float32BufferAttribute(paper, 3))
  parol.setAttribute('color', new THREE.Float32BufferAttribute(shade, 3))
  const hung = new THREE.InstancedMesh(parol, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), lanterns.length)
  lanterns.forEach(([s, x], i) => hung.setMatrixAt(i, mat4.compose(track.point(s, x, 13.9, v), track.quat(s, q), sc.set(1, 1, 1))))
  hung.computeBoundingSphere()
  g.add(hung)
  const check = canvasTexture(256, 64, (c) => {
    for (let x = 0; x < 16; x++) for (let y = 0; y < 4; y++) {
      c.fillStyle = (x + y) % 2 ? '#ffffff' : '#170f3d'
      c.fillRect(x * 16, y * 16, 16, 16)
    }
  })
  patch(FINISH - 3, 0, 34, 6, () => 0.09, new THREE.MeshBasicMaterial({ map: check, polygonOffset: true, polygonOffsetFactor: -4 }))

  /* start gate: a fence of bamboo tied with rope. It falls flat, away from the riders, when the race begins. */
  const gate = grp(g)
  track.point(2.6, 0, 0, gate.position)
  track.quat(2.6, gate.quaternion)
  const fence = (() => {
    const wide = 9.3 * WIDER
    const greens = ['#a8b648', '#d9bd62', '#8fa83c', '#cfae52', '#b9b850']
    const cane = (r, l) => new THREE.CylinderGeometry(r * 0.94, r, l, 9)
    /* a cane with its joints; flat = lying across the trail */
    const pole = (x, y, z, r, l, i, lean = 0, flat = false) => {
      const turn = flat ? Math.PI / 2 + lean : lean
      const every = flat ? 1.15 : 0.52
      const joints = Math.floor(l / every)
      return [
        [cane(r, l), greens[i % 5], x, y, z, 0, 0, turn],
        ...Array.from({ length: joints }, (_, k) => {
          const d = (k + 0.5 - joints / 2) * every + ((i * 7) % 5) * 0.05 - 0.1
          return [cane(r * 1.13, r * 0.42), '#7d6a2c', x - Math.sin(turn) * d, y + Math.cos(turn) * d, z, 0, 0, turn]
        }),
      ]
    }
    const posts = Array.from({ length: 9 }, (_, i) => (i / 8 - 0.5) * 2 * (wide - 0.3))
    const gap = posts[1] - posts[0]
    return single([
      ...posts.flatMap((x, i) => pole(x, 0.68, -0.13, 0.115, 1.5 + (i % 2) * 0.12, i)),
      ...[0.4, 1.12].flatMap((y, i) => pole(0, y, 0.05, 0.1, wide * 2, i * 3 + 1, 0, true)),
      ...posts.slice(0, -1).flatMap((x, i) => [-1, 1].flatMap((d) => pole(x + gap / 2, 0.76, 0.17 + d * 0.035, 0.055, Math.hypot(gap * 0.82, 0.72), i + d + 1, d * Math.atan2(gap * 0.82, 0.72)))),
      ...posts.flatMap((x) => [0.4, 1.12].flatMap((y) => [-0.75, 0.75].map((a) => [box(0.1, 0.34, 0.37), '#e0cda0', x, y, -0.03, 0, 0, a]))),
      ...posts.slice(0, -1).map((x) => [box(0.13, 0.13, 0.2), '#e0cda0', x + gap / 2, 0.76, 0.17, 0, 0, Math.PI / 4]),
    ])
  })()
  fence.castShadow = fence.receiveShadow = true
  gate.add(fence)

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
            look: 'race',
            position: track.point(s + rnd() * 0.5, x, profile(s, x) - 0.05), turn: face + (rnd() - 0.5) * 0.7, kind: [2, 3, 4][(Math.floor(rnd() * 2) + Math.floor(s / 24) + (side > 0 ? 1 : 0) + 99) % 3],
            group: `${side}:${Math.floor(s / 24)}`, size: (child ? 0.78 : 1.06) + rnd() * 0.14, girth: 0.95 + rnd() * 0.17,
          })
        }
      }
    }
  }
  /* neighbours outside their houses, farmers resting by the terraces */
  const local = (s, x, look, kind, group, child) => {
    const { R } = track.frame(s, TMP_FRAME)
    const side = Math.sign(x)
    spots.push({ look, kind, group, position: track.point(s, x, profile(s, x) - 0.04), turn: Math.atan2(-side * R.x, -side * R.z) + (rnd() - 0.5) * 0.9, size: (child ? 0.7 : 1.04) + rnd() * 0.12, girth: 0.95 + rnd() * 0.17 })
  }
  for (const { s, side, i } of BARRIOS) {
    const from = [-1, -7, -7][i % 3]
    for (let k = 0; k < 11; k++) local(s + from + k * 1.0 + rnd() * 0.5, side * (19.9 + (k % 2) * 1.1 + rnd() * 0.4), 'barrio', k % 3 === 1 ? 1 : i % 2 ? 3 : 4, `town${i}`, k % 4 === 3)
  }
  PADDIES.forEach((p, n) => {
    const side = p.side > 0 ? 1 : -1
    const middle = (p.a + p.b) / 2
    for (let k = 0; k < 6; k++) local(middle - 7 + k * 2.6 + rnd(), side * (k < 3 ? 19.8 + rnd() * 0.8 : 24 + rnd() * 5), 'farm', k % 2, `farm${n}`, false)
  })
  /* and around the podium */
  const watch = (toward, x, y, group) => {
    const position = track.point(PODIUM_S + toward, x, Math.max(y, y > 0 ? 0 : profile(PODIUM_S + toward, x)) - 0.05)
    track.point(PODIUM_S + 1, x * 0.12, 1, v)
    spots.push({
      look: 'stage', position, turn: Math.atan2(v.x - position.x, v.z - position.z) + (rnd() - 0.5) * 0.5, kind: Math.floor(rnd() * FOLK_KINDS),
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

  fence.userData.live = true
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
    if (o.isInstancedMesh) cull.push({ o, c: o.boundingSphere.center.clone(), r: o.boundingSphere.radius, far: o.material === BLADES ? TUFT_REACH : 400 })
    else {
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere()
      const b = o.geometry.boundingSphere
      if (b.radius < 400) cull.push({ o, c: b.center.clone().applyMatrix4(o.matrixWorld), r: b.radius, far: 400 })
    }
  })
  const layerCull = (eye) => { for (const k of cull) k.o.layers.set(k.c.distanceTo(eye) - k.r > k.far ? 1 : 0) }
  return { group: g, rings, hazards, gate: fence, stage, padTex, river, cheer, layerCull, forest }
}

function nameTag(def) {
  const t = canvasTexture(256, 64, (c, w, h) => {
    c.font = `condensed 700 44px ${DISPLAY}`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineWidth = 9
    c.strokeStyle = '#2a1508'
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

const NO_INPUT = { steer: 0, tuck: false, brake: false, jump: false, boost: false, wild: false, spin: 0, flip: 0, jumpHit: false, aim: -1, sign: -1 }

/* Tricks are always filmed from behind, so the run ahead stays in view. The camera steps in and a little
   to one side (radians from straight behind), looking past the rider down the hill. */
const LOOK_AHEAD = 6
const FLAIR = { from: 0.2, to: 0.42, dist: 6.2, rise: 2.9, look: 0.3 }
const SHOTS = {
  dash: { from: 0.3, to: 0.5, dist: 6.6, rise: 3, look: 0.5 },
  rusty: { from: 0.25, to: 0.45, dist: 6.3, rise: 3, look: 0.5 },
  blaze: { from: 0.25, to: 0.45, dist: 6.8, rise: 3.2, look: 0.9 },
  coby: { from: 0.25, to: 0.45, dist: 6.7, rise: 3.1, look: 0.8 },
  croc: { from: 0.28, to: 0.48, dist: 7.2, rise: 3.2, look: 0.9 },
  eagle: { from: 0.25, to: 0.45, dist: 7.4, rise: 3.3, look: 0.9 },
  tamaraw: { from: 0.25, to: 0.45, dist: 7.2, rise: 3.3, look: 1 },
  chameleon: { from: 0.28, to: 0.48, dist: 7, rise: 3.2, look: 0.9 },
  tank: { from: 0.25, to: 0.45, dist: 7, rise: 3.2, look: 0.9 },
}

/* seconds between two tricks shown on the menu */
/* ---------- what each animal stands on in the menu: a small piece of its own world ----------
   It rests on the ground at 0 and is level at 0.47, where the feet and the wheels are. */
const TOP = 0.47
const lump = (amp, n) => (x, z) => { const a = Math.atan2(z, x); return 1 + amp * (Math.sin(a * 3 + n) * 0.5 + Math.sin(a * 7 + n * 2.3) * 0.3 + Math.sin(a * 13 + n * 4.1) * 0.2) }
/* a round layer with an uneven edge */
const layer = (r0, r1, y0, y1, color, s, amp = 0, seed = 1, n = 44, shade) => {
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, n, 1).translate(0, (y0 + y1) / 2, 0)
  const p = g.attributes.position
  const f = lump(amp, seed)
  for (let i = 0; i < p.count; i++) { const k = f(p.getX(i), p.getZ(i)); p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k) }
  g.computeVertexNormals()
  return stock(g, color, s, shade)
}
/* stands things on a circle; 0 is in front, and a quarter of the way round is the right-hand side */
const circle = (list, r, make) => list.flatMap((a, i) => [make(a, i)].flat().map((g) => g.translate(0, 0, r).rotateY(a * TAU)))
const evenly = (n, from = 0, to = 1) => Array.from({ length: n }, (_, i) => from + ((to - from) * i) / n)
const grass = (n, high, tones, r) => many(n, (i) => stock(new THREE.ConeGeometry(0.03, high * (0.75 + r() * 0.55), 3).translate(0, high * 0.36, 0).rotateX((r() - 0.5) * 0.7).rotateZ((r() - 0.5) * 0.8), tones[i % tones.length], MATT).translate((r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16))
const boulder = (k, tone, r) => stock(new THREE.DodecahedronGeometry(k).scale(1, 0.62 + r() * 0.3, 0.8 + r() * 0.3).rotateY(r() * 6), tone, ROCK)
const STAGES = {
  /* a savanna rock in dry grass, with an acacia behind */
  dash: (r) => [
    layer(2.02, 1.96, 0, 0.13, '#8a5a30', ROCK, 0.035, 2), layer(1.92, 1.9, 0.13, 0.27, '#c98c4a', ROCK, 0.035, 5), layer(1.87, 1.84, 0.27, 0.38, '#a86a36', ROCK, 0.03, 3), layer(1.82, 1.76, 0.38, TOP, '#e0aa62', ROCK, 0.03, 7),
    ...circle(evenly(17), 1.86, (a, i) => grass(i % 3 ? 9 : 14, i % 3 ? 0.34 : 0.5, ['#f0d060', '#d8a83a', '#fbe894'], r).map((g) => g.scale(1.5, 1, 1.2).translate(0, 0.02, 0.16))),
    ...circle([0.07, 0.2, 0.33, 0.62, 0.9], 1.98, (a, i) => boulder(0.13 + (i % 2) * 0.06, ['#b87a42', '#8f5f34'][i % 2], r).translate(0, 0.07, 0)),
    ...circle([0.4], 1.62, () => [pipe([[0, TOP - 0.05, 0], [0.04, TOP + 0.3, 0], [-0.03, TOP + 0.62, 0.02]], 0.035, '#6a4526', MATT), ...[[-0.2, 0.66, 0.2], [0.14, 0.74, 0.25], [-0.02, 0.84, 0.2]].map(([x, y, k]) => blob(x, TOP + y, 0, k, ['#7a8a2e', '#96a23a'][k > 0.21 ? 1 : 0], MATT, 0.34))]),
    ...circle([0.03, 0.965], 1.93, () => blob(0, 0.16, 0.06, 0.05, '#2a1a10', MATT)),
  ],
  /* a drum of bamboo tied with rope */
  rusty: (r) => [
    ...circle(evenly(46), 1.78, (a, i) => { const h = 0.44 + ((i * 7) % 5) * 0.022; return [rod(0.12, 0.125, h, ['#6fae3a', '#86c24a', '#5c9a34'][i % 3], BAMBOO, 10).translate(0, h / 2, 0), rod(0.105, 0.105, 0.012, '#d8e8a0', BAMBOO, 10).translate(0, h + 0.002, 0), stock(new THREE.TorusGeometry(0.124, 0.012, 5, 10).rotateX(Math.PI / 2), '#4a7a2a', BAMBOO).translate(0, 0.2 + ((i * 3) % 4) * 0.04, 0)] }),
    ...[0.11, 0.35].flatMap((y) => [-0.022, 0.022].map((d) => hoop(1.895, 0.024, y + d, '#c8a060', MATT, 60))),
    layer(1.72, 1.72, 0.38, TOP - 0.02, '#a8743a', MATT),
    ...many(13, (i) => { const x = -1.56 + i * 0.26; const long = Math.sqrt(1.7 * 1.7 - x * x) * 2; return [stock(new THREE.CylinderGeometry(0.128, 0.128, long, 8).scale(1, 1, 0.24).rotateX(Math.PI / 2).rotateZ(0), i % 2 ? '#d9b45a' : '#c9a04a', BAMBOO).scale(1, 0.24, 1).translate(x, TOP - 0.022, 0)] }),
    ...circle([0.36, 0.41, 0.45], 1.7, (a, i) => [rod(0.045, 0.05, 1 + i * 0.16, '#6fae3a', BAMBOO, 9).translate(0, 0.9, 0), ...many(4, (k) => stock(new THREE.TorusGeometry(0.05, 0.01, 5, 9).rotateX(Math.PI / 2), '#4a7a2a', BAMBOO).translate(0, 0.6 + k * 0.22, 0)), ...many(9, (k) => quill(0.32, 0.07, 0.006, -0.1, k % 2 ? '#58b04a' : '#8ad05a', LACQUER).rotateZ(0.3).rotateY(k * 2.2).translate(0, 0.86 + k * 0.07, 0))]),
    ...circle([0.1, 0.9], 1.98, () => [boulder(0.12, '#8a8f86', r).translate(0, 0.07, 0), ...many(5, (k) => quill(0.2, 0.05, 0.006, 0.05, '#58b04a', LACQUER).rotateZ(0.7).rotateY(k * 1.26).translate(0.16, 0.02, 0))]),
  ],
  /* a cold cliff with crystals, pines and the moon */
  blaze: (r) => [
    layer(2.04, 1.9, 0, 0.16, '#2c3446', ROCK, 0.05, 1, 30), layer(1.94, 1.84, 0.16, 0.34, '#3d4860', ROCK, 0.05, 4, 30), layer(1.86, 1.74, 0.34, TOP, '#586682', ROCK, 0.04, 6, 30),
    ...circle([0.045, 0.12, 0.19, 0.3, 0.68, 0.79, 0.87, 0.95], 1.9, (a, i) => many(3, (k) => stock(new THREE.ConeGeometry(0.085 - k * 0.012, 0.46 - k * 0.08 + (i % 3) * 0.08, 5).translate(0, 0.17, 0).rotateZ((k - 1) * 0.5).rotateX(0.25), ['#b48aff', '#7ac8ff', '#d8c0ff'][(i + k) % 3], shineBy(0.9)).translate((k - 1) * 0.11, 0.02, 0.16))),
    ...circle([0.35, 0.405, 0.455, 0.6], 1.66, (a, i) => [rod(0.03, 0.04, 0.2, '#4a3424', MATT, 7).translate(0, TOP + 0.06, 0), ...many(4, (k) => stock(new THREE.ConeGeometry(0.24 - k * 0.048, 0.26, 8).translate(0, TOP + 0.26 + k * (0.14 + (i % 2) * 0.03), 0), k % 2 ? '#2a5a5a' : '#1f4648', MATT))]),
    ...circle(evenly(11, 0.08, 1.02), 2.0, (a, i) => boulder(0.1 + (i % 3) * 0.045, ['#3d4860', '#2c3446'][i % 2], r).translate(0, 0.06, 0)),
    /* a paw print carved in the front */
    ...circle([0], 1.95, () => [[0, 0.16, 0.062], [-0.085, 0.25, 0.03], [-0.03, 0.285, 0.032], [0.035, 0.285, 0.032], [0.09, 0.25, 0.03]].map(([x, y, k]) => blob(x, y, -0.04, k, '#c8a8ff', shineBy(1.1)))),
  ],
  /* blocks from a lost temple, taken back by the jungle */
  tank: (r) => [
    layer(1.82, 1.82, 0, 0.44, '#4a4a40', ROCK),
    ...[0, 1].flatMap((row) => circle(evenly(row ? 15 : 17), row ? 1.72 : 1.8, (a, i) => block((row ? 0.66 : 0.64), 0.21, 0.3, 0, 0.115 + row * 0.225, (((i * 5 + row * 2) % 4) - 1.5) * 0.022, ['#8c8a78', '#767463', '#9c9a86', '#68665a'][(i * 3 + row) % 4], ROCK))),
    layer(1.78, 1.76, 0.42, TOP, '#a09e8a', ROCK, 0, 1, 40, (x, y, z, c) => c.multiplyScalar(0.9 + 0.1 * Math.sin(x * 9) * Math.sin(z * 9))),
    /* the face on the front stone */
    ...circle([0], 1.97, () => [block(0.62, 0.36, 0.1, 0, 0.21, 0, '#b0ae98', ROCK), ...twice((s) => [block(0.13, 0.07, 0.05, s * 0.14, 0.28, 0.05, '#2a2a24', ROCK), block(0.2, 0.04, 0.07, s * 0.15, 0.34, 0.05, '#8c8a78', ROCK), block(0.045, 0.1, 0.06, s * 0.1, 0.1, 0.055, '#f0ead0', LACQUER)]), block(0.13, 0.09, 0.09, 0, 0.2, 0.06, '#8c8a78', ROCK), block(0.34, 0.05, 0.05, 0, 0.11, 0.045, '#2a2a24', ROCK)]),
    ...circle([0.1, 0.17, 0.27, 0.34, 0.6, 0.72, 0.83, 0.9], 1.93, (a, i) => [pipe([[0, TOP + 0.03, -0.2], [0.02, TOP, 0.03], [(i % 2 ? 1 : -1) * 0.07, 0.26, 0.05], [0, 0.03, 0.09]], 0.022, '#3a6a24', MATT), ...many(6, (k) => quill(0.17, 0.1, 0.008, -0.05, k % 2 ? '#3f9a3a' : '#62b84a', LACQUER).rotateY(k * 2.3).translate(0, 0.06 + k * 0.078, 0.05))]),
    ...circle([0.06, 0.945], 2.02, () => many(6, (k) => pipe([[0, 0.02, 0], [0.015, 0.1, 0.08], [0.02, 0.13, 0.18], [0.015, 0.1, 0.26]], 0.034, '#ffdc2a', LACQUER).rotateY((k - 2.5) * 0.32))),
    ...circle([0.39, 0.44], 1.68, () => many(8, (k) => quill(0.5, 0.13, 0.01, -0.22, k % 2 ? '#2f8a34' : '#4faa40', LACQUER).rotateZ(0.85).rotateY(k * 0.785).translate(0, TOP, 0))),
  ],
  /* the biggest bowl a dog ever had */
  coby: (r) => [
    band([[2.0, 0], [2.03, 0.05], [1.92, 0.36], [1.9, 0.47], [1.84, 0.51], [1.77, 0.47], [1.76, 0.4]], '#e0303a', LACQUER, 60),
    hoop(1.995, 0.03, 0.09, '#ffffff', LACQUER, 60), hoop(1.9, 0.02, 0.44, '#ffd23a', GOLD, 60),
    layer(1.78, 1.78, 0.3, TOP - 0.03, '#8a5226', MATT),
    ...many(150, (i) => { const a = i * 2.4; const q = 1.7 * Math.sqrt((i + 0.5) / 150); return stock(new THREE.SphereGeometry(0.105, 7, 5).scale(1, 0.38, 1), ['#a8662e', '#8f5224', '#c07a3a'][i % 3], MATT).translate(Math.sin(a) * q, TOP - 0.035, Math.cos(a) * q) }),
    /* a bone and a paw on the front */
    ...circle([0], 2.0, () => [rod(0.055, 0.055, 0.42, '#fff6e4', LACQUER).rotateZ(Math.PI / 2).translate(0, 0.235, 0), ...twice((s) => twice((k) => blob(s * 0.23, 0.235 + k * 0.055, 0, 0.075, '#fff6e4', LACQUER)))].map((g) => g.rotateX(-0.25).translate(0, 0.01, 0.01))),
    ...circle([0.11, 0.89, 0.22, 0.78], 1.985, () => [[0, 0.19, 0.06], [-0.08, 0.27, 0.03], [-0.03, 0.3, 0.031], [0.03, 0.3, 0.031], [0.08, 0.27, 0.03]].map(([x, y, k]) => blob(x, y, -0.02, k, '#ffffff', LACQUER))),
    ...[[0.055, 2.28], [0.94, 2.22], [0.16, 2.2]].flatMap(([a, q]) => circle([a], q, () => [blob(0, 0.13, 0, 0.13, '#d8f03a', MATT), stock(new THREE.TorusGeometry(0.128, 0.009, 5, 24).rotateX(0.7).rotateY(r() * 3), '#ffffff', MATT).translate(0, 0.13, 0)])),
  ],
  /* a landing stage in the swamp: planks on posts, lilies and reeds */
  croc: (r) => [
    layer(2.1, 2.1, 0, 0.07, '#1f5a4a', [0.12, 0.1, 0, 0.05], 0.03, 2, 54), layer(1.98, 1.98, 0.07, 0.075, '#3a8a6a', [0.1, 0.1, 0, 0.06], 0.04, 5, 54),
    ...circle(evenly(10, 0.05, 1.05), 1.66, (a, i) => [rod(0.1, 0.11, 0.5 + (i % 3) * 0.05, '#6a4a2a', MATT, 9).translate(0, 0.25, 0), hoop(0.107, 0.018, 0.33, '#c8a060', MATT, 12)]),
    ...many(13, (i) => { const x = -1.56 + i * 0.26; const long = Math.sqrt(1.74 * 1.74 - x * x) * 2 + (((i * 7) % 5) - 2) * 0.05; return [block(0.235, 0.075, long, x, TOP - 0.038, (((i * 3) % 5) - 2) * 0.018, ['#a8743c', '#8f6030', '#b98448', '#9a6a36'][i % 4], MATT), ...twice((s) => blob(x, TOP + 0.002, s * (long / 2 - 0.14), 0.018, '#3a3a3a', CHROME, 0.4))] }),
    ...twice((s) => block(3, 0.09, 0.12, 0, TOP - 0.12, s * 0.86, '#6a4a2a', MATT)),
    ...circle([0.06, 0.16, 0.25, 0.77, 0.86, 0.95], 1.98, (a, i) => [stock(new THREE.CylinderGeometry(0.2, 0.17, 0.02, 20, 1, false, 0.3, TAU - 0.6), i % 2 ? '#4fa83a' : '#68c04a', LACQUER).translate(0, 0.09, 0), ...(i % 2 ? shift(bloom(0.1, '#ff9ad0', '#ffe03a', 8).map((g) => g), 0, 0.11, 0) : [])]),
    ...circle([0.33, 0.37, 0.41, 0.45, 0.62, 0.66], 1.92, (a, i) => many(4, (k) => { const h = 0.75 + ((i + k) % 3) * 0.16; return [pipe([[k * 0.055, 0.05, 0], [k * 0.06, h * 0.6, 0], [k * 0.075, h, 0.03]], 0.011, '#6a9a3a', MATT, false, 5), rod(0.03, 0.03, 0.17, '#6a3a1a', MATT, 8).translate(k * 0.074, h + 0.06, 0.03)] })),
    ...circle([0.005], 2.0, () => [blob(0, 0.09, 0, 0.1, '#4a8a3a', LACQUER, 0.6), ...twice((s) => [blob(s * 0.05, 0.15, 0.03, 0.033, '#6ab04a', LACQUER), blob(s * 0.052, 0.155, 0.055, 0.016, '#141414', GEM)])]),
  ],
  /* an eyrie of branches on a crag */
  eagle: (r) => [
    layer(1.96, 1.6, 0, 0.3, '#6a6258', ROCK, 0.07, 3, 22),
    ...many(150, (i) => { const a = r() * TAU; const q = 1.52 + r() * 0.32; const y = 0.14 + r() * 0.35; const long = 0.65 + r() * 0.55; return rod(0.014 + r() * 0.012, 0.03, long, ['#8a6238', '#6e4a28', '#a87e4c', '#5a3c20'][i % 4], MATT, 5).rotateZ(Math.PI / 2 + (r() - 0.5) * 0.45).rotateY((r() - 0.5) * 0.7).translate(0, y, q).rotateY(a) }),
    layer(1.6, 1.62, 0.3, TOP - 0.01, '#b8924e', MATT, 0.02, 2, 40, (x, y, z, c) => c.multiplyScalar(0.82 + 0.3 * Math.abs(Math.sin(x * 31 + Math.sin(z * 17) * 2)))),
    ...many(70, (i) => { const a = i * 2.4; const q = 1.5 * Math.sqrt((i + 0.5) / 70); return stock(new THREE.BoxGeometry(0.42, 0.014, 0.022), i % 2 ? '#e0bc72' : '#cfa458', MATT).rotateY(i * 1.9).translate(Math.sin(a) * q, TOP - 0.006, Math.cos(a) * q) }),
    ...circle([0.37, 0.4, 0.43], 1.36, (a, i) => stock(new THREE.SphereGeometry(0.13, 16, 12).scale(0.8, 1.1, 0.8), '#f4ead4', LACQUER, (x, y, z, c) => { if (Math.sin(x * 60) * Math.sin(y * 52) * Math.sin(z * 57) > 0.3) c.set('#a87a4a') }).translate(0, TOP + 0.11, 0)),
    ...circle([0.05, 0.14, 0.87, 0.96], 1.9, (a, i) => [quill(0.44, 0.11, 0.01, 0.06, '#f6f2ea', LACQUER, (x, y, z, c) => { if (x > 0.27) c.set('#5a3a22') }).rotateZ(0.3 + (i % 2) * 0.3).rotateY(i % 2 ? 0.5 : 2.5).translate(0, 0.3, 0.02)]),
    ...circle([0.02, 0.09, 0.2, 0.75, 0.82, 0.92], 1.92, (a, i) => boulder(0.15 + (i % 3) * 0.04, ['#7a7266', '#5c554c'][i % 2], r).translate(0, 0.08, 0)),
  ],
  /* rice terraces from the mountains of its island */
  tamaraw: (r) => [
    ...[[2.1, 0, 0.13, 3], [1.94, 0.13, 0.27, 6], [1.82, 0.27, 0.4, 9]].flatMap(([q, y0, y1, n]) => [
      layer(q, q - 0.02, y0, y1, '#7a5a34', ROCK, 0.045, n, 60), layer(q - 0.03, q - 0.03, y1, y1 + 0.008, '#7ac0d8', [0.06, 0.2, 0, 0.1], 0.045, n, 60),
      ...evenly(26).flatMap((a, i) => { const t = a * TAU; const k = lump(0.045, n)(Math.sin(t), Math.cos(t)); return grass(5, 0.17, ['#7ad04a', '#4fae3a', '#a8e05a'], r).map((g) => g.translate(Math.sin(t) * (q - 0.07) * k, y1, Math.cos(t) * (q - 0.07) * k)) }),
    ]),
    layer(1.68, 1.66, 0.38, TOP, '#5aa83a', MATT, 0.04, 9, 60, (x, y, z, c) => c.multiplyScalar(0.86 + 0.22 * Math.abs(Math.sin(x * 7 + z * 3) * Math.sin(z * 8)))),
    ...circle([0.36, 0.4, 0.44, 0.6], 1.5, (a, i) => grass(16, 0.62, ['#e8c04a', '#a8c83a', '#d8b03a'], r).map((g) => g.translate(0, TOP, 0))),
    /* a little hut on stilts */
    ...circle([0.32], 1.52, () => [...twice((s) => twice((k) => rod(0.014, 0.014, 0.26, '#6a4a2a', MATT, 6).translate(s * 0.11, TOP + 0.12, k * 0.09))), block(0.3, 0.16, 0.25, 0, TOP + 0.3, 0, '#c8a060', MATT), block(0.08, 0.11, 0.01, 0, TOP + 0.28, 0.128, '#4a3018', MATT), stock(new THREE.ConeGeometry(0.29, 0.24, 4).rotateY(Math.PI / 4), '#a87a3a', MATT).translate(0, TOP + 0.49, 0)]),
    ...circle([0.04, 0.13, 0.9, 0.97], 2.06, (a, i) => boulder(0.11 + (i % 2) * 0.05, '#8a8478', r).translate(0, 0.07, 0)),
  ],
  /* an enormous leaf among flowers, with a branch curled like a tail */
  chameleon: (r) => {
    const leafy = new THREE.CircleGeometry(1.86, 72).rotateX(-Math.PI / 2)
    const p = leafy.attributes.position
    for (let i = 1; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)); const k = 1 + 0.035 * Math.sin(a * 18); p.setXYZ(i, p.getX(i) * k, Math.sin(a * 9) * 0.022, p.getZ(i) * k) }
    return [
      layer(1.5, 1.72, 0, 0.4, '#2a6a2a', MATT, 0.05, 2), stock(leafy, '#4fd04a', LACQUER).translate(0, TOP - 0.012, 0),
      ...many(13, (i) => pipe([[0, 0, 0], [0.9, 0.004, 0], [1.76, 0.0, 0]], 0.014, '#b8f07a', LACQUER, false, 5).rotateY((i / 13) * TAU).translate(0, TOP - 0.01, 0)),
      hoop(1.88, 0.028, TOP - 0.012, '#9ae85a', LACQUER, 64),
      ...circle(evenly(15), 1.72, (a, i) => quill(0.62, 0.34, 0.016, -0.3, ['#2f9a3a', '#46b84a', '#1f7a3a'][i % 3], LACQUER).rotateY(-Math.PI / 2).translate(0, 0.33, 0)),
      ...circle([0.04, 0.13, 0.22, 0.3, 0.7, 0.79, 0.88, 0.965], 2.0, (a, i) => bloom(0.2, ['#ff4fa0', '#ffb01a', '#7a5aff', '#2fd0e8'][i % 4], '#fff0a0', 6).map((g) => g.rotateX(0.75).translate(0, 0.17, 0.02))),
      ...circle([0.4], 1.6, () => [pipe(many(26, (i) => { const t = i / 25; const a = t * 9.4; const q = 0.3 * (1 - t) + 0.035; return [[Math.sin(a) * q * -1, TOP + 0.95 + Math.cos(a) * q - 0.3 * (t === 0 ? 1 : 0), 0]] }), 0.045, '#8a5a30', MATT, false, 90), pipe([[0, TOP - 0.1, 0], [0.05, TOP + 0.4, 0], [0, TOP + 0.95, 0]], 0.06, '#8a5a30', MATT), ...many(4, (k) => quill(0.3, 0.15, 0.01, -0.08, ['#58d04a', '#2f9a3a'][k % 2], LACQUER).rotateZ(0.4).rotateY(k * 1.7).translate(0.03, TOP + 0.25 + k * 0.14, 0))]),
      ...circle([0.6, 0.64], 1.72, (a, i) => [rod(0.05, 0.065, 0.3 + i * 0.1, '#fff0dc', LACQUER, 10).translate(0, TOP + 0.1, 0), band([[0, 0.15], [0.1, 0.13], [0.18, 0.05], [0.2, -0.01], [0.05, 0]].reverse(), '#ff3a5a', LACQUER, 20).translate(0, TOP + 0.26 + i * 0.05, 0), ...many(6, (k) => blob(Math.sin(k * 1.05) * 0.13, TOP + 0.355 + i * 0.05, Math.cos(k * 1.05) * 0.13, 0.026, '#ffffff', LACQUER, 0.6))]),
    ]
  },
}
function stageOf(id) {
  const g = mergeGeometries(STAGES[id](seeded(id.length * 31 + id.charCodeAt(0))).map((g) => (g.index ? g : g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i)))))
  g.setAttribute('aTag', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).map((_, i) => (i % 2 ? 0 : 6)), 2))
  return thin(g, pick(0, 0.022, 0.03))
}

const DEMO = 4.6
/* how the camera looks at one thing in the Gold Shop: [sideways, height, distance, how far above] */
const SHOP_VIEW = { bundle: [-0.3, 1.3, 9.4, 1.5], board: [-0.5, 2.05, 7.1, 0.7], hat: [0, 0, 5.6, 0.3], fit: [0, 1.75, 6.6, 0.4], wheels: [0.1, 1.25, 5.5, 0.8], trail: [-0.9, 1.35, 8, 2.3] }
const DEMO_MOVES = [[0], [1], [2], [3]]

/* The four tricks used so far this round, as W-I-L-D letters. */
const count = (used) => used.filter(Boolean).length

const WAKE_F = new THREE.Vector3()
const WAKE_R = new THREE.Vector3()
const TMP_Q = new THREE.Quaternion()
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
    this.aimed = -1
    this.selected = 0
    this.selectT = 0
    this.riders = []
    this.shake = 0
    this.hudT = 0
    this.fpsAcc = 0
    this.fpsN = 0
    this.furCap = FUR_BEST
    /* phones: share of the full sharpness, and how many of the steps below were taken */
    this.ease = 1
    this.steps = 0
    this.times = []

    const r = new THREE.WebGLRenderer({ antialias: LEVEL < 2, powerPreference: 'high-performance' })
    this.renderer = r
    r.debug.checkShaderErrors = import.meta.env.DEV
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, pick(1.75, 1.35, 1))
    r.setPixelRatio(this.pixelRatio)
    r.shadowMap.enabled = LEVEL < 2
    r.shadowMap.type = THREE.PCFShadowMap
    r.toneMapping = THREE.NeutralToneMapping
    r.toneMappingExposure = 1
    r.domElement.style.cssText = 'display:block;width:100%;height:100%'
    host.appendChild(r.domElement)
    /* the chip gave up, or the phone took its memory away while another app was open */
    this.onLost = (e) => {
      e.preventDefault()
      if (this.gone || this.lost) return
      this.lost = true
      const away = document.hidden || performance.now() - (this.backAt ?? -1e9) < 4000
      if (!away) return lowerGraphics() || cb.onTrouble(true)
      const again = () => { if (!document.hidden) window.location.reload() }
      document.addEventListener('visibilitychange', again)
      again()
    }
    this.onBack = () => { if (!document.hidden) this.backAt = performance.now() }
    r.domElement.addEventListener('webglcontextlost', this.onLost)
    document.addEventListener('visibilitychange', this.onBack)

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.3, 1600)
    this.cam = { x: 0, h: 0, dist: 9, fov: 62, look: 0 }
    this.owned = new Set()
    this.wears = {}
    this.turn = 0
  }

  async build(progress) {
    const steps = [
      () => { this.track = new Track() },
      () => { this.nature = buildNature(this.renderer) },
      () => this.buildReflections(),
      ...ANIMALS.map((def) => () => animalParts(def)),
      () => { this.course = buildCourse(this.track, this.nature) },
      () => this.buildRaceScene(),
      () => this.buildMenuScene(),
      () => this.warmUp(this.menuScene),
      () => this.warmUp(this.scene),
    ]
    for (const [i, step] of steps.entries()) {
      progress(i / steps.length)
      /* a short break lets the browser paint */
      await new Promise((go) => setTimeout(go, 12))
      if (this.gone) return false
      await step()
    }
    if (this.gone) return false
    this.dress()
    const { host } = this
    this.ro = new ResizeObserver(() => this.resize())
    this.ro.observe(host)
    this.resize()
    this.last = performance.now()
    this.tick = this.tick.bind(this)
    this.raf = requestAnimationFrame(this.tick)
    return true
  }

  /* Shaders and pictures are prepared before the game starts. Otherwise each new thing on the trail would stop the race
     for a moment the first time it comes into view. */
  async warmUp(scene) {
    if (!LEVEL) return
    await Promise.race([this.renderer.compileAsync(scene, this.camera), new Promise((go) => setTimeout(go, 9000))])
    if (this.gone) return
    const seen = new Set()
    scene.traverse((o) => {
      for (const m of [o.material].flat()) for (const k of ['map', 'normalMap', 'envMap']) {
        const t = m?.[k]
        if (!t || seen.has(t) || t.isRenderTargetTexture || !t.image) continue
        seen.add(t)
        this.renderer.initTexture(t)
      }
    })
  }

  /* the sky, blurred into an environment map, lights eyes, goggles, boards and fabric */
  buildReflections() {
    const sc = new THREE.Scene()
    sc.add(buildSky(this.nature))
    const pm = new THREE.PMREMGenerator(this.renderer)
    this.env = pm.fromScene(sc, 0.015, 1, 2000)
    pm.dispose()
    GEAR.envMap = PEOPLE.envMap = this.env.texture
    PEOPLE.needsUpdate = true
  }

  lights(scene) {
    const soft = new THREE.HemisphereLight('#d6e8ff', '#b08a5e', 1.95)
    scene.add(soft)
    const sun = new THREE.DirectionalLight('#ffeccb', 2.7)
    sun.castShadow = true
    sun.shadow.mapSize.setScalar(pick(2048, 1024, 512))
    const c = sun.shadow.camera
    c.left = c.bottom = -46
    c.right = c.top = 46
    c.near = 1
    c.far = 190
    sun.shadow.bias = -0.0006
    sun.shadow.normalBias = 0.06
    scene.add(sun, sun.target)
    sun.userData.soft = soft
    return sun
  }

  buildRaceScene() {
    const sc = new THREE.Scene()
    this.scene = sc
    sc.fog = new THREE.Fog(FOG, 90, 430)
    this.sky = buildSky(this.nature, false)
    this.bolt = buildBolt()
    this.sky.add(this.bolt.mesh)
    this.rain = buildRain()
    this.motes = buildMotes()
    this.sun = this.lights(sc)
    this.dirt = new Particles(2000, false)
    this.spark = new Particles(2200, true)
    sc.add(this.sky, this.motes, this.rain, this.course.group, this.dirt.points, this.spark.points)

    this.waves = [0, 1, 2].map(() => {
      const m = new THREE.Mesh(softRing(), new THREE.MeshBasicMaterial({ color: '#f1dcb4', vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }))
      m.visible = false
      m.userData.t = 1
      sc.add(m)
      return m
    })

    this.cracks = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 14, 14), new THREE.MeshBasicMaterial({ map: crackArt(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }))
    this.cracks.frustumCulled = false
    this.cracks.visible = false
    sc.add(this.cracks)

    const blobGeo = new THREE.CircleGeometry(1.1, 18).rotateX(-Math.PI / 2)
    this.stable = ANIMALS.map((def, id) => {
      const rig = buildAnimal(def)
      sc.add(rig.root)
      const tag = nameTag(def)
      rig.root.add(tag)
      const blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ color: '#1c0f06', transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }))
      const trail = new Trail()
      sc.add(blob, trail.mesh)
      return { id, def, rig, tag, blob, trail, fx: def.fx.map((c) => new THREE.Color(c)), bits: def.bits.map((c) => new THREE.Color(c)), frame: newFrame() }
    })
    this.enter(this.stable.slice(0, 4))
    this.coins = layCoins().map((c) => ({ ...c, at: this.track.point(c.s, c.x, ground(c.s, c.x) + 1.05, new THREE.Vector3()), t: 0 }))
    this.wake = new Wake()
    sc.add(this.wake.group)
    this.coinMesh = coinMesh()
    sc.add(this.coinMesh)
    this.paper = ['#ff2e88', '#ffe11a', '#19d3ff', '#7be33a', '#ff6a1a', '#b36bff'].map((c) => new THREE.Color(c))
    this.goldSpark = new THREE.Color('#ffc63a')
    this.voltBlue = new THREE.Color('#5aa8ff')
    this.stormCloud = new THREE.Color('#4a5a78')
    this.cinder = new THREE.Color('#3a2620')
    this.neons = ['#3affd0', '#ff4fd8', '#6ab4ff'].map((c) => new THREE.Color(c))
    ;[this.moonlit, this.icy, this.briny, this.sticky] = [['#a06aff', '#5ad0ff', '#fff0b8'], ['#ffffff', '#bfe8ff', '#7ac8ff'], ['#ffffff', '#8ae8f0', '#2ab0d0'], ['#ffb41a', '#ff9a0a', '#ffd04a']].map((list) => list.map((c) => new THREE.Color(c)))
    this.sevenHues = ['#ff2a3a', '#ff8a1a', '#ffe11a', '#3ad84a', '#1fc8ff', '#4a5aff', '#c84aff'].map((c) => new THREE.Color(c))
    this.white = new THREE.Color('#ffffff')
    this.soil = ['#c79b70', '#dcb78c', '#a97a50', '#e8cba4'].map((c) => new THREE.Color(c))
    this.dirt.earth = this.soil
    this.dirt.water = new THREE.Color('#cfd6d6')
    this.clod = ['#5a3218', '#6f4222', '#442411', '#4d6b16'].map((c) => new THREE.Color(c))
    this.steam = new THREE.Color('#f4efe6')
    this.smoke = new THREE.Color('#6a5f57')
    this.straw = ['#e2bd5c', '#c79a3c', '#f3d98a', '#a87b2c'].map((c) => new THREE.Color(c))
    this.fire = ['#ffe11a', '#ff8a1f', '#ff4a1a'].map((c) => new THREE.Color(c))
  }

  /* four race at a time; the others wait out of sight */
  enter(four) {
    this.riders = four
    for (const r of this.stable) {
      const on = four.includes(r)
      r.rig.root.visible = r.blob.visible = r.trail.mesh.visible = on
    }
  }

  buildMenuScene() {
    const sc = new THREE.Scene()
    this.menuScene = sc
    sc.fog = new THREE.Fog(FOG, 40, 230)
    this.menuSky = buildSky(this.nature)
    /* a little flatter here, so that the crater stays inside the picture */
    this.menuSky.scale.y = 0.76
    this.menuSky.rotation.y = Math.atan2(VOLCANO.x, -VOLCANO.z) - 0.06
    sc.add(this.menuSky)
    const sun = this.lights(sc)
    sun.position.set(-26, 46, 40)
    /* a clearing of packed dirt with meadows and forested hills behind it */
    /* a wide view opens toward the mountain; nothing tall grows in it */
    const VIEW = 3
    const open = (x, z) => smooth(1.12, 0.86, Math.abs(x - VIEW) / (5.5 + Math.max(0, -z) * 0.46))
    const rise = (x, z) => {
      const back = smooth(9, 70, Math.hypot(x * 0.45, Math.min(0, z + 2))) * (1 - 0.86 * open(x, z))
      return back * (3 + 11 * noise3(x * 0.021 + 3, z * 0.021, 2)) + (noise3(x * 0.16, z * 0.16, 5) - 0.5) * 0.7 * smooth(5, 14, -z)
    }
    const ground = new THREE.PlaneGeometry(300, 250, 110, 92).rotateX(-Math.PI / 2).translate(0, 0, -65)
    const gp = ground.attributes.position
    const tone = new Float32Array(gp.count * 3)
    const cover = new Float32Array(gp.count * 2)
    const [grass, meadow, earth] = ['#4d7c0f', '#6f9a1c', '#85583f'].map((c) => new THREE.Color(c))
    for (let i = 0; i < gp.count; i++) {
      const [x, z] = [gp.getX(i), gp.getZ(i)]
      gp.setY(i, rise(x, z))
      ground.attributes.uv.setXY(i, x / SOIL_TILE, z / SOIL_TILE)
      const worn = 1 - smooth(-7, -11.5, z + 2.4 * noise3(x * 0.12, 3, 8))
      cover[i * 2] = worn
      TMP_C.copy(grass).lerp(meadow, noise3(x * 0.06, z * 0.06, 4)).lerp(earth, smooth(0.25, 0.75, worn)).toArray(tone, i * 3)
    }
    ground.setAttribute('color', new THREE.BufferAttribute(tone, 3))
    ground.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(gp.count * 3).map((_, i) => (i % 3 ? 0 : 1)), 3))
    ground.setAttribute('aCover', new THREE.BufferAttribute(cover, 2))
    ground.computeVertexNormals()
    const floor = new THREE.Mesh(ground, this.nature.ground)
    floor.receiveShadow = true
    sc.add(floor)
    growTufts(sc, (r) => {
      const x = (r() - 0.5) * 52
      const z = -8.5 - Math.pow(r(), 1.6) * 24
      return noise3(x * 0.2, z * 0.24, 6) < 0.36 ? null : new THREE.Vector3(x, rise(x, z) - 0.04, z)
    }, 1500, 4).frustumCulled = false
    const rnd = seeded(31)
    const trees = []
    for (let i = 0; i < 170; i++) {
      const x = (rnd() - 0.5) * 170
      const z = -13 - Math.pow(rnd(), 1.4) * 100 - Math.abs(x) * 0.05
      const kind = species(x * 2, z * 2, rnd())
      if (open(x, z) > 0.04) continue
      trees.push({ p: new THREE.Vector3(x, rise(x, z) - 0.1, z), k: 0.85 + rnd() * 0.85, tall: 1 + rnd() * 0.35, turn: rnd() * TAU, kind, look: kind + (i % 2) * TREE_KINDS })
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
    const ruin = cagsawa()
    const tower = new THREE.Mesh(ruin.geo, ruin.mat)
    tower.position.set(15.5, rise(15.5, -26) - 0.3, -26)
    tower.rotation.y = -0.42
    tower.scale.setScalar(0.72)
    tower.castShadow = tower.receiveShadow = true
    sc.add(tower)
    this.menuSpark = new Particles(700, true)
    this.menuDust = new Particles(260, false)
    this.menuWake = new Wake()
    sc.add(this.menuSpark.points, this.menuDust.points, this.menuWake.group)
    /* a padlock hangs over every animal that is still for sale */
    const bow = new THREE.TorusGeometry(0.17, 0.05, 8, 18, Math.PI).translate(0, 0.2, 0)
    const legs = [-1, 1].map((k) => new THREE.CylinderGeometry(0.05, 0.05, 0.16, 8).translate(k * 0.17, 0.13, 0))
    const box = new THREE.BoxGeometry(0.56, 0.44, 0.24, 1, 1, 1).translate(0, -0.14, 0)
    const hole = [new THREE.CylinderGeometry(0.062, 0.062, 0.27, 12).rotateX(Math.PI / 2).translate(0, -0.1, 0), new THREE.BoxGeometry(0.05, 0.16, 0.27).translate(0, -0.2, 0)]
    const tint = (g, c) => g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).map((_, k) => new THREE.Color(c).toArray()[k % 3]), 3))
    const padlock = mergeGeometries([tint(bow, '#cfd6dd'), ...legs.map((g) => tint(g, '#cfd6dd')), tint(box, '#ffc21a'), ...hole.map((g) => tint(g, '#2a1508'))])
    const brass = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.3, envMap: GEAR.envMap, envMapIntensity: 1, emissive: '#3a2400' })
    const world = gearMaterial({ value: 0 })
    this.menuRigs = ANIMALS.map((def) => {
      const rig = buildAnimal(def)
      const stage = new THREE.Mesh(stageOf(def.id), world)
      stage.castShadow = stage.receiveShadow = true
      /* a ring of light in the colour of the animal lies around it */
      const rim = new THREE.Mesh(new THREE.TorusGeometry(2.22, 0.035, 6, 64).rotateX(Math.PI / 2), neon(def.color, 1.1))
      const lock = new THREE.Mesh(padlock, brass)
      sc.add(rig.root, stage, rim, lock)
      return { rig, stage, rim, lock, sel: 0, fx: def.fx.map((c) => new THREE.Color(c)), bits: def.bits.map((c) => new THREE.Color(c)) }
    })
  }

  /* ---------- public API used by React ---------- */

  /* slots = how far a finger or the mouse has pulled the ring away from the chosen animal */
  slide(slots) { this.pull = slots }

  select(i) {
    this.selected = i
    this.selectT = 0
    this.dress()
  }

  /* show one signature trick on the menu */
  preview(m) {
    this.selectT = m * DEMO + 1.5
  }

  toMenu() {
    this.mode = this.phase = 'menu'
    this.paused = false
    sound.stopRace()
    sound.ride({})
    sound.weather(0, 0)
  }

  startRace(i) {
    this.selected = i
    this.shown = 0
    this.mode = 'race'
    this.phase = 'countdown'
    this.paused = false
    this.count = 4.1
    this.lastBeep = 4
    this.taught = { steer: 0, jump: false }
    this.raceTime = 0
    this.endT = 0
    this.held = {}
    this.hits = {}
    this.shake = 0
    this.results = null
    this.course.stage.show(null)
    this.stable.forEach((r) => r.rig.root.scale.setScalar(1))
    this.dirt.clear()
    this.spark.clear()
    this.wake.clear()
    const others = this.stable.map((r) => r.id).filter((k) => k !== i)
    for (let k = others.length - 1; k > 0; k--) {
      const j = Math.floor(Math.random() * (k + 1))
      ;[others[k], others[j]] = [others[j], others[k]]
    }
    others.length = 3
    this.enter([i, ...others].map((k) => this.stable[k]))
    const lanes = { [i]: -2.5, [others[0]]: -7.5, [others[1]]: 2.5, [others[2]]: 7.5 }
    const pace = { [i]: 0, [others[0]]: 4, [others[1]]: 2.6, [others[2]]: 1.2 }
    this.riders.forEach((r) => {
      Object.assign(r, {
        isPlayer: r.id === i, s: 0, x: lanes[r.id], v: 0, vx: 0, h: 0, vy: 0, state: 'ground', charge: 0, charging: false,
        spin: 0, flip: 0, spinRate: 0, flipRate: 0, grabT: 0, grabN: 0, uberT: -1, uberOut: -1, uberSet: 0, moves: [], used: [false, false, false, false], landed: 0, slam: 0, tricks: [], rail: null, railD: 0, ramp: null,
        letters: 0, wildT: 0, boost: 40, boosting: false, padT: 0, score: 0, bestTrick: 0, crashT: 0, safeT: 0, slowT: 0, pushV: 0, wobT: 0,
        shoveCd: 0, chain: 0, chainT: 0, finished: false, finishTime: 0, lean: 0, steer: 0, pitch: 0, tuckV: 0, visH: 0,
        chargeV: 0, squash: 0, squashV: 0, pop: 0, faceV: 0, spinV: 0, flipV: 0, lastSpin: 0, lastFlip: 0, grabKind: -1, grabAge: 9, grabV: 0, slide: 0, hitT: 0, hitDir: 1, dust: 0, revert: 0, tumble: 0, airV: 0, uberV: -1, uberC: -1, uberO: 0, uberHeld: false, uberFade: 0,
        pace: pace[r.id], lane: lanes[r.id], bank: 0, lastS: 0, mood: Math.random() * 10, railWish: null, airT: 0, peak: 0, sprayT: 0,
      })
      r.tag.visible = false
      r.rig.aura.visible = false
      r.soul = 0
      showSpirit(r.rig, 0)
      this.place(r, 0)
      r.trail.reset(r.rig.root.position)
    })
    this.player = this.stable[i]
    this.fitting = null
    this.dress()
    if (this.has('up-tank')) this.player.boost = 100
    this.purse = this.coinRun = 0
    this.coins.forEach((c) => { c.t = 0 })
    this.course.rings.forEach((g) => { g.taken = 0; g.mesh.visible = true; g.mesh.scale.setScalar(1) })
    this.luck = Math.floor(Math.random() * 4)
    this.course.hazards.forEach((h) => {
      h.mesh.visible = true
      h.passed = false
      if (h.wakes) this.settle(h)
    })
    this.gates = 0
    this.waves.forEach((w) => { w.visible = false; w.userData.t = 1 })
    this.cracks.visible = false
    this.course.gate.visible = true
    this.course.gate.rotation.x = 0
    Object.assign(this.cam, { x: this.player.x, h: 0, dist: 9, fov: 62, look: this.player.x, show: 0, star: 0, flair: 0, orbit: 0, side: 1 })
    /* never the same day twice in a row */
    this.setWeather(this.weather === undefined ? Math.floor(Math.random() * 3) : (this.weather + 1 + Math.floor(Math.random() * 2)) % 3)
    sound.startRace(WEATHERS[this.weather].id === 'storm', this.riders.map((r) => r.def.id))
    this.cb.onPhase('countdown')
  }

  /* what the player owns and wears; tryOn shows something from the shop on the menu without buying it */
  outfit({ owned, ...worn }) {
    this.owned = new Set(owned)
    this.wears = worn
    this.dress()
  }
  tryOn(look) {
    this.fitting = look
    this.dress()
  }
  has(id) { return this.owned.has(id) }
  dress() {
    this.look = { ...this.wears, ...this.fitting }
    const put = (rig, look) => dressRig(rig, look, this.wears.board)
    /* on the menu only the chosen animal is dressed up; the others show their own boards and clothes */
    this.menuRigs.forEach((m, i) => {
      put(m.rig, i === this.selected ? this.look : {})
      m.lock.visible = !!m.rig.def.price && !this.has(m.rig.def.id)
      m.bare = !(i === this.selected && this.look.board)
    })
    for (const r of this.stable) put(r.rig, r === this.player ? this.look : {})
  }

  /* boost trails from the Gold Shop */
  shopTrail(kind, times, wheel, put) {
    const any = (list) => list[Math.floor(Math.random() * list.length)]
    if (kind === 'trail-fire') {
      for (let i = times(34); i > 0; i--) put('spark', wheel(0.5), [rand(-0.5, 0.5), rand(0.6, 2.2), rand(1, 3.6)], 0.86, this.fire[0], rand(0.5, 1), rand(0.22, 0.42), -3, 0.95, FIRE)
      for (let i = times(36); i > 0; i--) put('spark', wheel(), [rand(-1.8, 1.8), rand(1.5, 4.4), rand(1, 4)], 0.7, any(this.fire), rand(0.05, 0.1), rand(0.4, 0.9), 1.5, 1)
    } else if (kind === 'trail-fiesta') {
      for (let i = times(34); i > 0; i--) put('dirt', wheel(), [rand(-2.6, 2.6), rand(1.8, 5.2), rand(0, 2)], 0.66, any(this.paper), rand(0.16, 0.32), rand(0.7, 1.3), 4, 1, FROND)
      for (let i = times(7); i > 0; i--) put('dirt', wheel(0.9), [rand(-1, 1), rand(0.5, 1.8), rand(0, 1.4)], 0.54, any(this.paper), rand(0.7, 1.3), rand(0.4, 0.8), -0.3, 0.42)
    } else if (kind === 'trail-storm') {
      for (let i = times(120); i > 0; i--) put('spark', wheel(0.4), [rand(-3.4, 3.4), rand(0.4, 4.8), rand(0, 4)], 0.7, Math.random() > 0.35 ? this.voltBlue : this.white, rand(0.05, 0.12), rand(0.12, 0.34), 1, 1)
      for (let i = times(26); i > 0; i--) put('spark', wheel(0.6), [rand(-0.6, 0.6), rand(0.4, 1.4), rand(0, 2)], 0.84, this.voltBlue, rand(0.5, 1), rand(0.1, 0.2), 0, 0.7)
      for (let i = times(30); i > 0; i--) put('dirt', wheel(0.9), [rand(-0.9, 0.9), rand(0.5, 1.6), rand(0, 1.4)], 0.55, this.stormCloud, rand(0.8, 1.6), rand(0.5, 1), -0.4, 0.4)
    } else if (kind === 'trail-dragon') {
      for (let i = times(40); i > 0; i--) put('spark', wheel(0.6), [rand(-1.9, 1.9), rand(0.8, 3.6), rand(0.4, 3)], 0.72, any(this.moonlit), rand(0.05, 0.13), rand(0.4, 0.9), 1.5, 1)
      for (let i = times(18); i > 0; i--) put('spark', wheel(0.6), [rand(-0.6, 0.6), rand(0.5, 1.6), rand(0.4, 2)], 0.82, this.moonlit[0], rand(0.5, 1), rand(0.2, 0.36), -1.5, 0.6, FIRE)
    } else if (kind === 'trail-frost') {
      for (let i = times(44); i > 0; i--) put('spark', wheel(), [rand(-1.8, 1.8), rand(0.8, 3.6), rand(0.4, 3)], 0.7, any(this.icy), rand(0.05, 0.11), rand(0.5, 1), 4, 1)
      for (let i = times(20); i > 0; i--) put('dirt', wheel(0.9), [rand(-1.1, 1.1), rand(0.4, 1.4), rand(0, 1.4)], 0.55, this.white, rand(0.7, 1.4), rand(0.6, 1.1), -0.2, 0.42)
    } else if (kind === 'trail-pirate') {
      for (let i = times(46); i > 0; i--) put('dirt', wheel(), [rand(-2.6, 2.6), rand(1.6, 4.6), rand(0.4, 3)], 0.66, any(this.briny), rand(0.05, 0.14), rand(0.4, 0.8), 11, 0.95, DROP)
      for (let i = times(16); i > 0; i--) put('dirt', wheel(0.8), [rand(-1.4, 1.4), rand(0.6, 1.8), rand(0, 1.6)], 0.56, this.white, rand(0.6, 1.2), rand(0.4, 0.8), 1, 0.5)
    } else if (kind === 'trail-bee') {
      for (let i = times(26); i > 0; i--) put('dirt', wheel(), [rand(-1.9, 1.9), rand(1.2, 3.8), rand(0.4, 3)], 0.68, any(this.sticky), rand(0.06, 0.14), rand(0.5, 0.9), 10, 1, DROP)
      for (let i = times(22); i > 0; i--) put('spark', wheel(), [rand(-1.2, 1.2), rand(0.6, 2.4), rand(0.4, 2)], 0.76, this.goldSpark, rand(0.05, 0.1), rand(0.4, 0.8), 2, 1)
    } else if (kind === 'trail-lava') {
      for (let i = times(30); i > 0; i--) put('spark', wheel(0.5), [rand(-0.8, 0.8), rand(0.8, 2.6), rand(0.6, 3)], 0.8, this.fire[0], rand(0.4, 0.9), rand(0.22, 0.42), -2.5, 0.9, FIRE)
      for (let i = times(40); i > 0; i--) put('spark', wheel(), [rand(-2, 2), rand(1.5, 4.6), rand(0.6, 3.4)], 0.7, any(this.fire), rand(0.05, 0.12), rand(0.4, 0.9), 6, 1)
      for (let i = times(12); i > 0; i--) put('dirt', wheel(0.9), [rand(-0.9, 0.9), rand(0.8, 2), rand(0, 1.4)], 0.55, this.cinder, rand(0.7, 1.4), rand(0.6, 1), -0.8, 0.4)
    } else if (kind === 'trail-jeep' || kind === 'trail-banig') {
      for (let i = times(26); i > 0; i--) put('dirt', wheel(), [rand(-2.2, 2.2), rand(1.4, 4.4), rand(0, 2)], 0.66, any(this.paper), rand(0.1, 0.2), rand(0.6, 1.2), 4, 1, FROND)
      for (let i = times(18); i > 0; i--) put('spark', wheel(), [rand(-1.5, 1.5), rand(0.8, 3.2), rand(0.4, 2.4)], 0.74, this.goldSpark, rand(0.05, 0.1), rand(0.4, 0.8), 3, 1)
    } else if (kind === 'trail-surf') {
      for (let i = times(48); i > 0; i--) put('dirt', wheel(), [rand(-2.8, 2.8), rand(1.6, 4.4), rand(0.4, 3)], 0.66, any(this.briny), rand(0.05, 0.14), rand(0.4, 0.8), 11, 0.95, DROP)
      for (let i = times(14); i > 0; i--) put('dirt', wheel(0.8), [rand(-1.6, 1.6), rand(0.6, 1.6), rand(0, 1.6)], 0.56, this.white, rand(0.5, 1.1), rand(0.4, 0.7), 1, 0.45)
    } else if (kind === 'trail-neon') {
      for (let i = times(56); i > 0; i--) put('spark', wheel(0.6), [rand(-1.6, 1.6), rand(0.6, 3.2), rand(0.4, 3.4)], 0.76, any(this.neons), rand(0.05, 0.12), rand(0.3, 0.7), 1, 1)
    } else if (kind === 'trail-rainbow') {
      const hue = this.sevenHues[Math.floor(this.time * 9) % 7]
      for (let i = times(20); i > 0; i--) put('dirt', wheel(0.7), [rand(-0.9, 0.9), rand(0.3, 1.1), rand(0, 1.4)], 0.5, this.white, rand(0.6, 1.2), rand(0.7, 1.2), -0.2, 0.62)
      for (let i = times(50); i > 0; i--) put('spark', wheel(), [rand(-1.8, 1.8), rand(1, 4), rand(0.4, 3)], 0.72, hue, rand(0.07, 0.15), rand(0.5, 0.9), 3, 1)
    } else {
      for (let i = times(55); i > 0; i--) put('spark', wheel(), [rand(-1.6, 1.6), rand(1, 3.8), rand(0.5, 3)], 0.74, Math.random() > 0.25 ? this.goldSpark : this.white, rand(0.05, 0.12), rand(0.5, 1), 4, 1)
      for (let i = times(8); i > 0; i--) put('dirt', wheel(0.9), [rand(-1, 1), rand(0.4, 1.6), rand(0, 1.4)], 0.56, this.goldSpark, rand(0.7, 1.4), rand(0.5, 0.9), -0.3, 0.34)
    }
  }

  /* coins turn above the trail; one that was picked up flies to its new owner */
  showCoins(dt) {
    const me = this.player
    const goal = me.rig.root.position
    let n = 0
    for (const c of this.coins) {
      if (c.s < me.s - 14) { if (!c.t) continue } else if (c.s > me.s + 190) break
      if (c.t > 0.22 || n >= SHOWN) continue
      if (c.t) c.t += dt
      const k = c.t / 0.22
      TMP_V.copy(c.at)
      if (c.t) TMP_V.lerp(COIN_TO.copy(goal).setY(goal.y + 1.2), k * k)
      else TMP_V.y += Math.sin(this.time * 2.6 + c.s) * 0.1
      COIN_M.makeRotationY(this.time * 3.4 + c.s * 0.12 + c.t * 30).setPosition(TMP_V)
      COIN_M.scale(COIN_S.setScalar(Math.max(0.01, 1 - k * 0.7)))
      this.coinMesh.setMatrixAt(n++, COIN_M)
    }
    this.coinMesh.count = n
    this.coinMesh.visible = n > 0
    if (n) this.coinMesh.instanceMatrix.needsUpdate = true
  }

  /* sun, drizzle or typhoon */
  setWeather(k) {
    const w = WEATHERS[k]
    this.weather = k
    const soft = this.sun.userData.soft
    soft.color.set(w.sky)
    soft.groundColor.set(w.ground)
    this.sun.color.set(w.sun)
    this.sun.intensity = w.hard
    this.sun.shadow.intensity = w.shadow
    this.fogTone ??= new THREE.Color()
    this.fogTone.set(w.fog)
    Object.assign(this.scene.fog, { near: w.near, far: w.far })
    for (const key of ['cover', 'wet', 'rain', 'gust', 'day']) SKY[key].value = w[key]
    /* the painted mountains stand in the same air */
    const { range, plume } = this.sky.userData
    const air = new THREE.Color(FOG)
    range.material.color.setRGB(this.fogTone.r / air.r, this.fogTone.g / air.g, this.fogTone.b / air.b)
    plume.material.color.copy(range.material.color)
    range.material.opacity = w.peaks
    plume.material.opacity = w.peaks > 0.9 ? 1 : w.peaks * 0.4
    this.motes.visible = !w.rain
    if (!this.shiny) {
      const all = new Set([PEOPLE])
      for (const r of this.stable) r.rig.root.traverse((o) => { if (o.material?.envMapIntensity !== undefined) all.add(o.material) })
      this.shiny = [...all].map((m) => [m, m.envMapIntensity])
    }
    for (const [m, full] of this.shiny) m.envMapIntensity = full * w.shine
    this.shelter = 1
    this.strikeT = rand(2.5, 5)
    this.flashT = 9
    this.updateWeather(0)
  }

  updateWeather(dt) {
    const w = WEATHERS[this.weather]
    const { x, y, z } = this.camera.position
    const p = this.player
    const podium = this.phase === 'podium'
    /* no rain falls inside a tunnel */
    this.shelter = damp(this.shelter, !podium && inTunnel(p.s - 4, -3) ? 0 : 1, 9, dt)
    const falling = w.rain * this.shelter * (podium ? 0.55 : 1)
    const u = this.rain.material.uniforms
    u.uSpeed.value.set(w.gust * 9, -17 - w.gust * 7, w.gust * 4)
    u.uFall.value.addScaledVector(u.uSpeed.value, dt)
    u.uCam.value.set(x, y, z)
    u.uPx.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, this.h * this.pixelRatio)
    u.uA.value = falling > 0.01 ? 0.34 + w.rain * 0.34 : 0
    this.rain.geometry.setDrawRange(0, Math.floor(RAIN_MAX * falling) * 6)
    SKY.drift.value += dt * (0.004 + w.gust * 0.016)

    /* drops bursting on the trail */
    if (falling > 0.05 && !podium) for (let i = Math.floor(falling * 620 * dt + Math.random()); i > 0; i--) {
      const s = p.s + rand(-3, 26)
      const sx = rand(-16, 16)
      if (inTunnel(s, 0)) continue
      const at = this.track.point(s, sx, ground(s, sx) + 0.03, TMP_V)
      this.dirt.emit(at.x, at.y, at.z, rand(-0.7, 0.7), rand(1.2, 2.6), rand(-0.7, 0.7), this.dirt.water, rand(0.02, 0.045), rand(0.1, 0.2), 14, 0.6, DROP)
    }

    /* lightning: a strike, one softer echo, then the thunder rolls in */
    this.flashT += dt
    if (w.gust >= 1) {
      this.strikeT -= dt
      if (this.strikeT <= 0) {
        this.strikeT = rand(6.5, 13)
        this.flashT = 0
        const far = Math.random()
        this.flashK = 1 - far * 0.45
        this.camera.getWorldDirection(TMP_V)
        this.bolt.strike(Math.atan2(TMP_V.z, TMP_V.x) + (Math.random() < 0.5 ? -1 : 1) * rand(0.06, 0.42))
        sound.thunder(0.35 + far * 1.7, 1 - far * 0.5)
      }
    }
    const f = this.flashT
    const flash = f > 0.9 ? 0 : (this.flashK || 1) * (Math.exp(-f * 9) + (f > 0.17 ? 0.6 * Math.exp(-(f - 0.17) * 7) : 0)) * smooth(0.9, 0.6, f)
    SKY.flash.value = Math.min(1, flash)
    this.bolt.mesh.visible = f < 0.5 || this.time < 1
    this.bolt.mesh.material.opacity = f < 0.5 ? Math.min(1, flash * 1.4) : 0
    this.sun.userData.soft.intensity = w.soft * (1 + SKY.flash.value * 0.85)
    SKY.tone.value.copy(this.fogTone)
    this.scene.fog.color.copy(this.fogTone).lerp(this.white, SKY.flash.value * 0.22)
    sound.weather(falling, w.gust * this.shelter)
  }

  setPaused(p) {
    if (this.mode !== 'race' || this.phase === 'podium') return
    this.paused = p
    this.held = {}
    this.hits = {}
    sound.hold(p)
  }

  press(name, down) {
    if (down && !this.held[name]) {
      this.hits[name] = true
      if (DIRS.includes(name)) this.lastKey = name
    }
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
    this.gone = true
    if (!this.ro) {
      this.renderer.dispose()
      this.renderer.domElement.remove()
      return
    }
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
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onLost)
    document.removeEventListener('visibilitychange', this.onBack)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  resize() {
    const w = Math.max(1, this.host.clientWidth)
    const h = Math.max(1, this.host.clientHeight)
    this.w = w
    this.h = h
    /* never more pixels than the chip can fill: a tablet has far more of them than a phone */
    if (LEVEL) this.pixelRatio = Math.min(window.devicePixelRatio || 1, pick(1.75, 1.35, 1), Math.sqrt(pick(4e6, 8e5, 5e5) / (w * h))) * this.ease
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
    this.checkPicture()
  }

  /* Is there really a picture? One colour from edge to edge, or white nearly everywhere, means that the chip failed
     without saying so. Looked at a few times after the start and again at the start of every race. */
  checkPicture() {
    const n = (this.shown = (this.shown || 0) + 1)
    if (this.lost || (n !== 20 && n !== 45 && n !== 90)) return
    const gl = this.renderer.getContext()
    const w = gl.drawingBufferWidth
    const row = new Uint8Array(w * 4)
    const low = [255, 255, 255]
    const high = [0, 0, 0]
    let white = 0
    for (const at of [0.12, 0.3, 0.5, 0.7, 0.88]) {
      gl.readPixels(0, Math.floor(gl.drawingBufferHeight * at), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, row)
      for (let i = 0; i < row.length; i += 4) {
        if (row[i] > 246 && row[i + 1] > 246 && row[i + 2] > 246) white++
        for (let k = 0; k < 3; k++) {
          low[k] = Math.min(low[k], row[i + k])
          high[k] = Math.max(high[k], row[i + k])
        }
      }
    }
    const empty = high.every((v, k) => v - low[k] < 12) || white > w * 5 * 0.9
    this.empties = empty ? (this.empties || 0) + 1 : 0
    if (this.empties > 1) {
      this.empties = 0
      if (LEVEL > 1 || !lowerGraphics()) this.cb.onTrouble(false)
    } else if (!empty && n === 90 && SAVED_LEVEL.tries) {
      SAVED_LEVEL.tries = 0
      saveLevel(LEVEL, 0)
    }
  }

  /* Phones and tablets: when the picture stutters, give up a little at a time until it runs smoothly. */
  adaptPhone(raw) {
    if (raw > 0.25 || this.paused || this.qualityLocked) return
    this.times.push(raw)
    if (this.times.length < 50) return
    /* the middle value: one hiccup must not count */
    const now = this.times.sort((a, b) => a - b)[25]
    this.times.length = 0
    this.slowest ??= now
    if (now < 0.0195) return
    const less = [
      () => { this.ease = 0.85 },
      () => { this.furCap = Math.min(this.furCap, 3) },
      () => { this.ease = 0.72 },
      () => { for (const sc of [this.scene, this.menuScene]) sc.traverse((o) => { if (!o.isSkinnedMesh) o.castShadow = false }) },
      () => { this.furCap = 0 },
      () => { this.ease = 0.6 },
    ][this.steps++]
    if (less) {
      less()
      this.resize()
      return
    }
    this.qualityLocked = true
    if (now > this.slowest * 0.93) {
      /* nothing helped, so the screen itself is slow (a power saving mode, for instance): back to the good picture */
      this.ease = 1
      this.furCap = FUR_BEST
      this.resize()
      /* or the chip is busy with shapes, not with pixels (30 a second exactly is a power saving mode) */
      if (LEVEL === 1 && now > 0.024 && (now < 0.031 || now > 0.036)) saveLevel(2, 0)
    } else if (LEVEL === 1 && now > 0.03) saveLevel(2, 0)
  }

  adaptQuality(raw) {
    if (LEVEL) return this.adaptPhone(raw)
    if (raw > 0.2) return
    this.fpsAcc += raw
    if (++this.fpsN < 90) return
    const avg = this.fpsAcc / this.fpsN
    this.fpsAcc = this.fpsN = 0
    if (this.qualityLocked) return
    if (this.lastDrop && avg > this.lastDrop.avg * 0.92) {
      /* fewer pixels did not help, so the limit is elsewhere: restore sharpness and stop */
      this.pixelRatio = this.lastDrop.ratio
      this.furCap = FUR_BEST
      this.qualityLocked = true
      this.resize()
      return
    }
    this.lastDrop = null
    if (avg > 0.021 && this.pixelRatio > 0.75) {
      this.lastDrop = { avg, ratio: this.pixelRatio }
      this.pixelRatio = Math.max(0.75, this.pixelRatio * 0.82)
      this.furCap = FUR_BEST / 2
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
    this.dirt.uniforms.uScale.value = this.spark.uniforms.uScale.value = this.menuSpark.uniforms.uScale.value = this.menuDust.uniforms.uScale.value = px
    this.motes.material.uniforms.uScale.value = px
    ;(menu ? this.menuSky : this.sky).position.copy(this.camera.position)
    ;(menu ? this.menuForest : this.course.forest)(this.camera)
    this.renderer.render(menu ? this.menuScene : this.scene, this.camera)
  }

  /* ---------- simulation ---------- */

  step(dt) {
    if (this.held.left || this.held.right || Math.abs(this.stick.x) > 0.45) this.taught.steer += dt
    if (this.phase === 'countdown') {
      this.count -= dt
      const c = Math.ceil(this.count - 0.1)
      const fall = clamp(1 - (this.count - 0.1) / 0.3, 0, 1)
      this.course.gate.rotation.x = -1.5 * fall * fall
      if (c < this.lastBeep && c >= 1) {
        this.lastBeep = c
        sound.beep(false)
      }
      if (this.count <= 0.1) {
        this.phase = 'race'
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
    if (this.player.s > 40) this.course.gate.visible = false
    this.rollBalls()
    this.stir(dt)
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
          this.pop(`${ordinal(this.rank(r))} place`, fmtTime(r.finishTime), 'wild')
        }
      }
    }
    if (this.phase === 'finish') {
      this.endT += dt
      if (this.endT > 4.2) this.showPodium()
    }
  }

  /* the great boulders trundle back and forth across the run */
  rollBalls() {
    for (const o of this.course.hazards) {
      if (!o.roam || Math.abs(o.s - this.player.s) > 460) continue
      const calm = o.kind === 'carabao'
      const a = this.raceTime * (calm ? 0.3 : 0.9) + o.s
      const x = o.home + o.roam * Math.sin(a)
      const f = this.track.frame(o.s, TMP_FRAME)
      if (calm) {
        /* it walks across, head first, and turns round at the edge */
        const way = Math.cos(a) * o.roam
        o.x = x
        o.face = o.face === undefined ? -Math.sign(way) : damp(o.face, -Math.sign(way), 2.2, 1 / 60)
        o.mesh.position.copy(f.P).addScaledVector(f.R, spread(o.s, x)).addScaledVector(f.N, profile(o.s, x) + Math.abs(Math.sin(this.raceTime * 3.4)) * 0.05)
        o.mesh.quaternion.copy(o.base).multiply(o.spin.setFromAxisAngle(UP_Y, (o.face * Math.PI) / 2)).multiply(Q[0].setFromAxisAngle(V[0].set(0, 0, 1), Math.sin(this.raceTime * 3.4) * 0.03))
        continue
      }
      o.mesh.quaternion.premultiply(o.spin.setFromAxisAngle(TMP_V.copy(f.F), ((x - o.x) * WIDER) / 1.9))
      o.x = x
      o.mesh.position.copy(f.P).addScaledVector(f.R, spread(o.s, x)).addScaledVector(f.N, profile(o.s, x) + 1.85)
    }
  }

  /* put a surprise back where it waits */
  settle(o) {
    o.t = -1
    o.vh = 0
    o.off = o.kind === 'fell' || o.kind === 'geyser'
    o.passed = false
    if (o.kind === 'slide') {
      o.x = o.home * 31
      o.h = profile(o.s, o.x) + 1.3
      this.track.point(o.s, o.x, o.h, o.mesh.position)
    } else if (o.kind === 'fell') {
      o.x = o.home * (FELL.from - FELL.long / 2)
      this.track.point(o.s, o.home * FELL.from, profile(o.s, FELL.from) + 0.1, o.mesh.position)
      o.mesh.quaternion.copy(o.base)
    } else if (o.kind === 'swing') this.track.point(o.s, 0, SWING.top, o.mesh.position)
  }

  /* everything that moves by itself; what waits for the player starts while there is still time to react */
  stir(dt) {
    const me = this.player
    const say = (text, sub) => { if (me.uberT < 0 && !me.finished) this.pop(text, sub, 'warn') }
    for (const o of this.course.hazards) {
      if (!o.wakes || !o.mesh.visible) continue
      const ahead = o.s - me.s
      if (ahead > 430 || ahead < -70) continue
      const f = this.track.frame(o.s, TMP_FRAME)
      const at = o.mesh.position
      const put = (x, h) => at.copy(f.P).addScaledVector(f.R, spread(o.s, x)).addScaledVector(f.N, h)
      if (o.kind === 'crate') {
        put(o.x, profile(o.s, o.x) + 1.65 + Math.sin(this.raceTime * 2.6 + o.x) * 0.16)
        o.mesh.quaternion.copy(o.base).multiply(o.spin.setFromAxisAngle(UP_Y, this.raceTime * 1.5 + o.x))
      } else if (o.kind === 'weed') {
        const way = this.raceTime * o.arg + o.s * 1.7
        const x = ((way % 48) + 48) % 48 - 24
        put((o.x = x), profile(o.s, x) + 0.85 + Math.abs(Math.sin(this.raceTime * 3.1 + o.s)) * 0.9)
        o.mesh.quaternion.premultiply(o.spin.setFromAxisAngle(TMP_V.copy(f.F), (o.arg * dt) / 0.8))
      } else if (o.kind === 'swing') {
        const a = SWING.arc * Math.sin(this.raceTime * 1.45 + o.s * 0.045)
        o.x = (SWING.rope * Math.sin(a)) / WIDER
        o.alt = SWING.top - SWING.rope * Math.cos(a)
        o.mesh.quaternion.copy(o.base).multiply(o.spin.setFromAxisAngle(TMP_V.set(0, 0, 1), a))
      } else if (o.kind === 'slide') {
        if (o.t < 0) {
          if (ahead > 150 || ahead < 0) continue
          o.t = 0
          if (!o.arg) {
            sound.rumble()
            say('Rockslide', 'Steer between the boulders')
          }
        }
        o.t += dt
        if (o.t < o.arg || Math.abs(o.x) > 33) continue
        const x = o.x - o.home * 10.5 * dt
        const floor = profile(o.s, x) + 1.75
        o.vh -= 24 * dt
        o.h += o.vh * dt
        if (o.h < floor) {
          if (o.vh < -7) {
            for (let i = 0; i < 9; i++) this.dirt.emit(at.x + rand(-1, 1), at.y - 1.4, at.z + rand(-1, 1), rand(-4, 4), rand(1, 5), rand(-4, 4), this.soil[i % 4], rand(1, 2), rand(0.5, 1), 3, 0.34)
            if (ahead < 70) this.shake = Math.max(this.shake, 0.22)
          }
          o.h = floor
          o.vh = o.vh < -4 ? -o.vh * 0.32 : 0
        }
        o.mesh.quaternion.premultiply(o.spin.setFromAxisAngle(TMP_V.copy(f.F), ((x - o.x) * WIDER) / 1.75))
        o.x = Math.abs(x) > 30 && x * o.home < 0 ? -o.home * 40 : x
        put(clamp(o.x, -31, 31), o.h)
        if (Math.random() < 0.4) this.dirt.emit(at.x, at.y - 1.3, at.z, rand(-1, 1), rand(0.5, 2), rand(-1, 1), this.soil[1], rand(1, 1.9), 0.8, 1, 0.3)
      } else if (o.kind === 'fell') {
        if (o.t < 0) {
          if (ahead > 142 || ahead < 0) continue
          o.t = 0
          sound.creak()
          say('Falling Tree', o.home > 0 ? 'Jump over or keep left' : 'Jump over or keep right')
        }
        o.t += dt
        const drop = 1.75
        const a = (Math.PI / 2 + 0.05) * Math.min(1, Math.pow(o.t / drop, 2.5)) - (o.t > drop ? 0.045 * Math.abs(Math.sin((o.t - drop) * 9)) * Math.exp((drop - o.t) * 4) : 0)
        o.mesh.quaternion.copy(o.base).multiply(o.spin.setFromAxisAngle(TMP_V.set(0, 0, 1), o.home * a))
        if (o.off && o.t >= drop) {
          o.off = false
          sound.timber()
          if (ahead < 110) this.shake = Math.max(this.shake, 0.42)
          for (let i = 0; i < 46; i++) {
            const p = this.track.point(o.s + rand(-1, 1), o.home * (FELL.from - rand(1, FELL.long)), 0.4, V[11])
            this.dirt.emit(p.x, p.y, p.z, rand(-4, 4), rand(1, 5), rand(-4, 4), this.soil[i % 4], rand(1.2, 2.4), rand(0.6, 1.2), 2, 0.34)
          }
        }
      } else if (o.kind === 'geyser') {
        o.off = ahead > 150 || ahead < -25
        if (o.off) continue
        if (o.t < 0) {
          o.t = 0
          if (o.x <= 0) {
            sound.steam(0.5)
            say('Geyser', 'Ride over it for big air')
          }
        }
        for (let i = 0; i < 3; i++) this.dirt.emit(at.x + rand(-0.3, 0.3), at.y + 0.6, at.z + rand(-0.3, 0.3), rand(-1.6, 1.6), rand(9, 21), rand(-1.6, 1.6), this.steam, rand(0.7, 1.9), rand(0.6, 1.1), 11, 0.42)
      }
    }
  }

  /* what is inside the mystery box: four gifts, dealt anew every race */
  unbox(r, o) {
    o.mesh.visible = false
    this.puff(o.mesh.position)
    sound.ring()
    sound.shove()
    let gift = (Math.round(o.s + o.x / 6) + this.luck) % 4
    if (gift === 1 && (r.uberT >= 0 || r.state === 'rail')) gift = 0
    if (gift === 0) {
      r.boost = 100
      r.padT = 2.2
      r.v = Math.max(r.v, 43)
      sound.pad()
      this.pop('Turbo', 'Boost refilled', 'gift')
    } else if (gift === 1) {
      if (r.state === 'ground') this.launch(r, 21)
      else r.vy = Math.max(r.vy, 19)
      this.pop('Super Jump', 'Perfect for a signature trick', 'gift')
    } else if (gift === 2) {
      r.score += 1500
      sound.bell(100, 0.12, 0.1)
      this.pop('Jackpot', '+1,500 points', 'gift')
    } else {
      for (const k of this.riders) if (k !== r && !k.finished) {
        k.slowT = 1.8
        k.wobT = 1
      }
      this.pop('Dust Storm', 'All rivals slowed', 'gift')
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
    const aim = this.aim()
    /* a thumb still carving, or a key still boosting, when the board leaves the ground must come back first,
       so nothing spins or flips by accident */
    if (!air) this.armX = this.armY = false
    else {
      if (Math.abs(x) < 0.45) this.armX = true
      if (Math.abs(y) < 0.45 && !keyY) this.armY = true
    }
    if (p.boost < 1 && !wild) this.cruise = false
    return {
      steer: keyX || clamp(x + this.guide(p, x), -1, 1),
      spin: keyX || (this.armX && Math.abs(x) > 0.6 ? Math.sign(x) : 0),
      flip: !this.armY ? 0 : keyY || (Math.abs(y) > 0.6 && Math.abs(y) > Math.abs(x) ? -Math.sign(y) : 0),
      tuck: !air && !h.down,
      brake: !air && (!!h.down || (y > 0.8 && Math.abs(x) < 0.5)),
      jump: !!h.jump,
      boost: !!h.boost || (!air && (!!h.up || wild || this.cruise)),
      wild: !!h.boost || !!h.jump,
      jumpHit: !!this.hits.jump && (!air || p.ttl > 0.25), aim, sign: this.signature(p, aim, air),
    }
  }

  /* the direction held right now, on the keys or with the thumb: an index into DIRS, or -1 */
  aim() {
    const key = this.held[this.lastKey] ? this.lastKey : DIRS.find((d) => this.held[d])
    if (key) return DIRS.indexOf(key)
    const { x, y } = this.stick
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.55) return -1
    return Math.abs(y) > Math.abs(x) ? (y < 0 ? 0 : 1) : x < 0 ? 2 : 3
  }

  /* Which signature trick is being asked for: an index into DIRS, 4 for "any new one", or -1 for none.
     Shift + a direction, pressed in either order. The Jump button works too: with the thumb pushed one way
     it starts at once, and held down on its own it picks a trick that is not on the list yet. */
  signature(p, aim, air) {
    const { held: h, hits } = this
    const fresh = aim !== this.aimed
    this.aimed = aim
    if (!air) {
      this.pressedAt = -1
      return -1
    }
    if (hits.jump) this.pressedAt = p.airT
    if (p.uberT >= 0 || p.ttl < 0.62) return -1
    /* both still held from the ride up to the ramp: only on a jump with plenty of time */
    if (h.boost && aim >= 0 && (hits.boost || fresh || (p.airT > 0.28 && p.ttl > 1))) return aim
    if (!h.jump || this.pressedAt < 0) return -1
    const thumb = aim >= 0 && !DIRS.some((d) => h[d])
    return thumb || p.airT - this.pressedAt > 0.2 ? (aim >= 0 ? aim : 4) : -1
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
      if (d > 2 && d < 60 && Math.abs(k.x0 - r.x) < 8 && (Math.round(k.a / 2) + Math.floor(r.mood)) % 3 < 2) {
        target = k.x0
        if (d < 15 && Math.abs(r.x - k.x0) < 2 && r.state === 'ground') this.launch(r, 11)
      }
    }
    const pipe = pipeAt(r.s)
    if (pipe > 0.4) target = 17 * Math.sign(Math.sin(r.s / 21 + r.mood))
    for (const o of this.course.hazards) {
      const d = o.s - r.s
      if (d <= 0 || d > 40 || o.off || o.kind === 'hay' || o.kind === 'crate' || o.kind === 'weed' || o.kind === 'geyser') continue
      if (o.kind === 'gate') {
        if (d < 26 && Math.abs(o.x - r.x) < 9 && best > 40) target = o.x
      } else if (o.kind === 'fence' || o.kind === 'fell') {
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
    if (r.isPlayer && r.crashT > 0 && this.has('up-tough')) r.crashT = Math.max(0, r.crashT - dt)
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
        r.used.fill(false)
        if (r.isPlayer) sound.wild = false
      }
    }

    /* speed */
    let top = 24.8 + r.def.speed * 0.6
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
    r.s = Math.min(S1 - 40, r.s + (r.v * dt) / (1 - f.k * spread(r.s, r.x)))

    /* lateral */
    const steer = down ? 0 : inp.steer
    r.steer = damp(r.steer, steer, 9, dt)
    r.pushV = damp(r.pushV, 0, 3, dt)
    if (r.state === 'ground') {
      r.vx = damp(r.vx, steer * (10.8 + r.v * 0.106), 6.5, dt) - f.k * r.v * r.v * 0.26 * dt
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
        r.tricks.push({ n: 'Pipe Air', p: 200 })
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
        if (r.isPlayer) this.taught.jump = true
        this.launch(r, 10.5 + Math.max(r.charge, 0.4) * 8 + (r.wildT > 0 ? 2.5 : 0))
        return
      }
    }
    for (const k of RAILS) {
      if (r.s >= k.a - 1 && r.s < k.a + 5 && Math.abs(r.x - k.x0) < (k.kind === 'giant' ? 2 : 1.2)) {
        this.mount(r, k)
        return
      }
    }
  }

  launch(r, vy) {
    r.state = 'air'
    r.vy = vy + (vy > 0 ? r.def.air * 0.55 : 0)
    r.airT = 0
    r.peak = r.h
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
      if (T > 1.3 && Math.random() < 0.6) {
        this.startUber(r, 4)
      } else if (T > 0.95) {
        const n = Math.max(1, Math.floor((T - 0.15) / 0.64))
        const dir = Math.random() > 0.5 ? 1 : -1
        if (Math.random() < 0.55) r.spinRate = (dir * TAU * n) / (T * 0.88)
        else r.flipRate = (TAU * Math.max(1, n - 1)) / (T * 0.88)
        if (Math.random() < 0.8) this.addGrab(r)
      }
    }
  }

  /* Every trick has the voice of its animal: short for a grab, longer for a signature trick, the longest for the third
     of a combo and while wild. Rivals are heard when they are near. */
  call(r, grab) {
    const me = this.player
    const far = r.isPlayer ? 0 : Math.hypot(r.s - me.s, r.x - me.x) / 55
    if (this.phase !== 'race' || far >= 1) return
    const m = grab ? r.grabN % 4 : r.moves[r.uberSet]
    const big = r.uberSet === MAX_SETS - 1 || (r.wildT > 0 && !r.uberSet)
    const usual = 2 + (m % 2)
    r.said = grab ? 1 : big ? 4 : r.uberSet && r.said === usual ? 5 - usual : usual
    sound.say(r.def.id, r.said, {
      vol: r.isPlayer ? (grab ? 0.8 : 1 + r.uberSet * 0.08) : 0.55 * (1 - far),
      rate: [1, 1.05, 0.95, 1.09][m],
      pan: r.isPlayer ? 0 : clamp((r.x - me.x) / 9, -0.8, 0.8),
    })
  }

  addGrab(r) {
    r.grabT = 0.5
    r.grabKind = (r.grabN++ + r.id) % GRABS.length
    r.grabAge = 0
    r.tricks.push({ n: GRABS[r.grabKind], p: 250 })
    this.call(r, true)
  }

  /* m: which trick, or 4 to pick one that has not been used yet */
  startUber(r, m) {
    this.bankRotation(r)
    r.uberT = 0
    r.uberOut = -1
    r.uberSet = 0
    r.moves = [this.pick(r, m, [])]
    r.grabT = 0
    r.grabKind = -1
    r.spinRate = r.flipRate = 0
    this.callSet(r)
  }

  pick(r, m, done) {
    if (m >= 0 && m < 4) return m
    const fresh = [0, 1, 2, 3].filter((k) => !r.used[k] && !done.includes(k))
    if (fresh.length) return fresh[r.isPlayer ? 0 : Math.floor(Math.random() * fresh.length)]
    return done.length ? (done.at(-1) + 1) % 4 : Math.floor(Math.random() * 4)
  }

  callSet(r) {
    this.call(r)
    if (!r.isPlayer) return
    const m = r.moves[r.uberSet]
    const before = r.moves.slice(0, r.uberSet)
    const next = r.letters + before.filter((k, i) => !r.used[k] && before.indexOf(k) === i).length
    const isNew = !r.used[m] && !before.includes(m)
    sound.uber(r.def.id, m)
    this.pop(r.def.tricks[m].name, r.wildT > 0 ? 'Double points' : isNew ? `Land it to earn the letter ${LETTERS[next].ch}` : 'Already used: points and boost only', 'uber')
  }

  /* uberT counts in sets. Held: on to the next one, in whatever direction is held by then.
     Let go, or all three done: back onto the board. */
  runUber(r, inp, dt) {
    r.spin = damp(r.spin, 0, 7, dt)
    r.flip = damp(r.flip, 0, 7, dt)
    if (r.uberOut >= 0) {
      r.uberOut += dt / OUT_TIME
      if (r.uberOut >= 1) this.endUber(r)
      return
    }
    const fall = 26 - r.def.air * 1.2
    const left = (r.vy + Math.sqrt(r.vy * r.vy + 2 * fall * Math.max(0, r.h - ground(r.s, r.x)))) / fall
    r.uberHeld = r.isPlayer ? inp.wild : left > OUT_TIME + 0.14
    r.uberT = Math.min(MAX_SETS, r.uberT + dt / r.def.tricks[r.moves[r.uberSet]].time)
    if (r.uberT >= MAX_SETS || (!r.uberHeld && r.uberT >= 0.5)) {
      r.uberOut = 0
      sound.calm(r.def.id, r.said === 4 ? 0.8 : 0.35)
    } else if (Math.floor(r.uberT) > r.uberSet) {
      r.uberSet++
      r.moves.push(this.pick(r, inp.aim, r.moves))
      this.callSet(r)
    }
  }

  inAir(r, inp, dt) {
    r.airT += dt
    const inUber = r.uberT >= 0
    r.vy -= (26 - r.def.air * 1.2) * dt
    r.h += r.vy * dt
    r.peak = Math.max(r.peak, r.h)
    const g = ground(r.s, r.x)

    if (inUber) {
      this.runUber(r, inp, dt)
    } else if (r.isPlayer) {
      const agile = 1 + (r.def.air - 3) * 0.08
      if (inp.sign >= 0) {
        /* the grab that began with this same press makes way */
        if (this.held.jump && r.grabAge < 0.3 && GRABS.includes(r.tricks.at(-1)?.n)) r.tricks.pop()
        this.startUber(r, inp.sign)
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
    const sets = Math.min(MAX_SETS, Math.floor(r.uberT + (late ? 0 : 0.5)))
    r.uberT = -1
    r.moves.slice(0, sets).forEach((m) => {
      const isNew = !r.used[m] && !r.tricks.some((t) => t.m === m)
      r.tricks.push({ n: r.def.tricks[m].name, p: (isNew ? NEW_POINTS : REPEAT_POINTS) * (r.wildT > 0 ? 2 : 1), m })
      if ((r.def.id === 'tank' && m === 0) || (r.def.id === 'tamaraw' && m === 3)) r.slam = Math.max(r.slam, isNew || r.wildT > 0 ? 1 : 0.45)
    })
  }

  bankRotation(r) {
    const half = Math.round(Math.abs(r.spin) / Math.PI)
    if (half >= 1) {
      const deg = half * 180
      r.tricks.push({ n: `${deg} Spin`, p: Math.round(deg * 1.1 + Math.max(0, deg - 360) * 0.6) })
      const dir = Math.sign(r.spin)
      r.spin -= dir * half * Math.PI
      if (half % 2) r.revert = wrap(r.revert - dir * Math.PI * 0.999)
    }
    const n = Math.round(Math.abs(r.flip) / TAU)
    if (n >= 1) {
      r.tricks.push({ n: `${['', '', 'Double ', 'Triple ', 'Quad '][Math.min(4, n)]}${r.flip > 0 ? 'Front Flip' : 'Backflip'}`, p: Math.round(n * 500 * (1 + (n - 1) * 0.3)) })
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
    if (r.isPlayer) sound.rail(rail.kind === 'log' || rail.kind === 'giant')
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
    if (r.railD > 6) r.tricks.push({ n: (r.railD > 55 ? 'Long ' : '') + ({ arch: 'Rainbow Rail', giant: 'Giant Palm', log: 'Palm Grind' }[k.kind] || (r.slide ? 'Boardslide' : '50-50 Grind')), p: Math.round(r.railD * 11) })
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
        if (r.isPlayer) this.pop('Held Too Long', 'Release just before landing', 'bad')
      }
    }
    const off = Math.abs(wrap(r.flip))
    const flipping = r.isPlayer && inp.flip
    if (off > (flipping ? 1.75 : 2.6)) {
      r.tumble = wrap(r.flip)
      r.revert = wrap(r.spin + r.revert)
      r.flip = r.spin = 0
      this.crash(r, 'Crashed')
      return
    }
    const hard = r.airT > 0.7
    if (hard) this.burst(r, 26)
    if (r.isPlayer) {
      if (r.airT > 0.25) sound.land(clamp(r.airT / 2, 0, 1))
      /* the further the fall, the harder the camera shakes: nothing for a hop, a real jolt from the top of a big jump */
      const drop = r.peak - g
      if (drop > 2) this.shake = Math.max(this.shake, 0.22 + 0.56 * smooth(2, 13, drop))
    }
    this.bankRotation(r)
    this.bank(r)
    if (r.slam) {
      this.kong(r, r.slam)
      r.slam = 0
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
    /* W-I-L-D: only a signature trick that is not on the list yet lights the next letter */
    const before = r.letters
    if (r.wildT <= 0) {
      for (const t of list) if (t.m >= 0) r.used[t.m] = true
      r.letters = count(r.used)
    }
    const full = r.letters === 4 && before < 4
    if (r.isPlayer) {
      if (list.some((t) => t.m >= 0)) r.landed++
      this.pop(`+${total.toLocaleString('en-US')}`, list.map((t) => t.n).join(' + ') + (mult > 1 ? `  x${mult}` : ''), 'trick')
      sound.trick(Math.floor(Math.log2(total / 120 + 1)))
      for (let i = before; i < r.letters; i++) sound.letter(i)
      if (full && this.phase === 'race') {
        r.wildT = WILD_TIME
        r.boost = 100
        sound.wild = true
        sound.wildStart()
        sound.say(r.def.id, 4, { vol: 1.15, rate: 0.94 })
        this.shake = 0.5
        this.pop('Wild Boost', 'All 4 signature tricks landed', 'wild')
      }
    } else if (full) {
      r.used.fill(false)
      r.letters = 0
      r.padT = 1.5
    }
  }

  crash(r, text) {
    sound.calm(r.def.id, 0.1)
    r.slam = 0
    r.dust = 1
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

  /* the landing of a Jungle Slam: k is 1 for a fresh one, less for a repeat */
  kong(r, k) {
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
    this.burst(r, 40)
    /* the wall of dust runs outwards, stones jump straight up */
    const { F, R, N } = r.frame
    const o = this.track.point(r.s, r.x, ground(r.s, r.x) + 0.3, TMP_V.clone())
    for (let i = 0; i < 84; i++) {
      const a = (i / 84) * TAU + rand(-0.05, 0.05)
      const [x, z] = [Math.cos(a), Math.sin(a)]
      const v = rand(12, 19) * (0.6 + k * 0.4)
      this.dirt.emit(o.x + (R.x * x + F.x * z) * 1.2, o.y + (R.y * x + F.y * z) * 1.2, o.z + (R.z * x + F.z * z) * 1.2, (R.x * x + F.x * z) * v + F.x * r.v * 0.45, (R.y * x + F.y * z) * v + F.y * r.v * 0.45 + rand(0.4, 2.4), (R.z * x + F.z * z) * v + F.z * r.v * 0.45, r.fx[i % 3], rand(1.5, 2.7), rand(0.7, 1.25), 0.4, 0.5)
      if (i % 2) this.dirt.emit(o.x + (R.x * x + F.x * z) * rand(0.4, 2.6), o.y, o.z + (R.z * x + F.z * z) * rand(0.4, 2.6), F.x * r.v * 0.6 + rand(-3, 3), rand(4, 11), F.z * r.v * 0.6 + rand(-3, 3), r.bits[i % 4], rand(0.14, 0.42), rand(0.7, 1.2), 17, 1, CLOD)
    }
    /* the ground splits, following every bump in it */
    const at = this.cracks.geometry.attributes.position
    const wide = 9 + k * 4
    for (let j = 0, n = 0; j < 15; j++) for (let i = 0; i < 15; i++, n++) {
      const s = r.s + (0.5 - j / 14) * wide
      const x = r.x + ((i / 14 - 0.5) * wide) / WIDER
      this.track.point(s, x, ground(s, x) + 0.07, TMP_V)
      at.setXYZ(n, TMP_V.x, TMP_V.y, TMP_V.z)
    }
    at.needsUpdate = true
    this.cracks.visible = !rampAt(r.s, r.x)
    this.cracks.userData.t = 0
    let hit = 0
    for (const o of this.riders) {
      if (o === r || o.finished || Math.abs(o.s - r.s) > 80 * k) continue
      o.slowT = (o.isPlayer ? 1.1 : 2.6) * k
      o.wobT = 1
      o.pushV = (Math.sign(o.x - r.x) || 1) * 8
      hit++
    }
    if (r.isPlayer) this.pop('Shockwave', hit ? `${hit} rival${hit > 1 ? 's' : ''} slowed` : 'No rivals in range', 'shove')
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
      const [wide, tall] = this.has('up-magnet') ? [5.5, 6] : [1.35, 2.3]
      for (const c of this.coins) {
        if (c.s > r.s + 1.4) break
        if (c.t || c.s < r.lastS - 0.6 || Math.abs(c.x - r.x) > wide || Math.abs(ground(c.s, c.x) - r.h) > tall) continue
        c.t = 0.001
        this.purse++
        this.coinRun = this.time - (this.coinTime ?? -9) < 0.9 ? this.coinRun + 1 : 0
        this.coinTime = this.time
        sound.coin(this.coinRun)
        for (let i = 0; i < 5; i++) this.spark.emit(c.at.x, c.at.y, c.at.z, r.frame.F.x * r.v * 0.7 + rand(-3, 3), rand(1, 5), r.frame.F.z * r.v * 0.7 + rand(-3, 3), i ? this.goldSpark : this.white, rand(0.05, 0.12), rand(0.25, 0.5), 8)
      }
      for (const g of this.course.rings) {
        if (g.taken || Math.abs(g.s - r.s) > 1.8 || Math.hypot(g.x - r.x, g.h - r.h - 1) > 4.6) continue
        g.taken = 0.001
        r.boost = Math.min(100, r.boost + 14)
        r.score += 200
        r.v = Math.min(48, r.v + 4)
        sound.ring()
        this.pop('Ring +200', '', 'ring')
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
        this.pop(`Gate +${worth}`, '', 'ring')
        continue
      }
      if (!o.mesh.visible || o.off || (o.kind === 'swing' && Math.abs(o.alt - (r.h - profile(r.s, r.x)) - 1) > 1.8) || Math.abs(o.s - r.s) > o.hz || Math.abs(o.x - r.x) > o.hx + 0.35 || r.h - profile(o.s, o.x) > o.top) continue
      if (o.kind === 'crate') {
        if (r.isPlayer) this.unbox(r, o)
        continue
      }
      if (o.kind === 'geyser') {
        if (r.state !== 'ground' || r.crashT > 0) continue
        this.launch(r, 19.5)
        r.v = Math.max(r.v, 35)
        if (r.isPlayer) {
          r.score += 300
          sound.steam()
          this.pop('Geyser +300', '', 'gift')
        }
        return
      }
      if (o.kind === 'weed') {
        o.mesh.visible = false
        this.puff(o.mesh.position)
        if (r.isPlayer) {
          r.score += 100
          sound.grab()
          this.pop('Coconut Dodged +100', '', 'ring')
        }
        continue
      }
      if (o.kind === 'hay') {
        o.mesh.visible = false
        this.puff(o.mesh.position)
        r.v *= 0.94
        r.squashV += 5
        if (r.isPlayer) {
          r.score += 150
          sound.shove()
          this.shake = Math.max(this.shake, 0.3)
          this.pop('Rice Sacks +150', '', 'shove')
        }
        continue
      }
      if (r.wildT > 0) {
        o.mesh.visible = false
        r.score += 500
        this.burst(r, 40)
        sound.shove()
        this.shake = 0.4
        this.pop('Smash +500', '', 'shove')
      } else {
        r.pushV = (r.x >= o.x ? 1 : -1) * 9
        if (r.state !== 'ground') {
          r.state = 'ground'
          r.rail = null
          r.uberT = -1
          r.slam = 0
          r.tumble = wrap(r.flip)
          r.revert = wrap(r.spin + r.revert)
          r.spin = r.flip = 0
          r.h = ground(r.s, r.x)
        }
        this.crash(r, 'Wipeout')
      }
      return
    }
  }

  /* straw flying from burst bales */
  puff(at) {
    for (let i = 0; i < 60; i++) {
      this.dirt.emit(at.x + rand(-1, 1), at.y + rand(0, 1.8), at.z + rand(-0.6, 0.6), rand(-5, 5), rand(1, 8), rand(-9, 3), this.straw[i % 4], i % 4 ? rand(0.1, 0.3) : rand(0.6, 1.1), rand(0.6, 1.2), i % 4 ? 9 : 4, i % 4 ? 1 : 0.4)
    }
  }

  contacts(dt) {
    for (let i = 0; i < 4; i++) {
      for (let j = i + 1; j < 4; j++) {
        const a = this.riders[i]
        const b = this.riders[j]
        const dx = b.x - a.x
        if (Math.abs(b.s - a.s) > 2.6 || Math.abs(dx) > 1.6 || Math.abs(b.h - a.h) > 2.2) continue
        const dir = Math.sign(dx) || 1
        const me = a.isPlayer ? a : b.isPlayer ? b : null
        const o = me === a ? b : a
        /* side by side, or still shaken by the last one: they only keep each other off, and the heavier one gives way less */
        if (!me || me.finished || o.finished || o.shoveCd > 0 || me.shoveCd > 0 || me.crashT > 0 || o.crashT > 0 || me.safeT > 0 || this.raceTime < 0.6) {
          const all = a.def.shove + b.def.shove
          a.pushV -= dir * 52 * dt * (b.def.shove / all)
          b.pushV += dir * 52 * dt * (a.def.shove / all)
          continue
        }
        /* A shove is won by weight and by who drives into whom. The rules are the same for the player and the rivals. */
        const away = Math.sign(o.x - me.x) || 1
        const drive = (r, to) => r.def.shove * 0.7 + clamp(r.vx * to * 0.3, 0, 3)
        const edge = drive(me, away) - drive(o, -away)
        me.shoveCd = o.shoveCd = 2.4
        sound.shove()
        if (Math.abs(edge) < 0.5) {
          me.pushV -= away * 8
          o.pushV += away * 8
          me.hitT = o.hitT = 0.42
          me.hitDir = away
          o.hitDir = -away
          this.shake = Math.max(this.shake, 0.15)
          this.pop('Blocked', `${o.def.name} held the line`, 'ring')
          continue
        }
        const [won, lost, to] = edge > 0 ? [me, o, away] : [o, me, -away]
        const k = Math.min(4, Math.abs(edge))
        won.hitT = 0.42
        won.hitDir = to
        won.pushV -= to * 3
        lost.pushV = to * (11 + k * 2.6)
        lost.wobT = 0.9
        lost.slowT = 0.4 + k * 0.1
        if (lost.state === 'rail') {
          lost.state = 'air'
          lost.rail = null
          lost.tricks = []
        }
        this.shake = Math.max(this.shake, 0.3)
        if (won === me) {
          me.score += 250
          me.boost = Math.min(100, me.boost + 10)
          this.pop('Shove +250', `${o.def.name} pushed aside`, 'shove')
        } else this.pop('Shoved', `${o.def.name} was stronger`, 'bad')
        {
          const c = lost.rig.root.position
          for (let n = 0; n < 16; n++) this.spark.emit(c.x, c.y + 1, c.z, rand(-7, 7), rand(1, 8), rand(-7, 7), this.fire[n % 3], 0.5, 0.45, 12)
        }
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
    this.dirt.clear()
    this.cb.onPhase('podium')
    this.cb.onPay({ prize: PRIZES[list.indexOf(this.player)], coins: this.purse, style: Math.min(STYLE.most, Math.floor(this.player.score / STYLE.each)) })
    this.cb.onResults(list.map((r, i) => ({ place: i + 1, id: r.id, name: r.def.name, species: r.def.species, color: r.def.color, time: r.finishTime, score: r.score, best: r.bestTrick, me: r.isPlayer })))
  }

  /* ---------- presentation ---------- */

  pop(text, sub, kind) {
    this.cb.onPop({ text, sub, kind })
  }

  /* what to teach next; a lesson that is not taken up makes way for the next one */
  lesson() {
    const { raceTime: t, taught, player: p } = this
    if (p.finished || p.landed > 0 || t > 100) return ''
    if (taught.steer < 0.3 && t < 12) return 'steer'
    return !taught.jump && t < 35 ? 'jump' : 'trick'
  }

  hud() {
    const p = this.player
    const live = p.tricks.map((t) => t.n)
    const deg = Math.round(Math.abs(p.spin) / Math.PI) * 180
    if (p.state === 'air' && deg >= 180) live.push(`${deg} Spin`)
    if (p.state === 'air' && Math.abs(p.flip) > Math.PI) live.push(p.flip > 0 ? 'Front Flip' : 'Backflip')
    if (p.state === 'rail') live.push('Grinding')
    if (p.uberT >= 0) live.push(p.def.tricks[p.moves[p.uberSet]].name)
    return {
      time: p.finished ? p.finishTime : this.raceTime,
      lesson: this.lesson(),
      weather: WEATHERS[this.weather].id,
      count: this.phase === 'countdown' ? Math.min(3, Math.ceil(this.count - 0.1)) : 0,
      letters: p.wildT > 0 ? 4 : p.letters, wildT: p.wildT, score: p.score, gold: this.purse, live: live.slice(-4),
      kmh: Math.round(p.v * 3.6), boost: p.boost, boosting: p.boosting, charge: p.charging ? p.charge : 0,
      air: p.state === 'air', star: p.uberT >= 0, cruise: this.cruise || p.wildT > 0, pos: this.rank(p),
      letGo: p.uberT >= 0 && p.uberOut < 0 && p.uberHeld && p.ttl < OUT_TIME + 0.34 && (p.uberSet + 1 - p.uberT) * p.def.tricks[p.moves[p.uberSet]].time > p.ttl - 0.1,
      used: p.used.map((u) => u || p.wildT > 0), doing: p.uberT >= 0 ? p.moves[p.uberSet] : -1,
      tip: this.phase === 'race' && p.landed < 3 && p.wildT <= 0 && p.uberT < 0 && p.state === 'air' && p.ttl > 0.55,
      racers: this.riders.map((r) => ({ id: r.id, n: this.rank(r), color: r.def.color, me: r.isPlayer, p: clamp(r.s / FINISH, 0, 1) })),
    }
  }

  /* a cloud of dust with clods of earth in it */
  burst(r, n) {
    const p = this.track.point(r.s, r.x, r.h + 0.2, TMP_V.clone())
    const f = r.frame.F
    for (let i = 0; i < n; i++) {
      const clod = i % 3 === 0
      this.dirt.emit(p.x + rand(-0.8, 0.8), p.y, p.z + rand(-0.8, 0.8), f.x * r.v * 0.4 + rand(-6, 6), rand(1, clod ? 8 : 4) + f.y * r.v * 0.4, f.z * r.v * 0.4 + rand(-6, 6),
        (clod ? this.clod : this.soil)[i % 4], clod ? rand(0.1, 0.26) : rand(0.8, 1.9), rand(0.45, 1), clod ? 16 : 3, clod ? 1 : 0.34)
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
    root.position.copy(f.P).addScaledVector(f.R, spread(r.s, r.x)).addScaledVector(f.N, r.visH)
    TMP_M.makeBasis(f.R, f.N, TMP_V.copy(f.F).negate())
    root.quaternion.setFromRotationMatrix(TMP_M)

    let pitch = 0
    let bank = 0
    if (r.state === 'ground') {
      const ramp = rampAt(r.s, r.x)
      const slope = ramp ? (s) => rampHeight(ramp, s) : (s) => profile(s, r.x)
      pitch = Math.atan2(slope(r.s + 0.7) - slope(r.s - 0.7), 1.4)
      bank = Math.atan2(profile(r.s, r.x + 0.5) - profile(r.s, r.x - 0.5), wideAt(r.s)) * 0.8
    } else if (r.rail) pitch = Math.atan2(railH(r.rail, r.s + 1) - railH(r.rail, r.s - 1), 2)
    else if (r.state === 'air') pitch = clamp(r.vy * 0.014, -0.22, 0.3)
    r.pitch = damp(r.pitch, pitch, 12, dt)
    r.bank = damp(r.bank, bank, r.state === 'air' ? 4.5 : 16, dt)

    const player = r.isPlayer && this.phase === 'race'
    const flying = r.state === 'air'
    r.tuckV = damp(r.tuckV, r.state === 'ground' && !r.finished && (player ? !this.held.down : true) ? 1 : 0, 8, dt)
    r.chargeV = damp(r.chargeV, r.charging ? 0.35 + r.charge * 0.65 : 0, 14, dt)
    r.dust = Math.max(0, r.dust - dt * 0.16)
    /* knees are a damped spring that every landing kicks */
    r.squashV += (-190 * r.squash - 17 * r.squashV) * dt
    r.squash = clamp(r.squash + r.squashV * dt, -0.2, 1)
    /* how fast the body is really turning, and how long until the ground arrives */
    if (dt > 0) {
      const turning = (now, last) => (flying && r.uberT < 0 ? clamp((now - last) / dt, -13, 13) : 0)
      r.spinV = damp(r.spinV, turning(r.spin, r.lastSpin), 11, dt)
      r.flipV = damp(r.flipV, turning(r.flip, r.lastFlip), 11, dt)
    }
    if (dt > 0) {
      r.revert = damp(r.revert, 0, flying ? 3 : 6.5, dt)
      r.tumble = damp(r.tumble, 0, 9, dt)
      if (r.uberT >= 0) {
        r.uberV = r.uberT / MAX_SETS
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
    r.faceV = damp(r.faceV, r.uberT >= 0 && r.uberOut < 0 ? r.def.tricks[r.moves[r.uberSet]].face : 0, 8, dt)
    r.rig.dust.value = r.dust * 0.52
    poseRig(r.rig, {
      time: this.time + r.id, speed: clamp(r.v / 48, 0, 1), lean: r.lean, steer: r.steer, tuck: r.tuckV, charge: r.chargeV, pitch: r.pitch, squash: r.squash,
      air: flying ? 1 : 0, airT: r.airT, pop: flying ? r.pop : 0, ttl, level: r.airV, spin: r.spin + r.revert - r.faceV, flip: r.flip + r.tumble, spinV: r.spinV, flipV: r.flipV, rise: flying ? r.vy : 0,
      grab: r.grabKind, hold: smooth(0, 1, r.grabV), rail: r.state === 'rail' ? 1 : 0, low: r.rail && r.rail.kind !== 'giant' ? 1 : 0, slide: r.slide, uber: r.uberFade > 0 ? r.uberC : -1, moves: r.moves, out: r.uberO, fade: r.uberFade,
      crash: r.crashT / 0.95, wobble: Math.min(1, r.wobT * 1.4), shove: r.hitT / 0.42, shoveDir: r.hitDir,
    })
    r.rig.tilt.rotation.z += r.bank
    r.rig.detail(root.position.distanceTo(this.camera.position), r.isPlayer ? this.furCap : Math.min(this.furCap, pick(8, 3, 0)), r.isPlayer)

    const g = ground(r.s, r.x)
    r.blob.visible = r.h - g > 0.8 || LEVEL > 1 || (LEVEL > 0 && !r.isPlayer)
    if (r.blob.visible) {
      r.blob.position.copy(f.P).addScaledVector(f.R, spread(r.s, r.x)).addScaledVector(f.N, g + 0.1)
      r.blob.quaternion.copy(root.quaternion)
      r.blob.scale.setScalar(clamp(1.35 - (r.h - g) * 0.04, 0.6, 1.3))
    }
    TMP_V.copy(f.P).addScaledVector(f.R, spread(r.s, r.x)).addScaledVector(f.N, g)
    r.trail.push(r.s, TMP_V, f.R, f.N, r.state === 'ground' ? 0.1 + Math.abs(r.lean) * 0.13 : -0.02)
  }

  updateVisuals(dt) {
    const t = this.time
    if (this.phase === 'podium') {
      this.wake.clear()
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
        r.rig.detail(0, Math.min(this.furCap, pick(8, 4, 0)))
        r.blob.visible = r.rig.aura.visible = r.tag.visible = false
        showSpirit(r.rig, 0)
      })
      this.course.stage.update(this.podT, this.results[0])
    } else for (const r of this.riders) this.place(r, dt)

    if (this.phase !== 'podium') for (const r of this.riders) this.riderFx(r, dt)
    if (this.phase === 'podium') CAMERA_MOVE.value.set(0, 0, 0)
    else CAMERA_MOVE.value.copy(this.player.frame.F).multiplyScalar(this.player.v)
    this.dirt.update(dt)
    this.spark.update(dt)
    this.course.padTex.offset.y = -((t * 1.6) % 1)
    this.course.river.offset.set((t * 0.045) % 1, Math.sin(t * 0.5) * 0.012)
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
    this.showCoins(dt)
    for (const w of this.waves) {
      if (!w.visible) continue
      w.userData.t += dt
      const k = clamp(w.userData.t / 0.85, 0, 1)
      w.scale.setScalar(0.5 + k * 42)
      w.material.opacity = (1 - k) * 0.6
      if (k >= 1) w.visible = false
    }
    if (this.cracks.visible) {
      this.cracks.userData.t += dt
      this.cracks.material.opacity = clamp((6 - this.cracks.userData.t) / 2, 0, 1)
      this.cracks.visible = this.cracks.userData.t < 6
    }
    this.course.cheer(t, this.camera.position)
    FUR_WIND.value = damp(FUR_WIND.value, Math.max(SKY.gust.value * 0.45, this.phase === 'podium' ? 0.08 : clamp(this.player.v / 45, 0, 1)), 4, dt)
    this.motes.material.uniforms.uT.value = t
    this.updateWeather(dt)

    const p = this.player
    const focus = this.phase === 'podium' ? this.track.point(PODIUM_S, 0, 0) : p.rig.root.position
    /* on the podium the light comes from the front, onto the faces */
    this.sun.position.copy(focus).add(this.phase === 'podium' ? TMP_V.set(-30, 46, -48) : TMP_V.set(-34, 74, 42))
    this.sun.target.position.copy(focus)

    if (this.phase === 'race' || this.phase === 'finish') {
      const wooden = p.rail?.kind === 'log' || p.rail?.kind === 'giant'
      sound.ride({
        speed: clamp(p.v / 48, 0, 1), carve: p.state === 'ground' ? Math.abs(p.lean) * clamp(p.v / 30, 0, 1) : 0,
        boost: p.boosting ? (p.wildT > 0 ? 1 : 0.75) : 0, grind: p.rail && !wooden ? 1 : 0, timber: wooden ? 1 : 0, dirt: p.state === 'ground' ? 1 : 0,
        whirl: p.state === 'air' ? clamp((Math.abs(p.spinV) + Math.abs(p.flipV)) / 9, 0, 1) : 0, air: this.cam.show * (1 - this.cam.star),
      })
    }
  }

  riderFx(r, dt) {
    const c = r.rig.root.position
    const { F, R, N } = r.frame
    const near = Math.abs(r.s - this.player.s) < 110
    if (r.isPlayer) this.wake.update(dt, this.look.trail, r.uberT < 0 && (r.boosting || r.wildT > 0), c, F, R, N, r.v, this.time)
    const aura = r.rig.aura
    aura.visible = r.wildT > 0
    if (aura.visible) {
      aura.material.uniforms.uT.value = this.time
      aura.material.uniforms.uA.value = Math.min(1, r.wildT) * 0.8 * (r.isPlayer ? (1 - this.cam.star) * (1 - this.cam.flair * 0.8) : 1)
      aura.scale.set(0.95, 0.95, 1.35)
    }
    const soul = r.rig.spirit ? r.rig.def.id : ''
    if (soul) {
      const m = r.uberT >= 0 ? r.moves[r.uberSet] : -1
      r.soul = damp(r.soul || 0, soul === 'dash' ? (m >= 0 ? 0.9 : r.boosting || r.wildT > 0 ? 0.75 : 0) : m >= 0 ? 1 : 0, 6, dt)
      showSpirit(r.rig, near ? r.soul : 0, this.time, this.camera, false)
    }
    if (!near) return
    const emit = (pool, back, side, up, spread, rise, color, size, life, grav, carry = 0.55, alpha = 1) => pool.emit(
      c.x - F.x * back + R.x * side + N.x * up, c.y - F.y * back + R.y * side + N.y * up, c.z - F.z * back + R.z * side + N.z * up,
      F.x * r.v * carry + rand(-spread, spread), F.y * r.v * carry + rand(0, rise), F.z * r.v * carry + rand(-spread, spread), color, size, life, grav, alpha,
    )
    const times = (rate) => {
      const k = rate * dt
      return Math.floor(k) + (Math.random() < k % 1 ? 1 : 0)
    }
    if (r.state === 'ground' && r.v > 8) {
      const carve = Math.abs(r.lean)
      const fast = clamp(r.v / 40, 0, 1)
      /* dust boils up behind the two rear tyres, and a carve digs clods out of the trail */
      for (let i = times(34 * fast + carve * 70); i > 0; i--) emit(this.dirt, AXLE_Z + rand(0, 0.7), (Math.random() > 0.5 ? 0.62 : -0.62) + rand(-0.12, 0.12), 0.18, 0.7 + carve * 1.8, 1.4 + carve * 1.6, this.soil[Math.floor(Math.random() * 4)], rand(0.7, 1.3 + carve * 0.9), rand(0.45, 1), -0.6, 0.45, 0.42)
      for (let i = times(12 * fast + carve * 95); i > 0; i--) emit(this.dirt, AXLE_Z + rand(-0.1, 0.3), (Math.random() > 0.5 ? 0.62 : -0.62) - Math.sign(r.lean) * carve * 0.3, 0.12, 1 + carve * 3, 2.6 + carve * 4.5, this.clod[Math.floor(Math.random() * 4)], rand(0.09, 0.2 + carve * 0.12), rand(0.3, 0.65), 15, 0.62)
    }
    if (r.crashT > 0) for (let i = times(80); i > 0; i--) emit(this.dirt, rand(0, 1.6), rand(-1.1, 1.1), rand(0, 0.3), 4, 4, (i % 3 ? this.soil : this.clod)[i % 4], i % 3 ? rand(0.7, 1.5) : rand(0.1, 0.25), rand(0.4, 0.8), i % 3 ? 3 : 14, 0.5, i % 3 ? 0.32 : 1)
    if (r.state === 'rail') for (let i = times(230); i > 0; i--) {
      /* steel throws long orange sparks, a log only chips and a few embers */
      const steel = r.rail.kind !== 'log' && r.rail.kind !== 'giant'
      if (steel || i % 5 === 0) emit(this.spark, rand(-0.8, 1.3), rand(-0.15, 0.15), 0.05, steel ? 5 : 2, steel ? 7 : 3, this.fire[i % 3 ? 1 : i % 2 ? 0 : 2], rand(0.14, 0.42), rand(0.25, 0.65), 17, 0.72)
      else emit(this.dirt, rand(-0.6, 1.3), rand(-0.4, 0.4), 0, 2.5, 4, this.straw[i % 4], rand(0.14, 0.34), rand(0.3, 0.6), 14, 1, BLADE)
    }
    /* p and v: sideways, up, back; carry: the share of the rider's own speed it keeps */
    const put = (pool, [x, y, z], [vx, vy, vz], carry, ...rest) => {
      const on = r.v * carry - vz
      const lift = vy + (r.state === 'air' ? r.vy * carry * 0.6 : 0)
      pool.emit(c.x + R.x * x + N.x * y - F.x * z, c.y + R.y * x + N.y * y - F.y * z, c.z + R.z * x + N.z * y - F.z * z,
        F.x * on + R.x * vx + N.x * lift, F.y * on + R.y * vx + N.y * lift, F.z * on + R.z * vx + N.z * lift, ...rest)
    }
    const any = (list) => list[Math.floor(Math.random() * list.length)]
    const { dirt, spark } = this
    const id = r.def.id
    if (r.uberT < 0 && (r.boosting || r.wildT > 0)) {
      const wheel = (back = 0.5) => [(Math.random() > 0.5 ? 0.6 : -0.6) + rand(-0.12, 0.12), rand(0.05, 0.35), AXLE_Z + rand(0, back)]
      if (r.isPlayer && this.look.trail) this.shopTrail(this.look.trail, times, wheel, (pool, ...rest) => put(this[pool], ...rest))
      else if (id === 'dash') {
        /* dry savanna: pale dust and torn grass */
        for (let i = times(46); i > 0; i--) put(dirt, wheel(0.9), [rand(-1.3, 1.3), rand(0.5, 2.2), rand(0, 2)], 0.5, any(r.fx), rand(0.9, 1.8), rand(0.55, 1.05), -0.3, 0.5)
        for (let i = times(24); i > 0; i--) put(dirt, wheel(), [rand(-3, 3), rand(2, 5.5), rand(0, 2)], 0.6, any(r.bits), rand(0.2, 0.42), rand(0.5, 0.95), 7, 1, BLADE)
      } else if (id === 'rusty') {
        /* burning rubber: flames at the wheels, a little smoke, embers and leaves drawn along */
        for (let i = times(66); i > 0; i--) put(spark, wheel(0.45), [rand(-0.4, 0.4), rand(0.5, 1.8), rand(1, 3.4)], 0.86, r.fx[0], rand(0.42, 0.85), rand(0.18, 0.36), -3, 0.95, FIRE)
        for (let i = times(15); i > 0; i--) put(dirt, [rand(-0.7, 0.7), rand(0.4, 0.9), rand(1.6, 2.4)], [rand(-0.6, 0.6), rand(0.8, 1.8), rand(1, 2)], 0.6, this.smoke, rand(0.7, 1.3), rand(0.5, 0.9), -1, 0.26)
        for (let i = times(22); i > 0; i--) put(spark, wheel(), [rand(-1.6, 1.6), rand(1.5, 4), rand(1, 4)], 0.7, any(this.fire), rand(0.045, 0.09), rand(0.4, 0.85), 1.5, 1)
        for (let i = times(9); i > 0; i--) put(dirt, wheel(), [rand(-2.4, 2.4), rand(1.8, 4), 1], 0.7, any(r.bits), rand(0.24, 0.4), rand(0.7, 1.2), 3, 1, FROND)
      } else if (id === 'blaze') {
        /* cold ground mist that parts and closes behind the board */
        for (let i = times(46); i > 0; i--) put(dirt, [rand(-1, 1), rand(0, 0.35), rand(0.6, 2)], [rand(-1, 1), rand(0, 0.7), rand(0, 1)], 0.62, any(r.fx), rand(1.2, 2.4), rand(0.65, 1.2), -0.1, 0.44)
        for (let i = times(16); i > 0; i--) put(dirt, wheel(), [rand(-2, 2), rand(1, 3.4), rand(0, 2)], 0.6, any(r.bits), rand(0.03, 0.07), rand(0.35, 0.7), 8, 0.9, DROP)
      } else if (id === 'tank') {
        /* sheer weight: earth and stones thrown up, steel scraping over rock */
        for (let i = times(42); i > 0; i--) put(dirt, wheel(0.8), [rand(-1.6, 1.6), rand(0.6, 2.6), rand(0, 2)], 0.5, any(r.fx), rand(1.1, 2.1), rand(0.55, 1.1), -0.2, 0.55)
        for (let i = times(42); i > 0; i--) put(dirt, wheel(), [rand(-3.2, 3.2), rand(2.5, 7), rand(0, 2.5)], 0.6, any(r.bits), rand(0.1, 0.3), rand(0.45, 0.85), 15, 1, CLOD)
        if (r.state !== 'air') for (let i = times(26); i > 0; i--) put(spark, wheel(0.1), [rand(-2, 2), rand(0.6, 3.6), rand(1, 6)], 0.6, any(this.fire), rand(0.04, 0.075), rand(0.2, 0.45), 14, 1)
      } else if (id === 'croc') {
        /* a bow wave of river water */
        for (let i = times(42); i > 0; i--) put(dirt, wheel(0.7), [rand(-1.6, 1.6), rand(0.6, 2.4), rand(0, 1.6)], 0.56, any(r.fx), rand(0.7, 1.5), rand(0.4, 0.8), 1.5, 0.36)
        for (let i = times(60); i > 0; i--) put(dirt, wheel(), [rand(-3.6, 3.6), rand(2, 6), rand(0, 2)], 0.66, any(r.bits), rand(0.05, 0.12), rand(0.4, 0.8), 11, 0.95, DROP)
      } else if (id === 'eagle') {
        /* streaks of cold air and a loose feather now and then */
        for (let i = times(34); i > 0; i--) put(dirt, [rand(-1.4, 1.4), rand(0.4, 2), rand(0.4, 1.6)], [rand(-0.6, 0.6), rand(0, 0.8), rand(0, 1)], 0.7, any(r.fx), rand(0.8, 1.6), rand(0.4, 0.8), -0.2, 0.3)
        for (let i = times(13); i > 0; i--) put(dirt, [rand(-1.1, 1.1), rand(1, 2.2), rand(0, 0.8)], [rand(-1.8, 1.8), rand(0.6, 2.4), rand(0, 1.6)], 0.72, any(r.bits), rand(0.24, 0.46), rand(0.9, 1.5), 1.4, 1, FROND)
      } else if (id === 'tamaraw') {
        /* a stampede over the meadow: turf, grass and heavy dust */
        for (let i = times(44); i > 0; i--) put(dirt, wheel(0.9), [rand(-1.6, 1.6), rand(0.6, 2.6), rand(0, 2)], 0.5, any(r.fx), rand(1, 2), rand(0.55, 1.1), -0.2, 0.52)
        for (let i = times(30); i > 0; i--) put(dirt, wheel(), [rand(-3, 3), rand(2.4, 6), rand(0, 2)], 0.6, r.bits[i % 2], rand(0.2, 0.42), rand(0.5, 0.95), 8, 1, BLADE)
        for (let i = times(26); i > 0; i--) put(dirt, wheel(), [rand(-3, 3), rand(2.4, 6.4), rand(0, 2.5)], 0.6, r.bits[2 + (i % 2)], rand(0.1, 0.26), rand(0.45, 0.85), 14, 1, CLOD)
      } else if (id === 'chameleon') {
        /* powder in every colour, one after the other */
        const now = r.fx[Math.floor(this.time * 3) % r.fx.length]
        for (let i = times(50); i > 0; i--) put(dirt, wheel(0.9), [rand(-1.2, 1.2), rand(0.5, 2.1), rand(0, 1.6)], 0.54, i % 4 ? now : any(r.fx), rand(0.8, 1.6), rand(0.5, 1), -0.3, 0.5)
        for (let i = times(18); i > 0; i--) put(dirt, wheel(), [rand(-2.4, 2.4), rand(1.4, 4), rand(0, 2)], 0.66, any(r.bits), rand(0.05, 0.1), rand(0.4, 0.8), 8, 0.95, DROP)
      } else {
        /* fiesta powder, and water shaken from a wet coat */
        for (let i = times(44); i > 0; i--) put(dirt, wheel(0.9), [rand(-1.2, 1.2), rand(0.5, 2.1), rand(0, 1.6)], 0.52, any(r.fx), rand(0.85, 1.7), rand(0.55, 1.05), -0.3, 0.52)
        for (let i = times(20); i > 0; i--) put(dirt, [rand(-0.5, 0.5), rand(0.8, 1.9), rand(-0.4, 0.6)], [rand(-3.4, 3.4), rand(0.5, 3), rand(0, 2)], 0.8, any(r.bits), rand(0.05, 0.1), rand(0.35, 0.65), 11, 0.95, DROP)
      }
      if (r.wildT > 0) for (let i = times(20); i > 0; i--) {
        const at = [rand(-1, 1), rand(0.1, 2.5), rand(-0.6, 0.8)]
        if (id === 'rusty' || id === 'tank') put(spark, at, [rand(-1, 1), rand(0.6, 2.6), 0.6], 0.9, any(this.fire), rand(0.04, 0.09), rand(0.4, 0.8), -1.5, 1)
        else put(dirt, at, [rand(-1.4, 1.4), rand(0.4, 2), 0.6], 0.9, any(r.bits), id === 'dash' || id === 'eagle' ? rand(0.16, 0.3) : id === 'tamaraw' ? rand(0.06, 0.14) : rand(0.03, 0.07), rand(0.4, 0.8), 3, 1, LOOSE[id])
      }
    }
    if (r.uberT >= 0) {
      /* the turning body drags the air round with it: two arms, thrown off along the turn */
      const m = r.moves[r.uberSet]
      const flat = SPINS_FLAT[id].includes(m)
      const roll = ((id === 'dash' || id === 'croc') && !m) || (m === 1 && (id === 'eagle' || id === 'chameleon'))
      const slam = (id === 'tank' && !m) || (id === 'tamaraw' && m === 3)
      const wide = id === 'blaze' || id === 'coby' || id === 'eagle' || id === 'croc'
      const swirl = (rate, speed, fly, loose = 0.6) => {
        for (let i = times(rate); i > 0; i--) {
          const a = this.time * (id === 'dash' ? 11 : 8) + (i % 2) * Math.PI + rand(-loose, loose)
          const [s, k] = [Math.sin(a), Math.cos(a)]
          const y = Math.random()
          const v = speed * rand(0.6, 1.2)
          if (slam) fly([(i % 2 ? 1 : -1) * rand(0.6, 1.5), rand(2.3, 3.4), rand(-0.4, 0.4)], [rand(-1.4, 1.4), rand(-0.5, 2), rand(-1, 1)])
          else if (roll) fly([k * 1.2, 1.1 + s * 1.2, rand(0.5, 2.7)], [-s * v, k * v, 1])
          else if (flat) {
            const far = id === 'rusty' && !m ? 1.15 : 1.35 + (wide ? y * 0.7 : 0.2)
            fly([s * far, id === 'rusty' && !m ? rand(1.6, 2.1) : wide ? y * 2.8 - 0.1 : rand(0.5, 1.4), k * far], [k * v + s * v * 0.35, rand(-0.2, 0.9), -s * v + k * v * 0.35])
          } else fly([rand(-0.65, 0.65), 1.3 + s * 1.55, k * 1.55], [rand(-0.5, 0.5), k * v + s * v * 0.3, -s * v + k * v * 0.3])
        }
      }
      if (id === 'rusty') {
        swirl(120, 2, (p, v) => put(spark, p, v, 0.95, r.fx[0], rand(0.4, 0.7), rand(0.2, 0.4), -1, 0.85, FIRE), 0.3)
        swirl(30, 4, (p, v) => put(spark, p, v, 0.94, any(this.fire), rand(0.04, 0.085), rand(0.35, 0.7), 2, 1))
        swirl(26, 3, (p, v) => put(dirt, p, v, 0.94, any(r.bits), rand(0.24, 0.42), rand(0.6, 1.1), 2, 1, FROND))
      } else {
        swirl(id === 'tank' ? 44 : 58, 2.2, (p, v) => put(dirt, p, v, 0.92, any(r.fx), rand(0.6, wide ? 1.4 : 1.15), rand(0.4, 0.8), -0.2, id === 'blaze' ? 0.42 : 0.48))
        if (id === 'dash') swirl(44, 4.5, (p, v) => put(dirt, p, v, 0.94, any(r.bits), rand(0.2, 0.4), rand(0.4, 0.8), 3, 1, BLADE))
        else if (id === 'tank') {
          swirl(46, 3.5, (p, v) => put(dirt, p, v, 0.93, any(r.bits), rand(0.1, 0.27), rand(0.4, 0.8), 11, 1, CLOD))
          swirl(20, 4, (p, v) => put(spark, p, v, 0.95, any(this.fire), rand(0.035, 0.07), rand(0.25, 0.5), 8, 1))
        } else if (id === 'eagle') swirl(34, 3, (p, v) => put(dirt, p, v, 0.94, any(r.bits), rand(0.26, 0.5), rand(0.6, 1.2), 1.2, 1, FROND))
        else if (id === 'tamaraw') {
          swirl(40, 4, (p, v) => put(dirt, p, v, 0.93, r.bits[Math.floor(Math.random() * 2)], rand(0.2, 0.4), rand(0.4, 0.8), 5, 1, BLADE))
          swirl(34, 3.5, (p, v) => put(dirt, p, v, 0.93, r.bits[2 + Math.floor(Math.random() * 2)], rand(0.1, 0.25), rand(0.4, 0.8), 11, 1, CLOD))
        } else swirl(id === 'coby' || id === 'croc' ? 76 : 34, id === 'coby' ? 6 : 4, (p, v) => put(dirt, p, v, 0.94, any(r.bits), rand(0.045, 0.1), rand(0.35, 0.7), 8, 0.95, DROP))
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
    this.motes.material.uniforms.uCam.value.copy(cam.position)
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
    /* the podiums stand in a ring that turns the short way round to the chosen one */
    const many = this.menuRigs.length
    const wrap = (a) => ((((a + many / 2) % many) + many) % many) - many / 2
    const fitting = this.fitting || {}
    const kind = fitting.bundle ? 'bundle' : ['wheels', 'trail', 'board', 'hat', 'fit'].find((k) => fitting[k])
    /* tires, trails and whole bundles are shown on the move */
    const rides = kind === 'wheels' || kind === 'trail' || kind === 'bundle'
    this.zoom = damp(this.zoom || 0, kind ? 1 : 0, 5, dt)
    const wide = 3.75 * (1 + this.zoom * 0.3)
    const held = this.pull !== undefined
    this.turn += wrap(this.selected + (this.pull || 0) - this.turn) * (1 - Math.exp(-(held ? 22 : 7) * dt))
    this.menuRigs.forEach((m, i) => {
      const on = i === this.selected
      const slot = wrap(i - this.turn)
      const near = smooth(3.45, 3.05, Math.abs(slot))
      m.sel = damp(m.sel, on ? 1 : 0, 7, dt)
      m.x = slot * wide
      m.z = m.sel * 2.2 - slot * slot * 0.3
      m.stage.position.set(m.x, 0, m.z)
      m.rim.position.set(m.x, 0.04, m.z)
      m.lock.position.set(m.x, (m.rig.dims.hipY + m.rig.dims.headY) * m.rig.dims.scale * (1 + m.sel * 0.12) + 1.38 + m.sel * 0.42, m.z)
      m.lock.rotation.y = Math.sin(t * 1.3 + i) * 0.5
      m.lock.scale.setScalar(near * (1 + m.sel * 0.25))
      m.rig.root.visible = m.stage.visible = m.rim.visible = near > 0.02
      m.rig.root.position.set(m.x, 0.47, m.z)
      if (near <= 0.02) return
      m.stage.scale.setScalar(near)
      m.rim.scale.setScalar(near * (0.96 + m.sel * 0.04))
      m.rig.detail(0, on ? this.furCap : Math.min(this.furCap, Math.abs(slot) < 1.6 ? pick(10, 3, 0) : pick(7, 0, 0)), on)
      /* the colours flow in when it is bought */
      const { grey, deck } = m.rig.wear
      grey.value = m.lock.visible ? 1 : damp(grey.value, 0, 2.2, dt)
      deck.value = m.bare ? grey.value : 0
      const loop = this.selectT % DEMO
      const act = Math.floor(this.selectT / DEMO) % 4
      const { time } = m.rig.def.tricks[act]
      const long = time + OUT_TIME + 0.1
      const model = on && !!kind
      const show = on && !model && loop > 1.6 && loop < 1.6 + long
      const u = show ? (loop - 1.6) / long : -1
      const sets = (loop - 1.65) / time
      const hop = show ? Math.sin(u * Math.PI) * 1.5 : 0
      m.rig.root.position.set(m.x, 0.47 + hop, m.z)
      const turns = model && (kind === 'hat' || kind === 'fit')
      m.spun = turns ? (m.spun || 0) + dt * 0.9 : damp(((m.spun || 0) + Math.PI) % TAU - Math.PI, model && rides ? (kind === 'bundle' ? -0.95 + Math.sin(t * 0.45) * 1.2 : kind === 'wheels' ? -1.72 + Math.sin(t * 0.5) * 0.42 : -2.05 + Math.sin(t * 0.4) * 0.16) : 0, 6, dt)
      m.rig.root.rotation.y = (show ? 0.75 : Math.sin(t * 0.7 + i) * (model ? 0.08 : 0.28)) + m.spun
      m.rig.root.scale.setScalar((0.92 + m.sel * 0.16) * near)
      const clock = t + i * 1.7
      if (model && rides) poseRig(m.rig, { time: clock, speed: kind === 'wheels' ? 0.1 : 0.6, tuck: 0.25, lean: Math.sin(t * 1.3) * 0.18 })
      else if (!show) poseRig(m.rig, { time: clock, stand: 1, cheer: on && loop < 0.7 ? 1 : 0 })
      else poseRig(m.rig, { time: clock, uber: clamp(sets, 0, 1), moves: DEMO_MOVES[act], out: clamp(((sets - 1) * time) / OUT_TIME, 0, 1), air: 1, speed: 0.5 })
      /* a board turns by itself next to its rider, so that every side can be seen */
      if (model && kind === 'board') {
        m.twirl = (m.twirl || 0) + dt * 1.05
        m.rig.board.position.x -= 0.34
        m.rig.board.position.y += 0.14
        m.rig.board.quaternion.premultiply(TMP_Q.setFromAxisAngle(UP_Y, m.twirl))
      } else m.twirl = 2.5
      m.soul = damp(m.soul || 0, show && u > 0.05 && u < 0.85 ? 1 : 0, 6, dt)
      showSpirit(m.rig, m.soul, t, cam, true)
      const id = m.rig.def.id
      if (show && u > 0.08 && u < 0.92) {
        const p = m.rig.root.position
        const pick = (list) => list[Math.floor(Math.random() * list.length)]
        const loose = LOOSE[id]
        for (let k = 0; k < 3; k++) {
          const a = t * 9 + k * 2.1 + rand(-0.4, 0.4)
          const [s, q] = [Math.sin(a), Math.cos(a)]
          const at = [p.x + s * 1.4, p.y + rand(0.2, 2.4), p.z + q * 1.4]
          if (k) this.menuDust.emit(...at, q * 3.4, rand(0, 1.6), -s * 3.4, pick(m.bits), loose === DROP ? rand(0.03, 0.07) : loose === CLOD ? rand(0.1, 0.24) : rand(0.2, 0.38), rand(0.4, 0.8), 5, 1, loose)
          else if (id === 'rusty') for (const turn of [1, -1]) this.menuSpark.emit(p.x + s * 1.2 * turn, p.y + rand(1.3, 1.9), p.z + q * 1.2 * turn, q * 4.5 * turn, rand(0.6, 2), -s * 4.5 * turn, m.fx[0], rand(0.24, 0.42), rand(0.16, 0.3), -2, 0.9, FIRE)
          else this.menuDust.emit(...at, q * 1.6, rand(0, 0.8), -s * 1.6, pick(m.fx), rand(0.6, 1.3), rand(0.45, 0.85), -0.2, 0.36)
        }
      }
    })
    CAMERA_MOVE.value.set(0, 0, 0)
    /* a boost trail shown in the shop streams away behind the chosen animal */
    {
      const { root } = this.menuRigs[this.selected].rig
      const p = root.position
      const a = root.rotation.y
      const ahead = WAKE_F.set(-Math.sin(a), 0, -Math.cos(a))
      const right = WAKE_R.set(Math.cos(a), 0, -Math.sin(a))
      this.menuWake.update(dt, fitting.trail, !!fitting.trail, p, ahead, right, UP_Y, 0, t, 9)
      if (fitting.trail) {
        const pools = { spark: this.menuSpark, dirt: this.menuDust }
        const times = (rate) => Math.floor(rate * dt + Math.random())
        const wheel = (back = 0.5) => [(Math.random() > 0.5 ? 0.6 : -0.6) + rand(-0.12, 0.12), rand(0.05, 0.35), AXLE_Z + rand(0, back)]
        this.shopTrail(fitting.trail, times, wheel, (pool, [x, y, z], [vx, vy, vz], carry, ...rest) => {
          const on = -9 * (1 - carry) - vz
          pools[pool].emit(p.x + right.x * x - ahead.x * z, p.y + y, p.z + right.z * x - ahead.z * z, ahead.x * on + right.x * vx, vy, ahead.z * on + right.z * vx, ...rest)
        })
      }
    }
    this.menuSpark.update(dt)
    this.menuDust.update(dt)
    const dist = narrow ? 13.5 : clamp(24 / this.camera.aspect, 12.8, 28)
    cam.up.set(0, 1, 0)
    /* walk up to whatever is being tried on */
    if (kind) this.view = SHOP_VIEW[kind]
    const [vx, vy, vd, vh] = this.view || SHOP_VIEW.fit
    const { dims } = this.menuRigs[this.selected].rig
    const z = this.zoom * this.zoom * (3 - 2 * this.zoom)
    const goal = this.viewAt ??= [vx, vy, vd, vh]
    ;[vx, vy || (dims.hipY + dims.headY) * dims.scale * 1.08 + 0.72, this.view === SHOP_VIEW.bundle && this.h < 500 ? vd * 1.42 : vd, vh].forEach((v, i) => { goal[i] = damp(goal[i], v, this.zoom < 0.1 ? 60 : 6, dt) })
    const sway = Math.sin(t * 0.3) * 0.5
    cam.position.set(lerp(sway, goal[0] + sway * 0.3, z), lerp(3.4, goal[1] + goal[3], z), 2.2 + lerp(dist, goal[2], z))
    cam.lookAt(goal[0] * z, lerp(2, goal[1], z), 2.2 * z)
    cam.fov = this.cam.fov = 44
    this.slotPx = (this.h * wide) / (2 * Math.tan((22 * Math.PI) / 180) * (cam.position.z - 2.2))
    this.viewShift(0, lerp(narrow ? 0.2 : 0.07, 0.16, z))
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
  { keys: ['←', '→'], alt: 'A D', trail: 'Steer', air: 'Spin' },
  { keys: ['↑', '↓'], alt: 'W S', trail: 'Boost / Brake', air: 'Front flip / Backflip' },
  { keys: ['Space'], alt: '', trail: 'Hold and release to jump', air: 'Tap: grab. Hold: signature trick' },
  { keys: ['Shift'], alt: 'E', trail: 'Boost', air: 'Hold + arrow: signature trick' },
]
const TOUCH_CONTROLS = [
  { keys: ['Left thumb'], trail: 'Steer', air: 'Sideways: spin. Up or down: flip' },
  { keys: ['Jump'], trail: 'Hold and release to jump', air: 'Hold + direction: signature trick' },
  { keys: ['Boost'], trail: 'Tap to boost', air: '' },
]
const ARROWS = [ArrowUp, ArrowDown, ArrowLeft, ArrowRight]

const EMPTY_HUD = { time: 0, lesson: 'steer', count: 3, letters: 0, wildT: 0, score: 0, gold: 0, live: [], kmh: 0, boost: 40, boosting: false, charge: 0, air: false, star: false, cruise: false, letGo: false, used: [false, false, false, false], doing: -1, tip: false, pos: 1, racers: [] }

/* gold and everything bought are kept in this browser; where that is not allowed they last until the page is closed */
/* the first name of the game: it has to stay, or every player would lose what was saved under it */
const SAVE = 'wildbeast-tricky'
/* day, spun, respins, unlocks: what was used today; x2, x3: until when gold counts double or triple */
const COUNTS = ['day', 'spun', 'respins', 'unlocks', 'x2', 'x3']
const NEW_BANK = { gold: 0, owned: [], ...Object.fromEntries(WORN.map((k) => [k, ''])), ...Object.fromEntries(COUNTS.map((k) => [k, 0])) }
/* two copies: if one is ever damaged, the other is used */
const SPARE = SAVE + '-copy'
function savedBank() {
  for (const key of [SAVE, SPARE]) {
    try {
      const b = JSON.parse(localStorage.getItem(key))
      if (b && Array.isArray(b.owned) && Number.isFinite(Number(b.gold))) return b
    } catch { /* not readable: try the other one */ }
  }
  return null
}
function loadBank() {
  const b = savedBank()
  if (!b) return NEW_BANK
  const had = b.owned.filter((id, i, list) => typeof id === 'string' && list.indexOf(id) === i)
  /* something this version does not know stays on the list: it may belong to a newer one */
  const owned = had.filter((id) => !SHELVED[id])
  const back = had.reduce((sum, id) => sum + (SHELVED[id] || 0), 0)
  return { gold: Math.max(0, Math.floor(Number(b.gold))) + back, owned, ...Object.fromEntries(WORN.map((k) => [k, owned.includes(b[k]) && priceOf(b[k]) ? b[k] : ''])), ...Object.fromEntries(COUNTS.map((k) => [k, Math.max(0, Math.floor(Number(b[k]))) || 0])) }
}
function keepBank(b) {
  try {
    const text = JSON.stringify(b)
    localStorage.setItem(SAVE, text)
    localStorage.setItem(SPARE, text)
  } catch {
    /* private window or a site that does not allow it */
  }
}
/* ask the browser not to clear the save when the device runs out of room (Firefox would show a question, so not there) */
function holdOn() {
  if (!/Firefox/i.test(navigator.userAgent)) navigator.storage?.persist?.().catch(() => {})
}
const locked = (a, bank) => !!a.price && !bank.owned.includes(a.id)

function Coin({ size = '1em' }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className="inline-block shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="11" fill="#c87f06" />
      <circle cx="12" cy="12" r="9" fill="#ffc21a" />
      <path d="M12 4.6l1.3 4.1 3.9-1.9-1.9 3.9 4.1 1.3-4.1 1.3 1.9 3.9-3.9-1.9L12 19.4l-1.3-4.1-3.9 1.9 1.9-3.9L4.6 12l4.1-1.3-1.9-3.9 3.9 1.9z" fill="#fff3b0" />
    </svg>
  )
}

/* the one big button: start, unlock, wear, or how much gold is still missing */
function BuyButton({ price, gold, verb = 'Unlock', small = false, onBuy }) {
  const short = price - gold
  return (
    <button
      type="button" onClick={onBuy} aria-disabled={short > 0}
      className={`cta display flex shrink-0 items-center gap-2.5 whitespace-nowrap px-8 py-3 text-2xl uppercase sm:text-3xl short:py-2.5 short:text-xl ${small ? 'short:px-5 short:max-[700px]:justify-center short:max-[700px]:py-1 short:max-[700px]:text-base' : ''} ${short > 0 ? 'cursor-not-allowed bg-[#6b3d1c] text-[#f0dcc0]' : 'bg-sun text-night hover:bg-ice'}`}
    >
      {short > 0 ? <><Lock size={22} aria-hidden="true" />Need <Coin />{short.toLocaleString('en-US')} more</> : <>{verb} <Coin />{price.toLocaleString('en-US')}</>}
    </button>
  )
}

function Key({ children }) {
  return <kbd className="inline-block font-body min-w-7 rounded-md border-b-[3px] border-[#c9a67c] bg-ice px-1.5 py-0.5 text-center text-sm font-bold text-night short:border-b-2 short:py-0 short:text-xs">{children}</kbd>
}

function ControlsGuide({ touch = false }) {
  return (
    <table className="text-left text-sm short:whitespace-nowrap short:text-xs">
      <thead>
        <tr className="text-[#e6cfae]">
          <th className="pb-1.5 pr-4 font-normal short:pb-0">Control</th>
          <th className="pb-1.5 pr-4 font-normal short:pb-0">On the ground</th>
          <th className="pb-1.5 font-normal short:pb-0">In the air</th>
        </tr>
      </thead>
      <tbody>
        {(touch ? TOUCH_CONTROLS : CONTROLS).map((c) => (
          <tr key={c.keys[0]}>
            <td className="whitespace-nowrap py-1 pr-4 short:py-px">
              <span className="inline-flex items-center gap-1">
                {c.keys.map((k) => <Key key={k}>{k}</Key>)}
                {c.alt && <span className="ml-1 text-xs text-[#e6cfae]">or {c.alt}</span>}
              </span>
            </td>
            <td className="py-1 pr-4 short:py-px">{c.trail}</td>
            <td className="py-1 text-sun short:py-px">{c.air}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Stat({ label, value, color }) {
  return (
    <div className="flex items-center gap-2 text-xs sm:text-sm short:text-xs">
      <span className="shrink-0 text-[#f0dcc0]">{label}</span>
      <span className="flex w-16 gap-1 sm:w-24 short:w-16" role="img" aria-label={`${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((i) => (
          <span key={i} className="h-2 flex-1 -skew-x-12" style={{ background: i <= value ? color : 'rgba(255,245,228,.16)' }} />
        ))}
      </span>
    </div>
  )
}

function IconButton({ onClick, label, off = false, expanded, children }) {
  return (
    <button
      type="button" aria-label={label} title={label} aria-expanded={expanded}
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
        type="range" min="0" max="1" step="0.05" value={value} className="h-11 w-40 touch-none accent-sun sm:w-44"
        onChange={(e) => onChange(Number(e.target.value))} onPointerUp={(e) => e.currentTarget.blur()}
      />
      <span className="num w-11 text-right text-base">{Math.round(value * 100)}%</span>
    </label>
  )
}

/* The music and sound buttons. A click opens the volume of that one; a click anywhere else closes it. */
function SoundButtons({ audio, size, right = false }) {
  const [open, setOpen] = useState('')
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen('') }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [open])
  const { value } = audio
  const label = { music: 'Music', sfx: 'Sounds' }
  return (
    <div ref={box} className={`relative flex gap-2 ${right ? 'sm:gap-3' : 'flex-col sm:flex-row'}`}>
      {['music', 'sfx'].map((name) => (
        <IconButton key={name} onClick={() => setOpen((o) => (o === name ? '' : name))} label={`${label[name]} volume`} expanded={open === name} off={name === 'music' && !value.music}>
          {name === 'music' ? <Music size={size} /> : value.sfx ? <Volume2 size={size} /> : <VolumeX size={size} />}
        </IconButton>
      ))}
      {open && (
        <div className={`pointer-events-auto absolute z-20 flex items-center gap-3 rounded-xl bg-night py-1 pl-4 pr-2 text-ice ${right ? 'right-0 top-full mt-2' : 'left-full top-0 ml-2 sm:left-0 sm:top-full sm:ml-0 sm:mt-2'}`}>
          <Volume label={label[open]} value={value[open]} onChange={(v) => audio.set(open, v)} />
          <button
            type="button" onClick={(e) => { e.currentTarget.blur(); audio.toggle(open) }} aria-label={`Turn ${label[open].toLowerCase()} ${value[open] ? 'off' : 'on'}`}
            className={`display h-9 w-14 rounded-lg text-lg uppercase ${value[open] ? 'bg-sun text-night' : 'bg-dusk text-ice'}`}
          >{value[open] ? 'On' : 'Off'}</button>
        </div>
      )}
    </div>
  )
}

/* the four signature tricks with their directions; onShow plays one on the menu */
function TrickList({ animal, onShow }) {
  const Item = onShow ? 'button' : 'span'
  return (
    <ul className="flex flex-wrap gap-1.5 sm:gap-2 short:flex-nowrap short:gap-1.5" aria-label={`Signature tricks of ${animal.name}`}>
      {animal.tricks.map((t, i) => {
        const Arrow = ARROWS[i]
        return (
          <li key={t.name}>
            <Item
              {...(onShow ? { type: 'button', onClick: () => onShow(i), title: `Show ${t.name}` } : {})}
              className={`flex items-center gap-1.5 display whitespace-nowrap rounded-md bg-dusk/90 py-1 pl-1 pr-2.5 text-base sm:text-lg short:pr-2 short:text-sm ${onShow ? 'transition-colors hover:bg-ice hover:text-night' : ''}`}
            >
              <span className="grid size-6 place-items-center rounded text-night short:size-5" style={{ background: animal.color }}><Arrow size={16} strokeWidth={3.5} aria-hidden="true" /></span>
              {t.name}
            </Item>
          </li>
        )
      })}
    </ul>
  )
}

function AnimalInfo({ a, onShow }) {
  return (
    <div className="min-w-0" key={a.id}>
      <p className="display ink rise text-3xl uppercase sm:text-4xl short:text-2xl" style={{ color: a.color }}>{a.name} the {a.species}</p>
      <p className="ink mt-1 text-sm sm:text-base short:hidden">{a.blurb}</p>
      <div className="mb-2 mt-1.5 flex flex-wrap gap-x-5 gap-y-1 short:mb-1.5 short:mt-0.5">
        <Stat label="Speed" value={a.speed} color={a.color} />
        <Stat label="Air" value={a.air} color={a.color} />
        <Stat label="Shove" value={a.shove} color={a.color} />
      </div>
      <TrickList animal={a} onShow={onShow} />
    </div>
  )
}

/* the time, renewed every so often */
function useNow(every) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(id)
  }, [every])
  return now
}

const onRim = (r, deg) => `${(Math.sin(deg * Math.PI / 180) * r).toFixed(2)} ${(-Math.cos(deg * Math.PI / 180) * r).toFixed(2)}`
const wedge = (r, a = SLICE / 2) => `M0 0L${onRim(r, -a)}A${r} ${r} 0 0 1 ${onRim(r, a)}Z`
/* the more gold, the bigger the pile */
const PILES = { g100: [[0, 0]], g200: [[-5, 2], [5, -2]], g500: [[-7, 5], [7, 5], [0, -5]], g1000: [[-10, 7], [10, 7], [0, 7], [-5.5, -3], [5.5, -3], [0, -12]] }
/* the picture of a prize, drawn around 0, 0 in a space of about 36 by 30 */
function PrizeArt({ id }) {
  if (PILES[id]) return PILES[id].map(([x, y]) => (
    <g key={`${x} ${y}`} transform={`translate(${x} ${y})`}>
      <circle cy="1.3" r="8.6" fill="#7a3f08" /><circle r="8.6" fill="#d98a10" /><circle r="7" fill="#ffd040" />
      <path transform="translate(-7.2 -7.2) scale(.6)" d="M12 4.6l1.3 4.1 3.9-1.9-1.9 3.9 4.1 1.3-4.1 1.3 1.9 3.9-3.9-1.9L12 19.4l-1.3-4.1-3.9 1.9 1.9-3.9L4.6 12l4.1-1.3-1.9-3.9 3.9 1.9z" fill="#fff8d8" />
    </g>
  ))
  if (id === 'item') return (
    <g>
      <rect x="-11" y="-2" width="22" height="14" rx="1.5" fill="#fff5e4" /><rect x="-11" y="-2" width="22" height="3" fill="#d8c4a0" />
      <rect x="-13" y="-7" width="26" height="6.5" rx="1.5" fill="#ffffff" /><rect x="-2.5" y="-7" width="5" height="19" fill="#e8431a" />
      <path d="M0 -7C-3 -14 -11 -14 -10 -9.5C-9.5 -7 -4 -7 0 -7ZM0 -7C3 -14 11 -14 10 -9.5C9.5 -7 4 -7 0 -7Z" fill="#e8431a" stroke="#a8280c" strokeWidth=".8" />
    </g>
  )
  return <text y="8.5" textAnchor="middle" fontSize="25" fill="#ffffff" className="display">{id.slice(1)}x</text>
}
const PrizeIcon = ({ id, className }) => <svg viewBox="-20 -17 40 34" className={className} aria-hidden="true"><PrizeArt id={id} /></svg>

/* plain = only the colors, for the small picture on the menu button; won = the slice that stays bright */
function WheelFace({ plain = false, won = -1 }) {
  if (plain) return SLICES.map((id, i) => <path key={i} d={wedge(92)} transform={`rotate(${i * SLICE})`} fill={WHEEL.find((q) => q.id === id).color} stroke="#ffe2a0" strokeWidth="2" />)
  return (
    <>
      {/* darker toward the middle and right at the rim, so that the face looks like a shallow dish */}
      <radialGradient id="dish" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="88">
        <stop offset=".15" stopColor="#1a0c04" stopOpacity=".5" /><stop offset=".62" stopColor="#1a0c04" stopOpacity="0" /><stop offset=".93" stopColor="#1a0c04" stopOpacity="0" /><stop offset="1" stopColor="#1a0c04" stopOpacity=".42" />
      </radialGradient>
      {SLICES.map((id, i) => {
        const w = WHEEL.find((q) => q.id === id)
        return (
          <g key={i} transform={`rotate(${i * SLICE})`}>
            <path d={wedge(88)} fill={w.color} /><path d={wedge(88)} fill="url(#dish)" />
            <text y={w.boost ? -54 : -63} textAnchor="middle" fontSize={w.boost ? 27 : 17} fill={w.ink} className="display">{w.big}</text>
            {w.boost ? <text y="-42" textAnchor="middle" fontSize="10" fill={w.ink} className="display">24 H</text> : <g transform="translate(0 -46) scale(.72)"><PrizeArt id={id} /></g>}
            <path d={wedge(88)} fill="#1a0c04" className="shade" style={{ opacity: won >= 0 && won !== i ? 0.62 : 0 }} />
          </g>
        )
      })}
      {SLICES.map((_, i) => <path key={i} d="M0 -88V-14" transform={`rotate(${(i + 0.5) * SLICE})`} stroke="#ffe2a0" strokeWidth="1.3" />)}
      {SLICES.map((_, i) => <g key={i} transform={`rotate(${(i + 0.5) * SLICE}) translate(0 -85)`}><circle cy=".6" r="2.9" fill="#5a2e08" /><circle r="2.5" fill="#ffe9a8" /></g>)}
    </>
  )
}

/* How far the wheel has come, from 0 to 1: it gets going gently and then runs out for a long time. */
const GLIDE = [0]
for (let i = 1; i <= 240; i++) GLIDE.push(GLIDE[i - 1] + smooth(0, 0.14, i / 240) * Math.pow(1 - (i - 0.5) / 240, 2.1))
const glide = (k) => {
  const q = clamp(k, 0, 1) * 240
  const i = Math.min(239, Math.floor(q))
  return lerp(GLIDE[i], GLIDE[i + 1], q - i) / GLIDE[240]
}
const LAMPS = 24
const THINGS = { board: 'board', hat: 'headwear', fit: 'outfit', wheels: 'set of tires', trail: 'trail' }

/* The daily wheel: one free spin a day, a few more for ads where there are ads. The prize is already safe when it starts to turn. */
function DailySpin({ bank, ad, turn, onSpin, onStop, onClose }) {
  const now = useNow(1000)
  const used = usedToday(bank, now)
  const disc = useRef(null)
  const pin = useRef(null)
  const angle = useRef(0)
  const main = useRef(null)
  const busy = !!turn && !turn.done
  useEffect(() => {
    if (!turn || turn.done) return
    const from = angle.current
    const to = from + 360 * 5 + ((((-turn.slice * SLICE + turn.off - from) % 360) + 360) % 360)
    const long = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 700 : 5200
    let id = 0
    let begin = 0
    let peg = Math.floor(from / SLICE + 0.5)
    let flick = 0
    const step = (t) => {
      begin ||= t
      const k = Math.min(1, (t - begin) / long)
      angle.current = from + (to - from) * glide(k)
      if (disc.current) disc.current.style.transform = `rotate(${angle.current}deg)`
      /* every peg pushes the pointer aside */
      const at = Math.floor(angle.current / SLICE + 0.5)
      if (at !== peg) {
        sound.tick()
        flick = 1
        peg = at
      }
      flick = k < 1 ? flick * 0.86 : 0
      pin.current?.setAttribute('transform', `rotate(${(-24 * flick).toFixed(2)} 0 -99)`)
      if (k < 1) id = requestAnimationFrame(step)
      else onStop()
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [turn, onStop])
  useEffect(() => { main.current?.focus({ preventScroll: true }) }, [])
  const boost = boostOf(bank, now)
  const more = ad.state === 'ready' && used.respins < RESPINS
  const key = 'cta display flex min-h-13 items-center justify-center gap-2 whitespace-nowrap px-6 py-2.5 text-2xl uppercase leading-tight disabled:opacity-60 short:min-h-10 short:px-4 short:py-1.5 short:text-base'
  const won = turn?.done ? turn : null
  const free = !used.spun && !busy
  const prize = won && (won.item
    ? { art: 'item', name: won.item.name, color: '#1592c4', text: `New ${THINGS[won.item.kind]}. Find it in the Gold Shop.` }
    : { art: won.gold === 500 ? 'g500' : won.prize.id, name: won.gold ? `+${won.gold.toLocaleString('en-US')} Gold` : `${won.prize.name}, 24 Hours`, color: won.prize.color, text: won.prize.boost ? `Every finished race pays ${won.prize.boost === 2 ? 'double' : 'triple'}.` : won.prize.id === 'item' ? 'You own every common item, so you get gold.' : 'Added to your gold.' })
  return (
    <div className="bare absolute inset-0 z-10 flex overflow-y-auto bg-night/85 p-4 short:p-2" role="dialog" aria-modal="true" aria-label="Daily Spin">
      <div className="safe-l safe-r flex min-h-full flex-1"><div className="spinbox relative m-auto flex flex-col items-center gap-x-9 gap-y-5 rounded-2xl p-6 beside:flex-row short:gap-x-5 short:rounded-xl short:p-3">
        {/* three layers, so that only the disc has to turn */}
        <div className="wheel relative aspect-square shrink-0" data-state={busy ? 'turning' : won ? 'won' : 'idle'} aria-hidden="true" onClick={free ? () => onSpin(true) : undefined} style={free ? { cursor: 'pointer' } : undefined}>
          <svg viewBox="-106 -106 212 212" className="absolute inset-0 size-full">
            <linearGradient id="brass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff0b0" /><stop offset=".3" stopColor="#f2b022" /><stop offset=".55" stopColor="#b8690c" /><stop offset=".8" stopColor="#f6bc34" /><stop offset="1" stopColor="#8a4a08" /></linearGradient>
            <circle r="105" fill="url(#brass)" /><circle r="102.5" fill="#3a1c0c" /><circle r="92" fill="url(#brass)" /><circle r="89.5" fill="#1a0c04" />
            {many(LAMPS, (i) => <g key={i} transform={`rotate(${((i + 0.5) / LAMPS) * 360}) translate(0 -97.2)`}><circle r="2.9" fill="#8a4a10" /><circle r="2.4" fill="#fff2b8" className={i % 2 ? 'lamp' : 'lamp other'} /></g>)}
          </svg>
          <svg ref={disc} viewBox="-106 -106 212 212" className="absolute inset-0 size-full will-change-transform" style={{ transform: `rotate(${angle.current}deg)` }}><WheelFace won={won ? won.slice : -1} /></svg>
          <svg viewBox="-106 -106 212 212" className="absolute inset-0 size-full">
            <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" stopOpacity=".26" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></linearGradient>
            <path d="M-84 -14A85 85 0 0 1 84 -14Q0 -46 -84 -14Z" fill="url(#gloss)" />
            <circle cy="1.6" r="20" fill="#1a0c04" opacity=".55" /><circle r="19" fill="url(#brass)" /><circle r="15.5" fill="#3a1c0c" />
            <text y="7" textAnchor="middle" fontSize="20" fill="#ffe11a" className="display">W</text>
            <g ref={pin}>
              <path d="M-8.5 -100A8.5 8.5 0 0 1 8.5 -100C8.5 -95 3 -91 0 -82C-3 -91 -8.5 -95 -8.5 -100Z" fill="#1a0c04" opacity=".5" transform="translate(0 2)" />
              <path d="M-8.5 -98A8.5 8.5 0 0 1 8.5 -98C8.5 -93 3 -89 0 -80C-3 -89 -8.5 -93 -8.5 -98Z" fill="#fff5e4" stroke="#3a1c0c" strokeWidth="1.6" strokeLinejoin="round" /><circle cy="-98" r="3.4" fill="#e8431a" />
            </g>
          </svg>
        </div>
        <div className="flex w-[min(25rem,86vw)] flex-col short:w-[min(20rem,46vw)]">
          <h2 className="display pr-12 text-5xl uppercase text-sun short:pr-10 short:text-2xl">Daily Spin</h2>
          <p className="num mt-1.5 flex items-center gap-2 text-base text-[#f0dcc0] short:mt-0.5 short:text-sm">
            {busy ? 'Good luck!' : !used.spun ? 'One free spin every day.' : <><Clock size={16} className="shrink-0" aria-hidden="true" />Next free spin in {timeLeft(untilTomorrow(now), true)}</>}
          </p>
          <div className="my-4 grid min-h-48 items-stretch short:my-2 short:min-h-[7.25rem]" aria-live="polite">
            {prize ? (
              <div className="prize pop relative flex flex-col items-center justify-center overflow-hidden rounded-xl px-3 py-2 text-center" style={{ '--tone': prize.color }}>
                <span className="display relative text-base uppercase tracking-wider text-[#f0dcc0] short:text-xs">You won</span>
                <span className="relative my-2 grid h-16 w-20 place-items-center rounded-xl border-2 border-[#ffe2a0] short:my-1 short:h-10 short:w-13 short:rounded-lg" style={{ background: prize.color }}><PrizeIcon id={prize.art} className="h-12 short:h-8" /></span>
                <span className="display num relative text-3xl uppercase short:text-xl">{prize.name}</span>
                <span className="relative mt-1 text-sm text-[#f0dcc0] short:mt-0 short:text-xs">{prize.text}</span>
              </div>
            ) : (
              <ul className="grid grid-cols-12 gap-2 short:gap-1.5" aria-label="Prizes">
                {WHEEL.map((w) => (
                  <li key={w.id} className={`flex flex-col items-center justify-center rounded-lg bg-black/25 px-1 py-2 text-center short:py-1 ${w.gold ? 'col-span-3' : 'col-span-4'}`}>
                    <span className="grid h-10 w-13 place-items-center rounded-md short:h-6 short:w-9" style={{ background: w.color }}><PrizeIcon id={w.id} className="h-8 short:h-5" /></span>
                    <span className="display num mt-1.5 whitespace-nowrap text-base short:mt-0.5 short:text-xs">{w.gold ? w.big : w.name}</span>
                    {!w.gold && <span className="text-xs leading-tight text-[#e0c8a4] short:hidden">{w.note || 'for your rider'}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {boost > 1 && !busy && <p className="num mb-3 flex items-center gap-2 text-sm font-bold text-[#a8e06a] short:mb-1.5 short:text-xs"><Zap size={16} className="shrink-0" aria-hidden="true" />{boost}x gold is active. {timeLeft(boostLeft(bank, now))} left</p>}
          {!used.spun || (busy && turn.free) ? (
            <button ref={main} type="button" disabled={busy} onClick={() => onSpin(true)} className={`${key} bg-flare text-white hover:bg-hot`}>{busy ? 'Spinning' : 'Spin for Free'}</button>
          ) : (
            <>
              <div className={`grid gap-2 ${more || busy ? 'grid-cols-[3fr_2fr]' : ''}`}>
                {(more || busy) && <button type="button" disabled={busy} onClick={() => onSpin(false)} className={`${key} bg-flare text-white hover:bg-hot`}><Video size={20} className="shrink-0" aria-hidden="true" />{busy ? 'Spinning' : 'Watch Ad to Spin'}</button>}
                <button ref={main} type="button" disabled={busy} onClick={onClose} className={`${key} ${more || busy ? 'bg-[#6b3d1c] hover:bg-[#85502a]' : 'bg-flare text-white hover:bg-hot'}`}>{more || busy ? 'No Thanks' : 'Done'}</button>
              </div>
              {ad.state === 'ready' && !busy && <p className="num mt-2 text-sm text-[#f0dcc0] short:mt-1 short:text-xs">{used.respins < RESPINS ? `Ad spins left today: ${RESPINS - used.respins}` : 'No ad spins left today.'}</p>}
              {ad.state === 'blocked' && <p className="mt-2 text-sm text-[#f0dcc0] short:mt-1 short:text-xs">Extra spins need ads. An ad blocker is on.</p>}
            </>
          )}
        </div>
        <button type="button" disabled={busy} onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid size-11 place-items-center rounded-full bg-black/30 hover:bg-[#85502a] disabled:opacity-40 short:right-1.5 short:top-1.5"><X size={22} /></button>
      </div></div>
    </div>
  )
}

/* the way to the wheel; it also shows how long a boost still runs */
function SpinButton({ bank, onOpen }) {
  const now = useNow(20000)
  const boost = boostOf(bank, now)
  return (
    <button type="button" onClick={onOpen} className="cta display pointer-events-auto flex items-center gap-2 whitespace-nowrap bg-[#6b3d1c] px-5 py-2 text-lg uppercase hover:bg-[#85502a] sm:px-7 sm:text-xl short:py-1.5 short:text-base">
      <svg viewBox="-100 -100 200 200" className="size-7 shrink-0 short:size-6" aria-hidden="true"><circle r="100" fill="#ffc21a" /><WheelFace plain /><circle r="20" fill="#21130a" /></svg>
      Daily Spin
      {!usedToday(bank, now).spun && <span className="rounded bg-sun px-2 py-0.5 text-night">Free</span>}
      {boost > 1 && <span className="num rounded bg-[#8fd14f] px-2 py-0.5 text-night">{boost}x {timeLeft(boostLeft(bank, now))}</span>}
    </button>
  )
}

const CARD = 'rounded-lg border-[3px] bg-dusk/90 text-left transition-transform hover:-translate-y-1'

function SelectScreen({ selected, onSelect, onShow, onStart, audio, bank, onBuy, shop, onShop, onUse, onWheel, ad, onAdItem }) {
  const a = ANIMALS[selected]
  const [help, setHelp] = useState(false)
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
      <header className="safe-l safe-r flex items-start justify-between p-4 sm:p-6 short:p-3">
        <div>
          <h1 className="display title-ink text-[2rem] uppercase text-sun sm:text-6xl lg:text-7xl short:text-4xl">
            Wildbeast<br /><span className="mt-[0.08em] inline-block text-[0.665em] text-ice">Mountainboard</span><span className="sr-only">: </span>
            <span className="edition mt-3 block w-fit text-sm text-night sm:text-lg lg:text-xl short:mt-1.5 short:text-xs">Pinoy Edition</span>
          </h1>
        </div>
        <div className="flex flex-col items-end gap-3">
          <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 lg:flex-nowrap short:flex-nowrap">
            <button type="button" onClick={() => onShop(shop ? null : 'animals')} className="cta display pointer-events-auto flex items-center gap-2 whitespace-nowrap bg-sun px-5 py-2 text-lg uppercase text-night hover:bg-ice sm:px-7 sm:text-2xl short:text-lg">
              {shop ? <><ArrowLeft size={20} strokeWidth={3} aria-hidden="true" />Back</> : <><Store size={20} className="max-sm:hidden" aria-hidden="true" /><span><span className="max-sm:hidden">Gold </span>Shop</span></>}
              <span className="num flex items-center gap-1.5 rounded bg-night px-2 py-0.5 text-sun"><Coin />{bank.gold.toLocaleString('en-US')}<span className="sr-only"> gold</span></span>
            </button>
            <span className="hidden gap-3 sm:flex">
              <IconButton onClick={() => setHelp((h) => !h)} label={help ? 'Hide the controls' : 'Show the controls'}><HelpCircle size={22} /></IconButton>
            </span>
            <SoundButtons audio={audio} size={22} right />
          </div>
          {onWheel && !shop && <SpinButton bank={bank} onOpen={onWheel} />}
          {help && <div className="slab hidden px-7 py-4 sm:block short:px-6 short:py-1.5"><ControlsGuide /></div>}
        </div>
      </header>

      <div className="pointer-events-auto bg-linear-to-t from-night via-night/85 to-transparent px-3 pb-4 pt-12 sm:px-6 sm:pb-6 short:px-4 short:pb-3 short:pt-6">
        <div className="safe-b mx-auto flex max-w-6xl flex-col gap-3 short:gap-2">
          {shop ? <Shop {...{ shop, selected, bank, onShop, onSelect, onShow, onBuy, onUse, ad, onAdItem }} /> : (
            <>
              <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 short:flex-nowrap">
                <AnimalInfo a={a} onShow={onShow} />
                {locked(a, bank) ? <BuyButton price={a.price} gold={bank.gold} onBuy={() => onBuy(a.id)} /> : (
                  <button type="button" onClick={onStart} className="cta display flex items-center gap-3 shrink-0 bg-flare px-9 py-3 text-3xl uppercase text-white hover:bg-hot short:px-6 short:py-2.5 short:text-xl">
                    <Flag size={24} /> Start Race
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-9 sm:gap-2 short:grid-cols-9 short:gap-1.5" role="radiogroup" aria-label="Choose your animal">
                {ANIMALS.map((n, i) => {
                  const on = i === selected
                  const shut = locked(n, bank)
                  return (
                    <button
                      key={n.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(i)} onDoubleClick={shut ? undefined : onStart}
                      className={`${CARD} px-2 py-1.5 lg:px-3 lg:py-2 short:px-1 short:py-1 min-[760px]:short:px-1.5`}
                      style={{ borderColor: on ? n.color : 'transparent', background: on ? '#6b3d1c' : undefined }}
                    >
                      <span className="display block text-lg uppercase xl:text-2xl short:text-sm min-[760px]:short:text-base" style={{ color: on ? n.color : shut ? '#d8bd96' : '#fff5e4' }}>{n.name}</span>
                      <span className="num flex h-5 items-center gap-0.5 text-xs font-bold lg:gap-1 lg:text-sm short:h-4">
                        {shut ? <><Lock size={13} className="hidden shrink-0 lg:block" aria-hidden="true" /><span className="sr-only">Locked, </span><Coin />{n.price.toLocaleString('en-US')}</> : <span className="h-1.5 w-full -skew-x-12" style={{ background: n.color }} />}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/* ---------- the Gold Shop: it opens in place of the animal list, with the goods shown on the animal above ---------- */
const COUNTERS = [['animals', 'Animals'], ['bundle', 'Bundles'], ['rare', 'Monthly Rare'], ['board', 'Boards'], ['hat', 'Headwear'], ['fit', 'Outfits'], ['wheels', 'Tires'], ['trail', 'Trails']]
/* a rare thing is sold on its own counter for one month; afterwards only its owners still see it, among its kind */
const goodsAt = (kind, owned) => (kind === 'animals' ? ANIMALS.filter((a) => a.price) : kind === 'bundle' ? BUNDLES : kind === 'rare' ? GOODS.filter((g) => g.month !== undefined && onSale(g)) : GOODS.filter((g) => g.kind === kind && (g.month === undefined || owned.includes(g.id))).sort((a, b) => a.price - b.price))
function Shop({ shop, selected, bank, onShop, onSelect, onShow, onBuy, onUse, ad, onAdItem }) {
  const kind = shop.kind
  const goods = goodsAt(kind, bank.owned)
  const item = goods.find((g) => g.id === (kind === 'animals' ? ANIMALS[selected].id : shop.id)) || goods[0]
  const has = (g) => (g.items ? !missing(g, bank.owned).length : bank.owned.includes(g.id))
  const wears = (g) => (g.items ? g.items.every((q) => bank[q.kind] === q.id) : bank[g.kind] === g.id)
  const cost = (g) => (g.items ? bundlePrice(g, bank.owned) : g.price)
  const mine = has(item)
  const worn = wears(item)
  const left = item.items ? missing(item, bank.owned) : []
  const rank = RANKS[item.rank]
  /* common things can also be had for an ad, one a day */
  const now = useNow(20000)
  const byAd = ad.state === 'ready' && item.rank === 'common' && !mine
  const adLeft = byAd && usedToday(bank, now).unlocks < AD_ITEMS
  const big = 'cta display flex shrink-0 items-center gap-2.5 px-8 py-3 text-2xl uppercase sm:text-3xl short:py-2.5 short:text-xl'
  const tabs = useRef(null)
  const row = useRef(null)
  /* keep the open counter and the chosen card in sight when a row is longer than the screen */
  useEffect(() => {
    for (const [box, pick] of [[tabs.current, '[aria-selected=true]'], [row.current, '[aria-checked=true]']]) {
      const at = box?.querySelector(pick)
      if (at) box.scrollTo({ left: at.offsetLeft - (box.clientWidth - at.offsetWidth) / 2, behavior: 'smooth' })
    }
  }, [item.id, kind])
  return (
    <>
      <div ref={tabs} className="bare relative flex gap-1.5 overflow-x-auto sm:gap-2" role="tablist" aria-label="Gold Shop">
        {COUNTERS.map(([id, name]) => (
          <button
            key={id} type="button" role="tab" aria-selected={id === kind} onClick={() => onShop(id)}
            className={`display shrink-0 rounded px-3.5 py-1.5 text-base uppercase sm:text-xl short:px-2.5 short:py-1 short:text-base ${id === kind ? 'bg-sun text-night' : 'bg-dusk/90 hover:bg-[#6b3d1c]'}`}
            style={id === 'rare' && id !== kind ? { color: RANKS.rare.color } : undefined}
          >{name}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 short:flex-nowrap">
        {kind === 'animals' ? <AnimalInfo a={item} onShow={onShow} /> : (
          <div className="min-w-0" key={item.id}>
            {rank && (
              <p className="mb-2 flex flex-wrap items-center gap-x-3 text-sm font-bold short:mb-1.5 short:text-xs">
                <span className="display rounded px-2 py-0.5 text-base uppercase text-night short:text-sm" style={{ background: rank.color }}>{rank.name}</span>
                {item.month !== undefined && <span style={{ color: rank.color }}>{onSale(item) ? `${MONTHS[item.month]} only, ${lastChance().toLowerCase()}` : `${MONTHS[item.month]} exclusive`}</span>}
              </p>
            )}
            <p className="display ink rise text-3xl uppercase sm:text-4xl short:text-2xl" style={{ color: item.color }}>{item.name}</p>
            <p className="ink mt-1 text-sm sm:text-base short:mt-0 short:text-sm">{item.text}</p>
            {left.length > 0 && <p className="ink num mt-0.5 text-sm font-bold text-sun short:text-xs">{left.length === item.items.length ? 'All 5 items.' : `${left.length} of ${item.items.length} items left.`}{left.length > 1 && ` Save ${(worth(left) - cost(item)).toLocaleString('en-US')} gold.`}</p>}
            {byAd && !adLeft && <p className="ink num mt-0.5 text-sm text-[#f0dcc0] short:text-xs">Next ad unlock in {timeLeft(untilTomorrow(now))}</p>}
          </div>
        )}
        {!mine ? (
          <div className="flex shrink-0 flex-wrap items-stretch gap-2 min-[700px]:flex-nowrap short:max-[700px]:flex-col short:max-[700px]:gap-1">
            {adLeft && <button type="button" onClick={() => onAdItem(item.id)} className={`${big} bg-sun text-night hover:bg-ice short:px-5 short:max-[700px]:justify-center short:max-[700px]:py-1 short:max-[700px]:text-base`}><Video size={22} aria-hidden="true" />Watch Ad</button>}
            <BuyButton price={cost(item)} gold={bank.gold} verb="Buy" small={adLeft} onBuy={() => onBuy(item.id)} />
          </div>
        )
          : kind === 'animals' ? <button type="button" onClick={() => onShop(null)} className={`${big} bg-flare text-white hover:bg-hot`}><Flag size={24} />Select {item.name}</button>
            : <button type="button" onClick={() => onUse(item.kind, worn ? '' : item.id)} className={`${big} ${worn ? 'bg-[#6b3d1c] hover:bg-[#85502a]' : 'bg-flare text-white hover:bg-hot'}`}>{worn ? 'Unequip' : item.items ? 'Equip All' : 'Equip'}</button>}
      </div>
      <div ref={row} className="bare relative -mt-1 grid auto-cols-[minmax(9.5rem,1fr)] grid-flow-col gap-1.5 overflow-x-auto pt-1 sm:gap-2 lg:auto-cols-[minmax(11.5rem,1fr)] short:auto-cols-[minmax(8.75rem,1fr)]" role="radiogroup" aria-label="Choose an item">
        {goods.map((g) => {
          const on = g === item
          const have = has(g)
          const tone = RANKS[g.rank]?.color
          return (
            <button
              key={g.id} type="button" role="radio" aria-checked={on} onClick={() => (kind === 'animals' ? onSelect(ANIMALS.indexOf(g)) : onShop(kind, g.id))}
              className={`${CARD} whitespace-nowrap px-3 py-1.5 lg:py-2 short:px-2 short:py-1`} style={{ borderColor: on ? tone || g.color : 'transparent', background: on ? '#6b3d1c' : undefined, boxShadow: tone ? `inset 0 -4px 0 ${tone}` : undefined }}
            >
              <span className="display block text-lg uppercase lg:text-xl short:text-base" style={{ color: on ? tone || g.color : '#fff5e4' }}>{g.name}</span>
              <span className="num mb-0.5 flex h-5 items-center gap-1.5 text-sm font-bold short:text-xs">
                {have ? <><Check size={15} strokeWidth={3.5} className="text-volt" aria-hidden="true" />{wears(g) ? 'Equipped' : 'Owned'}</> : <><Lock size={13} className={`shrink-0 short:hidden ${cost(g) > 9999 ? 'max-lg:hidden' : ''}`} aria-hidden="true" /><span className="sr-only">Locked, </span><Coin />{cost(g).toLocaleString('en-US')}</>}
                {tone && <span className="ml-auto text-xs" style={{ color: tone }}>{RANKS[g.rank].name}</span>}
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

function WildMeter({ letters, wildT, used, doing, animal }) {
  return (
    <div className="flex flex-col items-center">
      <div className="flex gap-1.5">
        {LETTERS.map((l, i) => {
          const on = i < letters
          return (
            <span
              key={`${l.ch}${on}`}
              className={`display grid h-11 w-10 place-items-center text-3xl sm:h-14 sm:w-13 sm:text-5xl short:h-9 short:w-9 short:text-2xl ${on ? 'lit' : ''}`}
              style={on ? { background: l.color, color: '#21130a', boxShadow: `0 0 22px ${l.color}` } : { background: 'rgba(33,19,10,.72)', color: 'rgba(255,245,228,.4)' }}
            >
              {l.ch}
            </span>
          )
        })}
      </div>
      {/* which directions are done already: only a new one lights the next letter */}
      <ul className="mt-1.5 flex gap-1.5 short:mt-1" aria-label="Signature tricks used">
        {animal.tricks.map((t, i) => {
          const Arrow = ARROWS[i]
          return (
            <li
              key={t.name} aria-label={`${t.name}: ${used[i] ? 'done' : 'still to do'}`} title={t.name}
              className={`relative grid h-7 w-10 place-items-center rounded sm:h-8 sm:w-13 short:h-6 short:w-9 ${doing === i ? 'ring-2 ring-sun' : ''}`}
              style={used[i] ? { background: animal.color, color: '#21130a' } : { background: 'rgba(33,19,10,.72)', color: '#fff5e4' }}
            >
              <Arrow size={18} strokeWidth={3.5} aria-hidden="true" />
              {used[i] && <span className="absolute -right-1.5 -top-1.5 grid size-4 place-items-center rounded-full bg-ice text-night"><Check size={12} strokeWidth={4} aria-hidden="true" /></span>}
            </li>
          )
        })}
      </ul>
      {wildT > 0 && (
        <div className="mt-1.5 h-2.5 w-full overflow-hidden bg-night/80">
          <div className="h-full bg-linear-to-r from-flare to-sun" style={{ width: `${(wildT / WILD_TIME) * 100}%` }} />
        </div>
      )}
    </div>
  )
}

const POP_STYLE = {
  shove: 'text-flare text-4xl sm:text-5xl short:text-3xl',
  wild: 'text-sun text-5xl sm:text-6xl short:text-3xl',
  uber: 'text-ice text-3xl sm:text-6xl [@media(max-height:500px)]:text-2xl',
  bad: 'text-[#ff5d5d] text-4xl sm:text-5xl short:text-3xl',
  ring: 'text-volt text-2xl sm:text-3xl',
  warn: 'text-sun text-3xl sm:text-5xl short:text-3xl',
  gift: 'text-volt text-4xl sm:text-6xl short:text-3xl',
}

const WEATHER_ICON = { sunny: Sun, drizzle: CloudDrizzle, storm: CloudLightning }
function WeatherSign({ id }) {
  const Icon = WEATHER_ICON[id]
  return (
    <p className="flex items-center gap-2 rounded-full bg-night/75 px-4 py-1.5 text-base font-bold text-ice sm:text-lg short:px-3 short:py-1 short:text-sm">
      <Icon size={20} className="text-sun" aria-hidden="true" />
      {WEATHERS.find((w) => w.id === id).name}
    </p>
  )
}

const ARROW = { right: 'polygon(0 12%, 58% 12%, 100% 50%, 58% 88%, 0 88%)', left: 'polygon(100% 14%, 42% 14%, 0 50%, 42% 86%, 100% 86%)' }
/* The gaps are small next to the whole course, so the distance to the player is drawn a little larger than it is. */
function RaceLine({ hud, touch }) {
  const me = hud.racers.find((r) => r.me)
  if (!me) return null
  const at = (r) => clamp(r.p + (r.me ? 0 : Math.tanh((r.p - me.p) * 150) * 0.065), 0, 1)
  const rivals = hud.racers.filter((r) => !r.me).sort((a, b) => b.p - a.p)
  let last = 9
  let out = 0
  const ends = (
    <svg viewBox="0 0 24 24" className="absolute left-1/2 size-6 -translate-x-1/2 short:size-5" aria-hidden="true"><path d="M6.5 2h11L23 12l-5.5 10h-11L1 12z" fill="rgba(33,19,10,.72)" stroke="#dff6ff" strokeWidth="1.8" /></svg>
  )
  return (
    <div className="flex h-full w-20 flex-col pb-3 items-center short:w-[4.5rem]">
      <p className="display title-ink whitespace-nowrap leading-none" aria-label={`Position ${hud.pos} of ${hud.racers.length}`}>
        <span className={`inline-block text-sun ${touch ? 'text-5xl short:text-4xl' : 'text-7xl short:text-5xl'}`}>{hud.pos}</span>
        <span className={touch ? 'text-2xl short:text-xl' : 'text-4xl short:text-2xl'}>/{hud.racers.length}</span>
      </p>
      <div className="relative mt-4 w-full flex-1 short:mt-3" aria-hidden="true">
        <span className="absolute left-1/2 top-0 h-0 w-0"><span className="absolute -top-3 short:-top-2.5">{ends}</span></span>
        <span className="absolute inset-y-2.5 left-1/2 w-[9px] -translate-x-1/2 border-x-2 border-[#dff6ff]/85 bg-night/45" />
        <span className="absolute inset-y-2.5 left-1/2 flex w-[3px] -translate-x-1/2 items-end bg-night/60"><span className="block w-full" style={{ height: `${me.p * 100}%`, background: me.color }} /></span>
        <div className="absolute inset-x-0 inset-y-3">
          {rivals.map((r) => {
            const y = at(r)
            out = last - y < 0.055 ? out + 1 : 0
            last = y
            return (
              <span key={r.id} className="display absolute left-1/2 ml-[5px] grid h-6 w-8 translate-y-1/2 place-items-center pl-2.5 text-base short:h-5 short:w-7 short:text-sm leading-none text-night transition-[bottom] duration-100 ease-linear" style={{ bottom: `${y * 100}%`, marginLeft: 5 + out * 22, background: r.color, clipPath: ARROW.left }}>{r.n}</span>
            )
          })}
          <span className="display absolute right-1/2 mr-[5px] grid h-7 w-9 translate-y-1/2 place-items-center pr-2.5 text-lg leading-none text-night transition-[bottom] duration-100 ease-linear" style={{ bottom: `${me.p * 100}%`, background: '#ffd21a', clipPath: ARROW.right }}>{me.n}</span>
        </div>
        <span className="absolute bottom-0 left-1/2 h-0 w-0"><span className="absolute -top-3 short:-top-2.5">{ends}</span></span>
      </div>
    </div>
  )
}

/* the first race: a picture of the keys and a few words, gone as soon as the player has done it */
const LEARNED = SAVE + '-learned'
const heard = () => ({ music: sound.on.music ? sound.level.music : 0, sfx: sound.on.sfx ? sound.level.sfx : 0 })
const hasLearned = () => { try { return !!localStorage.getItem(LEARNED) } catch { return false } }
const LESSONS = {
  steer: { keys: ['←', '→'], text: 'Steer' },
  jump: { keys: ['Space'], text: 'Hold, then release to jump' },
  trick: { keys: ['Shift', '←'], text: 'Hold both in the air for a trick' },
}
function Coach({ lesson, touch, onSkip }) {
  const { keys, text } = LESSONS[lesson]
  /* with the thumbs, the first two lessons are written next to the stick and the Jump button */
  if (touch && lesson !== 'trick') return null
  return (
    <div className={`absolute inset-x-0 flex justify-center px-4 ${touch ? 'bottom-[25%] short:bottom-[5%]' : 'bottom-[9%]'}`}>
      <div key={lesson} className="rise flex items-center gap-4 rounded-lg bg-night/85 px-5 py-3 short:gap-2.5 short:px-3 short:py-2" role="status">
        {!touch && <span className="flex items-center gap-1.5">
          {keys.map((k, i) => (
            <span key={k} className="flex items-center gap-1.5">
              {i > 0 && keys[0] === 'Shift' && <span className="text-lg font-bold text-ice">+</span>}
              <kbd className="press display grid h-11 min-w-11 place-items-center rounded-md border-b-4 border-[#c9a67c] bg-ice px-2.5 text-xl text-night short:h-8 short:min-w-8 short:text-base">{k}</kbd>
            </span>
          ))}
        </span>}
        <span className="display text-2xl text-sun short:text-base">{touch ? 'In the air: push the stick and hold Trick' : text}</span>
        <button type="button" onClick={onSkip} className="pointer-events-auto rounded px-2 py-1 text-sm font-semibold text-[#e6cfae] hover:bg-ice hover:text-night short:text-xs">Skip</button>
      </div>
    </div>
  )
}

function Hud({ hud, pops, phase, touch, animal, lesson, onSkip }) {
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
        style={{ opacity: hud.star ? 1 : 0, background: 'radial-gradient(ellipse at 50% 48%, rgba(33,19,10,0) 42%, rgba(33,19,10,.62) 100%)' }}
      />
      {lesson && !uber && !hud.star && <Coach lesson={lesson} touch={touch} onSkip={onSkip} />}
      {hud.tip && !lesson && !uber && (
        <div className={`absolute inset-x-0 flex justify-center px-4 ${touch ? 'bottom-[25%] [@media(max-height:500px)]:bottom-[5%]' : 'bottom-[17%] sm:bottom-[9%]'}`}>
          <p className="display ink flex items-center gap-3 bg-night/80 px-4 py-2 text-lg uppercase text-sun sm:text-2xl [@media(max-height:500px)]:text-xs">
            <span className="bg-sun px-2.5 py-0.5 text-night" style={{ textShadow: 'none' }}>{touch ? 'Stick + Trick' : 'Shift + Arrow'}</span>
            Signature trick
          </p>
        </div>
      )}

      {hud.letGo && <p className="display title-ink pop absolute inset-x-0 top-[24%] text-center text-6xl uppercase text-volt sm:text-8xl short:top-[27%] short:text-4xl" role="status">Release</p>}

      <div className="absolute left-1/2 top-3 -translate-x-1/2 sm:top-5">
        <WildMeter letters={hud.letters} wildT={hud.wildT} used={hud.used} doing={hud.doing} animal={animal} />
        <p className="display ink num mt-1.5 text-center text-2xl sm:text-3xl">{fmtTime(hud.time)}</p>
      </div>

      <div className="safe-r absolute right-3 top-16 max-w-[42vw] text-right sm:right-6 sm:top-5 sm:max-w-sm short:max-w-[15.5rem]">
        <p className="display ink num text-3xl text-ice sm:text-5xl">{hud.score.toLocaleString('en-US')}</p>
        <p className="label ink">Score</p>
        <p className="display ink num mt-1 flex items-center justify-end gap-1.5 text-xl text-sun sm:text-3xl short:mt-0 short:text-lg"><Coin />{hud.gold}<span className="sr-only"> gold</span></p>
        {trick && hud.live.length === 0 && (
          <div key={trick.key} className="pop mt-2">
            <p className="display ink num text-3xl text-sun sm:text-5xl">{trick.text}</p>
            <p className="ink mt-1 text-sm font-bold sm:text-base short:text-xs">{trick.sub}</p>
          </div>
        )}
        {hud.live.length > 0 && !hud.star && <p className="display ink mt-2 text-xl text-volt sm:text-3xl short:mt-1 short:text-lg">{hud.live.join(' + ')}</p>}
      </div>

      <div className={`absolute inset-x-0 flex flex-col items-center gap-1 px-4 text-center ${uber ? (touch ? 'bottom-[21%] [@media(max-height:500px)]:bottom-[4%]' : 'bottom-[5%] short:bottom-[12%]') : 'top-[26%] short:top-[40%]'}`}>
        {phase === 'countdown' && hud.weather && <WeatherSign id={hud.weather} />}
        {phase === 'countdown' && lesson && <p className="display ink text-2xl text-ice short:text-lg">Be first to the finish</p>}
        {phase === 'countdown' && hud.count > 0 && <p key={hud.count} className="display title-ink pop text-[9rem] text-sun sm:text-[13rem] short:text-[7rem]">{hud.count}</p>}
        {centre.map((p) => (
          <div key={p.key} className="pop">
            <p className={`display ink uppercase ${POP_STYLE[p.kind]}`}>{p.text}</p>
            {p.sub && <p className="ink text-sm font-bold sm:text-lg short:text-sm">{p.sub}</p>}
          </div>
        ))}
      </div>

      {hud.charge > 0 && (
        <div className="absolute bottom-[24%] left-1/2 h-3 w-44 -translate-x-1/2 -skew-x-12 bg-night/75 p-0.5">
          <div className="h-full" style={{ width: `${hud.charge * 100}%`, background: hud.charge >= 1 ? '#ffe11a' : '#19d3ff' }} />
        </div>
      )}

      <div className={`absolute ${touch ? 'safe-l left-24 top-[10.5rem] w-32 sm:left-28 sm:top-[4.5rem] sm:w-40 short:left-[6.25rem] short:top-[4.25rem] short:w-32' : 'bottom-4 left-3 w-40 sm:bottom-6 sm:left-6 sm:w-64'} ${dim}`}>
        <p className={`display ink num ${touch ? 'text-3xl' : 'text-5xl sm:text-7xl short:text-5xl'}`}>{hud.kmh}<span className={`ml-1.5 ${touch ? 'text-base' : 'text-lg sm:text-2xl'}`}>km/h</span></p>
        <div className="mt-1 flex items-center gap-2">
          <Zap size={20} className={hud.boosting ? 'text-sun' : 'text-volt'} fill="currentColor" />
          <div className="h-4 flex-1 -skew-x-12 bg-night/75 p-0.5 sm:h-5" role="meter" aria-label="Boost" aria-valuenow={Math.round(hud.boost)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full" style={{ width: `${hud.boost}%`, background: wild ? 'linear-gradient(90deg,#ff6a1a,#ffe11a)' : 'linear-gradient(90deg,#1577ff,#19d3ff)' }} />
          </div>
        </div>
      </div>

      <div className={`absolute ${touch ? 'safe-l left-2 top-[10.5rem] h-[38vh] sm:left-5 sm:top-[4.5rem] sm:h-[44vh] short:bottom-[8.75rem] short:left-2 short:top-[4.25rem] short:h-auto' : 'bottom-36 left-4 top-28 max-h-[30rem] sm:bottom-40 sm:left-7 short:bottom-28 short:top-20'} ${dim}`}>
        <RaceLine hud={hud} touch={touch} />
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

function ThumbStick({ onSteer, hint, glow }) {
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
      <div ref={base} className={`stick ${glow ? 'glow' : ''} safe-l safe-b absolute bottom-6 left-8 grid size-32 place-items-center rounded-full short:bottom-4 short:size-28`} data-on={on}>
        <ArrowLeft size={24} className="absolute left-2" /><ArrowRight size={24} className="absolute right-2" />
        <div ref={knob} className="knob size-14 rounded-full" />
        {hint && !on && <p className="ink absolute -top-8 whitespace-nowrap text-sm font-bold short:left-full short:top-auto short:ml-3">Drag to steer</p>}
      </div>
    </div>
  )
}

function TouchControls({ hud, lesson, onPress, onSteer }) {
  const act = hud.letGo ? 'Release' : hud.star ? 'Hold' : hud.air ? 'Trick' : 'Jump'
  useEffect(() => {
    if (hud.letGo) navigator.vibrate?.(40)
  }, [hud.letGo])
  return (
    <div className="pointer-events-none absolute inset-0">
      <ThumbStick onSteer={onSteer} hint={lesson === 'steer'} glow={lesson === 'steer' || (lesson === 'trick' && hud.air)} />
      <div className="safe-r safe-b absolute bottom-6 right-5 flex items-end gap-4 short:bottom-4">
        <TouchButton name="boost" label="Boost" on={hud.cruise} onPress={onPress} className="display size-20 text-base uppercase"><span className="grid place-items-center gap-0.5"><Zap size={26} fill="currentColor" />Boost</span></TouchButton>
        <div className="relative">
          {lesson === 'jump' && <p className="ink absolute -top-8 right-0 whitespace-nowrap text-sm font-bold">Hold and release to jump</p>}
          <TouchButton name="jump" label="Jump, grab or signature trick" onPress={onPress} className={`display size-30 text-2xl uppercase ${hud.air ? 'touch-trick' : ''} ${lesson === 'jump' || (lesson === 'trick' && hud.air) ? 'glow' : ''}`}>
            <span className="grid place-items-center gap-0.5">{hud.air ? <Sparkles size={30} /> : <ArrowBigUp size={34} fill="currentColor" />}{act}</span>
          </TouchButton>
        </div>
      </div>
    </div>
  )
}

const MEDALS = ['linear-gradient(160deg,#fffbd0,#ffd021 45%,#c27a06)', 'linear-gradient(160deg,#ffffff,#c9d6ee 45%,#7888ad)', 'linear-gradient(160deg,#ffe2c4,#e08a48 45%,#8a4418)', 'linear-gradient(160deg,#8a5a34,#6b3d1c)']

function Podium({ results, pay, bank, ad, onAgain, onMenu, onShop, onDouble }) {
  const offer = ad.state === 'ready' && pay && !pay.doubled && earned(pay) > 0
  const next = ANIMALS.find((a) => locked(a, bank) && a.price <= bank.gold)
  const me = results.find((r) => r.me)
  const head = ['First Place', 'Second Place', 'Third Place', 'Fourth Place'][me.place - 1]
  return (
    <div className="pointer-events-none absolute inset-0 flex items-end justify-center p-3 beside:items-center beside:justify-end beside:px-8 beside:py-4 short:p-2">
      <section className="results pointer-events-auto max-h-full w-full max-w-md short:max-w-[21rem] overflow-y-auto rounded-xl bg-night/90" aria-label="Race results">
        <div className="h-1.5" style={{ background: MEDALS[me.place - 1] }} />
        <div className="p-4 sm:p-5 short:p-2.5">
          <h2 className="display text-3xl uppercase text-sun sm:text-[2.75rem] short:flex short:items-center short:justify-between short:text-xl">{head}<span className="num hidden font-body text-xs font-normal normal-case text-[#f0dcc0] short:inline">Best combo <strong className="text-ice">{me.best.toLocaleString('en-US')}</strong></span></h2>
          <ol className="num mt-3 grid gap-1.5 short:mt-1.5 short:gap-1">
            {results.map((r, i) => (
              <li key={r.id} className={`result flex items-center gap-3 rounded-lg p-1.5 pr-3 sm:pr-4 short:p-0.5 short:pr-3 ${r.me ? 'bg-[#7a4520] ring-2 ring-sun' : 'bg-dusk/70'}`} style={{ animationDelay: `${2.6 + i * 0.12}s` }}>
                <span className={`display grid size-9 shrink-0 place-items-center rounded-md text-2xl sm:size-12 sm:text-3xl short:size-8 short:text-xl ${r.place < 4 ? 'text-night' : 'text-ice'}`} style={{ background: MEDALS[r.place - 1] }}>
                  <span className="sr-only">{ordinal(r.place)}</span><span aria-hidden="true">{r.place}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="display flex items-center gap-2 text-xl uppercase sm:text-2xl short:text-lg" style={{ color: r.color }}>
                    {r.name}{r.place === 1 && <Trophy size={18} className="text-sun" aria-hidden="true" />}{r.me && <span className="font-body text-sm not-italic normal-case text-ice">You</span>}
                  </span>
                  <span className="block text-sm text-[#f0dcc0] short:text-[11px] short:leading-3.5">{r.score.toLocaleString('en-US')} trick points</span>
                </span>
                <span className="text-right text-lg font-bold sm:text-xl">{i ? `+${Math.max(0, r.time - results[0].time).toFixed(2)}` : fmtTime(r.time)}</span>
              </li>
            ))}
          </ol>
          <p className="mt-3 flex justify-between text-sm text-[#f0dcc0] sm:mt-4 sm:text-base short:hidden"><span>Best combo</span><strong className="num text-ice">{me.best.toLocaleString('en-US')}</strong></p>
          {pay && (
            <div className="mt-2 flex items-center justify-between gap-3 rounded-lg bg-dusk/70 px-3 py-2 short:mt-1.5 short:py-1">
              <p className="num text-xs leading-snug text-[#f0dcc0] sm:text-sm short:text-xs">
                <span className="display block text-lg uppercase text-ice short:text-base">Gold earned</span>
                Prize {pay.prize} · Coins {pay.coins} · Tricks {pay.style}
                {(pay.boost > 1 || pay.doubled) && <strong className="block text-[#a8e06a]">{[pay.boost > 1 && `${pay.boost}x gold boost`, pay.doubled && '2x from the ad'].filter(Boolean).join(' · ')}</strong>}
              </p>
              <p className="display num flex items-center gap-1.5 text-3xl text-sun short:text-2xl">+{(earned(pay) * (pay.doubled ? 2 : 1)).toLocaleString('en-US')}<Coin /></p>
            </div>
          )}
          {next && <button type="button" onClick={onShop} className="cta display mt-2 flex w-full items-center justify-center gap-2 bg-sun py-2 text-xl uppercase text-night hover:bg-ice short:py-1 short:text-base"><Store size={20} />{next.name} is available</button>}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:mt-4 short:mt-2">
            {offer && <button type="button" onClick={onDouble} className="cta display flex items-center justify-center gap-2 bg-flare px-4 py-3 text-left text-lg uppercase text-white hover:bg-hot sm:text-xl short:py-1 short:text-base short:leading-[1.05]"><Video size={20} className="shrink-0" aria-hidden="true" />Watch Ad for 2x Coins</button>}
            <button type="button" onClick={onAgain} className="cta display flex items-center justify-center gap-2 whitespace-nowrap bg-flare py-3 text-lg uppercase text-white hover:bg-hot sm:text-xl short:py-2 short:text-base"><RotateCcw size={18} />Race Again</button>
            <button type="button" onClick={onMenu} className={`${offer ? 'col-span-2' : ''} cta display flex items-center justify-center gap-2 whitespace-nowrap bg-[#6b3d1c] py-3 text-lg uppercase text-ice hover:bg-[#85502a] sm:text-xl short:py-2 short:text-base`}><Users size={18} />Main Menu</button>
          </div>
        </div>
      </section>
    </div>
  )
}

/* phones: the whole screen, locked sideways. Where the browser cannot do this (iPhone), wide.js turns the picture instead.
   Game sites have their own full screen button and turn the phone themselves. */
async function wideScreen() {
  if (PORTAL) return
  try {
    /* the page around the frame goes full screen, so that it can keep turning the frame */
    const page = inFrame ? window.parent : window
    if (!page.document.fullscreenElement) await page.document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    await page.screen.orientation.lock('landscape')
  } catch {
    /* not supported here */
  }
}

export default function App() {
  const host = useRef(null)
  const game = useRef(null)
  const popKey = useRef(0)
  const [ready, setReady] = useState(false)
  const [load, setLoad] = useState(0)
  const [bank, setBank] = useState(loadBank)
  const purse = useRef(bank)
  const [shop, setShop] = useState(null)
  const [pay, setPay] = useState(null)
  const ad = useSyncExternalStore(onAdState, adState)
  const [adOn, setAdOn] = useState('')
  const [wheel, setWheel] = useState(false)
  const [turn, setTurn] = useState(null)
  const [phase, setPhase] = useState('menu')
  const [selected, setSelected] = useState(0)
  const [hud, setHud] = useState(EMPTY_HUD)
  const [pops, setPops] = useState([])
  const [results, setResults] = useState(null)
  const [volume, setVolume] = useState(() => heard())
  const [paused, setPaused] = useState(false)
  const [guide, setGuide] = useState(false)
  const [learning, setLearning] = useState(() => !hasLearned() && !bank.gold && !bank.owned.length)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [touch, setTouch] = useState(() => window.matchMedia('(pointer: coarse)').matches)

  useEffect(() => {
    const timers = new Set()
    const cb = {
      onPhase: setPhase,
      onTrouble: (stopped) => {
        if (stopped) setError(`The graphics of this device stopped. Close other apps and tabs, then reload. (${CHIP || 'unknown chip'})`)
        else setNote(`This device has trouble drawing the game. Try updating your browser. (${CHIP || 'unknown chip'})`)
      },
      onHud: setHud,
      onResults: setResults,
      onPay: (race) => {
        const p = { ...race, boost: boostOf(purse.current) }
        setPay(p)
        setBank((b) => ({ ...b, gold: b.gold + earned(p) }))
        holdOn()
      },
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
    const boot = setTimeout(async () => {
      try {
        game.current = new Game(host.current, cb)
        if (await game.current.build(setLoad)) setReady(true)
      } catch (e) {
        console.error(e)
        if (game.current?.lost || (CHIP && LEVEL < 2 && lowerGraphics())) return
        setError(`This game needs WebGL 2. Update your browser or turn on hardware acceleration in its settings, then reload. (${CHIP || 'no WebGL 2'})`)
      }
    }, 50)
    return () => {
      clearTimeout(boot)
      timers.forEach(clearTimeout)
      game.current?.dispose()
      game.current = null
    }
  }, [])

  useEffect(() => {
    purse.current = bank
    keepBank(bank)
    if (ready) game.current?.outfit(bank)
  }, [bank, ready])

  /* the game is open twice, or comes back after a long sleep: the newest save counts */
  useEffect(() => {
    const sync = (e) => {
      if (document.hidden || (e.type === 'storage' && e.key !== SAVE) || !savedBank()) return
      const b = loadBank()
      if (JSON.stringify(b) !== JSON.stringify(purse.current)) setBank(b)
    }
    window.addEventListener('storage', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.removeEventListener('storage', sync)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  const open = !locked(ANIMALS[selected], bank)

  /* ---- ads and the daily wheel ---- */
  useEffect(() => { if (ready) loadAds() }, [ready])
  useEffect(() => { sound.setMuted(ad.mute) }, [ad.mute])
  useEffect(() => { tellPlaying((phase === 'countdown' || phase === 'race') && !paused) }, [phase, paused])

  /* one ad at a time; the screen is covered until the site answers. True only after a whole ad. */
  const asking = useRef(false)
  const watch = useCallback(async () => {
    if (asking.current) return false
    asking.current = true
    document.activeElement?.blur?.()
    setNote('')
    setAdOn('asking')
    const how = await watchAd(() => {
      sound.hush(true)
      setAdOn('playing')
    })
    sound.hush(false)
    asking.current = false
    setAdOn('')
    if (how === 'done') return true
    const why = how === 'adblock' ? 'An ad blocker is on, so there is no ad and no reward.' : 'No ad is available right now. Please try again later.'
    setNote(why)
    setTimeout(() => setNote((n) => (n === why ? '' : n)), 5000)
    return false
  }, [])
  /* Before a race or after a pause the site may show an ad first. Without such ads the game goes on in the same click. */
  const afterBreak = useCallback(async (go) => {
    if (!hasBreaks()) return go()
    if (asking.current) return
    asking.current = true
    setAdOn('waiting')
    await takeBreak(() => {
      sound.hush(true)
      setAdOn('playing')
    })
    sound.hush(false)
    asking.current = false
    setAdOn('')
    go()
  }, [])
  useEffect(() => {
    if (!adOn) return
    const stop = (e) => { e.preventDefault(); e.stopPropagation() }
    window.addEventListener('keydown', stop, true)
    return () => window.removeEventListener('keydown', stop, true)
  }, [adOn])

  const turning = useRef(false)
  const spin = useCallback(async (free) => {
    sound.init()
    const left = () => { const u = usedToday(purse.current); return free ? !u.spun : u.respins < RESPINS }
    if (turning.current || !left()) return
    turning.current = true
    if (!free && !(await watch())) {
      turning.current = false
      return
    }
    const prize = drawPrize()
    const t = Date.now()
    const goods = GOODS.filter((g) => g.rank === 'common' && !purse.current.owned.includes(g.id))
    const item = prize.id === 'item' ? goods[Math.floor(Math.random() * goods.length)] : null
    const gold = prize.gold || (prize.id === 'item' && !item ? 500 : 0)
    const places = SLICES.flatMap((id, i) => (id === prize.id ? i : []))
    sound.click()
    holdOn()
    setBank((b) => {
      const u = usedToday(b, t)
      const x = `x${prize.boost}`
      return {
        ...b, ...u, ...(free ? { spun: 1 } : { respins: u.respins + 1 }), gold: b.gold + gold,
        ...(item && !b.owned.includes(item.id) ? { owned: [...b.owned, item.id], ...(b[item.kind] ? {} : { [item.kind]: item.id }) } : {}),
        ...(prize.boost ? { [x]: Math.max(b[x], t) + HOURS_24 } : {}),
      }
    })
    setTurn({ prize, item, gold, free, slice: places[Math.floor(Math.random() * places.length)], off: (Math.random() - 0.5) * SLICE * 0.7, done: false })
  }, [watch])
  const stopped = useCallback(() => {
    turning.current = false
    sound.buy()
    setTurn((q) => q && { ...q, done: true })
  }, [])
  const openWheel = useCallback(() => {
    sound.init()
    sound.click()
    setTurn(null)
    setWheel(true)
  }, [])
  const closeWheel = useCallback(() => {
    if (turning.current) return
    sound.click()
    setNote('')
    setWheel(false)
  }, [])
  /* it opens by itself once when a free spin waits, but never before the first race */
  const offered = useRef(0)
  useEffect(() => {
    const today = dayOf(Date.now())
    if (!ready || phase !== 'menu' || shop || learning || offered.current === today || usedToday(purse.current).spun) return
    offered.current = today
    setTurn(null)
    setWheel(true)
  }, [ready, phase, shop, learning])

  const adItem = useCallback(async (id) => {
    sound.init()
    const good = GOODS.find((g) => g.id === id && g.rank === 'common')
    if (!good || purse.current.owned.includes(id) || usedToday(purse.current).unlocks >= AD_ITEMS || !(await watch())) return
    sound.buy()
    holdOn()
    setBank((b) => {
      const u = usedToday(b)
      return b.owned.includes(id) ? b : { ...b, ...u, unlocks: u.unlocks + 1, owned: [...b.owned, id], [good.kind]: id }
    })
  }, [watch])

  const double = useCallback(async () => {
    if (!pay || pay.doubled || !(await watch())) return
    sound.buy()
    holdOn()
    setPay({ ...pay, doubled: true })
    setBank((b) => ({ ...b, gold: b.gold + earned(pay) }))
  }, [pay, watch])

  const buy = useCallback((id) => {
    sound.init()
    const set = BUNDLES.find((g) => g.id === id)
    if (set) {
      if (!missing(set, bank.owned).length) return
      if (bank.gold < bundlePrice(set, bank.owned)) return sound.deny()
      sound.buy()
      holdOn()
      return setBank((b) => {
        const cost = bundlePrice(set, b.owned)
        return !cost || b.gold < cost ? b : { ...b, gold: b.gold - cost, owned: [...b.owned, ...missing(set, b.owned).map((g) => g.id)], ...bundleLook(set) }
      })
    }
    const price = priceOf(id)
    const good = GOODS.find((g) => g.id === id)
    if (bank.owned.includes(id) || (good && !onSale(good))) return
    if (bank.gold < price) return sound.deny()
    sound.buy()
    holdOn()
    /* what can be worn is put on at once */
    const kind = good?.kind
    setBank((b) => (b.owned.includes(id) || b.gold < price ? b : { ...b, gold: b.gold - price, owned: [...b.owned, id], ...(WORN.includes(kind) ? { [kind]: id } : {}) }))
  }, [bank])

  const wear = useCallback((kind, id) => {
    sound.click()
    const set = kind === 'bundle' && BUNDLES.find((g) => g.id === id)
    /* a whole bundle is worn or taken off at once */
    setBank((b) => (set ? { ...b, ...bundleLook(set) } : kind === 'bundle' ? { ...b, ...Object.fromEntries(WORN.map((k) => [k, ''])) } : { ...b, [kind]: id }))
    game.current?.tryOn(null)
  }, [])

  const choose = useCallback((i) => {
    sound.init()
    sound.click()
    setSelected(i)
    game.current?.select(i)
  }, [])

  /* walk to a counter of the shop and look at one thing there; no counter means leaving */
  const sliding = useRef(null)
  const pick = useRef(null)
  /* a pull on the picture turns the ring of podiums: the animal in the middle is the chosen one */
  useEffect(() => {
    pick.current = { selected, choose, only: shop?.kind === 'animals' }
  }, [selected, choose, shop])
  useEffect(() => {
    if (!ready || phase !== 'menu') return
    const many = ANIMALS.length
    const at = (i) => ((i % many) + many) % many
    const down = (e) => {
      if (sliding.current || (e.pointerType === 'mouse' && e.button) || e.target.closest?.('button, input, a, .bare, .slab')) return
      sliding.current = { id: e.pointerId, x: e.clientX, t: performance.now(), from: pick.current.selected, step: 0 }
    }
    const go = (d, step) => {
      const i = at(d.from + step)
      if (step === d.step || (pick.current.only && !ANIMALS[i].price)) return
      d.step = step
      choose(i)
    }
    const move = (e) => {
      const d = sliding.current
      if (d?.id !== e.pointerId) return
      const px = e.clientX - d.x
      if (!d.on && Math.abs(px) < 8) return
      d.on = true
      document.body.style.cursor = 'grabbing'
      const pull = clamp(-px / game.current.slotPx, -4, 4)
      go(d, Math.round(pull))
      game.current.slide(pull - d.step)
    }
    const up = (e) => {
      const d = sliding.current
      if (d?.id !== e.pointerId) return
      sliding.current = null
      document.body.style.cursor = ''
      const px = e.clientX - d.x
      /* a short quick flick is enough for the next one */
      if (e.type === 'pointerup' && d.on && !d.step && Math.abs(px) > 24 && performance.now() - d.t < 450) go(d, px < 0 ? 1 : -1)
      game.current?.slide()
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    return () => {
      sliding.current = null
      document.body.style.cursor = ''
      game.current?.slide()
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
    }
  }, [ready, phase, choose])

  const before = useRef(0)
  const visit = useCallback((kind, id) => {
    sound.init()
    sound.click()
    if (!shop) before.current = selected
    if (kind !== 'animals' && selected !== before.current && locked(ANIMALS[selected], bank)) {
      setSelected(before.current)
      game.current?.select(before.current)
    }
    if (!kind) {
      setShop(null)
      return game.current?.tryOn(null)
    }
    const at = id || bank[kind] || goodsAt(kind, bank.owned)[0].id
    const set = BUNDLES.find((g) => g.id === at)
    const shown = GOODS.find((g) => g.id === at)
    setShop({ kind, id: at })
    game.current?.tryOn(set ? { bundle: at, ...bundleLook(set) } : WORN.includes(shown?.kind) ? { [shown.kind]: at } : null)
    if (kind === 'animals' && !ANIMALS[selected].price) {
      const i = Math.max(0, ANIMALS.findIndex((a) => locked(a, bank)))
      const to = ANIMALS[i].price ? i : ANIMALS.findIndex((a) => a.price)
      setSelected(to)
      game.current?.select(to)
    }
  }, [bank, selected, shop])

  const start = useCallback(() => {
    if (!open) return sound.deny()
    sound.init()
    sound.click()
    document.activeElement?.blur?.()
    if (touch) wideScreen()
    afterBreak(() => {
      setPops([])
      setResults(null)
      setPaused(false)
      setGuide(false)
      setHud(EMPTY_HUD)
      setPay(null)
      setShop(null)
      game.current?.startRace(selected)
    })
  }, [selected, touch, open, afterBreak])

  const learned = useCallback(() => {
    setLearning(false)
    try { localStorage.setItem(LEARNED, '1') } catch { /* asked again next time */ }
  }, [])
  useEffect(() => {
    if (phase === 'podium') learned()
  }, [phase, learned])
  const lesson = learning && !paused && (phase === 'countdown' || phase === 'race') ? hud.lesson : ''

  const show = useCallback((m) => game.current?.preview(m), [])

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

  const resume = useCallback(() => {
    sound.init()
    afterBreak(() => pause(false))
  }, [afterBreak, pause])

  /* music and effects each have a volume and an off switch; sliding to zero is the same as off */
  const audio = useMemo(() => ({
    value: volume,
    set(name, v) {
      sound.init()
      sound.setLevel(name, v || sound.level[name], v > 0)
      setVolume(heard())
      if (name === 'sfx') sound.click()
    },
    toggle(name) {
      sound.init()
      /* after a slide down to nothing, On brings back a volume one can hear */
      const on = !sound.on[name]
      sound.setLevel(name, on && sound.level[name] < 0.2 ? LOUD[name] : sound.level[name], on)
      setVolume(heard())
      if (name === 'sfx') sound.click()
    },
  }), [volume])

  const racing = phase === 'countdown' || phase === 'race' || phase === 'finish'

  useEffect(() => {
    const onDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.target.type === 'range' && e.code.startsWith('Arrow')) return
      /* on a game site the page around the game must not scroll */
      if (e.code === 'ArrowUp' || e.code === 'ArrowDown') e.preventDefault()
      if (e.code === 'KeyM' && !e.repeat) return audio.toggle('sfx')
      if (e.code === 'KeyN' && !e.repeat) return audio.toggle('music')
      if (!ready) return
      if (phase === 'menu' && wheel) {
        if (e.code === 'Escape' && !e.repeat) closeWheel()
        return
      }
      if (phase === 'menu' && shop) {
        if (e.code === 'Escape' && !e.repeat) visit(null)
        return
      }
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
      if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) return paused ? resume() : pause(true)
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
  }, [ready, phase, racing, paused, selected, shop, wheel, closeWheel, choose, start, visit, pause, resume, audio])

  const press = useCallback((name, down) => game.current?.press(name, down), [])
  const steer = useCallback((x, y) => game.current?.steer(x, y), [])

  /* the first finger on the screen brings up the touch controls */
  useEffect(() => {
    const onTouch = (e) => { if (e.pointerType === 'touch') setTouch(true) }
    /* the first touch or click anywhere starts the menu music */
    const onLift = () => sound.init()
    window.addEventListener('pointerdown', onTouch, true)
    window.addEventListener('pointerup', onLift, true)
    return () => {
      window.removeEventListener('pointerdown', onTouch, true)
      window.removeEventListener('pointerup', onLift, true)
    }
  }, [])

  return (
    <main className="relative h-full w-full overflow-hidden">
      <div ref={host} className={`absolute inset-0 ${ready && phase === 'menu' ? 'cursor-grab' : ''}`} />

      {!ready && !error && <p role="status" className="display absolute inset-0 flex flex-col items-center justify-center gap-4 text-3xl text-ice">Loading
        <span className="block h-3 w-64 -skew-x-12 bg-dusk p-0.5" aria-hidden="true"><span className="block h-full bg-sun transition-[width] duration-200" style={{ width: `${load * 100}%` }} /></span>
      </p>}

      {ready && phase === 'menu' && !error && <SelectScreen selected={selected} onSelect={choose} onShow={show} onStart={start} audio={audio} bank={bank} onBuy={buy} shop={shop} onShop={visit} onUse={wear} onWheel={learning ? null : openWheel} ad={ad} onAdItem={adItem} />}
      {ready && phase === 'menu' && wheel && !error && <DailySpin bank={bank} ad={ad} turn={turn} onSpin={spin} onStop={stopped} onClose={closeWheel} />}

      {racing && (
        <>
          <Hud hud={hud} pops={pops} phase={phase} touch={touch} animal={ANIMALS[selected]} lesson={lesson} onSkip={learned} />
          {touch && <TouchControls hud={hud} lesson={lesson} onPress={press} onSteer={steer} />}
          <div className="safe-l pointer-events-none absolute left-3 top-3 flex flex-col gap-2 sm:flex-row sm:left-6 sm:top-5">
            <IconButton onClick={() => (paused ? resume() : pause(true))} label="Pause">{paused ? <Play size={20} /> : <Pause size={20} />}</IconButton>
            <SoundButtons key={paused} audio={audio} size={20} />
            <span className={`hidden gap-2 lg:flex`}>
              <IconButton onClick={() => setGuide((g) => !g)} label="Show controls"><HelpCircle size={20} /></IconButton>
              <IconButton onClick={() => setTouch((t) => !t)} label="Toggle touch buttons"><Gamepad2 size={20} /></IconButton>
            </span>
          </div>
          {guide && !paused && (
            <div className={`slab absolute left-1/2 hidden -translate-x-1/2 px-8 py-4 sm:block short:bottom-10 short:px-6 short:py-1.5 ${touch ? 'bottom-52' : 'bottom-6'}`}><ControlsGuide touch={touch} /></div>
          )}
          {paused && (
            <div className="absolute inset-0 grid place-items-center overflow-y-auto bg-night/75 p-4 short:p-2">
              <div className="flex flex-col items-center gap-6 short:gap-3">
                <h2 className="display text-6xl uppercase text-sun short:text-3xl">Paused</h2>
                <ControlsGuide touch={touch} />
                <div className="flex flex-wrap justify-center gap-x-8 gap-y-3">
                  <Volume label="Music" value={audio.value.music} onChange={(v) => audio.set('music', v)} />
                  <Volume label="Sounds" value={audio.value.sfx} onChange={(v) => audio.set('sfx', v)} />
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  <button type="button" onClick={resume} className="cta display flex items-center gap-2.5 bg-flare px-8 py-2.5 text-2xl uppercase text-white hover:bg-hot"><Play size={22} />Resume</button>
                  <button type="button" onClick={start} className="cta display flex items-center gap-2.5 bg-[#6b3d1c] px-8 py-2.5 text-2xl uppercase hover:bg-[#85502a]"><RotateCcw size={22} />Restart</button>
                  <button type="button" onClick={menu} className="cta display flex items-center gap-2.5 bg-[#6b3d1c] px-8 py-2.5 text-2xl uppercase hover:bg-[#85502a]"><Users size={22} />Main Menu</button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {phase === 'podium' && results && <Podium results={results} pay={pay} bank={bank} ad={ad} onDouble={double} onAgain={start} onMenu={menu} onShop={() => { menu(); visit('animals') }} />}

      {adOn && (
        <div className={`absolute inset-0 z-30 grid place-items-center ${adOn === 'waiting' ? '' : 'bg-night/90'}`} role="status">
          <p className="display text-3xl uppercase short:text-2xl">{{ asking: 'Loading the ad', playing: testAd ? 'Test ad, 3 seconds' : 'Ad playing' }[adOn]}</p>
        </div>
      )}
      {note && !error && <button type="button" onClick={() => setNote('')} className="absolute inset-x-4 top-20 z-20 mx-auto max-w-lg rounded-lg bg-night/90 p-3 text-center text-sm text-ice">{note} <strong>OK</strong></button>}
      {error && <p className="absolute inset-0 grid place-items-center p-8 text-center text-xl">{error}</p>}
    </main>
  )
}
