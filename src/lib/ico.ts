/**
 * Pure TypeScript PNG-to-ICO binary encoder (no native addons or extra deps).
 * Modern browsers (Chrome, Firefox, Safari, Edge), Windows Vista+, and macOS all
 * natively support PNG-compressed payloads inside the `.ico` container.
 */

export interface IcoPngEntry {
  /** Square icon dimension in pixels (1..256). 256 is encoded as 0 per ICO spec. */
  size: number
  /** Raw PNG bytes matching `size × size`. */
  png: Buffer
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export function buildIcoFromPngs(entries: IcoPngEntry[]): Buffer {
  if (!entries.length) {
    throw new Error('Cannot build ICO without at least one PNG entry.')
  }
  if (entries.length > 65535) {
    throw new Error('Too many ICO entries.')
  }

  for (const entry of entries) {
    if (!Number.isInteger(entry.size) || entry.size < 1 || entry.size > 256) {
      throw new Error(`Invalid ICO entry size: ${entry.size}`)
    }
    if (entry.png.length < 8 || !entry.png.subarray(0, 8).equals(PNG_MAGIC)) {
      throw new Error(`ICO entry for ${entry.size}px is not a valid PNG buffer.`)
    }
  }

  const headerSize = 6
  const dirEntrySize = 16
  const directoryLength = headerSize + dirEntrySize * entries.length
  const totalPayload = entries.reduce((sum, e) => sum + e.png.length, 0)
  const out = Buffer.alloc(directoryLength + totalPayload)

  // ICONDIR header
  out.writeUInt16LE(0, 0) // reserved
  out.writeUInt16LE(1, 2) // type: 1 = icon (.ico)
  out.writeUInt16LE(entries.length, 4) // image count

  let offset = directoryLength
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    const dirPos = headerSize + i * dirEntrySize
    const dimByte = entry.size === 256 ? 0 : entry.size

    out.writeUInt8(dimByte, dirPos) // width
    out.writeUInt8(dimByte, dirPos + 1) // height
    out.writeUInt8(0, dirPos + 2) // color palette count
    out.writeUInt8(0, dirPos + 3) // reserved
    out.writeUInt16LE(1, dirPos + 4) // color planes
    out.writeUInt16LE(32, dirPos + 6) // bits per pixel
    out.writeUInt32LE(entry.png.length, dirPos + 8) // image size in bytes
    out.writeUInt32LE(offset, dirPos + 12) // offset from start of file

    entry.png.copy(out, offset)
    offset += entry.png.length
  }

  return out
}
