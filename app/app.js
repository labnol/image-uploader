import express from 'express';

import { MAX_WIDTH } from './images.js';
import { touchRoute } from './touch.js';
import { uploadRoute } from './upload.js';

// Larger than the editor's default 4 MB: wide images are scaled down before they're stored. Pass the same
// limit to the editor as maxImageSize, so users hear about a file that is too big before it uploads.
export const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10 MB

/**
 * The upload service, called by your server, not the browser. POST /upload takes an image as the raw request body,
 * stores it and answers { url, width, height }, which the editor puts in the email. POST /touch keeps an email's
 * images from being deleted. Errors answer { error }, with a message the editor can show the user.
 *
 * @param {object} options
 * @param {import('@google-cloud/storage').Bucket} options.bucket Where images go. Its objects must be publicly
 *   readable, because email clients load them without signing in.
 * @param {(request: import('express').Request) => Promise<object | null>} options.authorize The caller, or null to refuse
 * @param {string[]} [options.folders=['uploads']] Folders in the bucket an upload may go to, such as one per app. With
 *   several, each upload names its own as ?folder=; with one, it may leave it out.
 * @param {string} [options.publicBaseUrl] Base of the returned URLs; by default https://storage.googleapis.com/<bucket>
 * @param {number} [options.maxWidth=1200] Wider images are scaled down to this width
 * @param {number} [options.maxSize] Largest upload in bytes; 10 MB by default
 */
export const createApp = ({
  bucket,
  authorize,
  folders = ['uploads'],
  publicBaseUrl,
  maxWidth = MAX_WIDTH,
  maxSize = MAX_IMAGE_SIZE,
}) => {
  // The names go into a pattern in touch.js, so letters, digits and dashes only
  if (!folders.length || folders.some((folder) => !/^[a-z0-9][a-z0-9-]*$/.test(folder))) {
    throw new Error('Each folder must be lowercase letters, digits and dashes');
  }
  const app = express();
  app.disable('x-powered-by');
  const base = (publicBaseUrl ?? `https://storage.googleapis.com/${bucket.name}`).replace(/\/+$/, '');

  // No CORS headers: browsers can't call the service, only your server can

  const allowed = async (request, response, next) => {
    try {
      request.user = await authorize(request);
    } catch {
      request.user = null;
    }
    if (!request.user) return response.status(401).json({ error: 'The upload service refused the request.' });
    return next();
  };

  app.get('/healthz', (_request, response) => response.send('ok'));

  // Check who is calling before reading the body
  app.post(
    '/upload',
    allowed,
    express.raw({ type: () => true, limit: maxSize }),
    uploadRoute({ bucket, base, folders, maxWidth })
  );
  app.post('/touch', allowed, express.json({ limit: '64kb' }), touchRoute({ bucket, base, folders }));

  // Too large, or anything else that went wrong: answer in the same { error } shape
  app.use((error, _request, response, _next) => {
    if (error?.type === 'entity.too.large') {
      // The editor's own wording, so both say the same
      const megabytes = Math.round((maxSize / (1024 * 1024)) * 10) / 10;
      return response.status(413).json({ error: `Please upload a file that is ${megabytes}MB or smaller.` });
    }
    console.error(error);
    return response.status(500).json({ error: 'The image could not be saved. Please try again.' });
  });

  return app;
};
