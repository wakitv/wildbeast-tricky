import './index.css'
import { handheld, holdWide, inFrame } from './wide.js'

/* CrazyGames asks the player to turn the phone by itself and wants no such logic in the game */
if (handheld && !inFrame && !import.meta.env.MODE.startsWith('crazygames')) holdWide()
else import('./start.jsx')
