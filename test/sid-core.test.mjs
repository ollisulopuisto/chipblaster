// Plays small tunes, written out here byte by byte, through the jsSID core that the meters and the JS engine use.
import test from 'node:test';
import assert from 'node:assert/strict';
import SidCore from '../src/vendor/sid-core.js';

/** A PSID at $1000: a start routine that sets up voice 1 except for its waveform, then the given play routine at $1020. */
function tune(play) {
  const code = [], put = (at, bytes) => bytes.forEach((b, i) => { code[at - 0x1000 + i] = b; });
  // LDA #value, STA $D4xx for pitch, sustain and volume, then RTS.
  put(0x1000, [0xa9, 0x20, 0x8d, 0x01, 0xd4, 0xa9, 0xf0, 0x8d, 0x06, 0xd4, 0xa9, 0x0f, 0x8d, 0x18, 0xd4, 0x60]);
  for (const [at, bytes] of play) put(at, bytes);
  const header = Buffer.alloc(0x7c);
  header.write('PSID');
  for (const [at, value] of [[4, 2], [6, 0x7c], [8, 0x1000], [10, 0x1000], [12, 0x1020], [14, 1], [16, 1]]) header.writeUInt16BE(value, at);
  return new Uint8Array(Buffer.concat([header, Buffer.from(Array.from(code, b => b ?? 0xea))]));
}

function meters(bytes) {
  const core = new SidCore(44100, 0), frames = 8192, left = new Float32Array(frames), right = new Float32Array(frames);
  core.setSIDModels(6581, 0); core.loadbuffer(bytes, 0); core.playcont();
  core.processWide(left, right, frames, 1); core.finishMeters(frames);
  return { level: core.voiceLevels[0], waveform: core.voiceWaveforms[0] };
}

test('a player that reads its data after the call, through the return address on the stack, is heard', () => {
  const { level, waveform } = meters(tune([
    // JSR $1040 with one byte of data behind it, the waveform (sawtooth, gate on), then RTS.
    [0x1020, [0x20, 0x40, 0x10, 0x21, 0x60]],
    // PLA, STA $FB, PLA, STA $FC, LDY #1, LDA ($FB),Y, STA $D404: the data lies one past the address on the stack.
    // INC $FB, LDA $FC, PHA, LDA $FB, PHA, RTS: goes on behind the data.
    [0x1040, [0x68, 0x85, 0xfb, 0x68, 0x85, 0xfc, 0xa0, 0x01, 0xb1, 0xfb, 0x8d, 0x04, 0xd4, 0xe6, 0xfb, 0xa5, 0xfc, 0x48, 0xa5, 0xfb, 0x48, 0x60]],
  ]));
  assert.equal(waveform, 0x20);
  assert.ok(level > 0.01, `level ${level}`);
});

test('a player that jumps by pushing an address and returning to it is heard', () => {
  const { level, waveform } = meters(tune([
    // LDA #$10, PHA, LDA #$4F, PHA, RTS goes to $1050.
    [0x1020, [0xa9, 0x10, 0x48, 0xa9, 0x4f, 0x48, 0x60]],
    [0x1050, [0xa9, 0x11, 0x8d, 0x04, 0xd4, 0x60]],
  ]));
  assert.equal(waveform, 0x10);
  assert.ok(level > 0.01, `level ${level}`);
});
