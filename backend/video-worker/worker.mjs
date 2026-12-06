import { spawn } from "node:child_process";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../video-jobs/", import.meta.url));
const checkout = fileURLToPath(new URL("../../../Insta Github Interesting Projects/Explainroo/", import.meta.url));
const cache = path.join(checkout, ".cache");
const temp = path.join(cache, "temp");
const environment = {
  ...process.env,
  EXPLAINROO_CACHE: path.join(cache, "runtime"),
  XDG_CONFIG_HOME: path.join(cache, "config"),
  PLAYWRIGHT_BROWSERS_PATH: path.join(cache, "browsers"),
  TEMP: temp,
  TMP: temp,
};
const ids = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const readJson = async (filename) => JSON.parse(await readFile(filename, "utf8"));

async function status(folder, state, extra = {}) {
  const temporary = path.join(folder, "worker-status.tmp");
  await writeFile(temporary, JSON.stringify({ status: state, updated_at: Date.now() / 1000, ...extra }));
  await rename(temporary, path.join(folder, "status.json"));
}

function cleanNarration(text) {
  return text.replace(/[\[\]{}<>]/g, "").replace(/\s+/g, " ").trim().replace(/^#+\s*/, "");
}

async function writeProject(folder, storyboard) {
  const title = cleanNarration(storyboard.title);
  const incremental = Boolean(storyboard.base_label && storyboard.introduction);
  const script = storyboard.scenes.flatMap((scene, index) => {
    const setup = incremental ? (index === 0 ? storyboard.introduction : "") : scene.setup;
    const lines = ["## scene" + (index + 1)];
    if (setup) lines.push("[#setup] " + cleanNarration(setup));
    if (scene.problem) lines.push("[#problem] " + cleanNarration(scene.problem));
    lines.push("[#payoff] " + cleanNarration(scene.payoff));
    const sections = [lines.join("\n")];
    if (scene.explanation) {
      sections.push(["## explanation" + (index + 1), ...scene.explanation.steps.map(({ narration }, step) =>
        "[#step" + (step + 1) + "] " + cleanNarration(narration),
      )].join("\n"));
    }
    return sections;
  });
  const recap = incremental ? storyboard.scenes.map(({ after, benefit }) => ({ after, benefit })) : [];
  if (recap.length) {
    script.push(["## conclusion", ...recap.map(({ benefit }, index) =>
      "[#takeaway" + (index + 1) + "] " + cleanNarration(benefit),
    )].join("\n"));
  }
  await writeFile(path.join(folder, "script.md"), ["# " + title, ...script].join("\n\n") + "\n");
  await writeFile(path.join(folder, "video.json"), JSON.stringify({
    title, theme: "midnight", size: "9:16", voice: "af_heart", fps: 24,
    music: false, sfx: false, captions: "bold", camera: "still", motionBlur: false, end: 0.8,
  }));
  const template = await readFile(new URL("./scenes.template.js", import.meta.url), "utf8");
  const labels = storyboard.scenes.map(({ heading, before, problem_label, after, layout, detail, explanation }, index, scenes) => ({
    heading, before: incremental ? (index ? scenes[index - 1].after : storyboard.base_label) : before,
    setupAt: incremental && index > 0 ? 0 : "#setup",
    problem_label, after, layout, detail, explanation,
  }));
  const code = `const labels = ${JSON.stringify(labels)};
const baseLabel = ${JSON.stringify(incremental ? storyboard.base_label : "")};
const takeaways = ${JSON.stringify(recap.map(({ after }) => after))};
${template}`;
  await writeFile(path.join(folder, "scenes.js"), code);
}

async function command(args, onProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(checkout, "bin", "explainroo.js"), ...args], {
      env: environment, cwd: checkout, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    let updates = Promise.resolve();
    const append = () => {
      let partial = "";
      return (data) => {
        log = (log + data).slice(-12000);
        const lines = (partial + data).split(/[\r\n]+/);
        partial = lines.pop();
        for (const line of lines) {
          const frames = /^frames (\d+)\/(\d+)\b/.exec(line);
          let progress;
          if (frames && Number(frames[2]) > 0) {
            const percent = Math.min(100, Math.floor(Number(frames[1]) / Number(frames[2]) * 100));
            progress = { stage: "frames", percent };
          } else if (/^rendering .+frames at /.test(line)) {
            progress = { stage: "frames", percent: 0 };
          } else if (/^frames done\b/.test(line)) {
            progress = { stage: "export" };
          }
          if (progress) updates = updates.then(() => onProgress(progress)).catch(console.error);
        }
      };
    };
    child.stdout.on("data", append());
    child.stderr.on("data", append());
    const timeout = setTimeout(() => child.kill(), 25 * 60 * 1000);
    child.once("error", (error) => { clearTimeout(timeout); reject(error); });
    child.once("close", async (code) => {
      clearTimeout(timeout);
      await updates;
      if (code === 0) resolve(log);
      else reject(new Error(log || "Explainroo exited with code " + code));
    });
  });
}

async function render(folder, state) {
  const started_at = state.started_at ?? state.updated_at;
  const run = state.run_id;
  const location = run && /^[a-f0-9]{32}$/.test(run) ? path.join(folder, "renders", run) : folder;
  const progress = (extra) => status(folder, "rendering", {
    started_at, run_id: run, previous: state.previous, ...extra,
  });
  try {
    await progress({ stage: "preparing" });
    const storyboard = await readJson(path.join(folder, "storyboard.json"));
    await mkdir(location, { recursive: true });
    await writeProject(location, storyboard);
    await progress({ stage: "narration" });
    const output = await command(["render", location, "--quality", "fast"], progress);
    await writeFile(path.join(folder, "render.log"), output);
    if (!(await stat(path.join(location, "out", "video.mp4"))).size) throw new Error("Empty video.");
    if (!(await stat(path.join(location, "out", "video.vtt"))).size) throw new Error("Missing captions.");
    await status(folder, "complete", { title: storyboard.title, asset_run: location === folder ? undefined : run });
  } catch (error) {
    const message = error.message || String(error);
    await writeFile(path.join(folder, "render.log"), message);
    await status(folder, "failed", {
      previous: state.previous, message: "Explainroo could not finish the video. Check the local render log or try again.",
    });
  }
}

const lock = createServer((connection) => connection.end());
lock.on("error", (error) => {
  if (error.code !== "EADDRINUSE") console.error(error);
  process.exit(error.code === "EADDRINUSE" ? 0 : 1);
});
lock.listen(18317, "127.0.0.1", async () => {
  await mkdir(root, { recursive: true });
  await mkdir(temp, { recursive: true });
  while (true) {
    for (const entry of await readdir(root, { withFileTypes: true })) {
      if (!entry.isDirectory() || !ids.test(entry.name)) continue;
      const folder = path.join(root, entry.name);
      try {
        const state = await readJson(path.join(folder, "status.json"));
        if (state.status === "queued" || state.status === "rendering") await render(folder, state);
      } catch (error) {
        if (error.code !== "ENOENT") console.error(error);
      }
    }
    await wait(2000);
  }
});
