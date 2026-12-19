/* Calls the upload service with the upload secret. Set UPLOAD_SERVICE_URL (as printed by deploy.sh, without /upload)
 * and UPLOAD_SECRET in Script Properties; neither reaches the page. The name ends in "_", so google.script.run
 * can't call it and the page can't send anything else to the service. */

function callUploadService_(path, options) {
  const properties = PropertiesService.getScriptProperties();
  const service = properties.getProperty('UPLOAD_SERVICE_URL');
  const secret = properties.getProperty('UPLOAD_SECRET');
  if (!service || !secret) throw new Error('Set UPLOAD_SERVICE_URL and UPLOAD_SECRET in Script Properties.');
  const response = UrlFetchApp.fetch(`${service}${path}`, {
    ...options,
    method: 'post',
    headers: { Authorization: `Bearer ${secret}` },
    // Read the service's { error } message instead of UrlFetchApp's generic one
    muteHttpExceptions: true,
  });
  const body = JSON.parse(response.getContentText() || '{}');
  if (response.getResponseCode() !== 200) throw new Error(body.error || 'The image could not be uploaded.');
  return body;
}
