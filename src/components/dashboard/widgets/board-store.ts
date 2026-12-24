"use client";

import { useCallback, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { effectiveRetentionDays } from "@/lib/retention";
import { moveWidget } from "@/lib/widget-utils";
import type { WidgetConfig, WidgetLayout } from "../../../../convex/dashboardWidgetConfig";

export type Scores = FunctionReturnType<typeof api.evaluation.scoreMetrics> | undefined;
export type Board = { id: string; name: string; isDefault: boolean; updatedAt: number; widgets: Array<{ id: string; widgetType: string; position: number; layout?: WidgetLayout; config?: WidgetConfig }> };

/** What the dashboards page needs from wherever boards are kept: Convex for a real project, local state for the demo. */
export type BoardStore = {
  boards: Board[] | undefined;
  scores: Scores;
  /** How many days of runs the project keeps, when limited. Charts draw no zeros for anything older. */
  historyDays?: number | null;
  /** May this person change boards? False until the answer arrives; `readOnly` is a certain no. */
  canEdit: boolean;
  readOnly: boolean;
  create: (name: string, isDefault: boolean) => Promise<string>;
  addWidget: (boardId: string, widgetType: string, layout?: WidgetLayout, config?: WidgetConfig) => Promise<void>;
  updateWidget: (boardId: string, widgetId: string, config: WidgetConfig) => Promise<void>;
  saveLayout: (boardId: string, items: Array<{ widgetId: string; layout: WidgetLayout }>) => Promise<void>;
  removeWidget: (boardId: string, widgetId: string) => Promise<void>;
  reorder: (boardId: string, widgetIds: string[]) => Promise<void>;
  rename: (boardId: string, name: string) => Promise<void>;
  removeBoard: (boardId: string) => Promise<void>;
  reset: (boardId: string) => Promise<void>;
};

export function useConvexBoards(projectId: string, { canChange, known }: { canChange: boolean; known: boolean }): BoardStore {
  const typed = projectId as Id<"projects">;
  const dashboards = useQuery(api.dashboards.list, { projectId: typed });
  const scores = useQuery(api.evaluation.scoreMetrics, { projectId: typed });
  const project = useQuery(api.projects.getProject, { projectId: typed });
  const create = useMutation(api.dashboards.create);
  const addWidget = useMutation(api.dashboards.addWidget);
  const removeWidget = useMutation(api.dashboards.removeWidget);
  const reorder = useMutation(api.dashboards.reorderWidgets);
  const saveLayout = useMutation(api.dashboards.saveLayout);
  const updateWidget = useMutation(api.dashboards.updateWidget);
  const rename = useMutation(api.dashboards.rename);
  const remove = useMutation(api.dashboards.remove);
  const reset = useMutation(api.dashboards.reset);
  return {
    boards: dashboards?.map((dashboard) => ({
      id: dashboard._id, name: dashboard.name, isDefault: dashboard.isDefault, updatedAt: dashboard.updatedAt,
      widgets: dashboard.widgets.map((widget) => ({ id: widget._id, widgetType: widget.widgetType, position: widget.position, layout: widget.layout, config: widget.config as WidgetConfig | undefined })),
    })),
    scores,
    historyDays: project ? effectiveRetentionDays(project.planTier, project.retentionDays) : null,
    canEdit: canChange, readOnly: known && !canChange,
    create: (name, isDefault) => create({ projectId: typed, name, isDefault }),
    addWidget: async (boardId, widgetType, layout, config) => { await addWidget({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, widgetType, layout, config }); },
    updateWidget: async (boardId, widgetId, config) => { await updateWidget({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, widgetId: widgetId as Id<"dashboardWidgets">, config }); },
    saveLayout: async (boardId, items) => { await saveLayout({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, items: items.map((item) => ({ widgetId: item.widgetId as Id<"dashboardWidgets">, layout: item.layout })) }); },
    removeWidget: async (boardId, widgetId) => { await removeWidget({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, widgetId: widgetId as Id<"dashboardWidgets"> }); },
    reorder: async (boardId, widgetIds) => { await reorder({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, widgetIds: widgetIds as Id<"dashboardWidgets">[] }); },
    rename: async (boardId, name) => { await rename({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs">, name }); },
    removeBoard: async (boardId) => { await remove({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs"> }); },
    reset: async (boardId) => { await reset({ projectId: typed, dashboardId: boardId as Id<"dashboardConfigs"> }); },
  };
}

const widgets = (types: string[]) => types.map((widgetType, position) => ({ id: `w-${widgetType}`, widgetType, position }));
const SEED: Board[] = [
  { id: "board-overview", name: "Overview", isDefault: true, updatedAt: 0, widgets: widgets(["trace_volume", "error_rate", "cost_by_model", "latency", "cost_daily", "top_users"]) },
  { id: "board-cost", name: "Cost watch", isDefault: false, updatedAt: 0, widgets: widgets(["cost_daily", "cost_by_model", "cost_by_tool", "top_users"]) },
];

/** The public demo: boards live in the page, so visitors can try editing without an account and nothing is saved. */
export function useDemoBoards(): BoardStore {
  const [boards, setBoards] = useState<Board[]>(SEED);
  const patch = useCallback((boardId: string, change: (board: Board) => Board) => setBoards((current) => current.map((board) => (board.id === boardId ? { ...change(board), updatedAt: Date.now() } : board))), []);
  return {
    boards, scores: [], canEdit: true, readOnly: false,
    create: async (name, isDefault) => { const id = `board-${Date.now()}`; setBoards((current) => [...current, { id, name, isDefault, updatedAt: Date.now(), widgets: [] }]); return id; },
    addWidget: async (boardId, widgetType, layout, config) => patch(boardId, (board) => ({ ...board, widgets: [...board.widgets, { id: `w-${widgetType}-${Date.now()}`, widgetType, position: board.widgets.length, layout, config }] })),
    updateWidget: async (boardId, widgetId, config) => patch(boardId, (board) => ({ ...board, widgets: board.widgets.map((widget) => (widget.id === widgetId ? { ...widget, config } : widget)) })),
    saveLayout: async (boardId, items) => patch(boardId, (board) => ({ ...board, widgets: board.widgets.map((widget) => { const placed = items.find((item) => item.widgetId === widget.id); return placed ? { ...widget, layout: placed.layout } : widget; }) })),
    removeWidget: async (boardId, widgetId) => patch(boardId, (board) => ({ ...board, widgets: board.widgets.filter((widget) => widget.id !== widgetId).map((widget, position) => ({ ...widget, position })) })),
    reorder: async (boardId, ids) => patch(boardId, (board) => ({ ...board, widgets: ids.map((id, position) => ({ ...board.widgets.find((widget) => widget.id === id)!, position })) })),
    rename: async (boardId, name) => patch(boardId, (board) => ({ ...board, name })),
    removeBoard: async (boardId) => setBoards((current) => current.filter((board) => board.id !== boardId)),
    reset: async (boardId) => patch(boardId, (board) => ({ ...board, widgets: [] })),
  };
}

export { moveWidget };
