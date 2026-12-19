# Apps Script sample: uploads

Apps Script functions for an add-on that uses the editor. They pass its images to the [Cloud Run upload service](../README.md), whose URL and secret stay in Script Properties and never reach the page, and keep those images from being deleted.

- `upload.js` has `uploadImage`, the one function the page can call.
- `service.js` calls the service with the secret.
- `touch.js` has `keepImages_(html)`, which stops an email's images from being deleted.

## Set up

1. Copy the three files into your Apps Script project.
2. In Project Settings > Script Properties, set:

   | Property             | Value                                                              |
   | -------------------- | ------------------------------------------------------------------ |
   | `UPLOAD_SERVICE_URL` | The URL `deploy.sh` prints, without `/upload`                      |
   | `UPLOAD_SECRET`      | The secret, from the command below. Keep it only here.             |
   | `IMAGE_BASE_URL`     | `https://storage.googleapis.com/BUCKET`, or your `PUBLIC_BASE_URL` |
   | `UPLOAD_FOLDER`      | Optional: this add-on's folder, when the service sets `FOLDERS`    |

   ```bash
   gcloud secrets versions access latest --secret=email-images-upload-secret --project=PROJECT
   ```

3. If your manifest lists `oauthScopes`, add `https://www.googleapis.com/auth/script.external_request`.

To check it, run `uploadImage({ type: 'image/png', data: '…' })` from the script editor with a small image's base64. It returns `{ url, width, height }`, or the service's error message.

## In the page

`google.script.run` can't send a `File`, so the image goes as base64:

```jsx
import { EmailEditor, readAsDataURL } from '@labnol/email-editor';

const uploadImage = async (file) => {
  const dataUrl = await readAsDataURL(file);
  return new Promise((resolve, reject) => {
    google.script.run
      .withSuccessHandler(resolve)
      // The editor shows the message through onError
      .withFailureHandler((error) => reject(new Error(error.message)))
      .uploadImage({ type: file.type, data: dataUrl.slice(dataUrl.indexOf(',') + 1) });
  });
};

// Match the service's limit, so a file that is too big is caught before it uploads
<EmailEditor
  value={html}
  onChange={setHtml}
  onUploadImage={uploadImage}
  onError={showToast}
  maxImageSize={10 * 1024 * 1024}
/>;
```

## Before sending

In the page, check the editor before you hand the email to your send function. `getUnknownFields()` lists the fields in the text that are not in `fields`, usually typos: they would reach every recipient unfilled.

```jsx
const editor = useRef(null);

const onClickSend = () => {
  if (editor.current.isUploading()) return showToast('Please wait for the image to finish uploading.');
  const unknown = editor.current.getUnknownFields();
  if (unknown.length) return showToast(`These fields are not in your sheet: ${unknown.join(', ')}`);
  // sendEmails is your own function
  google.script.run.withFailureHandler((error) => showToast(error.message)).sendEmails(editor.current.getValue());
};

// fields: the sheet's column names. Without them no field counts as unknown.
<EmailEditor ref={editor} fields={columns} value={html} onChange={setHtml} />;
```

## Keep images alive

Call `keepImages_(html)` with the email's HTML from your own save and send code. Each of the email's images then gets another year before it is deleted. Once per save or per sending run is enough, not once per recipient.

## Good to know

- Anyone who can run the script can upload through it. If uploads are a paid feature, check the user's plan in `uploadImage`.
- Each upload uses one `UrlFetchApp` call from the script's daily quota. Base64 makes it about a third larger, and `google.script.run` adds a second or so.
