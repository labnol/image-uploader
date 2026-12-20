# Image upload service for Cloud Run

A small service that stores images in a Cloud Storage bucket and answers each upload with `{ url, width, height }`. It was built for the images in [@labnol/email-editor](https://github.com/labnol/email-editor), and works for any app that needs public image links.

The browser never calls it. The page hands each image to your own server, such as the [Apps Script upload relay](apps-script/README.md) or [your app's server](#from-your-own-server), which sends it here with a shared secret, so the service's URL and the secret never reach the page.

```mermaid
sequenceDiagram
    participant Page as Editor page
    participant Relay as Upload relay (Apps Script)
    participant Service as Upload service (Cloud Run)
    participant Bucket as Cloud Storage bucket

    Page->>Relay: uploadImage({ type, data })
    Relay->>Service: POST /upload, with the secret
    Service->>Bucket: Save uploads/ID.png
    Service-->>Relay: { url, width, height }
    Relay-->>Page: { url, width, height }
    Note over Relay,Service: Each time the email is saved or sent
    Relay->>Service: POST /touch with the email's image URLs
```

- **Who can call it:** only requests with the secret in `Authorization: Bearer <secret>`. It sends no CORS headers, so a web page can't call it.
- **What it accepts:** PNG, JPEG, GIF and WebP up to 10 MB. The type is read from the file's bytes, so an SVG renamed `.png` is refused. Images over 40 million pixels are refused before they are decoded.
- **What it changes:** images wider than 1200 px are scaled down, keeping any animation. Photos are turned upright and lose their metadata, including the GPS location. Anything else is stored byte for byte.
- **Where:** `uploads/<random id>.<ext>`, or one [folder per app](#one-folder-per-app), cached for a year. The bucket can't be listed, so nobody can find another user's images.
- **How long:** a bucket rule deletes each image a year after it was last used. `POST /touch` with up to 100 image URLs marks them as used now.
- **Errors:** `{ "error": "…" }`, with a message for the user.

It is a starting point. Add rate limits, quotas per user or a virus scan if you need them.

Apps Script could write to the bucket by itself, but it can't decode images. It couldn't resize screenshots or remove a photo's GPS location, and it would need a long-lived service account key instead of a secret that only this service accepts.

## Set up

**1. Fill in `.env`.** Copy the example, then fill in your project, region and bucket. Set `UPLOAD_SECRET` to the output of `openssl rand -hex 32`. Git and `gcloud` both ignore `.env`, so it's neither committed nor uploaded with the code.

```bash
cp .env.example .env
```

Load it into your shell, so the commands below use its values. Run it again in a new terminal, or after you change `.env`.

```bash
source .env
```

`deploy.sh` sets the secret as an environment variable on the service, so anyone who can view the service in the Cloud console can read it. Keep that access to the people who manage the service.

**2. Create the bucket.** Email clients load images without signing in, so anyone with an image's URL can open it. Use this bucket only for email images.

```bash
gcloud storage buckets create "gs://$BUCKET" --project="$PROJECT" --location="$REGION" --uniform-bucket-level-access
```

```bash
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member=allUsers --role=roles/storage.legacyObjectReader
```

This role lets anyone open an image but not list the bucket. Don't use `roles/storage.objectViewer`, which also allows listing.

**3. Delete unused images.** This rule deletes images in `uploads/` a year after they were last used. To change the time, edit `daysSinceCustomTime` in `lifecycle.json`, and with [folders](#one-folder-per-app), list each one in `matchesPrefix`. Old sent emails show a broken image once theirs is deleted.

The command replaces the bucket's lifecycle rules. For a bucket that already has some, add them to `lifecycle.json` first.

```bash
gcloud storage buckets update "gs://$BUCKET" --lifecycle-file=lifecycle.json
```

**4. Create a service account.** It can add files and change their dates, but not read, list or delete them.

```bash
gcloud iam service-accounts create email-images --project="$PROJECT"
```

```bash
gcloud iam roles create emailImages --project="$PROJECT" --title="Email images" --permissions=storage.objects.create,storage.objects.update
```

```bash
gcloud storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:email-images@$PROJECT.iam.gserviceaccount.com" --role="projects/$PROJECT/roles/emailImages"
```

**5. Deploy.**

```bash
./deploy.sh
```

Cloud Build builds the `Dockerfile`, so you don't need Docker. The service is deployed with `--allow-unauthenticated` because Apps Script can't sign in to Cloud Run, so the service checks the secret itself. The script prints the service's URLs. Run it again to deploy a change. A variable set in the shell wins over the file, as in `REGION=europe-west1 ./deploy.sh`.

**6. Set up the [Apps Script upload relay](apps-script/README.md),** or a route in [your own server](#from-your-own-server).

### Settings

| Variable          | Example                      |                                                                                         |
| ----------------- | ---------------------------- | --------------------------------------------------------------------------------------- |
| `BUCKET`          | `my-email-images`            | Where images go.                                                                        |
| `FOLDERS`         | `mail-merge,forms`           | Optional: the folders uploads may go to. See [One folder per app](#one-folder-per-app). |
| `PUBLIC_BASE_URL` | `https://images.example.com` | Optional: a domain in front of the bucket, such as a load balancer with Cloud CDN.      |
| `MAX_WIDTH`       | `1200`                       | Optional: wider images are scaled down to this many pixels.                             |
| `MAX_UPLOAD_MB`   | `10`                         | Optional: the largest upload. Pass the same to the editor as `maxImageSize`.            |

`deploy.sh` also reads `PROJECT`, `REGION` and `UPLOAD_SECRET`, and optionally `SERVICE` (default `email-images`), `SERVICE_ACCOUNT` and `MAX_INSTANCES` (default 10, to limit the cost of a flood).

## From your own server

A web app, such as a React app on Cloud Run, uploads through a route on its own server, which adds the secret. Give that server `UPLOAD_SERVICE_URL` (the URL `deploy.sh` prints, without `/upload`) and `UPLOAD_SECRET` in its environment. In Express:

```js
// requireUser is your own sign-in check: without one, anyone could upload through this route
app.post('/api/upload', requireUser, express.raw({ type: () => true, limit: '10mb' }), async (request, response) => {
  const result = await fetch(`${process.env.UPLOAD_SERVICE_URL}/upload?folder=forms`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.UPLOAD_SECRET}`, 'Content-Type': 'application/octet-stream' },
    body: request.body,
  });
  response.status(result.status).json(await result.json());
});
```

The page sends the file as it is:

```jsx
const uploadImage = async (file) => {
  const response = await fetch('/api/upload', { method: 'POST', body: file });
  const body = await response.json();
  // The editor shows the message through onError
  if (!response.ok) throw new Error(body.error);
  return body;
};

<EmailEditor value={html} onChange={setHtml} onUploadImage={uploadImage} maxImageSize={10 * 1024 * 1024} />;
```

To keep an email's images, have the server send `POST /touch` with the secret and `{ "urls": [...] }`, the email's image URLs, whenever the email is saved or sent.

## One folder per app

Several apps can share one service and bucket, each with its own folder. Set `FOLDERS=mail-merge,forms` in `.env` and deploy. Each upload then names its folder, as `POST /upload?folder=forms`, and any other folder is refused. The Apps Script relay sends the `UPLOAD_FOLDER` Script Property.

Folder names are lowercase letters, digits and dashes. Without `FOLDERS`, images go to `uploads/`.

## Change the secret

The service accepts several secrets separated by commas, so uploads keep working while you change it:

1. Set `UPLOAD_SECRET=OLD,NEW` in `.env`, and run `./deploy.sh`.
2. Put the new secret in Script Properties, or wherever your server keeps it.
3. Set `UPLOAD_SECRET=NEW`, and run `./deploy.sh` again.

Each older revision of the service keeps the secret it was deployed with. To remove an old secret for good, delete those revisions in the Cloud console.

## Run it locally

```bash
npm install
```

```bash
npm test
```

The tests use a stand-in bucket, so they need no Google Cloud account. To run against a real bucket, sign in with `gcloud auth application-default login`, copy `.env.example` to `.env`, fill in `BUCKET` and `UPLOAD_SECRET`, and run `npm start`.
