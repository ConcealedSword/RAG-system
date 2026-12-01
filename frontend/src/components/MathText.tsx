import { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/** Draws one formula (KaTeX). If the model wrote something KaTeX can't parse, the raw text is
 *  shown instead of an error, so an answer never breaks because of a formula. */
export default function MathText({ tex, display = false }: { tex: string; display?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(tex, { displayMode: display, throwOnError: true, output: "html", strict: "ignore", trust: false });
    } catch {
      return null;
    }
  }, [tex, display]);

  if (html === null) {
    return <code className={display ? "block text-center my-3" : ""}>{display ? `\\[ ${tex} \\]` : `\\( ${tex} \\)`}</code>;
  }
  return display ? (
    <div className="my-3 overflow-x-auto overflow-y-hidden py-1 text-center text-ink" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span dangerouslySetInnerHTML={{ __html: html }} />
  );
}
