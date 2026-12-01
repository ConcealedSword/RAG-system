/* The star map: every readable document is a star. Position = how similar its content is to
   the others (computed by the API). In an answer view, the question is linked to the files the
   answer used. Plain SVG + DOM so panning/zooming stays smooth with hundreds of stars.        */

export interface MapDoc {
  id: string;
  name: string;
  source_path: string;
  folder: string;
  /** every folder above the file, outermost first (for nested outlines) */
  folders?: string[];
  type: string;
  status: string;
  nx: number;
  ny: number;
}
export type StarState = "cited" | "found";
export interface MapOptions {
  docs: MapDoc[];
  state: Record<string, StarState>;
  layout: "wide" | "normal";
  showQuery: boolean;
  pendingCount: number;
  hulls: boolean;
  pan: boolean;
  view?: [number, number, number] | null;
  onSelect?: (id: string | null) => void;
}
export interface StarMapApi {
  highlight(id: string, on: boolean): void;
  select(id: string | null): void;
  zoomBy(f: number): void;
  reset(): void;
  getView(): [number, number, number];
  hulls(on: boolean): void;
  focus(id: string): void;
  screenPos(id: string): { x: number; y: number } | null;
  destroy(): void;
}

const NS = "http://www.w3.org/2000/svg";
const el = (t: string, a: Record<string, string | number>, p?: Element): SVGElement => {
  const e = document.createElementNS(NS, t);
  for (const k in a) e.setAttribute(k, String(a[k]));
  if (p) p.appendChild(e);
  return e as SVGElement;
};
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const shortName = (n: string) => {
  const t = n.replace(/\.(docx|pdf|pptx|csv|xlsx|png|jpg|jpeg|md|txt)$/i, "");
  return t.length > 22 ? t.slice(0, 21) + "…" : t;
};

interface P { doc: MapDoc; x: number; y: number; st: "cited" | "found" | "idle" }

