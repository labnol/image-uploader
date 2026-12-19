/* The editor page hands images to uploadImage with google.script.run. It's the one function the page can call:
 * google.script.run only calls top-level function declarations, and never ones ending in "_". */

/* global callUploadService_ -- from service.js: Apps Script files share one scope */

/**
 * Called by the page: store one image and answer { url, width, height } for the editor.
 * @param {{ type: string, data: string }} image The file's MIME type and its contents as base64
 */
function uploadImage({ type, data }) {
  // From Script Properties, not the page, so a user can't store images in another app's folder
  const folder = PropertiesService.getScriptProperties().getProperty('UPLOAD_FOLDER');
  const path = folder ? `/upload?folder=${encodeURIComponent(folder)}` : '/upload';
  return callUploadService_(path, { contentType: type, payload: Utilities.base64Decode(data) });
}
