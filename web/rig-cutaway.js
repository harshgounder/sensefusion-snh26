(() => {
  const sheet = document.getElementById("rig-cutaway");
  const ink = sheet.getContext("2d");
  if (!ink) return;
  let current;
  let limits = [];
  const bottleDepth = 136;
  const stone = "#2c5146";
  const water = "#238c6d";
  const paper = "#eaf0e7";

  function stroke(points, color, weight = 1.5) {
    ink.beginPath();
    for (const [i, point] of points.entries()) {
      if (i) ink.lineTo(...point);
      else ink.moveTo(...point);
    }
    ink.strokeStyle = color;
    ink.lineWidth = weight;
    ink.lineCap = "round";
    ink.lineJoin = "round";
    ink.stroke();
  }

  function circle(x, y, radius, rim, center, weight = 1.5) {
    ink.beginPath();
    ink.arc(x, y, radius, 0, Math.PI * 2);
    if (center) {
      ink.fillStyle = center;
      ink.fill();
    }
    ink.lineWidth = weight;
    ink.strokeStyle = rim;
    ink.stroke();
  }

  function text(str, x, y, size = 12, color = stone) {
    ink.font = `${size}px ui-monospace, monospace`;
    ink.textAlign = "center";
    ink.fillStyle = color;
    ink.fillText(str, x, y);
  }

  function pipe(points, flowing) {
    stroke(points, "#58766a", 9);
    stroke(points, flowing ? "#abd1bc" : paper, 5);
  }

  function arrow(x, y, color = stone) {
    stroke([[x - 6, y - 4], [x, y], [x - 6, y + 4]], color, 1.8);
  }

  function tank(x, label, level, index, compact) {
    const top = 61;
    const bottom = top + bottleDepth;
    const right = x + 154;
    const finite = Number.isFinite(level);
    const full = limits.find(node => node.id === `tank${index}`)?.max_level_mm ?? 600;
    const lineY = finite ? bottom - Math.max(0, Math.min(1, level / full)) * bottleDepth : bottom;
    ink.fillStyle = "#f9faf3";
    ink.fillRect(x, top, 154, bottleDepth);
    if (finite) {
      const fill = ink.createLinearGradient(0, lineY, 0, bottom);
      fill.addColorStop(0, "#abd8c0");
      fill.addColorStop(1, "#73b597");
      ink.fillStyle = fill;
      ink.fillRect(x, lineY, 154, bottom - lineY);
      stroke([[x, lineY], [right, lineY]], water, 2);
    } else {
      ink.save();
      ink.beginPath();
      ink.rect(x, top, 154, bottleDepth);
      ink.clip();
      for (let offset = -130; offset < 155; offset += 12) {
        stroke([[x + offset, bottom], [x + offset + 128, top]], "#c0ccc0", 1);
      }
      ink.restore();
    }
    for (let i = 1; i < 8; i += 1) {
      const y = bottom - i * bottleDepth / 8;
      stroke([[right - 15, y], [right - 7, y]], "#859c90", 1);
    }
    stroke([[x, top], [x, bottom - 5], [x + 5, bottom], [right - 5, bottom], [right, bottom - 5], [right, top]], stone, 2.3);
    stroke([[x + 5, top], [right - 5, top]], "#90a69a", 1);
    text(label, x + 77, 45, compact ? 23 : 14);
  }

  function paint() {
    if (!current) return;
    const width = sheet.clientWidth;
    const height = sheet.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const W = 1000;
    const H = 256;
    const scale = Math.min(width / W, height / H);
    if (sheet.width !== Math.round(width * ratio) || sheet.height !== Math.round(height * ratio)) {
      sheet.width = Math.round(width * ratio);
      sheet.height = Math.round(height * ratio);
    }
    ink.setTransform(ratio, 0, 0, ratio, 0, 0);
    ink.clearRect(0, 0, width, height);
    ink.translate((width - W * scale) / 2, (height - H * scale) / 2);
    ink.scale(scale, scale);
    for (let x = 18; x < W; x += 18) {
      for (let y = 18; y < H; y += 18) {
        ink.fillStyle = "#cedacf";
        ink.fillRect(x, y, 1.3, 1.3);
      }
    }
    const compact = width < 630;
    const transferred = current.intertank_flow > 0;
    const running = current.pump_running === true;
    const outlet = current.outlet_flow > 0;
    const admitted = current.recovery === "admitted";
    pipe([[55, 164], [99, 164], [99, 128], [386, 128], [386, 83], [424, 83]], running);
    pipe([[541, 185], [610, 185], [610, 165], [669, 165]], transferred);
    pipe([[806, 185], [873, 185], [873, 163], [946, 163]], outlet);

    circle(98, 144, 26, stone, running ? "#c5e4d3" : paper, 2.8);
    circle(98, 144, 14, stone, paper);
    for (let blade = 0; blade < 3; blade += 1) {
      const angle = blade * 2 * Math.PI / 3 + (running ? current.t : 0);
      stroke([[98, 144], [98 + Math.cos(angle) * 10, 144 + Math.sin(angle) * 10]], stone, 2);
    }
    if (running) arrow(339, 128, water);
    if (transferred) arrow(602, 185, water);
    if (outlet) arrow(935, 163, water);
    const valve = 282;
    stroke([[valve - 14, 117], [valve + 14, 139], [valve + 14, 117], [valve - 14, 139], [valve - 14, 117]], stone);
    stroke([[valve, 115], [valve, 93], [valve + Math.cos(current.valve * Math.PI / 180) * 18, 93 - Math.sin(current.valve * Math.PI / 180) * 18]], stone, 2);
    circle(211, 128, 14, admitted ? water : "#9b4a35", "#fbf9ef", 2);
    text(admitted ? "•" : "×", 211, 134, 17, admitted ? water : "#9b4a35");
    tank(421, compact ? "LT101" : "Tank 01 · LT101", current.level, 1, compact);
    tank(668, compact ? "LT102" : "Tank 02 · LT102", current.level2, 2, compact);
    text("PT101", 110, 94, compact ? 21 : 12);
    text("FT101", 211, 165, compact ? 20 : 12, admitted ? water : "#9b4a35");
    text("ZT101", valve + 3, 165, compact ? 20 : 12);
    text("FT102", 911, 145, compact ? 22 : 12);
    if (!compact) {
      text("Centrifugal pump", 99, 205);
      text("Controlled inlet", 352, 150, 11);
      text("Gravity transfer", 615, 213, 11);
    }
    stroke([[929, 181], [956, 181]], stone, 1);
    stroke([[936, 187], [949, 187]], stone, 1);
  }

  document.addEventListener("rig-frame", ({detail}) => {
    current = detail.frame;
    limits = detail.topology?.nodes ?? [];
    paint();
  });
  new ResizeObserver(paint).observe(sheet);
})();
