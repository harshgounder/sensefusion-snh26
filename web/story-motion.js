(() => {
  const canvas = document.getElementById("story-route");
  const pen = canvas.getContext("2d");
  if (!pen) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const incident = document.getElementById("incident");
  const rig = document.getElementById("rig-story");
  const opening = document.querySelector(".intro-action");
  const significance = document.getElementById("why-it-matters");
  const reveals = [...document.querySelectorAll("[data-reveal]")];
  let route = [];
  let width = 0;
  let height = 0;
  let drawing = 0;
  let revealedY = null;

  function rect(element) {
    const b = element.getBoundingClientRect();
    return {left: b.left, right: b.right, y: b.top + scrollY, height: b.height, mid: b.left + b.width / 2};
  }

  function pathThrough(points) {
    const slopes = points.map((point, i) => {
      if (i === 0 || i === points.length - 1) return 0;
      const [before, after] = [points[i - 1], points[i + 1]];
      if ((point[0] - before[0]) * (after[0] - point[0]) <= 0) return 0;
      return (after[0] - before[0]) / (after[1] - before[1]);
    });
    return points.slice(0, -1).flatMap((from, i) => {
      const to = points[i + 1];
      const dy = to[1] - from[1];
      return Array.from({length: 41}, (_, step) => {
        const t = step / 40;
        const tt = t * t;
        const ttt = tt * t;
        const x = (2 * ttt - 3 * tt + 1) * from[0] +
          (ttt - 2 * tt + t) * slopes[i] * dy +
          (-2 * ttt + 3 * tt) * to[0] +
          (ttt - tt) * slopes[i + 1] * dy;
        return [x, from[1] + dy * t];
      });
    });
  }

  function measure() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);

    const start = rect(opening);
    const first = rect(incident.querySelector(".exhibit-copy"));
    const plot = rect(incident.querySelector("figure"));
    const image = rect(rig.querySelector("figure"));
    const second = rect(rig.querySelector(".exhibit-copy"));
    const section1 = rect(incident);
    const section2 = rect(rig);
    const explanation = rect(significance);
    const compact = width <= 800;
    const gutter = compact ? 23 : Math.min(110, width * .088);
    const leadImage = rect(document.querySelector(".opening-scene"));
    const hint = compact ? [gutter + 2, leadImage.y + leadImage.height + 10]
      : [start.mid, start.y + start.height + 9];
    const approach = [compact ? gutter : (first.right + plot.left) / 2, first.y + first.height * .47];
    const crossover = [compact ? gutter - 8 : width * .46, section2.y + section2.height * .095];
    const outlet = [compact ? gutter + 4 : (image.right + second.left) / 2, image.y + image.height * .70];
    const end = [compact ? gutter : width * .44, explanation.y - 20];
    // Each bend follows a gap between exhibits. The mobile path uses the artwork's outer margin.
    route = pathThrough([
      hint,
      [compact ? gutter + 4 : width * .508, section1.y + section1.height * .14],
      approach,
      [compact ? gutter + 9 : width * .487, section1.y + section1.height * .78],
      crossover,
      outlet,
      end,
    ].sort((a, b) => a[1] - b[1]));
    schedule();
  }

  function paint() {
    drawing = 0;
    if (!route.length) return;
    const position = scrollY;
    const end = route.at(-1);
    const target = Math.min(end[1], position + height * .655);
    if (revealedY === null || reduced.matches || Math.abs(target - revealedY) > height * 1.2) {
      revealedY = target;
    } else {
      revealedY += (target - revealedY) * .21;
    }
    pen.clearRect(0, 0, width, height);
    const limit = reduced.matches ? end[1] : revealedY;
    if (limit >= route[0][1] && end[1] >= position - 18) {
      let point = route[0];
      pen.beginPath();
      pen.moveTo(point[0], point[1] - position);
      for (const next of route.slice(1)) {
        if (next[1] > limit) {
          const t = (limit - point[1]) / (next[1] - point[1]);
          point = [point[0] + (next[0] - point[0]) * t, limit];
          pen.lineTo(point[0], point[1] - position);
          break;
        }
        point = next;
        pen.lineTo(point[0], point[1] - position);
      }
      pen.lineWidth = width > 800 ? 1.7 : 1.35;
      pen.lineCap = "round";
      pen.strokeStyle = "#bb6047";
      pen.stroke();
      if (point[1] > position + 62 && point[1] < position + height) {
        pen.beginPath();
        pen.arc(point[0], point[1] - position, 9, 0, Math.PI * 2);
        pen.fillStyle = "rgba(219,119,89,.16)";
        pen.fill();
        pen.beginPath();
        pen.arc(point[0], point[1] - position, 3.8, 0, Math.PI * 2);
        pen.fillStyle = "#db795b";
        pen.fill();
      }
    }
    if (!reduced.matches && Math.abs(target - revealedY) > .25) schedule();
  }

  function schedule() {
    if (!drawing) drawing = requestAnimationFrame(paint);
  }

  if (!reduced.matches) {
    document.documentElement.classList.add("story-ready");
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        entry.target.dataset.entered = "";
        observer.unobserve(entry.target);
      }
    }, {threshold: .23});
    reveals.forEach(element => observer.observe(element));
  }
  window.addEventListener("scroll", schedule, {passive: true});
  reduced.addEventListener("change", schedule);
  new ResizeObserver(measure).observe(document.querySelector("main"));
  document.fonts.ready.then(measure);
})();
