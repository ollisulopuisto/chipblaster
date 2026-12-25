// The text of the owner's manual, one paragraph to a line. The folding paper around it is in App.tsx and manual-fold.ts.
import { FN } from './features';

export function Manual({ onFold }: { onFold: () => void }) {
  return <>
    <div className="manual-head"><strong>CHIPBLASTER</strong><span>OPERATING INSTRUCTIONS<br/>3-VOICE STEREO SYNTHESIZER · MODEL CB-64</span><button type="button" onClick={onFold} aria-label="Fold manual closed">FOLD ✕</button></div>
    <p className="manual-intro">Thank you for purchasing the CHIPBLASTER. Please read these instructions carefully before operating the unit, and retain this manual for future reference.</p>
    <div className="manual-panels">
      <section><b><i>1</i>CASE, SCREEN AND SID CHIP</b>
        <p>Pull the carry handle to open the case. The picture tube and the meters will appear. Fold the handle to close the case. The title display remains in view and playback is not interrupted.</p>
        <p>Set the SID 1 switch to 6581 or 8580. It may be changed during playback. The SID 2 row (6581, 8580 or OFF) is always on the panel. When a tune uses one SID, OFF stays pushed in and the other two keys spring back when pressed; when a tune is written for two or more SIDs, the row works like the SID 1 row. In the waveform lamps, SID 1 lights amber and SID 2 lights cyan.</p>
      </section>
      <section><b><i>2</i>LOADING A TUNE</b>
        <p>Press the EJECT (▲) key. The HVSC browser opens at SEARCH. Type a name in the search box, or press the ★ key to list saved tunes only, then tap a tune in the list to select it (reverse video). The four keys under the list act on it: ▶ plays it now, the list key adds it to the playlist, the long + ADD ALL TO QUEUE key adds every tune in the list, and ★ saves it (pushed in when saved). A double-click or double-tap plays a tune at once. Use the SEARCH / PLAYLIST slide switch to change between the two. The playlist has the same keys: ▶ plays the selected entry, the list key with a minus removes it, + ADD CURRENT TUNE adds the tune on the deck, and ★ saves it.</p>
        <p className="manual-note"><em>NOTE</em> Tunes are fetched from the Modland mirror, and the next 25 in the playlist are fetched ahead while one plays. The mirror may be slow, or may not respond.</p>
      </section>
      <section><b><i>3</i>TRANSPORT</b>
        <p>The keys carry the names of the keys on a Commodore 64. Press RUN/STOP to play or pause, and RESTORE (■) to stop. Hold the fast forward key (▶▶, no name) for HIGH SPEED CUE at double speed. Press CRSR ◀ or CRSR ▶ to change songs. When a tune has several sub-tunes, press the SUBTUNE keys on the transport (or [ and ] on the keyboard).</p>
        <p>The brown function keys sit below: f1 saves the tune as a favourite (MY FAVORITE MEMORY), f3 copies a link to it (SHARE LINK SEND), f5 loads a tune at random (LUCKY DICE), and f7 switches on INFINITE PLAY. Random tunes are then chosen continuously, and each one ends on its last whole loop with a fade (AUTO LOOP FADE).</p>
      </section>
      <section><b><i>4</i>TONE, OUTPUT AND VISUALS</b>
        <p>Turn the BASS, MID and TREBLE knobs to shape the sound. Press the + and - keys to set the output level. For frequency and Q, right-click a knob, or press and hold it on a touch screen. To reset a knob, double-click it.</p>
        <p>Open the CONTROL hatch and press LEVEL MATCH to even out loud and quiet tunes. It reads the level of the tune, lifts or lowers the sound slowly, and a soft limiter catches peaks. The gain is remembered for each tune. The tooltip shows the gain now in use.</p>
        <p>Press STEREO ENHANCE for a wider image on headphones. With two-SID tunes, SID 1 is placed to the left and SID 2 to the right. Noise and bass voices remain in the centre. Three speakers are fixed in the cabinet, and two sliding doors show the setting: when off, only the middle speaker is open; when on, the outer pair is. Clicking a door does the same as the key, and the doors can be slid by hand, slowly or with a flick. The speakers themselves are fixed.</p>
        <p>Move the recessed thumbwheel up or down, scroll it, or press the arrow keys to select a visual effect. The screen starts at the BASIC prompt. Turning the wheel reads the directory of effects from the built-in drive (LOAD"$",8 and LIST) and the effect under the cursor is shown in reverse video; when the wheel stops, that effect is loaded with a LOAD command and started with RUN. On a phone, press the ◀ and ▶ keys beside the effect name.</p>
      </section>
      <section><b><i>5</i>KEYBOARD AND SHARING</b>
        <p>SPACE: play / pause. S: stop. LEFT / RIGHT: previous / next song. + and -: volume. F: save as favourite. E: eject. N: liner notes. [ and ]: sub-tune. 1: saved tunes. 2 to 4: open the catalog browser. Press f3 to copy a link to the tune being played.</p>
        <p>To play a SID file of your own, drop it from the computer anywhere on the page.</p>
        <p className="manual-note"><em>CAUTION</em> Keyboard shortcuts do not operate while text is being typed.</p>
      </section>
      <section><b><i>6</i>STATUS WINDOW AND SOUND ENGINE</b>
        <p>The top row of the status window shows the clock the tune was written for, PAL (50 Hz) or NTSC (60 Hz). When this is not stated, neither lamp lights and PAL is used. The bottom row shows the sound engine in use: LITE (SIDLite, standard), RESID (reSIDfp, ENHANCED) or JS (Hermit jsSID, reserve).</p>
        <p className="manual-note"><em>NOTE</em> RSID tunes require full C64 emulation. Some digi playback and unusual players may sound different. If ENHANCED places too heavy a load on the processor, the player returns to the lighter engine by itself.</p>
      </section>
      <section><b><i>7</i>CONTROL HATCH</b>
        <p>Press the CONTROL lid, under the speaker, and it drops open; or pull it down by hand. To close it, press its front edge or lift it. Let go halfway, the lid falls open. Inside are six controls.</p>
        <p>MANUAL opens these instructions. NOTES opens the liner notes of the tune: its release, the song it covers and what the composer has told about it. CLICK selects the key sound: OFF, SOFT or FULL. SLEEP stops the music after 30 or 60 minutes: the sound fades during the last minute, and then the lever slides back to OFF. ENHANCED selects the RESID engine; it stays pushed in while on. The HQ ENHANCED lamp on the case top lights while it is on. LEVEL MATCH evens out the volume from tune to tune; it stays pushed in while on. LAST.FM connects or disconnects the scrobble link (where fitted).</p>
      </section>
      <section><b><i>8</i>USE AS AN APP</b>
        <p>CHIPBLASTER may be installed as an application. It then runs full screen with its own icon, and continues to play with the screen locked.</p>
        <p>iPhone / iPad: open the page in Safari, press the Share button, then select ADD TO HOME SCREEN. Android: open the page in Chrome, press the menu button (three dots), then select INSTALL APP or ADD TO HOME SCREEN. Desktop Chrome or Edge: press the install icon in the address bar.</p>
        <p className="manual-note"><em>NOTE</em> After the first visit the application starts without a network connection. Tunes are still fetched online.</p>
      </section>
      <section><b><i>9</i>A WORD ON THE FINISH</b>
        <p>The first CB-64 left the Osaka works in the spring of 1985 in plain brushed aluminium, with metal keys and the legends of a hi-fi deck: PLAY/PAUSE, STOP, PREVIOUS, NEXT. It carried nothing of Commodore. Mr. Tramiel is said to have looked at it for a long while, said that it looked like a tape deck, and sent it back with a box of keycaps. The model you hold wears the colours and key names of the C64.</p>
        <p>The prototype is said to be kept still, in the ROM of the works. It answers to the name of its city, if it is asked the way a C64 is asked. Service note: one screw of the case works itself loose. Do not touch it.</p>
      </section>
      <section className="manual-functions"><b><i>10</i>NAMES OF FEATURES</b>
        <ul>{Object.values(FN).map(([name,text])=><li key={name}><strong>{name}</strong> {text}</li>)}</ul>
      </section>
      <section className="manual-credits"><b><i>11</i>CREDITS AND SOURCES</b>
        <p>CHIPBLASTER is an independent fan project and free software under the GNU General Public License, version 3. The source code is at <a href="https://github.com/ollisulopuisto/chipblaster" target="_blank" rel="noopener noreferrer">github.com/ollisulopuisto/chipblaster</a>. The Osaka prototype story is fiction. Commodore and C64 belong to their owners, and nothing here is affiliated with them.</p>
        <p><strong>Disk drive sounds.</strong> The recordings played while a visual effect loads come from the <a href="https://github.com/GideonZ/1541ultimate" target="_blank" rel="noopener noreferrer">1541 Ultimate</a> firmware (Gideon Zweijtzer; GPL-3.0). The mixing follows <a href="https://vice-emu.sourceforge.io" target="_blank" rel="noopener noreferrer">VICE</a>.</p>
        <p><strong>Tunes.</strong> The catalog is a snapshot of the <a href="https://hvsc.c64.org" target="_blank" rel="noopener noreferrer">High Voltage SID Collection</a> (HVSC #85). The tunes belong to their composers and are fetched from the <a href="https://modland.com" target="_blank" rel="noopener noreferrer">Modland</a> mirror; none are bundled. The liner notes are the SID Tune Information List (STIL), compiled by the HVSC team and fetched from the HVSC when the notes are first opened.</p>
        <p><strong>Ideas.</strong> Showing the STIL beside the player follows <a href="https://github.com/Chordian/deepsid" target="_blank" rel="noopener noreferrer">DeepSID</a> by Jens-Christian Huus (Chordian) and <a href="https://github.com/mmontag/chip-player-js" target="_blank" rel="noopener noreferrer">chip-player-js</a> by Matt Montag. Dropping a file on the player follows <a href="https://github.com/DarkVamp76/ngsid" target="_blank" rel="noopener noreferrer">ngSid</a> by DarkVamp76. The ideas were taken, not the code.</p>
        <p><strong>Sound engines.</strong> LITE and RESID run <a href="https://github.com/libsidplayfp/libsidplayfp" target="_blank" rel="noopener noreferrer">libsidplayfp</a> (Simon White's sidplay2, Antti Lankila, Leandro Nini and contributors; GPL-2.0-or-later) with the SIDLite emulation (Leandro Nini) and reSIDfp (Dag Lem, Antti Lankila, Ken Händel and Leandro Nini, after Dag Lem's reSID), compiled to WebAssembly in <a href="https://github.com/chrisgleissner/libsidplayfp-wasm" target="_blank" rel="noopener noreferrer">libsidplayfp-wasm</a> by Chris Gleissner. JS is <a href="http://hermit.sidrip.com" target="_blank" rel="noopener noreferrer">jsSID</a> by Hermit (Mihaly Horvath); its core also supplies the voice meter readings for every engine.</p>
        <p><strong>Visual effects.</strong> The CRT effects are imitations written for this project, after productions in the <a href="https://csdb.dk" target="_blank" rel="noopener noreferrer">CSDb</a> rankings by Booze Design, Oxyron, Censor Design, Performers, Fairlight and Genesis Project, drawn in the 16 colours of the VIC-II as measured by Pepto. The README lists each effect and its source.</p>
        <p><strong>Type and display.</strong> The segment glyphs follow <a href="https://github.com/dmadison/LED-Segment-ASCII" target="_blank" rel="noopener noreferrer">LED-Segment-ASCII</a> by David Madison (MIT). The pixel type is Silkscreen (SIL Open Font License).</p>
      </section>
    </div>
    <div className="manual-foot">CHIPBLASTER MODEL CB-64 · PRINTED IN JAPAN · FOLD BACK AFTER READING · SERVICE NOTE: 10 PRINT</div>
  </>;
}
