/* Shared pieces for the UI samples: sample data, icon sprite, navigation, theme, and the interactive STAR MAP.
   (Sample data only — not connected to the real app.) */
(function () {
  const NS = "http://www.w3.org/2000/svg";

  /* ------------------------------------------------------------------ data */
  const DOCS = [
    // AI Notes
    { id: "useful", name: "Useful Codes.docx", folder: "AI Notes", type: "docx", x: 300, y: 262, st: "cited", rank: 1, score: 0.94, page: 2, snip: "git push -u origin {branch_name} uploads your saved changes to the online repository." },
    { id: "git", name: "Git-Notes.docx", folder: "AI Notes", type: "docx", x: 392, y: 332, st: "cited", rank: 2, score: 0.81, page: 1, snip: "Check the status of files before pushing; pull to bring in other changes." },
    { id: "soft", name: "Software-Development-Notes.docx", folder: "AI Notes", type: "docx", x: 292, y: 368, st: "found", rank: 3, score: 0.55, page: 4, snip: "Commit small, commit often. Keep the main branch deployable." },
    { id: "tools", name: "AI-Tools-Notes.docx", folder: "AI Notes", type: "docx", x: 382, y: 232, st: "found", rank: 4, score: 0.38, page: 3, snip: "Notes on editors, terminals and command-line helpers." },
    { id: "ai", name: "AI-Notes.docx", folder: "AI Notes", type: "docx", x: 232, y: 322, st: "found", rank: 5, score: 0.31, page: 1, snip: "General notes on models, prompts and workflows." },
    { id: "ml", name: "ML-Models-Hardware-Reference.docx", folder: "AI Notes", type: "docx", x: 206, y: 214, st: "idle", snip: "Reference table of model sizes and GPU memory needs." },
    // Projects
    { id: "jarv", name: "Jarvis-Assistant-Plan.docx", folder: "Projects", type: "docx", x: 648, y: 170, st: "idle", snip: "Project plan for the personal voice assistant." },
    { id: "vbp", name: "build-plan.md", folder: "Projects", type: "md", x: 738, y: 142, st: "idle", snip: "Video summarization: milestones and checkpoints." },
    { id: "vts", name: "technical-spec.md", folder: "Projects", type: "md", x: 782, y: 214, st: "idle", snip: "Video summarization: technical specification." },
    { id: "rts", name: "technical-spec (RAG).md", folder: "Projects", type: "md", x: 690, y: 246, st: "idle", snip: "Stack, data model and API for this system." },
    // Test files
    { id: "ppt", name: "presentation.pptx", folder: "Test files", type: "pptx", x: 640, y: 474, st: "idle", snip: "Three-slide test presentation with a picture on slide 3." },
    { id: "pdf", name: "scanned.pdf", folder: "Test files", type: "pdf", x: 704, y: 524, st: "idle", snip: "Scanned page used to test text recognition.", warn: true },
    { id: "csv", name: "data.csv", folder: "Test files", type: "csv", x: 760, y: 458, st: "idle", snip: "Small table of test values." },
    { id: "img", name: "banner.png", folder: "Test files", type: "image", x: 684, y: 418, st: "idle", snip: "LLaMA C++ — Can it run Doom LLaMA?" },
    // Career + experiments
    { id: "res", name: "master_resume_preview.pdf", folder: "Career", type: "pdf", x: 182, y: 506, st: "idle", snip: "Résumé preview export." },
    { id: "exp", name: "example-experiment.xlsx", folder: "Experiments", type: "xlsx", x: 468, y: 524, st: "idle", snip: "Consolidated experiment results." }
  ];
  const QUERY = { x: 132, y: 352 };
  const PENDING = { x: 118, y: 108, n: 70, count: 358, label: "Local Ollama Github" };
  const BASE_DOCS = DOCS, BASE_Q = QUERY, BASE_P = PENDING;

  const LOGS = [
    { t: "15:07:56", k: "Feedback", d: "Not helpful — “citation split oddly”" },
    { t: "15:07:50", k: "Question", d: "What does the banner image with the horse show?", m: "82 s" },
    { t: "15:04:41", k: "System", d: "Backup completed" },
    { t: "15:04:01", k: "Files", d: "banner.png re-read with minicpm-v" },
    { t: "14:52:03", k: "Question", d: "What is in the Git notes?", m: "3 searches" },
    { t: "14:35:12", k: "System", d: "Docker restarted; all 7 services healthy" }
  ];
  const HEALTH = [
    { n: "Database", d: "PostgreSQL 16", v: "12 ms" }, { n: "Search index", d: "Qdrant · 2 collections", v: "8 ms" },
    { n: "Image store", d: "MinIO · 1 bucket", v: "15 ms" }, { n: "AI engine", d: "Ollama · 7 models", v: "41 ms" },
    { n: "Documents drive", d: "M: connected", v: "ok" }
  ];
  const CONCEPTS = [
    { t: "Look it up first", d: "The AI searches your own files, then answers using only what it found — never from memory.", g: "rag" },
    { t: "Two searches, merged", d: "One search matches your exact words, the other matches the same idea in different words. Merged, they rarely miss.", g: "hybrid" },
    { t: "Every claim has a source", d: "Each statement links to the passage behind it. Click a source and the original document opens at the right page.", g: "cite" },
    { t: "It remembers the chat", d: "The last 15 messages are kept in full. Older ones are summarized so follow-ups still make sense.", g: "memory" }
  ];

  /* ------------------------------------------------------------------ icons */
  const ICONS = {
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    map: '<circle cx="6" cy="7" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="17.5" r="2"/><path d="M7.7 8.3 10.8 15.6M16.6 7.7 13.2 15.6M8 7h8"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r="1"/><circle cx="3.5" cy="12" r="1"/><circle cx="3.5" cy="18" r="1"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 21.5V5.5M9 8h7"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    up: '<path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/>',
    down: '<path d="M17 14V3h4v11zM17 14l-4 8a3 3 0 0 1-3-3v-4H4a2 2 0 0 1-2-2.3l1.400-8A2 2 0 0 1 5.400 3H17"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
    ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.500-3.500"/>',
    folder: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    check: '<path d="m5 12.500 4.500 4.500L19 7.500"/>',
    alert: '<path d="M12 3 2 20h20zM12 10v4.500M12 17.500v.01"/>',
    send: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.800"/><path d="m21 16-5-5-9 9"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17.500l9 5 9-5"/>',
    sparkle: '<path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM19 16l.8 2.200L22 19l-2.200.8L19 22l-.8-2.200L16 19l2.200-.8z"/>',
    cmd: '<path d="M9 6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3z"/>'
  };
  function sprite() {
    if (document.getElementById("ui-sprite")) return;
    const s = '<svg id="ui-sprite" width="0" height="0" style="position:absolute" aria-hidden="true">' +
      Object.entries(ICONS).map(([k, v]) => `<symbol id="i-${k}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${v}</symbol>`).join("") + "</svg>";
    document.body.insertAdjacentHTML("afterbegin", s);
  }
  const ic = (n, c) => `<svg class="ic ${c || ""}" aria-hidden="true"><use href="#i-${n}"/></svg>`;

  /* ------------------------------------------------------------------ nav + theme */
  const hooks = [];
  function go(v) {
    document.querySelectorAll("[data-view]").forEach((e) => e.classList.toggle("hide", e.dataset.view !== v));
    document.querySelectorAll("[data-go]").forEach((a) => { const on = a.dataset.go === v; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
    if (history.replaceState) history.replaceState(null, "", "#" + v);
    window.scrollTo(0, 0);
    hooks.forEach((f) => f(v));
  }
  function initNav(onView) {
    if (onView) hooks.push(onView);
    document.addEventListener("click", (e) => { const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); go(a.dataset.go); } });
    document.addEventListener("keydown", (e) => {
      if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      const v = { 1: "chat", 2: "library", 3: "logs", 4: "health", 5: "concepts" }[e.key]; if (v) go(v);
    });
    go((location.hash || "#chat").slice(1) || "chat");
  }
  function initTheme() {
    const key = "ui-theme:" + location.pathname.split("/").pop();
    const saved = localStorage.getItem(key);
    if (saved) document.documentElement.dataset.theme = saved;
    const paint = () => document.querySelectorAll("[data-theme-toggle]").forEach((b) => {
      const d = document.documentElement.dataset.theme === "dark"; b.innerHTML = ic(d ? "sun" : "moon"); b.setAttribute("aria-label", d ? "Switch to light theme" : "Switch to dark theme"); b.title = b.getAttribute("aria-label");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("[data-theme-toggle]")) return;
      const h = document.documentElement; h.dataset.theme = h.dataset.theme === "dark" ? "light" : "dark";
      localStorage.setItem(key, h.dataset.theme); paint(); hooks.forEach((f) => f(null));
    });
    paint();
  }

  /* ------------------------------------------------------------------ star map */
  const CSS = `
  .sm{touch-action:none;user-select:none;-webkit-user-select:none;display:block;width:100%;height:100%}
  .sm.pan{cursor:grab}.sm.pan.drag{cursor:grabbing}
  .sm-hull{pointer-events:none;fill:var(--m-hull,rgba(120,140,255,.06));stroke:var(--m-hull-line,rgba(120,140,255,.3));stroke-dasharray:3 5;stroke-width:1}
  .sm-hull-label{fill:var(--m-soft,#8a94b8);font:600 10.5px var(--m-font,system-ui);letter-spacing:.14em;text-transform:uppercase}
  .sm-dust{fill:var(--m-pending,#ff7aa8)}
  .sm-edge{fill:none;stroke-linecap:round;stroke-dasharray:1;stroke-dashoffset:1;animation:smdraw 1.3s cubic-bezier(.3,.7,.2,1) forwards}
  .sm-edge.cited{stroke:var(--m-edge-cited,#ffb454);stroke-width:2}
  .sm-edge.found{stroke:var(--m-edge-found,#6ea8ff);stroke-width:1;opacity:.55}
  .sm-edge.hot{stroke-width:3;opacity:1}
  @keyframes smdraw{to{stroke-dashoffset:0}}
  .sm-star{cursor:pointer;outline:none}.sm-star:focus-visible .sm-sel{opacity:1;stroke-dasharray:3 3}
  .sm-core{transition:r .15s}
  .sm-star.cited .sm-core{fill:var(--m-cited,#ffb454)}.sm-star.found .sm-core{fill:var(--m-found,#6ea8ff)}.sm-star.idle .sm-core{fill:var(--m-idle,#8d98c4);opacity:.85}
  .sm-glow{fill:var(--m-cited,#ffb454);opacity:.2}
  .sm-ring{fill:none;stroke:var(--m-cited,#ffb454);stroke-width:1.5;transform-box:fill-box;transform-origin:center;animation:smping 3s ease-out infinite}
  @keyframes smping{0%{transform:scale(.7);opacity:.8}100%{transform:scale(2.6);opacity:0}}
  .sm-label{fill:var(--m-ink,#e8ecff);font:600 12px var(--m-font,system-ui);paint-order:stroke;stroke:var(--m-halo,#0c1020);stroke-width:4px;stroke-linejoin:round;opacity:0;transition:opacity .15s;pointer-events:none}
  .sm-star.cited .sm-label,.sm-star.found .sm-label,.sm-star:hover .sm-label,.sm-star.hot .sm-label,.sm-star.sel .sm-label,.sm.all .sm-label{opacity:1}
  .sm-star.idle .sm-label{font-weight:500;font-size:11px;fill:var(--m-soft,#8a94b8)}
  .sm-star:hover .sm-core,.sm-star.hot .sm-core{r:var(--rh)}
  .sm-star.sel .sm-sel{opacity:1}.sm-sel{fill:none;stroke:var(--m-ink,#fff);stroke-width:1.5;opacity:0}
  .sm-q-ring{fill:var(--m-query,#6fe7ff);opacity:.25;transform-box:fill-box;transform-origin:center;animation:smping 2.6s ease-out infinite}
  .sm-q{fill:var(--m-query,#6fe7ff)}
  .sm-q-label{fill:var(--m-query,#6fe7ff);font:700 11px var(--m-font,system-ui);letter-spacing:.06em;paint-order:stroke;stroke:var(--m-halo,#0c1020);stroke-width:4px}
  .sm-tip{position:absolute;pointer-events:none;opacity:0;transform:translateY(4px);transition:.14s;z-index:6;max-width:270px;padding:9px 12px;border-radius:10px;font:12.5px/1.4 var(--m-font,system-ui);
    background:var(--m-tip-bg,#151a30);color:var(--m-ink,#e8ecff);border:1px solid var(--m-tip-line,rgba(255,255,255,.12));box-shadow:0 10px 30px -10px rgba(0,0,0,.5)}
  .sm-tip.on{opacity:1;transform:none}.sm-tip b{display:block;font-size:13px}.sm-tip span{color:var(--m-soft,#8a94b8);display:block;margin-top:1px}.sm-tip em{display:block;font-style:normal;margin-top:5px}
  @media (prefers-reduced-motion:reduce){.sm-edge{animation:none;stroke-dashoffset:0}.sm-ring,.sm-q-ring{animation:none;opacity:.25}}`;
  function injectCss() { if (document.getElementById("sm-css")) return; const s = document.createElement("style"); s.id = "sm-css"; s.textContent = CSS; document.head.appendChild(s); }
  const el = (t, a, p) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; };
  const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  function mount(svg, o) {
    injectCss();
    o = Object.assign({ mode: "answer", hulls: true, pan: true, labels: "smart", onSelect: null, onHover: null, w: 1000, h: 640 }, o || {});
    const W = o.w, H = o.h;
    // optional layout transform (lets a wide container get a wide arrangement of the same map)
    const T = o.xf || ((x, y) => [x, y]);
    const SX = T(1, 0)[0] - T(0, 0)[0], SY = T(0, 1)[1] - T(0, 0)[1];
    const DOCS = BASE_DOCS.map((d) => { const [x, y] = T(d.x, d.y); return Object.assign({}, d, { x, y, st: o.state ? (o.state[d.id] || "idle") : d.st }); });
    const QUERY = (([x, y]) => ({ x, y }))(T(BASE_Q.x, BASE_Q.y));
    const PENDING = Object.assign({}, BASE_P, (([x, y]) => ({ x, y }))(T(BASE_P.x, BASE_P.y)));
    const home = o.home ? { x: o.home[0], y: o.home[1], w: o.home[2], h: o.home[2] * H / W } : { x: 0, y: 0, w: W, h: H };
    let vb = o.view ? { x: o.view[0], y: o.view[1], w: o.view[2], h: o.view[2] * H / W } : Object.assign({}, home);
    if (svg.__smOff) svg.__smOff();
    svg.innerHTML = ""; svg.classList.add("sm"); svg.classList.toggle("pan", !!o.pan); svg.classList.toggle("all", o.labels === "all");
    svg.setAttribute("preserveAspectRatio", o.slice ? "xMidYMid slice" : "xMidYMid meet");
    const setVB = () => svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); setVB();
    const parent = svg.parentElement; if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
    let tip = parent.querySelector(".sm-tip"); if (!tip) { tip = document.createElement("div"); tip.className = "sm-tip"; parent.appendChild(tip); }
    const gHull = el("g", {}, svg), gDust = el("g", {}, svg), gEdge = el("g", {}, svg), gStar = el("g", {}, svg), gTop = el("g", {}, svg);

    // folder hulls
    const folders = {}; DOCS.forEach((d) => (folders[d.folder] = folders[d.folder] || []).push(d));
    const hullEls = [];
    Object.entries(folders).forEach(([name, ds]) => {
      const cx = ds.reduce((a, d) => a + d.x, 0) / ds.length, cy = ds.reduce((a, d) => a + d.y, 0) / ds.length;
      const rx = Math.max(54, Math.max(...ds.map((d) => Math.abs(d.x - cx))) + 52), ry = Math.max(46, Math.max(...ds.map((d) => Math.abs(d.y - cy))) + 50);
      const g = el("g", {}, gHull); hullEls.push(g);
      el("ellipse", { cx, cy, rx, ry, class: "sm-hull" }, g);
      el("text", { x: cx, y: cy - ry - 9, "text-anchor": "middle", class: "sm-hull-label" }, g).textContent = name;
    });
    const showHulls = (on) => hullEls.forEach((g) => (g.style.display = on ? "" : "none")); showHulls(o.hulls);

    // pending files (dust)
    const r = seeded(11);
    for (let i = 0; i < PENDING.n; i++) el("circle", { cx: PENDING.x + (r() - .5) * 190 * SX, cy: PENDING.y + (r() - .5) * 120 * SY, r: .8 + r() * 1.7, class: "sm-dust", opacity: .22 + r() * .5 }, gDust);
    el("text", { x: PENDING.x, y: PENDING.y + 84 * SY, "text-anchor": "middle", class: "sm-hull-label", style: "fill:var(--m-pending,#ff7aa8)" }, gDust).textContent = `${PENDING.count} files waiting`;

    // edges from the question
    const edgeById = {};
    if (o.mode === "answer") {
      DOCS.filter((d) => d.st !== "idle").forEach((d, i) => {
        const dx = d.x - QUERY.x;
        const p = el("path", { d: `M${QUERY.x} ${QUERY.y} C${QUERY.x + dx * .5} ${QUERY.y - 10},${d.x - dx * .45} ${d.y},${d.x} ${d.y}`, class: "sm-edge " + d.st, pathLength: 1, style: `animation-delay:${.15 + i * .14}s` }, gEdge);
        edgeById[d.id] = p;
      });
      el("circle", { cx: QUERY.x, cy: QUERY.y, r: 13, class: "sm-q-ring" }, gTop);
      el("circle", { cx: QUERY.x, cy: QUERY.y, r: 6, class: "sm-q" }, gTop);
      el("text", { x: QUERY.x, y: QUERY.y + 26, "text-anchor": "middle", class: "sm-q-label" }, gTop).textContent = "YOUR QUESTION";
    }

    // stars
    const starById = {}; let selected = null;
    DOCS.forEach((d) => {
      const rad = d.st === "cited" ? 7 : d.st === "found" ? 5.5 : 4;
      const g = el("g", { class: "sm-star " + (o.mode === "answer" ? d.st : "idle"), "data-id": d.id, transform: `translate(${d.x},${d.y})`, tabindex: 0, role: "button", "aria-label": d.name }, gStar);
      g.style.setProperty("--rh", rad + 2);
      if (o.mode === "answer" && d.st === "cited") { el("circle", { r: rad + 7, class: "sm-glow" }, g); el("circle", { r: rad + 2, class: "sm-ring" }, g); }
      el("circle", { r: rad, class: "sm-core" }, g); el("circle", { r: rad + 5, class: "sm-sel" }, g); el("circle", { r: rad + 12, fill: "transparent" }, g);
      el("text", { x: rad + 9, y: 4, class: "sm-label" }, g).textContent = (n => n.length > 22 ? n.slice(0, 21) + "…" : n)(d.name.replace(/\.(docx|pdf|pptx|csv|xlsx|png)$/, ""));
      starById[d.id] = g;
      const showTip = () => {
        const b = parent.getBoundingClientRect(), p = g.getBoundingClientRect();
        tip.innerHTML = `<b>${d.name}</b><span>${d.folder} · ${d.type.toUpperCase()}${d.page ? " · page " + d.page : ""}</span><em>${d.snip}</em>`;
        tip.style.left = Math.min(p.right - b.left + 12, b.width - 280) + "px"; tip.style.top = Math.max(p.top - b.top - 10, 8) + "px"; tip.classList.add("on");
        o.onHover && o.onHover(d, true);
      };
      const hideTip = () => { tip.classList.remove("on"); o.onHover && o.onHover(d, false); };
      g.addEventListener("mouseenter", showTip); g.addEventListener("mouseleave", hideTip); g.addEventListener("focus", showTip); g.addEventListener("blur", hideTip);
      const pick = (e) => { e.stopPropagation(); api.select(d.id); };
      g.addEventListener("click", pick); g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
    });

    // pan + zoom
    const toSvg = (cx, cy) => { const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy; return pt.matrixTransform(svg.getScreenCTM().inverse()); };
    const clampVB = () => { vb.w = Math.min(Math.max(vb.w, 260), W * 1.6); vb.h = vb.w * H / W; };
    function zoomAt(f, px, py) { const nw = Math.min(Math.max(vb.w * f, 260), W * 1.6), k = nw / vb.w; vb.x = px - (px - vb.x) * k; vb.y = py - (py - vb.y) * k; vb.w = nw; vb.h = nw * H / W; setVB(); }
    if (o.pan) {
      let drag = null; const L = [];
      const on = (t, f, opt) => { svg.addEventListener(t, f, opt); L.push([t, f, opt]); };
      on("wheel", (e) => { e.preventDefault(); const p = toSvg(e.clientX, e.clientY); zoomAt(e.deltaY > 0 ? 1.12 : 1 / 1.12, p.x, p.y); }, { passive: false });
      on("pointerdown", (e) => { if (e.target.closest(".sm-star")) return; drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, moved: false }; svg.setPointerCapture(e.pointerId); svg.classList.add("drag"); });
      on("pointermove", (e) => { if (!drag) return; if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 3) drag.moved = true; const sc = Math.max(vb.w / svg.clientWidth, vb.h / svg.clientHeight); vb.x = drag.vx - (e.clientX - drag.x) * sc; vb.y = drag.vy - (e.clientY - drag.y) * sc; setVB(); });
      const end = () => { drag = null; svg.classList.remove("drag"); }; on("pointerup", end); on("pointercancel", end);
      on("click", (e) => { if (!e.target.closest(".sm-star") && !(drag && drag.moved)) api.select(null); });
      svg.__smOff = () => L.forEach(([t, f, opt]) => svg.removeEventListener(t, f, opt));
    }

    const api = {
      docs: DOCS, query: QUERY,
      highlight(id, on) { const g = starById[id]; if (g) g.classList.toggle("hot", on); if (edgeById[id]) edgeById[id].classList.toggle("hot", on); },
      select(id) { if (selected) starById[selected].classList.remove("sel"); selected = id; if (id) starById[id].classList.add("sel"); o.onSelect && o.onSelect(id ? DOCS.find((d) => d.id === id) : null); },
      zoomBy(f) { zoomAt(f, vb.x + vb.w / 2, vb.y + vb.h / 2); },
      reset() { vb = Object.assign({}, home); setVB(); },
      hulls: showHulls,
      getView() { return [vb.x, vb.y, vb.w]; },
      setView(x, y, w) { vb = { x, y, w, h: w * H / W }; setVB(); },
      screenPos(id) { const p = starById[id].getBoundingClientRect(); return { x: p.left + p.width / 2, y: p.top + p.height / 2 }; },
      focus(id) { const d = DOCS.find((z) => z.id === id); vb.w = W * .55; vb.h = vb.w * H / W; vb.x = d.x - vb.w / 2; vb.y = d.y - vb.h / 2; setVB(); }
    };
    return api;
  }

  window.Shared = { DOCS, QUERY, PENDING, LOGS, HEALTH, CONCEPTS, ICONS, ic, sprite, go, initNav, initTheme, mount };
})();
