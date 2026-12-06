const ink = "#f4f6ff";
const muted = "#a5b3cb";
const cyan = "#62dfd2";
const violet = "#a999ff";
const amber = "#ffd480";

function text(s, label, opts) {
  s.text(label, { font: "body", color: ink, maxWidth: 840, sfx: false, ...opts });
}

function node(s, label, { x = 540, y, w = 760, h = 184, color, ...opts }) {
  s.box(label, {
    x, y, w, h, color, fill: "#122035", size: 42, textColor: ink,
    font: "body", radius: 22, sfx: false, ...opts,
  });
}

function link(s, from, to, at, color = muted) {
  s.arrow(from, to, { at, color, width: 4, headSize: 19, sfx: false });
}

function flow(s, scene) {
  const issueAt = scene.problem_label ? "#problem" : "#setup";
  node(s, scene.before, { y: 570, color: cyan, icon: "layers", at: scene.setupAt });
  if (scene.detail) text(s, scene.detail, { x: 540, y: 708, size: 32, color: muted, at: issueAt });
  if (scene.problem_label) {
    link(s, [540, 750], [540, 782], issueAt, amber);
    node(s, scene.problem_label, { y: 890, color: amber, dashed: true, at: issueAt });
  }
  link(s, [540, scene.problem_label ? 990 : 755], [540, 1080], "#payoff", cyan);
  node(s, scene.after, { y: 1190, color: cyan, icon: "circle-check", at: "#payoff" });
}

function terminal(s, scene) {
  node(s, "", { y: 640, h: 290, color: violet, at: scene.setupAt });
  text(s, scene.before, { x: 215, y: 550, size: 39, maxWidth: 650, align: "left", bold: true, at: scene.setupAt });
  if (scene.detail) text(s, scene.detail, {
    x: 215, y: 680, maxWidth: 650, size: 38, align: "left", font: "mono", enter: "type", at: scene.problem_label ? "#problem" : scene.setupAt,
  });
  if (scene.problem_label) {
    link(s, [540, 795], [540, 820], "#problem", amber);
    node(s, scene.problem_label, { y: 920, color: amber, dashed: true, at: "#problem" });
  }
  link(s, [540, scene.problem_label ? 1020 : 795], [540, 1090], "#payoff", cyan);
  node(s, scene.after, { y: 1200, color: cyan, icon: "circle-check", at: "#payoff" });
}

function comparison(s, scene) {
  text(s, "BUILT SO FAR", { x: 540, y: 494, size: 32, color: violet, bold: true, at: scene.setupAt });
  node(s, scene.before, { y: 612, h: 155, color: violet, at: scene.setupAt });
  if (scene.problem_label) {
    text(s, "WHAT BREAKS", { x: 540, y: 758, size: 32, color: amber, bold: true, at: "#problem" });
    node(s, scene.problem_label, { y: 875, h: 155, color: amber, dashed: true, at: "#problem" });
  }
  text(s, "NEXT SOLUTION", { x: 540, y: 1034, size: 32, color: cyan, bold: true, at: "#payoff" });
  node(s, scene.after, { y: 1152, h: 155, color: cyan, at: "#payoff" });
}

const layouts = { flow, terminal, comparison };
const scenes = Object.fromEntries(labels.map((scene, index) => [
  "scene" + (index + 1),
  (s) => {
    text(s, scene.heading, { x: 540, y: 320, size: 70, bold: true, at: 0 });
    if (baseLabel) text(s, baseLabel, { x: 540, y: 180, size: 36, color: cyan, at: 0 });
    s.line([[160, 440], [920, 440]], { color: "#34455f", width: 3, at: 0, sfx: false });
    (Object.hasOwn(layouts, scene.layout) ? layouts[scene.layout] : layouts.flow)(s, scene);
    text(s, (index + 1) + " / " + labels.length, {
      x: 540, y: 1360, size: 31, color: muted, at: 0,
    });
  },
]));



labels.forEach(({ after, explanation }, index) => {
  if (!explanation) return;
  const { formula, unit, steps } = explanation;
  const chart = !formula && steps.every(({ value }) => Number.isFinite(value) && value >= 0)
    && steps.some(({ value }) => value > 0);
  scenes["explanation" + (index + 1)] = (s) => {
    text(s, "HOW IT WORKS", { x: 540, y: 185, size: 34, color: cyan, bold: true, at: 0 });
    text(s, after, { x: 540, y: 315, size: 65, bold: true, at: 0 });
    if (chart) {
      text(s, "Worked comparison", { x: 540, y: 460, size: 32, color: muted, at: "#step1" });
      s.bars(steps.map(({ label, value }, step) => ({
        label, value, color: step % 2 === 0 ? cyan : violet, at: "#step" + (step + 1),
      })), { x: 540, y: 815, w: 750, h: 575, labelSize: 32, valueSize: 38, suffix: unit ? " " + unit : "", sfx: false });
      return;
    }
    if (formula) {
      text(s, formula, {
        x: 540, y: 478, size: Math.max(32, Math.min(46, Math.floor(1350 / formula.length))), font: "mono", color: cyan, maxWidth: 820, at: "#step1",
      });
    }
    steps.forEach(({ label }, step) => {
      const y = (formula ? 670 : 550) + step * 206;
      const at = "#step" + (step + 1);
      if (step > 0) link(s, [540, y - 126], [540, y - 80], at, cyan);
      node(s, label, { y, h: 148, color: step === steps.length - 1 ? cyan : violet, at });
    });
  };
});

if (takeaways.length) {
  scenes.conclusion = (s) => {
    text(s, "What each improvement adds", { x: 540, y: 305, size: 62, bold: true, at: 0 });
    if (baseLabel) text(s, baseLabel, { x: 540, y: 185, size: 36, color: cyan, at: 0 });
    takeaways.forEach((label, index) => {
      node(s, label, {
        y: 500 + 210 * index, h: 148, color: cyan, icon: "circle-check",
        at: "#takeaway" + (index + 1),
      });
    });
  };
}

export default scenes;
