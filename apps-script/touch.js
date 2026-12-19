/* Keeps an email's images from being deleted. Needs IMAGE_BASE_URL in Script Properties, the start of the image
 * URLs the service returns: https://storage.googleapis.com/<bucket>, or the service's PUBLIC_BASE_URL. */

/* global callUploadService_ -- from service.js: Apps Script files share one scope */

/**
 * Call it from your own code whenever an email is saved or sent. The name ends in "_", so the page can't call it.
 * @param {string} html The email body
 */
function keepImages_(html) {
  const base = PropertiesService.getScriptProperties().getProperty('IMAGE_BASE_URL')?.replace(/\/+$/, '');
  if (!base) throw new Error('Set IMAGE_BASE_URL in Script Properties.');
  // Only our bucket's images: the service skips other URLs anyway, but they would count toward its 100 per call
  const urls = [...html.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/gi)]
    .map(([, src]) => src.replaceAll('&amp;', '&'))
    .filter((url) => url.startsWith(`${base}/`));
  if (!urls.length) return;
  callUploadService_('/touch', { contentType: 'application/json', payload: JSON.stringify({ urls }) });
}
