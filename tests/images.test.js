import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import sharp from 'sharp';

import { detectImage, prepareImage } from '../app/images.js';

const solid = (width, height) => sharp({ create: { width, height, channels: 3, background: '#888' } });

const prepare = async (bytes, options) => prepareImage(bytes, detectImage(bytes), options);

describe('prepareImage', () => {
  it('scales a wide image down to 1200px, keeping its proportions', async () => {
    const wide = await solid(3000, 1500).png().toBuffer();
    const result = await prepare(wide);
    assert.deepEqual([result.width, result.height, result.type], [1200, 600, 'image/png']);
    const stored = await sharp(result.bytes).metadata();
    assert.deepEqual([stored.width, stored.height, stored.format], [1200, 600, 'png']);
  });

  it('keeps an image that fits byte for byte', async () => {
    const small = await solid(800, 400).png().toBuffer();
    const result = await prepare(small);
    assert.equal(result.bytes, small);
    assert.deepEqual([result.width, result.height], [800, 400]);
  });

  it('turns a phone photo upright and removes its location', async () => {
    // Stored sideways, with orientation 6 (turn 90° clockwise) and GPS data, as phones do
    const photo = await solid(400, 300)
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '48/1 51/1 24/1' } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const original = await sharp(photo).metadata();
    assert.equal(original.orientation, 6);
    assert.ok(original.exif);
    const result = await prepare(photo);
    const stored = await sharp(result.bytes).metadata();
    assert.deepEqual([stored.width, stored.height], [300, 400]);
    assert.equal(stored.exif, undefined);
    assert.equal(stored.orientation, undefined);
  });

  it('keeps a wide GIF animated', async () => {
    const frame = (background) =>
      sharp({ create: { width: 2400, height: 200, channels: 3, background } })
        .png()
        .toBuffer();
    const frames = await Promise.all(['#c00', '#0c0', '#00c'].map(frame));
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ loop: 0 })
      .toBuffer();
    assert.equal((await sharp(gif).metadata()).pages, 3);
    const result = await prepare(gif);
    const stored = await sharp(result.bytes, { animated: true }).metadata();
    assert.deepEqual([result.width, result.height, stored.pages, stored.width], [1200, 100, 3, 1200]);
  });

  it('refuses an image with too many pixels before decoding it', async () => {
    const big = await solid(2000, 2000).png().toBuffer();
    await assert.rejects(prepare(big, { maxPixels: 1_000_000 }));
  });
});
