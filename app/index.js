import { Storage } from '@google-cloud/storage';

import { createApp } from './app.js';
import { sharedSecretAuth } from './auth.js';

const list = (value) =>
  (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

const { BUCKET, PUBLIC_BASE_URL, MAX_WIDTH, MAX_UPLOAD_MB, PORT = '8080' } = process.env;
// One secret, or several separated by commas while one replaces another. From .env: deploy.sh sets it on Cloud Run.
const secrets = list(process.env.UPLOAD_SECRET);

if (!BUCKET || !secrets.length) {
  console.error('Set BUCKET and UPLOAD_SECRET');
  process.exit(1);
}

// On Cloud Run the client signs in as the service's service account; no key file is needed
const bucket = new Storage().bucket(BUCKET);

const app = createApp({
  bucket,
  authorize: sharedSecretAuth(secrets),
  // Comma-separated, such as one folder per app: mail-merge,forms
  folders: process.env.FOLDERS ? list(process.env.FOLDERS) : undefined,
  publicBaseUrl: PUBLIC_BASE_URL,
  maxWidth: MAX_WIDTH ? Number(MAX_WIDTH) : undefined,
  maxSize: MAX_UPLOAD_MB ? Number(MAX_UPLOAD_MB) * 1024 * 1024 : undefined,
});

app.listen(Number(PORT), () => console.log(`Listening on ${PORT}`));
