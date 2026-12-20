import { randomUUID } from 'node:crypto';

import { detectImage, prepareImage } from './images.js';

/**
 * POST /upload: takes an image as the raw request body, stores it at the root of the bucket and answers
 * { url, width, height }.
 * @param {{ bucket: import('@google-cloud/storage').Bucket, base: string, maxWidth: number }} options
 */
export const uploadRoute =
  ({ bucket, base, maxWidth }) =>
  async (request, response) => {
    const detected = detectImage(request.body);
    if (!detected) return response.status(415).json({ error: 'Please upload a PNG, JPEG, GIF or WebP image.' });

    // Scale down images too wide for an email, turn photos upright and drop their location data
    let image;
    try {
      image = await prepareImage(request.body, detected, { maxWidth });
    } catch {
      return response.status(415).json({ error: 'This image could not be read. Please try another one.' });
    }

    // A random name: nobody can guess other people's images, and two uploads never collide
    const name = `${randomUUID()}.${image.extension}`;
    await bucket.file(name).save(image.bytes, {
      resumable: false,
      contentType: image.type,
      metadata: {
        // The bucket deletes images a while after this date; /touch moves it forward when an email uses them
        customTime: new Date().toISOString(),
        // The name never changes, so email clients and proxies can cache it for good
        cacheControl: 'public, max-age=31536000, immutable',
        contentDisposition: 'inline',
      },
    });
    return response.json({ url: `${base}/${name}`, width: image.width, height: image.height });
  };