export function mountStarMap(svg: SVGSVGElement, o: MapOptions): StarMapApi {
  const wide = o.layout === "wide";
  const W = wide ? 1500 : 1000;
  const H = wide ? 333 : 640;
  const place = (d: MapDoc) =>
    wide ? { x: 70 + d.nx * (W - 140), y: 66 + d.ny * 196 } : { x: 70 + d.nx * (W - 140), y: 84 + d.ny * 470 };
  const pts: P[] = o.docs.map((d) => ({ doc: d, ...place(d), st: (o.state[d.id] as "cited" | "found") ?? "idle" }));
  const byId = new Map(pts.map((p) => [p.doc.id, p]));

  let vb = o.view ? { x: o.view[0], y: o.view[1], w: o.view[2], h: (o.view[2] * H) / W } : { x: 0, y: 0, w: W, h: H };
  const home = { x: 0, y: 0, w: W, h: H };
  svg.innerHTML = "";
  svg.classList.add("sm");
  svg.classList.toggle("pan", o.pan);
  svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
  const setVB = () => svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  setVB();

  const parent = svg.parentElement as HTMLElement;
  let tip = parent.querySelector(".sm-tip") as HTMLDivElement | null;
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "sm-tip";
    parent.appendChild(tip);
  }
  const gHull = el("g", {}, svg), gDust = el("g", {}, svg), gEdge = el("g", {}, svg), gStar = el("g", {}, svg), gTop = el("g", {}, svg);

  // folder outlines
  // Every parent folder gets its own outline, nested inside the one above it
  // (e.g. Personal Projects > RAG System > backend). Up to MAX_LEVELS deep.
  const MAX_LEVELS = 4;
  const groups = new Map<string, { names: string[]; ps: P[] }>();
  pts.forEach((p) => {
    const chain = p.doc.folders && p.doc.folders.length ? p.doc.folders : [p.doc.folder];
    for (let lvl = 1; lvl <= Math.min(chain.length, MAX_LEVELS); lvl++) {
      const key = chain.slice(0, lvl).join("/");
      const gr = groups.get(key) ?? groups.set(key, { names: chain.slice(0, lvl), ps: [] }).get(key)!;
      gr.ps.push(p);
    }
  });
  const hullEls: SVGElement[] = [];
  const drawn = [...groups.values()]
    // a folder whose files are exactly the files of its only child adds nothing: keep the deeper one
    .filter((gr) => {
      if (gr.ps.length < (gr.names.length >= 3 ? 3 : 2) && gr.names.length > 1) return false;
      const child = [...groups.values()].find((c) => c.names.length === gr.names.length + 1 && c.names.slice(0, gr.names.length).join("/") === gr.names.join("/") && c.ps.length === gr.ps.length);
      return !child;
    })
    .sort((a, b) => a.names.length - b.names.length || b.ps.length - a.ps.length); // outer first, so inner ones paint on top
  drawn.forEach(({ names, ps }) => {
    const lvl = Math.min(names.length, MAX_LEVELS);
    const name = names[names.length - 1];
    const cx = ps.reduce((a, p) => a + p.x, 0) / ps.length, cy = ps.reduce((a, p) => a + p.y, 0) / ps.length;
    // deeper outlines hug their files more tightly, so they sit visibly inside their parents
    const pad = Math.max(0.45, 1 - (lvl - 1) * 0.18);
    const rx = Math.max(40, Math.max(...ps.map((p) => Math.abs(p.x - cx))) + (wide ? 56 : 46) * pad);
    const ry = Math.max(wide ? 26 : 34, Math.max(...ps.map((p) => Math.abs(p.y - cy))) + (wide ? 32 : 44) * pad);
    const g = el("g", {}, gHull);
    el("ellipse", { cx, cy, rx, ry, class: `sm-hull sm-hull-l${lvl}` }, g);
    const t = el("text", { x: Math.min(Math.max(cx, 90), W - 90), y: Math.max(cy - ry - 8, 14), "text-anchor": "middle", class: `sm-hull-label sm-hull-label-l${lvl}` }, g);
    t.textContent = name.length > 24 ? name.slice(0, 23) + "…" : name;
    const tt = document.createElementNS("http://www.w3.org/2000/svg", "title");
    tt.textContent = names.join(" › ");
    t.appendChild(tt);
    hullEls.push(g);
  });
  const showHulls = (on: boolean) => hullEls.forEach((g) => ((g as unknown as HTMLElement).style.display = on ? "" : "none"));
  showHulls(o.hulls);

  // pending files: a faint cloud in whichever corner is emptiest
  if (o.pendingCount > 0) {
    const corners = [[110, 96], [110, H - 70], [W - 110, 96], [W - 110, H - 70]];
    const reach = wide ? 230 : 150;
    const crowd = corners.map(([cx, cy]) => pts.filter((p) => Math.hypot(p.x - cx, p.y - cy) < reach).length);
    const [dx, dy] = corners[crowd.indexOf(Math.min(...crowd))];
    const r = seeded(11);
    const n = Math.min(70, 18 + Math.round(o.pendingCount / 5));
    for (let i = 0; i < n; i++)
      el("circle", { cx: dx + (r() - 0.5) * (wide ? 220 : 160), cy: dy + (r() - 0.5) * (wide ? 80 : 110), r: 0.8 + r() * 1.7, class: "sm-dust", opacity: 0.22 + r() * 0.5 }, gDust);
    el("text", { x: dx, y: dy + (wide ? 56 : 78), "text-anchor": "middle", class: "sm-hull-label", style: "fill:var(--m-pending)" }, gDust).textContent = `${o.pendingCount} files waiting`;
  }

  // the question and its links
  const edgeById = new Map<string, SVGElement>();
  const used = pts.filter((p) => p.st !== "idle");
  if (o.showQuery) {
    const anchor = used.filter((p) => p.st === "cited");
    const base = anchor.length ? anchor : used;
    let qx = 70, qy = H / 2;
    if (base.length) {
      qx = Math.max(46, Math.min(...base.map((p) => p.x)) - (wide ? 190 : 110));
      qy = base.reduce((a, p) => a + p.y, 0) / base.length + (wide ? 16 : 24);
    }
    used.forEach((p, i) => {
      const dx = p.x - qx;
      const path = el("path", { d: `M${qx} ${qy} C${qx + dx * 0.5} ${qy - 10},${p.x - dx * 0.45} ${p.y},${p.x} ${p.y}`, class: "sm-edge " + p.st, pathLength: 1, style: `animation-delay:${0.15 + i * 0.12}s` }, gEdge);
      edgeById.set(p.doc.id, path);
    });
    el("circle", { cx: qx, cy: qy, r: 13, class: "sm-q-ring" }, gTop);
    el("circle", { cx: qx, cy: qy, r: 6, class: "sm-q" }, gTop);
    el("text", { x: qx, y: qy + 26, "text-anchor": "middle", class: "sm-q-label" }, gTop).textContent = "YOUR QUESTION";
  }

  // stars
  const starById = new Map<string, SVGElement>();
  let selected: string | null = null;
  const stateText = (p: P) => (p.st === "cited" ? "Used in this answer" : p.st === "found" ? "Looked at, not used" : "");
  pts.forEach((p) => {
    const rad = p.st === "cited" ? 7 : p.st === "found" ? 5.5 : 4;
    const g = el("g", { class: "sm-star " + p.st, "data-id": p.doc.id, transform: `translate(${p.x},${p.y})`, tabindex: 0, role: "button", "aria-label": p.doc.name }, gStar);
    (g as unknown as HTMLElement).style.setProperty("--rh", String(rad + 2));
    if (p.st === "cited") {
      el("circle", { r: rad + 7, class: "sm-glow" }, g);
      el("circle", { r: rad + 2, class: "sm-ring" }, g);
    }
    el("circle", { r: rad, class: "sm-core" }, g);
    el("circle", { r: rad + 5, class: "sm-sel" }, g);
    el("circle", { r: rad + 12, fill: "transparent" }, g);
    el("text", { x: rad + 9, y: 4, class: "sm-label" }, g).textContent = shortName(p.doc.name);
    starById.set(p.doc.id, g);
    const showTip = () => {
      const b = parent.getBoundingClientRect(), r = g.getBoundingClientRect();
      const rel = p.doc.source_path.replace(/\//g, "\\").split("\\").slice(-3).join("\\");
      tip!.innerHTML = `<b></b><span></span><span></span>`;
      (tip!.children[0] as HTMLElement).textContent = p.doc.name;
      (tip!.children[1] as HTMLElement).textContent = `${(p.doc.folders && p.doc.folders.length ? p.doc.folders.join(" › ") : p.doc.folder)} · ${p.doc.type.toUpperCase()}`;
      (tip!.children[2] as HTMLElement).textContent = stateText(p) || rel;
      tip!.style.left = Math.min(r.right - b.left + 12, Math.max(8, b.width - 280)) + "px";
      tip!.style.top = Math.max(r.top - b.top - 10, 8) + "px";
      tip!.classList.add("on");
    };
    const hideTip = () => tip!.classList.remove("on");
    g.addEventListener("mouseenter", showTip);
    g.addEventListener("mouseleave", hideTip);
    g.addEventListener("focus", showTip);
    g.addEventListener("blur", hideTip);
    const pick = (e: Event) => { e.stopPropagation(); api.select(p.doc.id); };
    g.addEventListener("click", pick);
    g.addEventListener("keydown", (e) => { const k = (e as KeyboardEvent).key; if (k === "Enter" || k === " ") { e.preventDefault(); pick(e); } });
  });

  // pan + zoom
  const toSvg = (cx: number, cy: number) => {
    const pt = svg.createSVGPoint();
    pt.x = cx; pt.y = cy;
    return pt.matrixTransform(svg.getScreenCTM()!.inverse());
  };
  const zoomAt = (f: number, px: number, py: number) => {
    const nw = Math.min(Math.max(vb.w * f, 220), W * 1.6), k = nw / vb.w;
    vb.x = px - (px - vb.x) * k; vb.y = py - (py - vb.y) * k; vb.w = nw; vb.h = (nw * H) / W; setVB();
  };
  const listeners: [string, EventListener, AddEventListenerOptions?][] = [];
  const on = (t: string, f: EventListener, opt?: AddEventListenerOptions) => { svg.addEventListener(t, f, opt); listeners.push([t, f, opt]); };
  if (o.pan) {
    let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
    on("wheel", (e) => { const we = e as WheelEvent; e.preventDefault(); const p = toSvg(we.clientX, we.clientY); zoomAt(we.deltaY > 0 ? 1.12 : 1 / 1.12, p.x, p.y); }, { passive: false });
    on("pointerdown", (e) => { const pe = e as PointerEvent; if ((pe.target as Element).closest(".sm-star")) return; drag = { x: pe.clientX, y: pe.clientY, vx: vb.x, vy: vb.y, moved: false }; svg.setPointerCapture(pe.pointerId); svg.classList.add("drag"); });
    on("pointermove", (e) => { const pe = e as PointerEvent; if (!drag) return; if (Math.abs(pe.clientX - drag.x) + Math.abs(pe.clientY - drag.y) > 3) drag.moved = true; const sc = Math.max(vb.w / svg.clientWidth, vb.h / svg.clientHeight); vb.x = drag.vx - (pe.clientX - drag.x) * sc; vb.y = drag.vy - (pe.clientY - drag.y) * sc; setVB(); });
    const end = () => { drag = null; svg.classList.remove("drag"); };
    on("pointerup", end); on("pointercancel", end);
    on("click", (e) => { if (!(e.target as Element).closest(".sm-star") && !(drag && (drag as { moved: boolean }).moved)) api.select(null); });
  }

  const api: StarMapApi = {
    highlight(id, onOff) { starById.get(id)?.classList.toggle("hot", onOff); edgeById.get(id)?.classList.toggle("hot", onOff); },
    select(id) {
      if (selected) starById.get(selected)?.classList.remove("sel");
      selected = id;
      if (id) starById.get(id)?.classList.add("sel");
      o.onSelect?.(id);
    },
    zoomBy(f) { zoomAt(f, vb.x + vb.w / 2, vb.y + vb.h / 2); },
    reset() { vb = { ...home }; setVB(); },
    getView() { return [vb.x, vb.y, vb.w]; },
    hulls: showHulls,
    focus(id) {
      const p = byId.get(id);
      if (!p) return;
      vb.w = W * 0.6; vb.h = (vb.w * H) / W; vb.x = p.x - vb.w / 2; vb.y = p.y - vb.h / 2; setVB();
    },
    screenPos(id) {
      const g = starById.get(id);
      if (!g) return null;
      const r = g.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    },
    destroy() { listeners.forEach(([t, f, opt]) => svg.removeEventListener(t, f, opt)); tip?.classList.remove("on"); },
  };
  return api;
}
