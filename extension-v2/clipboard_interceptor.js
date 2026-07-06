(function () {
  let activeCopyEvent = null;

  window.addEventListener(
    "copy",
    (event) => {
      activeCopyEvent = event;
      queueMicrotask(() => {
        activeCopyEvent = null;
      });
    },
    true
  );

  window.addEventListener("__ss_resolved", (event) => {
    if (!activeCopyEvent) return;
    const restored = event?.detail?.text;
    if (!restored) return;
    activeCopyEvent.preventDefault();
    activeCopyEvent.clipboardData?.setData("text/plain", restored);
  });

  // Programmatic copy path: AI "Copy" buttons call navigator.clipboard.writeText.
  const PLACEHOLDER_RE = /\[[A-Z_]+_\d+\]/;
  const clip = navigator.clipboard;
  if (clip && typeof clip.writeText === "function") {
    const origWriteText = clip.writeText.bind(clip);
    let requestSeq = 0;
    clip.writeText = function (text) {
      if (typeof text !== "string" || !PLACEHOLDER_RE.test(text)) {
        return origWriteText(text);
      }
      return new Promise((resolve, reject) => {
        const id = ++requestSeq;
        let settled = false;
        const finish = (value) => {
          if (settled) return;
          settled = true;
          window.removeEventListener("__ss_write_resolved", onResolved);
          origWriteText(value).then(resolve, reject);
        };
        const onResolved = (event) => {
          if (event?.detail?.id !== id) return;
          finish(event?.detail?.text ?? text);
        };
        window.addEventListener("__ss_write_resolved", onResolved);
        window.dispatchEvent(new CustomEvent("__ss_write_request", { detail: { id, text } }));
        // If the ISO side does not answer in time, fall back to the original (safe placeholder) text.
        setTimeout(() => finish(text), 1000);
      });
    };
  }
})();
