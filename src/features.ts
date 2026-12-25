// Feature names in the tradition of 1980s Japanese hi-fi and boombox marketing. Used for tooltips and in the manual.
export const FN = {
  level: [
    'AUTO LEVEL MATCH',
    "Evens out loud and quiet tunes so the volume stays about the same from one to the next. The player reads the tune's level, lifts or lowers the sound slowly, and a soft limiter catches peaks. The gain is remembered for each tune.",
  ],
  stereo: [
    'STEREO ENHANCE',
    'Widens the stereo image for headphones. On two-SID tunes it also spreads SID 1 to the left and SID 2 to the right. Noise and bass voices stay centred.',
  ],
  infinite: [
    'INFINITE PLAY',
    'Keeps choosing random tunes, one after another. Plays the queue first, then draws from whatever the browser shows: the search, the star filter or the open folder.',
  ],
  loopfade: ['AUTO LOOP FADE', 'Finds where a tune loops and fades it out at the end of the last whole loop before the time limit.'],
  dice: ['LUCKY DICE', 'Loads and plays a random tune.'],
  memory: [
    'MY FAVORITE MEMORY',
    'Saves the tune to your favorites, or removes it. The key springs back and its lamp stays green while the tune is saved. The star key in the library shows only the saved ones.',
  ],
  share: ['SHARE LINK SEND', 'Copies a link that opens this tune.'],
  eject: ['EJECT LIBRARY ACCESS', 'Opens the HVSC tune library.'],
  allentry: ['ONE TOUCH ALL ENTRY', 'Adds every tune in the list to the playlist.'],
  queue: ['PLAYLIST MEMORY PROGRAM', 'Keeps the tunes you add and plays them in order.'],
  cue: ['HIGH SPEED CUE', 'Hold to wind forward or back at double speed.'],
  subtune: ['SUB TUNE SELECT', 'Steps to the previous or next sub-tune of the loaded SID. The display only shows the number. Keyboard: [ and ].'],
  tape: ['TAPE POSITION FADER', 'Drag to move within the tune.'],
  counter: [
    'TAPE COUNTER',
    'Minutes and seconds into the tune on four wheels, like the counter of a Datassette. It follows the tape position fader and cannot be reset. The prototype finish shows the time in the display above instead.',
  ],
  tone: [
    '3 BAND TONE CONTROL',
    'Bass, mid and treble. Tap or click the name (or right-click, or long-press the knob) for frequency and Q; double-click or double-tap the knob to reset.',
  ],
  chip: ['VINTAGE CHIP SELECT', 'Chooses the SID chip model: the warm 6581 or the clean 8580.'],
  wheel: ['VISUAL EFFECT WHEEL', 'Moves through the visual presets. Each one is loaded from the built-in drive.'],
  crt: ['CRT SOFT START', 'The picture tube warms up and shuts down gently, and waits for the lid.'],
  handle: ['ONE ACTION CARRY HANDLE', 'Opens or folds the case. Music keeps playing.'],
  pocket: ['POCKET PLAY SYSTEM', 'Keeps playing with the screen off, with controls on the lock screen.'],
  timer: ['AUTO TIME SET', 'How long a tune plays when its length is not known.'],
  scrobble: [
    'SCROBBLE LINK',
    'Sends what you play to your Last.fm profile: now playing at once, a scrobble after half the tune or four minutes. Connect or disconnect with the LAST.FM key; it stays pushed in while linked.',
  ],
  click: [
    'FEATHER TOUCH CLICK',
    'Mechanical key sounds, and the disk drive that loads each new visual effect. OFF is silent. SOFT is quiet, and mostly silent while music plays. FULL adds more.',
  ],
  sleep: [
    'GOOD NIGHT AUTO STOP',
    'Stops the music after 30 or 60 minutes. The sound fades during the last minute, and the lever returns to OFF. Moving the lever starts the time again.',
  ],
  core: [
    'ENHANCED SOUND',
    'Plays through reSIDfp, the SID emulation closest to the real chip, instead of the lighter SIDLite. It uses several times more processor. If it starts to stutter, the player drops back to SIDLite by itself, and to the plain JavaScript emulation if nothing else starts. The status window shows which one is playing. The tune carries on from where it was.',
  ],
  clock: [
    'STATUS WINDOW',
    'Top row: the clock the tune was written for, PAL (50 Hz) or NTSC (60 Hz). The tune plays at that speed; when it does not say, neither lights and PAL is used. Bottom row: the SID emulation in use. LITE is the normal one, RESID is ENHANCED SOUND, and JS is the fallback when neither of the others starts.',
  ],
  voice: [
    'VOICE MUTING SWITCH',
    'A round button under each voice meter. Push it in to cut the voice, on both chips of a two-SID tune; let it up to hear the voice again. A cut voice shows a dark meter with the needle against its stop, below zero, and dark waveform shapes. The setting stays when you load another tune.',
  ],
  notes: [
    'LINER NOTES',
    'Opens a paper slip about the tune: its release, the song it covers and what the composer has told about it, from the SID Tune Information List of the HVSC. Keyboard: N.',
  ],
  drop: [
    'DIRECT FILE ENTRY',
    'Drop a SID file from your computer anywhere on the page and it plays at once. It stays on your computer; nothing is uploaded.',
  ],
  setup: [
    'CONTROL',
    'The hatch under the speaker: MANUAL, NOTES, CLICK, SLEEP, ENHANCED, LEVEL MATCH and LAST.FM. Press the lid or pull it down to open it. Press or lift its front edge to close it.',
  ],
  manual: ["OWNER'S MANUAL", 'Opens this manual.'],
} as const;
export const tip = (k: keyof typeof FN) => FN[k][0] + ' · ' + FN[k][1];
