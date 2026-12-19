import { randomUUID } from 'node:crypto';

import { detectImage, prepareImage } from './images.js';

/**
 * POST /upload?folder=<name>: takes an image as the raw request body, stores it in that folder and answers
 * { url, width, height }. The folder can be left out when only one is allowed.
 * @param {{ bucket: import('@google-cloud/storage').Bucket, base: string, folders: string[], maxWidth: number }} options
 */
export const uploadRoute =
  ({ bucket, base, folders, maxWidth }) =>
  async (request, response) => {
    // With several folders, guessing one would file the image under the wrong app
    const folder = request.query.folder ?? (folders.length === 1 ? folders[0] : undefined);
    if (!folders.includes(folder)) return response.status(400).json({ error: 'The upload folder is not allowed.' });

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
    const name = `${folder}/${randomUUID()}.${image.extension}`;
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
