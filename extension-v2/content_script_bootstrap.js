(() => {
  const url = chrome.runtime.getURL("content_script.js");
  import(url).catch((error) => {
    // Keep startup failures visible during development.
    console.error("[PII Guard] content script bootstrap failed:", error);
  });
})();
