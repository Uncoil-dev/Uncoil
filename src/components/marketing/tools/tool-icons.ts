// One 12x12 pixel icon per free tool, keyed by slug. "#" takes the text colour and "y" is yellow,
// the same two-colour sprites as the site menu. A tool without its own icon gets its shelf's icon.

import type { ToolEntry } from "@/lib/tools/registry";

export type ToolIcon = readonly string[];

const LOG: ToolIcon = ["............", ".########...", ".#......#...", ".#.####.#...", ".#......#...", ".#.###..###.", ".#.....#...#", ".#.##..#.y.#", ".#.....#...#", ".#######.###", "..........##", "...........#"];
const SCRUB: ToolIcon = ["............", ".##########.", "............", ".###.yyyyyy.", "............", ".#####.yyyy.", "............", ".##.yyyyy.#.", "............", ".######.yy..", "............", "............"];
const TOKENS: ToolIcon = ["............", ".##.##.##...", ".##.##.##...", "............", ".##.##.yy...", ".##.##.yy...", "............", ".##.yy.##.##", ".##.yy.##.##", "............", ".##.##.##.##", ".##.##.##.##"];
const PRICES: ToolIcon = ["............", "..........yy", "..........yy", ".......##.yy", ".......##.yy", "....##.##.yy", "....##.##.yy", ".##.##.##.yy", ".##.##.##.yy", ".##.##.##.yy", "############", "............"];
const TAG: ToolIcon = ["............", "......######", ".....#.....#", "....#..yy..#", "...#...yy..#", "..#........#", ".#........#.", "..#......#..", "...#....#...", "....#..#....", ".....##.....", "............"];
const CACHE: ToolIcon = ["............", "..########..", ".#........#.", "..########..", ".#yyyyyyyy#.", "..########..", ".#yyyyyyyy#.", "..########..", ".#........#.", "..########..", "............", "............"];
const BILL: ToolIcon = ["............", ".########...", ".#......#...", ".#.####.#...", ".#......#...", ".#.###..#...", ".#......#...", ".#..yyy.#...", ".#......#...", ".#.#.#.##...", "..#.#.#.....", "............"];
const SESSION: ToolIcon = ["############", "#..........#", "#.#........#", "#..#.......#", "#...#......#", "#..#.......#", "#.#..####..#", "#..........#", "############", "......yy....", ".....yyyy...", "......yy...."];
const CONTEXT: ToolIcon = ["............", ".##########.", ".#yyyyyyyy#.", ".#yyyyyyyy#.", ".#yyyyyyyy#.", ".#yyyy....#.", ".#........#.", ".#........#.", ".#........#.", ".##########.", "............", "............"];
const TOOLDEF: ToolIcon = ["............", "...##..##...", "..#......#..", "..#..yy..#..", "..#..yy..#..", ".#........#.", "..#..yy..#..", "..#..yy..#..", "..#......#..", "...##..##...", "............", "............"];
const JSON: ToolIcon = ["............", "...##..##...", "..#......#..", "..#......#..", "..#......#..", ".#...yy...#.", "..#......#..", "..#...y..#..", "..#..y...#..", "...##..##...", "............", "............"];
const LIMIT: ToolIcon = ["............", ".##########.", "..#......#..", "...#....#...", "....#yy#....", ".....##.....", ".....##.....", "....#..#....", "...#.yy.#...", "..#yyyyyy#..", ".##########.", "............"];
const DIFF: ToolIcon = ["............", ".####..####.", ".#..#..#..#.", ".#..#..#yy#.", ".#..#..#..#.", ".#..#..#yy#.", ".#..#..#..#.", ".#..#..#yy#.", ".#..#..#..#.", ".####..####.", "............", "............"];
const SCHEMA: ToolIcon = ["............", ".##########.", ".#...#....#.", ".##########.", ".#...#....#.", ".##########.", ".#...#..y.#.", ".#...#.yy.#.", ".#..y#yy..#.", ".#...yy...#.", ".##########.", "............"];
const STATUS: ToolIcon = ["............", "............", ".....#......", ".....#......", "....#.#.....", "....#.#.....", "yyy.#.#..yyy", "...#...#.#..", "...#...#.#..", "........#...", "........#...", "............"];

const BY_SLUG: Record<string, ToolIcon> = {
  "agent-log-checker": LOG,
  "log-scrubber": SCRUB,
  "token-counter": TOKENS,
  "llm-price-comparison": PRICES,
  "prompt-cost-checker": TAG,
  "prompt-caching-calculator": CACHE,
  "ai-observability-cost-calculator": BILL,
  "claude-code-cost": SESSION,
  "context-window-checker": CONTEXT,
  "tool-definition-checker": TOOLDEF,
  "json-fixer": JSON,
  "rate-limit-calculator": LIMIT,
  "prompt-diff": DIFF,
  "structured-output-checker": SCHEMA,
  "schema-checker": SCHEMA,
  "ai-api-status": STATUS,
};

const BY_GROUP: Record<ToolEntry["group"], ToolIcon> = { Debug: LOG, Cost: TAG, Build: TOOLDEF, Live: STATUS };

export const ICONS = { ...BY_SLUG } as const;

export function toolIcon(tool: Pick<ToolEntry, "slug" | "group">): ToolIcon {
  return BY_SLUG[tool.slug] ?? BY_GROUP[tool.group];
}
