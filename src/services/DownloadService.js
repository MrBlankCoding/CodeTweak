export class DownloadService {
  async download(args) {
    const { url, name, saveAs, conflictAction } = args;
    const downloadUrl = typeof url === 'object' && url ? url.url : url;
    const filename = typeof url === 'object' && url ? url.name || url.filename : name;

    if (typeof downloadUrl !== 'string' || !/^(https?|blob|data):/i.test(downloadUrl)) {
      return { error: 'Only http(s), blob, or data URLs may be downloaded.' };
    }

    if (
      filename !== undefined &&
      (typeof filename !== 'string' ||
        /(^|[\\/])\.\.([\\/]|$)/.test(filename) ||
        filename.length > 255)
    ) {
      return { error: 'Invalid filename.' };
    }

    return new Promise((resolve) => {
      chrome.downloads.download(
        {
          url: downloadUrl,
          filename: filename,
          ...(typeof saveAs === 'boolean' && { saveAs }),
          ...(['uniquify', 'overwrite', 'prompt'].includes(conflictAction) && { conflictAction }),
        },
        (downloadId) => {
          if (chrome.runtime.lastError) {
            resolve({ error: chrome.runtime.lastError.message });
          } else {
            resolve({ result: { downloadId } });
          }
        }
      );
    });
  }
}
