// Small SID files made here, so that the tests need no music archive. Each holds one steady note on voice 1 of every chip.
// `pitch` is the SID's frequency register; at the PAL clock the note sounds at pitch * 985248 / 2^24 Hz.
export function tone({ chips = 1, name = 'TEST TONE', pitch = 0x113e } = {}) {
  const header = Buffer.alloc(0x7c);
  header.write('PSID', 0, 'latin1');
  header.writeUInt16BE(chips > 1 ? 3 : 2, 4);
  header.writeUInt16BE(0x7c, 6);
  header.writeUInt16BE(0x1000, 8);  // load
  header.writeUInt16BE(0x1001, 10); // init
  header.writeUInt16BE(0x1000, 12); // play: returns at once
  header.writeUInt16BE(1, 14);
  header.writeUInt16BE(1, 16);
  header.write(name, 0x16, 'latin1');
  header.write('NOBODY', 0x36, 'latin1');
  header.writeUInt16BE(0b0001_0100, 0x76); // PAL, 6581
  if (chips > 1) header[0x7a] = 0x42; // the second chip answers at $D420
  const code = [0x60];
  for (let chip = 0; chip < chips; chip++)
    for (const [register, value] of [[0x18, 0x0f], [0, pitch & 255], [1, pitch >> 8], [5, 0], [6, 0xf0], [4, 0x21]])
      code.push(0xa9, value, 0x8d, chip * 0x20 + register, 0xd4);
  code.push(0x60);
  return Buffer.concat([header, Buffer.from(code)]);
}
export const hertz = (pitch) => pitch * 985248 / 2 ** 24;
