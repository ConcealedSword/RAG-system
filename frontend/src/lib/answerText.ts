/* Turns the model's plain answer text into display blocks and places the little numbered
   source markers after the sentences they support (the API gives us "statement -> chunk",
   not marker positions, so we match each statement to its closest sentence).
   Also recognises formulas so they can be drawn properly:
     display:  \[ ... \]   or  $$ ... $$        (own line)
     inline:   \( ... \)   or  $ ... $          (inside a sentence)                        */
import type { AnswerPayload, Citation } from "../api/chat";

export type Seg =
  | { t: "text"; v: string }
  | { t: "code"; v: string }
  | { t: "bold"; v: string }
  | { t: "italic"; v: string }
  | { t: "math"; v: string }
  | { t: "cite"; docs: string[] };
export type Block =
  | { k: "p"; segs: Seg[] }
  | { k: "heading"; segs: Seg[] }
  | { k: "ul"; items: Seg[][] }
  | { k: "ol"; items: Seg[][] }
  | { k: "pre"; v: string }
  | { k: "math"; v: string };

const words = (s: string) =>
  new Set(s.toLowerCase().replace(/[`*_]/g, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));

function overlap(a: string, b: string): number {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let n = 0;
  A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size);
}

// A "$...$" span only counts as a formula if it looks like one, so prices like "$5 and $6" stay text.
const looksLikeFormula = (c: string) => /[\\^_={}]/.test(c) && !/^\s|\s$/.test(c);
const INLINE_MATH = /\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;

function inline(text: string): Seg[] {
  const out: Seg[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\n]+\*|\\\([\s\S]+?\\\)|\$[^$\n]+?\$)/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const tok = m[0];
    let seg: Seg | null;
    if (tok.startsWith("`")) seg = { t: "code", v: tok.slice(1, -1) };
    else if (tok.startsWith("**")) seg = { t: "bold", v: tok.slice(2, -2) };
    else if (tok.startsWith("*")) seg = { t: "italic", v: tok.slice(1, -1) };
    else if (tok.startsWith("\\(")) seg = { t: "math", v: tok.slice(2, -2).trim() };
    else seg = looksLikeFormula(tok.slice(1, -1)) ? { t: "math", v: tok.slice(1, -1) } : null;
    if (!seg) continue; // not a formula: leave it as ordinary text
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    out.push(seg);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

/** Splits into sentences without ever cutting through an inline formula. */
const sentences = (t: string): string[] => {
  const spans: string[] = [];
  const masked = t.replace(INLINE_MATH, (full: string, _a: string, b: string | undefined) => {
    if (b !== undefined && !looksLikeFormula(b)) return full;
    spans.push(full);
    return `\u0001${spans.length - 1}\u0001`;
  });
  return masked
    .split(/(?<=[.!?])\s+(?=[A-Z0-9`"“(\u0001])/)
    .filter(Boolean)
    .map((s) => s.replace(/\u0001(\d+)\u0001/g, (_m: string, i: string) => spans[Number(i)]));
};

export function buildBlocks(answer: string, citations: Citation[], docNo: Record<string, number>): Block[] {
  // 1. split out fenced code and display formulas (they can span several lines)
  type Raw = { k: "code"; v: string } | { k: "math"; v: string } | { k: "text"; v: string };
  const raw: Raw[] = [];
  const special = /```[\w-]*\n?([\s\S]*?)```|\\\[([\s\S]*?)\\\]|\$\$([\s\S]*?)\$\$/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = special.exec(answer))) {
    if (m.index > last) raw.push({ k: "text", v: answer.slice(last, m.index) });
    if (m[1] !== undefined) raw.push({ k: "code", v: m[1].replace(/\n+$/, "") });
    else raw.push({ k: "math", v: (m[2] ?? m[3] ?? "").trim() });
    last = m.index + m[0].length;
  }
  if (last < answer.length) raw.push({ k: "text", v: answer.slice(last) });

  // 2. paragraphs / lists, keeping every sentence addressable
  interface Unit { sents: string[]; assigned: Set<string>[] }
  type Staged = { k: "p"; unit: Unit } | { k: "heading"; unit: Unit } | { k: "ul"; units: Unit[] } | { k: "ol"; units: Unit[] } | { k: "pre"; v: string } | { k: "math"; v: string };
  const blocks: Staged[] = [];
  const mk = (text: string): Unit => {
    const sents = sentences(text.trim());
    return { sents, assigned: sents.map(() => new Set<string>()) };
  };
  for (const r of raw) {
    if (r.k === "code") { blocks.push({ k: "pre", v: r.v }); continue; }
    if (r.k === "math") { blocks.push({ k: "math", v: r.v }); continue; }
    let para: string[] = [], list: string[] = [], listKind: "ul" | "ol" = "ul";
    const flushP = () => { if (para.length) blocks.push({ k: "p", unit: mk(para.join(" ")) }); para = []; };
    const flushL = () => { if (list.length) blocks.push({ k: listKind, units: list.map(mk) }); list = []; };
    for (const line of r.v.split("\n")) {
      const heading = line.match(/^\s*#{1,6}\s+(.+)$/);
      const li = line.match(/^\s*([-*•]|\d+[.)])\s+(.*)$/);
      if (heading) { flushP(); flushL(); blocks.push({ k: "heading", unit: mk(heading[1]) }); }
      else if (li) { flushP(); const kind = /^\d/.test(li[1]) ? "ol" : "ul"; if (list.length && kind !== listKind) flushL(); listKind = kind; list.push(li[2]); }
      else if (!line.trim()) { flushP(); flushL(); }
      else {
        flushL();
        // a line that ends a sentence starts a new paragraph (models often put each definition on its own line)
        if (para.length && /[.!?:]$/.test(para[para.length - 1])) flushP();
        para.push(line.trim());
      }
    }
    flushP(); flushL();
  }

  // 3. attach each citation to its best-matching sentence
  const all: { u: Unit; i: number; s: string }[] = [];
  blocks.forEach((b) => {
    if (b.k === "p" || b.k === "heading") b.unit.sents.forEach((s, i) => all.push({ u: b.unit, i, s }));
    if (b.k === "ul" || b.k === "ol") b.units.forEach((u) => u.sents.forEach((s, i) => all.push({ u, i, s })));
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
    });
    return segs;
  };
  return blocks.map((b): Block =>
    b.k === "pre" || b.k === "math" ? b : b.k === "p" || b.k === "heading" ? { k: b.k, segs: render(b.unit) } : { k: b.k, items: b.units.map(render) }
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
