export const MAX_TOUCH = 100; // images per /touch call

/**
 * POST /touch: keep an email's images alive. Call it with the email's image URLs whenever it is saved or sent.
 * Each image's date moves to now, so the bucket's lifecycle rule counts from its last use, not its upload.
 * Answers { touched } with how many were updated; other URLs, and images already deleted, are skipped.
 * @param {{ bucket: import('@google-cloud/storage').Bucket, base: string, folders: string[] }} options
 */
export const touchRoute = ({ bucket, base, folders }) => {
  // The object name for one of our image URLs, or null for any other URL
  const namePattern = new RegExp(`^(${folders.join('|')})/[0-9a-f-]{36}\\.(png|jpg|gif|webp)$`);
  const nameOf = (url) => {
    if (typeof url !== 'string' || !url.startsWith(`${base}/`)) return null;
    const name = url.slice(base.length + 1).split(/[?#]/)[0];
    return namePattern.test(name) ? name : null;
  };

  return async (request, response) => {
    const urls = Array.isArray(request.body?.urls) ? request.body.urls : [];
    const names = [...new Set(urls.map(nameOf).filter(Boolean))].slice(0, MAX_TOUCH);
    const customTime = new Date().toISOString();
    const results = await Promise.allSettled(names.map((name) => bucket.file(name).setMetadata({ customTime })));
    results
      .filter((result) => result.status === 'rejected' && result.reason?.code !== 404)
      .forEach((result) => console.error(result.reason));
    return response.json({ touched: results.filter((result) => result.status === 'fulfilled').length });
  };
};
