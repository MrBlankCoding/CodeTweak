import logger from '../shared/utils/logger.js';

function copy(data, mimeType) {
  const onCopy = (event) => {
    event.preventDefault();
    event.clipboardData.setData(mimeType, data);
  };
  document.addEventListener('copy', onCopy);
  try {
    if (!document.execCommand('copy')) throw new Error('Copy command was rejected.');
  } finally {
    document.removeEventListener('copy', onCopy);
  }
}

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.target !== 'offscreen' || request.type !== 'copy-to-clipboard') return;
  try {
    copy(request.data, request.mimeType || 'text/plain');
    sendResponse({ success: true });
  } catch (error) {
    logger.error('Failed to copy to clipboard:', error);
    sendResponse({ success: false, error: error.message });
  }
});
