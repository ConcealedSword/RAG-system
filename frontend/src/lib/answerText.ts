/* Turns the model's plain answer text into display blocks and places the little numbered
   source markers after the sentences they support (the API gives us "statement -> chunk",
   not marker positions, so we match each statement to its closest sentence). */
import type { AnswerPayload, Citation } from "../api/chat";

export type Seg =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "bold"; v: string }
  | { t: "cite"; docs: string[] };
export type Block = { k: "p"; segs: Seg[] } | { k: "ul"; items: Seg[][] } | { k: "pre"; v: string };

const words = (s: string) =>
  new Set(s.toLowerCase().replace(/[`*_]/g, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

function overlap(a: string, b: string): number {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
}

function inline(text: string): Seg[] {
  const out: Seg[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*)/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    const tok = m[0];
    out.push(tok.startsWith("`") ? { t: "code", v: tok.slice(1, -1) } : { t: "bold", v: tok.slice(2, -2) });
    last = m.index + tok.length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

const sentences = (t: string) => t.split(/(?<=[.!?])\s+(?=[A-Z0-9`"“(])/).filter(Boolean);

export function buildBlocks(answer: string, citations: Citation[], docNo: Record<string, number>): Block[] {
  // 1. split out fenced code
  type Raw = { k: "code"; v: string } | { k: "text"; v: string };
  const raw: Raw[] = [];
  const fence = /```[\w-]*\n?([\s\S]*?)```/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = fence.exec(answer))) {
    if (m.index > last) raw.push({ k: "text", v: answer.slice(last, m.index) });
    raw.push({ k: "code", v: m[1].replace(/\n+$/, "") });
    last = m.index + m[0].length;
  }
  if (last < answer.length) raw.push({ k: "text", v: answer.slice(last) });

  // 2. paragraphs / lists, keeping every sentence addressable
  interface Unit { sents: string[]; assigned: Set<string>[] }
  const blocks: ({ k: "p"; unit: Unit } | { k: "ul"; units: Unit[] } | { k: "pre"; v: string })[] = [];
  const mk = (text: string): Unit => {
    const sents = sentences(text.trim());
    return { sents, assigned: sents.map(() => new Set<string>()) };
  };
  for (const r of raw) {
    if (r.k === "code") { blocks.push({ k: "pre", v: r.v }); continue; }
    let para: string[] = [], list: string[] = [];
    const flushP = () => { if (para.length) blocks.push({ k: "p", unit: mk(para.join(" ")) }); para = []; };
    const flushL = () => { if (list.length) blocks.push({ k: "ul", units: list.map(mk) }); list = []; };
    for (const line of r.v.split("\n")) {
      const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
      if (li) { flushP(); list.push(li[1]); }
      else if (!line.trim()) { flushP(); flushL(); }
      else { flushL(); para.push(line.trim()); }
    }
    flushP(); flushL();
  }

  // 3. attach each citation to its best-matching sentence
  const all: { u: Unit; i: number; s: string }[] = [];
  blocks.forEach((b) => {
    if (b.k === "p") b.unit.sents.forEach((s, i) => all.push({ u: b.unit, i, s }));
    if (b.k === "ul") b.units.forEach((u) => u.sents.forEach((s, i) => all.push({ u, i, s })));
  });
  for (const c of citations) {
    if (!c.document_id || !docNo[c.document_id]) continue;
    let best: (typeof all)[number] | null = null, bs = 0.5;
    for (const cand of all) {
      const sc = overlap(cand.s, c.statement);
      if (sc > bs) { bs = sc; best = cand; }
    }
    best?.u.assigned[best.i].add(c.document_id);
  }

  // 4. produce segments
  const render = (u: Unit): Seg[] => {
    const segs: Seg[] = [];
    u.sents.forEach((s, i) => {
      segs.push(...inline(s + (i < u.sents.length - 1 ? " " : "")));
      if (u.assigned[i].size) segs.push({ t: "cite", docs: [...u.assigned[i]] });
      if (i < u.sents.length - 1) segs.push({ t: "text", v: "" });
    });
    return segs;
  };
  return blocks.map((b) =>
    b.k === "pre" ? b : b.k === "p" ? { k: "p", segs: render(b.unit) } : { k: "ul", items: b.units.map(render) }
  );
}

/** Cited documents in the order the answer cites them (this is the footnote numbering). */
export function citedDocOrder(turn: AnswerPayload): string[] {
  const order: string[] = [];
  const add = (id: string | null | undefined) => { if (id && !order.includes(id)) order.push(id); };
  turn.citations.forEach((c) => add(c.document_id));
  turn.sources.filter((s) => s.cited).forEach((s) => add(s.document_id));
  return order;
}

/** What the map should light up for one answer. */
export function mapStateOf(turn: AnswerPayload): Record<string, "cited" | "found"> {
  const st: Record<string, "cited" | "found"> = {};
  turn.sources.forEach((s) => { st[s.document_id] = "found"; });
  citedDocOrder(turn).forEach((d) => { st[d] = "cited"; });
  return st;
}
