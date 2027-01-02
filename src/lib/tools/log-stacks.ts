/**
 * Puts the many lines of a crash back together, so a Python traceback or a JavaScript stack
 * is read as one failed step with its real error, not as one step per line.
 */

import { LOG_LINE, namesException, PY_CHAIN, PY_HEAD } from "./log-lines.ts";

const JS_FRAME = /^\s+at (?:.+[:(]|<anonymous>|new |async )/;
/** Java prints what led to an exception below its frames, and .NET marks where a stack continues. */
const STACK_NOTE = /^\s*(?:Caused by: |Suppressed: |\.\.\. \d+ (?:more|common frames)|--- End of (?:inner exception )?stack trace)/;
const PY_FRAME = /^\s*File ".+", line \d+/;
const HEAD = "Traceback (most recent call last):";
/** People cut the middle out of a crash before they paste it. */
const CUT = /^\s*[|+]?\s*(?:[<[(]?\s*(?:\.{3}|…)(?! \d+ (?:more|common))(?:\s.*|[>\])]*)|-{3,}|[<[(]snip[>\])])\s*$/;
/** What stands under the frames of a traceback: the name of an exception, with or without a message. */
const UNDER_FRAMES = /^[A-Za-z_][\w.]*(?::\s|$)/;
const RUST_PANIC = /^(?:thread '.*' (?:\(\d+\) )?)?panicked at (.+)$/;
const GO_PANIC = /^(?:panic|fatal error): (.+)$/;
const GO_FRAMES = /^(?:goroutine \d+ |\t|\s{4,}\S+\.go:\d+|[\w./*()\-\[\]{}]+\(.*\)$|created by |exit status \d|\[signal |\s*$)/;
/** A notebook puts the name of the exception in front of the word Traceback. */
const NOTEBOOK_HEAD = /^([\w.]+)\s{2,}Traceback \(most recent call last\)/;
/** Help that libraries print under their error message. */
const HELP = /^(?:Error message: |For (?:more|further|troubleshooting|additional)\b|Please (?:retry|try|check|see|visit|contact)\b|(?:handle|future|task|protocol|transport): <)/;
const LIBRARY = /(?:^|[\\/])(?:asyncio|anyio|concurrent[\\/]futures|json|importlib)[\\/]|pydantic[\\/]main\.py|site-packages|dist-packages|node_modules|[\\/]lib[\\/]python|[\\/]Lib[\\/]|<frozen|<string>|node:/;
/** The bars and corners that Python draws around grouped exceptions. */
const GROUP_EDGE = /^\s*[|+][-+|\s\d]*/;

export const isStack = (entry: string) => RUST_PANIC.test(entry.split("\n", 1)[0]) || isGoPanic(entry) || /\n/.test(entry) && (entry.split("\n").some((l) => PY_HEAD.test(l)) || /Traceback \(most recent call last\)/.test(entry) || /^\s+at /m.test(entry));

/** Frames of a crash without the exception they led to. */
export const isStackPart = (text: string) => PY_FRAME.test(text.split("\n", 1)[0]);

const isGoPanic = (entry: string) => GO_PANIC.test(entry.split("\n", 1)[0]) && /^goroutine \d+ /m.test(entry);

/** Joins the lines of each crash, and the rest of a message under a failed line, into one entry. Every other line stays an entry of its own. */
export function foldStacks(raw: string[], failed: (line: string) => boolean): string[] {
  const lines = openBoxes(raw);
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    // Node prints the source line and a caret above the error itself.
    if (/^(?:file:\/\/|node:|\/|[A-Za-z]:\\)\S*:\d+$/.test(line)) {
      const caret = lines.slice(i, i + 6).findIndex((l) => /^\s*\^+\s*$/.test(l));
      if (caret > 0) {
        i += caret + 1;
        continue;
      }
    }
    const notebook = line.match(NOTEBOOK_HEAD)?.[1];
    const said = notebook ? lines.slice(i, i + 3_000).findIndex((l) => l.startsWith(`${notebook}:`)) : -1;
    if (said > 0) {
      let end = i + said + 1;
      while (end < lines.length && lines[end].trim() && !LOG_LINE.test(lines[end])) end++;
      if (/^-+$/.test(out[out.length - 1] ?? "")) out.pop();
      out.push(lines.slice(i, end).join("\n"));
      i = end;
      continue;
    }
    const panic = panicEnd(lines, i);
    if (panic > i) {
      out.push(lines.slice(i, panic).join("\n").trimEnd());
      i = panic;
      continue;
    }
    if (PY_FRAME.test(line)) {
      // The top of the traceback was not copied, or a program logged only where it was.
      let end = i + 1;
      while (end < lines.length && (/^\s+\S/.test(lines[end]) || PY_FRAME.test(lines[end]) || CUT.test(lines[end]))) end++;
      // Some programs print the exception first and its frames below it.
      const above = out[out.length - 1];
      if (above !== undefined && lines[i - 1]?.trim() && !isStack(above) && namesException(above.split("\n").at(-1) ?? "")) {
        out[out.length - 1] = `${above}\n${lines.slice(i, end).join("\n")}`;
        i = end;
        continue;
      }
      const crashed = end < lines.length && !LOG_LINE.test(lines[end]) && (namesException(lines[end]) || UNDER_FRAMES.test(lines[end]));
      addCrash(out, lines, i, [...(crashed ? [HEAD] : []), ...lines.slice(i, crashed ? ++end : end)].join("\n"));
      i = end;
      continue;
    }
    if (PY_HEAD.test(line)) {
      const end = pythonEnd(lines, i);
      addCrash(out, lines, i, lines.slice(i, end).join("\n"));
      i = end;
      continue;
    }
    if (JS_FRAME.test(line) && out.length > 0) {
      let end = i;
      while (end < lines.length && (JS_FRAME.test(lines[end]) || STACK_NOTE.test(lines[end]) || (/^\s/.test(lines[end]) && CUT.test(lines[end])))) end++;
      // Extra fields of the error object follow its last frame in braces.
      if (/\{\s*$/.test(lines[end - 1])) {
        const close = lines.slice(end, end + 200).findIndex((l) => /^\}/.test(l));
        if (close >= 0) end += close + 1;
      }
      // A message can run over several lines before the first frame.
      const near = out.slice(-10);
      const named = near.findLastIndex((l) => !isStack(l) && namesException(l));
      let from = out.length - (named >= 0 ? near.length - named : 1);
      // A logged exception prints its own line first.
      if (named >= 0 && from > 0 && LOG_LINE.test(out[from - 1]) && !isStack(out[from - 1]) && failed(out[from - 1])) from--;
      out.push([...out.splice(from), ...lines.slice(i, end)].join("\n"));
      i = end;
      continue;
    }
    const last = out.length - 1;
    // The reason can follow an empty line when the message above stopped at a colon.
    const next = i > 0 && (lines[i - 1].trim() || (i > 1 && /\S:\s*$/.test(lines[i - 2]) && line.trim()));
    const rest = next && last >= 0 && !isStack(out[last]) && !LOG_LINE.test(line) && (continues(out[last], line) || saysWhy(out[last], line)) && failed(out[last].split("\n", 1)[0]);
    const cut = !rest && failed(line) ? bracketsEnd(lines, i) : i;
    if (cut > i) {
      out.push(lines.slice(i, cut + 1).join("\n"));
      i = cut + 1;
      continue;
    }
    if (line.trim() && !/^Node\.js v\d/.test(line) && !PY_CHAIN.test(line)) {
      if (rest) out[last] += `\n${line}`;
      else out.push(line);
    }
    i++;
  }
  return out;
}

/** A crash that came from an exception of which only the last line was copied. */
function withCause(out: string[], lines: string[], at: number, crash: string): string {
  let i = at - 1;
  while (i > 0 && !lines[i].trim()) i--;
  const before = out[out.length - 1];
  if (i < 1 || !PY_CHAIN.test(lines[i]) || !before || isStack(before) || !namesException(before)) return crash;
  out.pop();
  return [HEAD, before, "", lines[i], "", crash].join("\n");
}

/** Adds a crash. A logged exception prints its own line first, then the traceback right below it. */
function addCrash(out: string[], lines: string[], at: number, found: string) {
  const crash = withCause(out, lines, at, found);
  const above = lines[at - 1]?.trim() ? lines[at - 1] : /:\s*$/.test(lines[at - 2] ?? "") ? lines[at - 2] : "";
  const before = above ? out[out.length - 1] : undefined;
  if (before && !isStack(before) && /\b(?:ERROR|CRITICAL|FATAL|exception|failed|error)\b/i.test(before)) out[out.length - 1] = `${before}\n${crash}`;
  else out.push(crash);
}

/** The line that closes the brackets of an error that was printed over a few lines, or the same line when nothing closes them. */
function bracketsEnd(lines: string[], from: number): number {
  let open = 0;
  for (let i = from; i < Math.min(lines.length, from + 12); i++) {
    if (i > from && (LOG_LINE.test(lines[i]) || PY_HEAD.test(lines[i]) || !lines[i].trim())) return from;
    open += (lines[i].match(/[{[]/g)?.length ?? 0) - (lines[i].match(/[}\]]/g)?.length ?? 0);
    if (open <= 0) return i;
  }
  return from;
}

/** The line after a Rust or Go panic with its message and frames, or the same line when none starts here. */
function panicEnd(lines: string[], from: number): number {
  let i = from + 1;
  if (RUST_PANIC.test(lines[from])) {
    while (i < lines.length && lines[i].trim() && !LOG_LINE.test(lines[i]) && !/^note: /.test(lines[i])) i++;
    if (/^note: /.test(lines[i] ?? "")) i++;
    return i;
  }
  if (!GO_PANIC.test(lines[from])) return from;
  while (i < lines.length && !LOG_LINE.test(lines[i]) && (GO_FRAMES.test(lines[i]) || i === from + 1)) i++;
  return lines.slice(from, i).some((l) => /^goroutine \d+ /.test(l)) ? i : from;
}

/** Ruby prints the place, the message and the class of an error on one line, and the callers below it. */
export const RUBY_ERROR = /^\S+\.rb:\d+:in [`'].+?'?: .+ \([A-Z][\w:]*\)/;

/** An exception right under a log line that only said something went wrong. */
const saysWhy = (entry: string, line: string) => !entry.includes("\n") && LOG_LINE.test(entry) && !namesException(entry) && !/(?:Error|Exception)\b\S*: \S/.test(entry) && namesException(line);

/** Whether a line is the rest of the message above it: it is indented, closes a bracket, or the message stopped at a colon. */
function continues(entry: string, line: string): boolean {
  const parts = entry.split("\n");
  if (parts.length > 60) return false;
  const above = parts[parts.length - 1];
  if (HELP.test(line) || (parts.length === 1 && /:\s*$/.test(entry))) return true;
  if (parts.length > 1 && /^[\]})]+[,;]?\s*$/.test(line)) return true;
  return /^\s+\S/.test(line) && (LOG_LINE.test(parts[0]) || namesException(parts[0]) || HELP.test(above) || RUBY_ERROR.test(parts[0]) || /[{[(]\s*$/.test(parts[0]));
}

/** Reads what terminal tools draw in a box: one entry with its title first. The error itself is printed under a boxed traceback. */
function openBoxes(lines: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const title = lines[i].match(/^\s*[╭┌]([^╮┐]*)[╮┐]\s*$/)?.[1].replace(/─/g, "").trim();
    const size = title === undefined ? -1 : lines.slice(i, i + 400).findIndex((l) => /^\s*[╰└]/.test(l));
    if (size < 0) {
      out.push(lines[i]);
      continue;
    }
    const inside = lines.slice(i + 1, i + size).map((l) => l.replace(/^\s*│\s?|\s*│\s*$/g, "").trim()).filter(Boolean);
    if (!/^Traceback/.test(title ?? "")) out.push([title, ...inside].filter(Boolean).join("\n"));
    i += size;
  }
  return out;
}

/** The line after a traceback, with the message under it and every further traceback it led to. */
function pythonEnd(lines: string[], head: number): number {
  let end = tracebackEnd(lines, head);
  while (end.chained !== undefined) end = tracebackEnd(lines, end.chained);
  return end.at;
}

/** Where one traceback ends, and where the one it led to starts. */
function tracebackEnd(lines: string[], head: number): { at: number; chained?: number } {
  let i = head + 1;
  const notebook = NOTEBOOK_HEAD.test(lines[head]);
  if (/Exception Group Traceback/.test(lines[head])) {
    while (i < lines.length && (/^\s*[|+]/.test(lines[i]) || CUT.test(lines[i]))) i++;
  } else {
    const indent = /^\s*Traceback/.test(lines[head]) ? lines[head].search(/\S/) : 0;
    const deeper = (l: string) => l.trim() !== "" && l.search(/\S/) > indent;
    while (i < lines.length && (deeper(lines[i]) || CUT.test(lines[i]) || PY_FRAME.test(lines[i]))) i++;
    // A notebook leaves a line empty above the exception.
    if (notebook && !lines[i]?.trim() && namesException(lines[i + 1] ?? "")) i++;
    if (i < lines.length && lines[i].trim() && !LOG_LINE.test(lines[i])) i++;
    // The rest of a long message is indented, or sits above a line that is.
    while (i < lines.length && lines[i].trim() && !LOG_LINE.test(lines[i]) && !PY_HEAD.test(lines[i]) && (deeper(lines[i]) || deeper(lines[i + 1] ?? "") || /^During task with name/.test(lines[i]) || HELP.test(lines[i]))) i++;
  }
  let next = i;
  while (next < lines.length && !lines[next].trim()) next++;
  if (next < lines.length && PY_CHAIN.test(lines[next])) {
    next++;
    while (next < lines.length && !lines[next].trim()) next++;
    if (next < lines.length && (PY_HEAD.test(lines[next]) || PY_FRAME.test(lines[next]))) return { at: i, chained: next };
  }
  return { at: i };
}

/** What went wrong, read from a crash: the last exception, and the one that led to it when that says more. */
export function stackError(entry: string): string | undefined {
  const rows = entry.split("\n");
  const panicked = rows[0].match(RUST_PANIC)?.[1];
  // Older Rust prints the message and the place on one line.
  if (panicked) return panicked.match(/^'(.*)', /)?.[1] ?? (rows.slice(1).filter((l) => l.trim() && !/^note: /.test(l)).map((l) => l.trim()).join(" ") || rows[0]);
  if (isGoPanic(entry)) return rows[0];
  // The divider above each exception of a group stands in for the head of its own traceback.
  const lines = rows.filter((l) => !CUT.test(l)).map((l) => (/^\s*\+-\+-+ \d+ -+\s*$/.test(l) ? `  | ${HEAD}` : l)).map((l) => (/^\s*[|+]/.test(l) ? l.replace(GROUP_EDGE, (edge) => " ".repeat(Math.max(0, edge.length - edge.trimEnd().length - 1))) : l));
  const python = lines.some((l) => PY_HEAD.test(l));
  if (!python) {
    const at = lines.findIndex((l) => JS_FRAME.test(l));
    const named = lines.slice(0, at).findIndex(namesException);
    const said = lines.slice(Math.max(0, named), at).map((l) => l.trim()).join(" ");
    const led = lines.map((l) => l.match(/^\s*(?:\[cause\]|Caused by): (.+)/)?.[1]).findLast(Boolean);
    return (led && !said.includes(led) ? `${said} (cause: ${led})` : said) || undefined;
  }
  const found: string[] = [];
  let inside = false;
  let message = -1;
  let notebook: string | undefined;
  let code = "";
  for (const line of lines) {
    if (PY_HEAD.test(line)) {
      notebook = line.match(NOTEBOOK_HEAD)?.[1];
      inside = true;
      message = -1;
    } else if (PY_CHAIN.test(line)) {
      inside = false;
      message = -1;
    } else if (inside && line.trim() && (!/^\s/.test(line) || /^\s+(?:\w+\.)*\w*(?:Error|Exception): \S/.test(line)) && !PY_FRAME.test(line) && (!notebook || line.startsWith(`${notebook}:`) || namesException(line))) {
      // An exception without a message says nothing, but the line that raised it does.
      const bare = /^[\w.]+:?$/.test(line.trim()) && code;
      message = found.push(bare ? `${line.trim()} at: ${code}` : line.trim()) - 1;
      inside = false;
    } else if (message >= 0 && line.trim() && !/^During task with name/.test(line)) {
      found[message] += ` ${line.trim()}`;
    }
    // The head of a further traceback is sometimes left out.
    if (PY_FRAME.test(line) && message < 0) inside = true;
    if (inside && /^\s+[^\s~^]/.test(line) && !PY_FRAME.test(line)) code = line.trim();
  }
  const last = found[found.length - 1];
  const cause = found[0];
  if (last && cause && /^\S*ExceptionGroup:/.test(last) && !/^\S*ExceptionGroup:/.test(cause)) return cause;
  if (!last || last === cause || /^\S*ExceptionGroup:/.test(cause)) return last;
  const said = cause.slice(cause.indexOf(":") + 1).trim();
  return said && last.includes(said) ? last : `${last} (first error: ${cause})`;
}

/** Where a crash happened, in the person's own code when a line of it is in the stack. */
export function stackPlace(entry: string): string | undefined {
  const part = entry.slice(Math.max(0, entry.lastIndexOf("Traceback (most recent call last)")));
  const panicked = entry.split("\n", 1)[0].match(RUST_PANIC)?.[1].match(/([^\s/\\:]+):(\d+)(?::\d+)?:?$/);
  if (panicked) return `${panicked[1]} line ${panicked[2]}`;
  const go = isGoPanic(entry) ? [...entry.matchAll(/^\s+(\S+\.go):(\d+)/gm)].find((m) => !/[\\/](?:go|src)[\\/](?:src[\\/])?(?:runtime|net|pkg)[\\/]/.test(m[1])) : undefined;
  if (go) return `${go[1].split(/[\\/]/).pop()} line ${go[2]}`;
  const cell = part.match(/^Cell In\[(\d+)\], line (\d+)/m);
  if (cell) return `notebook cell ${cell[1]}, line ${cell[2]}`;
  const python = [...part.matchAll(/File (?:"([^"]+)", line |(\S+?):)(\d+)(?:, in ([^\n(]+))?/g)].map((m) => ({ file: m[1] ?? m[2], line: m[3], fn: m[4]?.trim() }));
  const js = [...part.matchAll(/^\s+at (?:async )?(?:(.+?) \()?((?:file:\/\/|node:|[A-Za-z]:\\|\/|\.)[^\s()]*?):(\d+)(?::\d+)?\)?/gm)].map((m) => ({ file: m[2], line: m[3], fn: m[1] }));
  const own = python.length > 0 ? python.reverse() : js;
  // A lookup that Python runs by itself says less than the line that asked for it.
  const named = own.filter((f) => !/^__(?:getattr|getattribute|call|await|getitem)/.test(f.fn ?? ""));
  const place = named.find((f) => !LIBRARY.test(f.file)) ?? named[0] ?? own[0];
  if (!place) return undefined;
  const file = `${place.file.split(/[\\/]/).pop()} line ${place.line}`;
  return place.fn && !/^<.*>$/.test(place.fn) ? `${place.fn}, ${file}` : file;
}
