# Wildbeast Mountainboard

A 3D downhill trick racer for the browser, set in the Philippines. Nine wild animals race giant mountainboards down the slopes of Mayon, on PC, tablet and phone.

## Play it on your computer

You need [Node.js](https://nodejs.org) 20.19 or newer (22.12 or newer on version 22).

```
npm install
npm run dev
```

The game opens in your browser.

## Controls

| Action | Keyboard |
|---|---|
| Steer, spin in the air | Left / Right or A / D |
| Boost and brake, flips in the air | Up / Down or W / S |
| Jump | Hold Space, then release |
| Grab in the air | Tap Space |
| Signature trick in the air | Hold Space, Shift or E with an arrow key. Release before landing |
| Boost | Shift or E |
| Pause, sound, music | P or Esc, M, N |

On a phone, hold it sideways. Drag the left side of the screen to steer. Jump and Boost are on the right.

Land four different signature tricks to light up W-I-L-D.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the game while you work on it |
| `npm run build` | Builds the website into `dist` |
| `npm run preview` | Opens the built website |
| `npm run release` | Makes the zip files for itch.io and CrazyGames in `release` |

## Folders

- `src/App.jsx`: the game, the menus and the Gold Shop
- `src/ads.js`: rewarded ads, used only in the full CrazyGames version
- `src/wide.js`: keeps the game sideways on phones and tablets
- `src/music`: put your own songs here, see the `README.txt` inside
- `scripts/release.mjs`: builds the zip files

## Good to know

- Gold, animals and items are saved in the player's browser. Clearing the browser data removes them.
- The save still uses the old name `wildbeast-tricky`. Do not change it, or players will lose their gold and items.

Made with React, Three.js, Tailwind CSS and Vite. The licenses are in `public/licenses.txt`.
