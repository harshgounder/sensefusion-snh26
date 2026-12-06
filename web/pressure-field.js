/* Illustrative flow field for the masthead. Replay measurements use their own canvas. */
(() => {
  const canvas = document.querySelector("#pressure-field");
  const context = canvas.getContext("2d");
  if (!context) return;
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let width = 0;
  let height = 0;
  let visible = true;
  let frame = 0;
  let lastPaint = 0;

  function position(progress, angle, time) {
    const mobile = width < 620;
    const centerX = width * (mobile ? .69 : .61);
    const centerY = height * (mobile ? .51 : .56);
    const scale = Math.min(height, width * (mobile ? 1.3 : .49));
    const squeeze = .25 - .148 * Math.exp(-Math.pow(progress * 3.2, 2));
    const radius = scale * squeeze;
    const bend = scale * (.17 * Math.sin(progress * 2.1) - .16 * progress);
    const wave = .026 * Math.sin(progress * 5.1 + time * .46 + angle * 3) * scale;
    const depth = Math.cos(angle);
    const vertical = Math.sin(angle);
    return [
      centerX + scale * progress * .92 + radius * depth * .53 + bend * .2,
      centerY - progress * scale * .155 + bend + radius * vertical + wave,
      depth
    ];
  }

  function draw(time) {
    context.clearRect(0, 0, width, height);
    const mobile = width < 620;
    const axis = width * (mobile ? .69 : .61);
    const halo = context.createRadialGradient(axis, height * .54, height * .024,
                                             axis, height * .54, height * .71);
    halo.addColorStop(0, "rgba(82,117,225,.25)");
    halo.addColorStop(.45, "rgba(41,57,158,.12)");
    halo.addColorStop(1, "rgba(8,15,44,0)");
    context.fillStyle = halo;
    context.fillRect(0, 0, width, height);

    context.globalCompositeOperation = "screen";
    const core = context.createRadialGradient(axis + height * .018, height * .55, 0,
                                             axis + height * .018, height * .55, height * .2);
    core.addColorStop(0, "rgba(255,208,125,.43)");
    core.addColorStop(.34, "rgba(186,127,232,.22)");
    core.addColorStop(1, "rgba(123,119,230,0)");
    context.fillStyle = core;
    context.fillRect(axis - height * .22, height * .33, height * .46, height * .44);
    const tint = context.createLinearGradient(axis - height * .85, 0, axis + height * .87, 0);
    tint.addColorStop(0, "rgba(32,66,125,0)");
    tint.addColorStop(.33, "rgba(99,154,255,.18)");
    tint.addColorStop(.51, "rgba(255,211,147,.32)");
    tint.addColorStop(.63, "rgba(138,133,240,.24)");
    tint.addColorStop(1, "rgba(80,128,250,0)");
    context.strokeStyle = tint;
    context.lineWidth = .65;
    for (let stream = 0; stream < 14; stream += 1) {
      const angle = stream * Math.PI * 2 / 14;
      context.beginPath();
      for (let sample = 0; sample <= 45; sample += 1) {
        const [x, y] = position(sample / 45 * 2.25 - 1.125, angle, time);
        if (sample === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.stroke();
    }
    for (let contour = 0; contour < 41; contour += 1) {
      const angle = contour * Math.PI * 2 / 41;
      const face = Math.max(0, Math.cos(angle)) * .65 + .35;
      for (let sample = 0; sample < 69; sample += 1) {
        const ratio = sample / 68;
        const u = ratio * 2.25 - 1.125;
        const [x, y, depth] = position(u, angle, time);
        const fade = Math.pow(Math.sin(ratio * Math.PI), .45);
        const pulse = Math.pow(Math.max(0, Math.cos(time * .78 - u * 7 + contour * .068)), 5);
        const throat = Math.exp(-Math.pow((u - .025) * 6.0, 2));
        const jitter = Math.sin(contour * 32.17 + sample * 13.67);
        const alpha = (.25 + pulse * .49 + throat * .49) * fade * face;
        const warm = throat > .29 && depth > -.22;
        const color = warm ? (throat > .75 ? "243,195,120" : "217,121,114")
                           : contour % 7 < 3 ? "113,202,247" : "89,111,238";
        context.fillStyle = "rgba(" + color + "," + alpha + ")";
        const size = .65 + (pulse + throat) * .68 + (jitter + 1) * .21;
        if ((sample + contour * 3) % 17 === 0 && throat > .3 && !mobile) {
          context.font = "8px ui-monospace, monospace";
          context.fillText(String((sample * 7 + contour * 3) % 10), x, y);
        } else {
          context.fillRect(x, y + jitter * 1.15, size, size);
        }
      }
    }
    context.globalCompositeOperation = "source-over";
  }

  function tick(now) {
    if (now - lastPaint >= 40) {
      draw(now / 1000);
      lastPaint = now;
    }
    frame = visible && !reducedMotion.matches ? requestAnimationFrame(tick) : 0;
  }

  function resume() {
    if (!frame && visible && !reducedMotion.matches) frame = requestAnimationFrame(tick);
    if (reducedMotion.matches && width && height) draw(0);
  }

  new ResizeObserver(() => {
    const bounds = canvas.getBoundingClientRect();
    width = bounds.width;
    height = bounds.height;
    if (!width || !height) return;
    const density = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.setTransform(density, 0, 0, density, 0, 0);
    draw(reducedMotion.matches ? 0 : performance.now() / 1000);
    resume();
  }).observe(canvas);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    resume();
  }).observe(canvas);
  reducedMotion.addEventListener("change", resume);
})();
