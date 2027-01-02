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
| Signature trick, off a ramp or a full jump | Hold Space, Shift or E with an arrow key. Release before landing |
| Boost | Shift or E |
| Pause, sounds on/off, music on/off | P or Esc, M, N |

On a phone, hold it sideways. Drag the left side of the screen to steer. Jump and Boost are on the right. Off a ramp or a full jump, hold the big button for a signature trick; the stick is not needed for it. A small hop is only high enough for a grab.

Each signature trick has its own arrow. Land all four arrows to light the first letter of W-I-L-D, then all four again for the next one; the fire grows with every arrow. Every ring you ride through also lights one arrow. All four letters start Wild Boost for 10 seconds and unlock the animal's Wild Finisher: hold the trick button on your next jump to perform it. The three rivals earn Wild Boost by the same rules and use their own Finisher, one rival at a time. They never wait for the player: each keeps its own pace, and only pushes harder when it is behind. The numbers are in `RIVAL` in `src/App.jsx`. The landing sends out a shockwave that slows a rider on the ground within 40 m: jump over it, or be in Wild Boost.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Runs the game while you work on it |
| `npm run build` | Builds the website into `dist` |
| `npm run preview` | Opens the built website |
| `npm run release` | Makes the zip files for Poki, GameDistribution and CrazyGames in `release` |

## Folders

- `src/App.jsx`: the game, the menus and the Gold Shop
- `src/ads.js`: the ads and play signals of Poki, GameDistribution and CrazyGames. The plain website has no ads
- `src/wide.js`: keeps the game sideways on phones and tablets
- `src/prizes.webp`: pictures of the common items and bundles for the Daily Spin, taken from the game
- `src/music`: put your own songs here, see the `README.txt` inside
- `src/voices`: four sounds for each animal. 1 is for a grab, 2 and 3 for signature tricks, 4 for the third trick of a combo and for going wild
- `scripts/release.mjs`: builds the zip files
- `.env.gamedistribution`: paste the GameDistribution Game ID here, otherwise its zip is skipped

## Sales, tickets and graphics

- Holidays and special days: 15 to 25% off everything in the Gold Shop. The list is `HOLIDAYS` in `src/App.jsx`; the Lunar New Year dates in `LUNAR` run until 2032.
- 1.1, 2.2 and so on up to 12.12: 5 to 10% off.
- Daily Spin: a ticket takes 10 to 15% off one purchase. Players can hold one at a time and cannot use it during a sale; it stays until they do. The bundle and the four common items on the wheel change every Monday.
- Graphics: the gear on the menu offers Auto, High, Medium and Low. If High is too much for a device, the game goes back to Auto by itself.

## Good to know

- Gold, animals and items are saved in the player's browser. Clearing the browser data removes them.
- The save still uses the old name `wildbeast-tricky`. Do not change it, or players will lose their gold and items.

Made with React, Three.js, Tailwind CSS and Vite. The licenses are in `public/licenses.txt`.
