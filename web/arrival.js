(() => {
  if (location.hash || !matchMedia("(prefers-reduced-motion: no-preference)").matches) return;
  try {
    if (sessionStorage.getItem("sensefusion-arrival")) return;
    sessionStorage.setItem("sensefusion-arrival", "seen");
  } catch {
    // A browser that blocks storage can still show the short entrance.
  }

  const root = document.documentElement;
  const finish = () => {
    root.classList.remove("first-arrival");
    listeners.abort();
    clearTimeout(deadline);
  };
  const listeners = new AbortController();
  const {signal} = listeners;
  const deadline = setTimeout(finish, 1600);
  root.classList.add("first-arrival");
  document.addEventListener("animationend", event => {
    if (event.animationName === "arrival-exit") finish();
  }, {signal});
  for (const event of ["focusin", "pointerdown", "keydown", "wheel"]) {
    document.addEventListener(event, finish, {once: true, passive: true, signal});
  }
})();
