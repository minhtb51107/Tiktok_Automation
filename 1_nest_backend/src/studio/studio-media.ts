import { BadRequestException } from '@nestjs/common';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
// Signature/dimension validation before any browser decoding; no SVG or executable uploads.
export function inspectImage(b: Buffer, declaredMime?: string) {
  if (!Buffer.isBuffer(b) || b.length < 24 || b.length > MAX_IMAGE_BYTES)
    throw new BadRequestException(
      '[OVERSIZE_OR_EMPTY] Image must be 24 bytes–10 MB',
    );
  let extension: string, width = 0, height = 0;
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    extension = 'png';
    width = b.readUInt32BE(16);
    height = b.readUInt32BE(20);
  } else if (['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6))) {
    extension = 'gif';
    width = b.readUInt16LE(6);
    height = b.readUInt16LE(8);
  } else if (b[0] === 255 && b[1] === 216) {
    extension = 'jpg';
    let offset = 2;
    while (offset + 4 < b.length) {
      if (b[offset++] !== 255) continue;
      while (b[offset] === 255) offset++;
      const marker = b[offset++];
      if (marker === 0xda || marker === 0xd9) break;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const len = b.readUInt16BE(offset);
      if (len < 2 || offset + len > b.length) break;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker) &&
        len >= 7
      ) {
        height = b.readUInt16BE(offset + 3);
        width = b.readUInt16BE(offset + 5);
        break;
      }
      offset += len;
    }
  } else if (
    b.toString('ascii', 0, 4) === 'RIFF' &&
    b.toString('ascii', 8, 12) === 'WEBP'
  ) {
    extension = 'webp';
    const format = b.toString('ascii', 12, 16);
    if (format === 'VP8X' && b.length >= 30) {
      width = b.readUIntLE(24, 3) + 1;
      height = b.readUIntLE(27, 3) + 1;
    } else if (format === 'VP8L' && b.length >= 25 && b[20] === 47) {
      width = 1 + (b[21] | ((b[22] & 63) << 8));
      height = 1 + ((b[22] >> 6) | (b[23] << 2) | ((b[24] & 15) << 10));
    } else if (
      format === 'VP8 ' &&
      b.length >= 30 &&
      b.subarray(23, 26).equals(Buffer.from([157, 1, 42]))
    ) {
      width = b.readUInt16LE(26) & 0x3fff;
      height = b.readUInt16LE(28) & 0x3fff;
    }
  } else
    throw new BadRequestException(
      '[UNSUPPORTED_FORMAT] Choose PNG, JPG/JPEG, WEBP or GIF',
    );
  if (
    !width ||
    !height ||
    width > 8192 ||
    height > 8192 ||
    width * height > 24000000
  )
    throw new BadRequestException(
      '[INVALID_DIMENSIONS] Image dimensions exceed safe preview limit or header is invalid',
    );
  const mime = {
    png: 'image/png',
    gif: 'image/gif',
    jpg: 'image/jpeg',
    webp: 'image/webp',
  }[extension]!;
  if (declaredMime && declaredMime !== mime)
    throw new BadRequestException(
      '[MIME_MISMATCH] MIME does not match actual image signature',
    );
  return { extension, width, height, mime };
}

/** Container evidence before decoding. A static-looking header alone is insufficient. */
export function inspectImageContainer(bytes: Buffer) {
  const info = inspectImage(bytes);
  const invalid = () => { throw new BadRequestException('IMAGE_CONTAINER_INVALID'); };
  let animated = false;
  if (info.extension === 'webp') {
    if (bytes.readUInt32LE(4) !== bytes.length - 8) invalid();
    let offset = 12, payloads = 0;
    while (offset < bytes.length) {
      if (offset + 8 > bytes.length) invalid();
      const type = bytes.toString('ascii', offset, offset + 4);
      const size = bytes.readUInt32LE(offset + 4);
      const next = offset + 8 + size + size % 2;
      if (next > bytes.length || (type === 'VP8X' && size !== 10)) invalid();
      if (type === 'ANIM' || type === 'ANMF' || (type === 'VP8X' && (bytes[offset + 8] & 2)))
        animated = true;
      if (type === 'VP8 ' || type === 'VP8L') payloads++;
      offset = next;
    }
    if (!animated && payloads !== 1) invalid();
  } else if (info.extension === 'png') {
    let offset = 8, hasData = false, ended = false;
    while (offset + 12 <= bytes.length) {
      const size = bytes.readUInt32BE(offset);
      const type = bytes.toString('ascii', offset + 4, offset + 8);
      offset += size + 12;
      if (offset > bytes.length) invalid();
      if (['acTL', 'fcTL', 'fdAT'].includes(type)) animated = true;
      if (type === 'IDAT') hasData = true;
      if (type === 'IEND') { ended = size === 0; break; }
    }
    if (!hasData || !ended || offset !== bytes.length) invalid();
  } else if (info.extension === 'jpg') {
    if (bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) invalid();
  } else if (bytes[bytes.length - 1] !== 0x3b) invalid();
  return { ...info, animated };
}
