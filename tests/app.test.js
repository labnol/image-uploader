import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, describe, it } from 'node:test';

import sharp from 'sharp';

import { createApp } from '../app/app.js';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

// Stands in for a Cloud Storage bucket
const saved = [];
const touched = [];
const bucket = {
  name: 'example-bucket',
  file: (name) => ({
    save: async (bytes, options) => {
      saved.push({ name, bytes, options });
    },
    setMetadata: async (metadata) => {
      if (name.includes('00000000-0000-0000-0000-000000000000')) throw Object.assign(new Error('gone'), { code: 404 });
      touched.push({ name, metadata });
    },
  }),
};

let server;
let url;

before(async () => {
  const app = createApp({
    bucket,
    authorize: async (request) => (request.get('authorization') === 'Bearer good' ? { email: 'a@example.com' } : null),
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const upload = (body, { token = 'good', type = 'image/png' } = {}) =>
  fetch(`${url}/upload`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': type },
    body,
  });

describe('upload server', () => {
  it('stores an image and answers its public URL', async () => {
    const response = await upload(PNG);
    assert.equal(response.status, 200);
    // Browsers can't call it: no CORS headers
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    const { url: imageUrl } = await response.json();
    assert.match(imageUrl, /^https:\/\/storage\.googleapis\.com\/example-bucket\/uploads\/[0-9a-f-]{36}\.png$/);
    const last = saved.at(-1);
    assert.equal(imageUrl.endsWith(last.name), true);
    assert.equal(last.options.contentType, 'image/png');
    assert.ok(Math.abs(Date.parse(last.options.metadata.customTime) - Date.now()) < 5000);
    assert.deepEqual(last.bytes, PNG);
  });

  it('scales down an image too wide for an email', async () => {
    const wide = await sharp({ create: { width: 2400, height: 800, channels: 3, background: '#888' } })
      .png()
      .toBuffer();
    const response = await upload(wide);
    assert.deepEqual(await response.json().then(({ width, height }) => [width, height]), [1200, 400]);
    assert.equal((await sharp(saved.at(-1).bytes).metadata()).width, 1200);
  });

  it('refuses a file that looks like an image but cannot be read', async () => {
    const broken = Buffer.concat([PNG.subarray(0, 16), Buffer.alloc(64, 7)]);
    const response = await upload(broken);
    assert.equal(response.status, 415);
    assert.deepEqual(await response.json(), { error: 'This image could not be read. Please try another one.' });
  });

  it('refuses a caller without a valid token', async () => {
    const response = await upload(PNG, { token: 'bad' });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'The upload service refused the request.' });
  });

  it('checks the bytes, not the Content-Type', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    const response = await upload(svg, { type: 'image/png' });
    assert.equal(response.status, 415);
  });

  it("takes a 6 MB image, more than the editor's default, and scales it down", async () => {
    // Random pixels don't compress, so this PNG is as large as a big phone photo
    const noise = await sharp(randomBytes(1500 * 1500 * 3), { raw: { width: 1500, height: 1500, channels: 3 } })
      .png()
      .toBuffer();
    assert.ok(noise.length > 6 * 1024 * 1024);
    const response = await upload(noise);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).width, 1200);
    assert.ok(saved.at(-1).bytes.length < noise.length);
  });

  it('refuses an image over 10 MB', async () => {
    const big = Buffer.concat([PNG, Buffer.alloc(10 * 1024 * 1024)]);
    const response = await upload(big);
    assert.equal(response.status, 413);
    assert.deepEqual(await response.json(), { error: 'Please upload a file that is 10MB or smaller.' });
  });

  it('moves the date of our images forward and skips other URLs', async () => {
    const ours = 'https://storage.googleapis.com/example-bucket/uploads/3f9c1e2a-1b2c-4d5e-8f90-123456789abc.png';
    const gone = 'https://storage.googleapis.com/example-bucket/uploads/00000000-0000-0000-0000-000000000000.jpg';
    const response = await fetch(`${url}/touch`, {
      method: 'POST',
      headers: { Authorization: 'Bearer good', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls: [
          ours,
          `${ours}?v=2`, // the same image
          gone, // already deleted
          'https://storage.googleapis.com/other-bucket/uploads/3f9c1e2a-1b2c-4d5e-8f90-123456789abc.png',
          'https://storage.googleapis.com/example-bucket/private/secret.png',
          'https://example.com/photo.png',
        ],
      }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { touched: 1 });
    assert.deepEqual(
      touched.map(({ name }) => name),
      ['uploads/3f9c1e2a-1b2c-4d5e-8f90-123456789abc.png']
    );
    assert.ok(Math.abs(Date.parse(touched[0].metadata.customTime) - Date.now()) < 5000);
  });

  it('refuses /touch without a valid token', async () => {
    const response = await fetch(`${url}/touch`, {
      method: 'POST',
      headers: { Authorization: 'Bearer bad', 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [] }),
    });
    assert.equal(response.status, 401);
  });
});

describe('folders', () => {
  let folderServer;
  let folderUrl;

  before(async () => {
    const app = createApp({ bucket, folders: ['mail-merge', 'forms'], authorize: async () => ({ caller: 'server' }) });
    folderServer = app.listen(0);
    await new Promise((resolve) => folderServer.once('listening', resolve));
    folderUrl = `http://127.0.0.1:${folderServer.address().port}`;
  });

  after(() => folderServer.close());

  const uploadTo = (query) => fetch(`${folderUrl}/upload${query}`, { method: 'POST', body: PNG });

  it('stores an image in the folder it names', async () => {
    const response = await uploadTo('?folder=forms');
    assert.equal(response.status, 200);
    assert.match((await response.json()).url, /\/example-bucket\/forms\/[0-9a-f-]{36}\.png$/);
  });

  it('refuses a folder not in the list, or none when there are several', async () => {
    for (const query of ['?folder=other', '?folder=../uploads', '']) {
      const response = await uploadTo(query);
      assert.equal(response.status, 400);
      assert.deepEqual(await response.json(), { error: 'The upload folder is not allowed.' });
    }
  });

  it('touches images in any of its folders only', async () => {
    const id = '3f9c1e2a-1b2c-4d5e-8f90-123456789abc.png';
    touched.length = 0;
    const response = await fetch(`${folderUrl}/touch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        urls: ['mail-merge', 'forms', 'uploads'].map(
          (folder) => `https://storage.googleapis.com/example-bucket/${folder}/${id}`
        ),
      }),
    });
    assert.deepEqual(await response.json(), { touched: 2 });
    assert.deepEqual(
      touched.map(({ name }) => name),
      [`mail-merge/${id}`, `forms/${id}`]
    );
  });

  it('refuses a folder name that is not letters, digits and dashes', () => {
    assert.throws(() => createApp({ bucket, folders: ['a/b'], authorize: async () => null }), /Each folder/);
  });
});
