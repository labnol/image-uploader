import sharp from 'sharp';

// The image types email clients show. Not SVG: Gmail does not display it, and it can carry scripts.
const SIGNATURES = [
  {
    type: 'image/png',
    extension: 'png',
    matches: (b) => b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  },
  { type: 'image/jpeg', extension: 'jpg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/gif', extension: 'gif', matches: (b) => ['GIF87a', 'GIF89a'].includes(b.toString('latin1', 0, 6)) },
  {
    type: 'image/webp',
    extension: 'webp',
    matches: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
];

/**
 * Work out an image's type from its first bytes. The Content-Type header comes from the browser and cannot be trusted.
 * @param {Buffer} bytes
 * @returns {{ type: string, extension: string } | null}
 */
export const detectImage = (bytes) => {
  if (!Buffer.isBuffer(bytes) || bytes.length < 12) return null;
  const found = SIGNATURES.find(({ matches }) => matches(bytes));
  return found ? { type: found.type, extension: found.extension } : null;
};

// Gmail shows a message about 600px wide; twice that stays sharp on high-density screens
export const MAX_WIDTH = 1200;
// Refuse images with more pixels than this before decoding them: a small file can unpack to gigabytes
export const MAX_PIXELS = 40_000_000;

const ENCODE = {
  'image/png': (pipeline) => pipeline.png({ compressionLevel: 9 }),
  'image/jpeg': (pipeline) => pipeline.jpeg({ quality: 85, mozjpeg: true }),
  'image/webp': (pipeline) => pipeline.webp({ quality: 85 }),
  'image/gif': (pipeline) => pipeline.gif(),
};

/**
 * Make an image fit an email. One wider than maxWidth is scaled down to it, keeping its proportions and, for GIF
 * and WebP, its animation. A photo is turned upright by its camera orientation, and its metadata (camera, date,
 * GPS location) is removed. Anything else is kept byte for byte, so small images aren't re-compressed.
 *
 * @param {Buffer} bytes
 * @param {{ type: string, extension: string }} image From detectImage
 * @param {{ maxWidth?: number, maxPixels?: number }} [options]
 * @returns {Promise<{ bytes: Buffer, type: string, extension: string, width: number, height: number }>}
 *   Throws when the image cannot be read or is too large to decode.
 */
export const prepareImage = async (bytes, image, { maxWidth = MAX_WIDTH, maxPixels = MAX_PIXELS } = {}) => {
  const animated = image.type === 'image/gif' || image.type === 'image/webp';
  const input = sharp(bytes, { animated, limitInputPixels: maxPixels });
  const meta = await input.metadata();
  // For an animation, height is all frames stacked; pageHeight is one frame
  const height = meta.pageHeight ?? meta.height;
  const tooWide = meta.width > maxWidth;
  const turned = meta.orientation > 1;
  const hasMetadata = Boolean(meta.exif || meta.xmp || meta.iptc);
  if (!tooWide && !turned && !hasMetadata) return { ...image, bytes, width: meta.width, height };

  // rotate() with no angle applies the camera orientation; the output keeps no metadata
  let pipeline = input.rotate();
  if (tooWide) pipeline = pipeline.resize({ width: maxWidth, withoutEnlargement: true });
  const { data, info } = await ENCODE[image.type](pipeline).toBuffer({ resolveWithObject: true });
  return { ...image, bytes: data, width: info.width, height: info.pageHeight ?? info.height };
};
