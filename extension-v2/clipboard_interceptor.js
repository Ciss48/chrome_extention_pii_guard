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
})();
