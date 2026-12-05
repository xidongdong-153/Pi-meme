const paletteSize = 256
const cubeSize = 6
const cubeEntries = cubeSize ** 3
const grayEntries = paletteSize - cubeEntries
const subBlockSize = 255
const maxCode = 4096
const clearCode = 256
const endCode = 257

function globalPalette() {
  const table = new Uint8Array(paletteSize * 3)
  for (let i = 0; i < cubeEntries; i++) {
    table[i * 3] = Math.floor(i / 36) * 51
    table[i * 3 + 1] = (Math.floor(i / 6) % 6) * 51
    table[i * 3 + 2] = (i % 6) * 51
  }
  for (let i = 0; i < grayEntries; i++) {
    const start = (cubeEntries + i) * 3
    table.fill(Math.round((i * 255) / (grayEntries - 1)), start, start + 3)
  }
  return table
}

function paletteIndex(red: number, green: number, blue: number) {
  const r = Math.round(red / 51)
  const g = Math.round(green / 51)
  const b = Math.round(blue / 51)
  const gray = Math.round(((red + green + blue) * (grayEntries - 1)) / (3 * 255))
  const grayValue = Math.round((gray * 255) / (grayEntries - 1))
  const cubeDistance = (r * 51 - red) ** 2 + (g * 51 - green) ** 2 + (b * 51 - blue) ** 2
  const grayDistance = (grayValue - red) ** 2 + (grayValue - green) ** 2 + (grayValue - blue) ** 2
  return grayDistance < cubeDistance ? cubeEntries + gray : r * 36 + g * 6 + b
}

function encodePixels(rgba: Uint8ClampedArray, dictionary: Uint16Array<ArrayBuffer>) {
  const pixels = rgba.length / 4
  const bytes = new Uint8Array(Math.ceil(pixels * 1.55) + 4)
  let length = 0
  let bits = 0
  let pending = 0
  let codeWidth = 9
  let nextCode = endCode + 1
  dictionary.fill(0)

  function write(code: number) {
    pending |= code << bits
    bits += codeWidth
    while (bits >= 8) {
      bytes[length++] = pending & 0xff
      pending >>>= 8
      bits -= 8
    }
    // A decoder adds the corresponding dictionary entry after reading this code.
    if (nextCode === 1 << codeWidth && codeWidth < 12) codeWidth++
  }

  write(clearCode)
  let prefix = paletteIndex(rgba[0], rgba[1], rgba[2])
  for (let i = 4; i < rgba.length; i += 4) {
    const suffix = paletteIndex(rgba[i], rgba[i + 1], rgba[i + 2])
    const pair = (prefix << 8) | suffix
    const combined = dictionary[pair]
    if (combined) {
      prefix = combined
      continue
    }
    write(prefix)
    if (nextCode < maxCode) dictionary[pair] = nextCode++
    else {
      write(clearCode)
      dictionary.fill(0)
      nextCode = endCode + 1
      codeWidth = 9
    }
    prefix = suffix
  }
  write(prefix)
  write(endCode)
  if (bits) bytes[length++] = pending & 0xff
  return bytes.subarray(0, length)
}

function subBlocks(bytes: Uint8Array<ArrayBuffer>) {
  const blocks = new Uint8Array(bytes.length + Math.ceil(bytes.length / subBlockSize) + 1)
  let position = 0
  for (let offset = 0; offset < bytes.length; offset += subBlockSize) {
    const block = bytes.subarray(offset, offset + subBlockSize)
    blocks[position++] = block.length
    blocks.set(block, position)
    position += block.length
  }
  return blocks
}

function int16(value: number) {
  return [value & 0xff, (value >>> 8) & 0xff]
}

export class SwarmGifEncoder {
  private parts: Uint8Array<ArrayBuffer>[]
  private dictionary = new Uint16Array(maxCode * paletteSize)

  constructor(
    private width: number,
    private height: number,
  ) {
    this.parts = [
      new TextEncoder().encode('GIF89a'),
      Uint8Array.from([...int16(width), ...int16(height), 0xf7, 0, 0]),
      globalPalette(),
      Uint8Array.of(0x21, 0xff, 0x0b),
      new TextEncoder().encode('NETSCAPE2.0'),
      Uint8Array.of(3, 1, 0, 0, 0),
    ]
  }

  addFrame(pixels: Uint8ClampedArray, durationMs: number) {
    const delay = Math.min(0xffff, Math.max(2, Math.round(durationMs / 10)))
    this.parts.push(
      Uint8Array.from([0x21, 0xf9, 4, 4, ...int16(delay), 0, 0]),
      Uint8Array.from([0x2c, 0, 0, 0, 0, ...int16(this.width), ...int16(this.height), 0, 8]),
      subBlocks(encodePixels(pixels, this.dictionary)),
    )
  }

  finish(): Blob {
    return new Blob([...this.parts, Uint8Array.of(0x3b)], { type: 'image/gif' })
  }
}
