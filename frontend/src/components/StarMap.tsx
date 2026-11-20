import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { MapDoc, StarMapApi, StarState, mountStarMap } from "../lib/starmap";

export interface StarMapHandle {
  zoomBy(f: number): void;
  reset(): void;
  highlight(id: string, on: boolean): void;
  select(id: string | null): void;
  focus(id: string): void;
}

interface Props {
  docs: MapDoc[];
  state?: Record<string, StarState>;
  layout: "wide" | "normal";
  showQuery?: boolean;
  pendingCount?: number;
  hulls?: boolean;
  onSelect?: (id: string | null) => void;
}

/** React wrapper: redraws when the data or the highlighted files change, but keeps the
 *  visitor's current zoom/pan when only the highlights change. */
const StarMap = forwardRef<StarMapHandle, Props>(function StarMap(
  { docs, state, layout, showQuery = false, pendingCount = 0, hulls = true, onSelect },
  ref
) {
  const svgRef = useRef<SVGSVGElement>(null);
  const apiRef = useRef<StarMapApi | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const hullsRef = useRef(hulls);
  hullsRef.current = hulls;
  const sig = useRef("");

  const stateKey = JSON.stringify(state ?? {});
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || docs.length === 0) return;
    const shape = `${layout}|${docs.length}|${docs[0]?.id}|${showQuery}`;
    const keep = apiRef.current && sig.current === shape ? apiRef.current.getView() : null;
    apiRef.current?.destroy();
    apiRef.current = mountStarMap(svg, {
      docs,
      state: state ?? {},
      layout,
      showQuery,
      pendingCount,
      hulls: hullsRef.current,
      pan: true,
      view: keep,
      onSelect: (id) => onSelectRef.current?.(id),
    });
    sig.current = shape;
  }, [docs, stateKey, layout, showQuery, pendingCount]);

  useEffect(() => { apiRef.current?.hulls(hulls); }, [hulls]);
  useEffect(() => () => apiRef.current?.destroy(), []);

  useImperativeHandle(ref, () => ({
    zoomBy: (f) => apiRef.current?.zoomBy(f),
    reset: () => apiRef.current?.reset(),
    highlight: (id, on) => apiRef.current?.highlight(id, on),
    select: (id) => apiRef.current?.select(id),
    focus: (id) => apiRef.current?.focus(id),
  }));

  return (
    <div className="absolute inset-0">
      <div className="sm-dots" />
      <svg ref={svgRef} className="absolute inset-0" aria-label="Map of your documents" />
    </div>
  );
});

export default StarMap;
