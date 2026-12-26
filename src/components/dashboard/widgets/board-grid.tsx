"use client";

import { useEffect, useRef, useState } from "react";
import ReactGridLayout, { useContainerWidth, verticalCompactor, type Layout } from "react-grid-layout";
import "react-grid-layout/css/styles.css";
import { GRID_COLUMNS } from "../../../../convex/dashboardWidgetConfig";
import { GRID_GAP, ROW_HEIGHT, sameLayout, type GridItem } from "@/lib/widget-layout";

const PHONE = 768;
const DROP_ID = "__new-widget__";

const plain = (layout: Layout): GridItem[] => layout.filter((item) => item.i !== DROP_ID).map(({ i, x, y, w, h }) => ({ i, x, y, w, h }));

/**
 * The board's tiles on a 12-column grid: drag a tile by its grip, resize it from the corner, or drop a widget
 * from the gallery onto a free spot. Phones get one column in reading order, without dragging.
 */
export function BoardGrid({ layout, tile, onSave, onDropWidget, readOnly = false }: {
  layout: GridItem[];
  tile: (id: string, rows: number) => React.ReactNode;
  onSave: (layout: GridItem[]) => Promise<boolean> | void;
  onDropWidget?: (type: string, at: { x: number; y: number }, others: GridItem[]) => void;
  readOnly?: boolean;
}) {
  const { width, containerRef, mounted } = useContainerWidth();
  // The grid shows the place a tile was dropped right away, then follows the saved layout once it comes back.
  const [local, setLocal] = useState(layout);
  const dragged = useRef<string | null>(null);
  const savedKey = JSON.stringify(layout);
  const [seen, setSeen] = useState(savedKey);
  if (seen !== savedKey) { setSeen(savedKey); setLocal(layout); }

  useEffect(() => {
    // A gallery card carries its widget id in data-widget-type; the grid's drop event does not, so remember it here.
    const start = (event: DragEvent) => { dragged.current = (event.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-widget-type]")?.dataset.widgetType ?? null; };
    window.addEventListener("dragstart", start);
    return () => window.removeEventListener("dragstart", start);
  }, []);

  const settle = (next: Layout) => {
    const items = plain(next);
    if (sameLayout(items, local)) return;
    setLocal(items);
    // A layout the server refused goes back to the last saved one.
    void Promise.resolve(onSave(items)).then((saved) => { if (saved === false) setLocal(layout); });
  };
  const reading = [...local].sort((a, b) => a.y - b.y || a.x - b.x);

  return (
    <div ref={containerRef} className="min-w-0">
      {!mounted ? null : width < PHONE ? (
        <div className="grid grid-cols-1 gap-4">{reading.map((item) => <div key={item.i}>{tile(item.i, 0)}</div>)}</div>
      ) : (
        <ReactGridLayout
          width={width}
          layout={local.map((item) => ({ ...item, minW: 2, minH: 3 }))}
          gridConfig={{ cols: GRID_COLUMNS, rowHeight: ROW_HEIGHT, margin: [GRID_GAP, GRID_GAP], containerPadding: [0, 0] }}
          dragConfig={{ enabled: !readOnly, handle: ".tile-grip", cancel: "button,a,input,select", enableUserSelectHack: false }}
          resizeConfig={{ enabled: !readOnly, handles: ["se"], handleComponent: (axis, ref) => <span ref={ref as React.Ref<HTMLSpanElement>} aria-hidden className={`react-resizable-handle react-resizable-handle-${axis} absolute bottom-0 right-0 z-10 size-5 cursor-se-resize !bg-none after:absolute after:bottom-1 after:right-1 after:size-2 after:border-b-2 after:border-r-2 after:border-[#F4D44D]`} /> }}
          dropConfig={{ enabled: Boolean(onDropWidget) && !readOnly, defaultItem: { i: DROP_ID, w: 6, h: 7 } }}
          compactor={verticalCompactor}
          onDragStop={(next) => settle(next)}
          onResizeStop={(next) => settle(next)}
          onDrop={(next, item) => { const type = dragged.current; dragged.current = null; if (type && item && onDropWidget) onDropWidget(type, { x: item.x, y: item.y }, plain(next)); }}
          className="select-none [&_.react-grid-placeholder]:!border [&_.react-grid-placeholder]:!border-dashed [&_.react-grid-placeholder]:!border-[#F4D44D] [&_.react-grid-placeholder]:!bg-[#F4D44D]/5 [&_.react-grid-placeholder]:!opacity-100 [&_.react-grid-item.react-draggable-dragging]:z-20 [&_.react-grid-item.react-draggable-dragging]:shadow-[0_18px_40px_rgba(0,0,0,0.6)] [&_.react-grid-item.resizing]:z-20"
        >
          {local.map((item) => <div key={item.i} className="min-w-0">{tile(item.i, item.h)}</div>)}
        </ReactGridLayout>
      )}
    </div>
  );
}
