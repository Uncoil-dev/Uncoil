/**
 * Takes off what other programs print around a log line: colours, the container or process it came from,
 * and the time a build server puts in front of every line, also inside a crash.
 */

const TIME = String.raw`(?:\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d{1,9})?(?:Z|[+-]\d{2}:?\d{2})?|\d{2}:\d{2}:\d{2}(?:[.,]\d{1,6})?)`;

/** The time at the start of a line, with the brackets and the separator around it. */
export const TS_RE = new RegExp(String.raw`^\s*[\[(]?(${TIME})[\])]?\s*[-:|]?\s*`);

const LEVEL = String.raw`(?:DEBUG|INFO|WARN(?:ING)?|ERROR|CRITICAL|FATAL)\b`;
/** A line that starts a log entry of its own. */
export const LOG_LINE = new RegExp(String.raw`^\s*(?:[\[(]?(?:\d{4}-\d{2}-\d{2}[T ]|\d{2}:\d{2}:\d{2}|${LEVEL})|[\w.]+(?: - |:)${LEVEL}|(?:time|level|ts)=)`);

/** The head of a traceback, also when the person who pasted it added a word about what they left out. */
export const PY_HEAD = /Traceback \([\w ]{3,40}\)(?:,[\w ]{0,40})?:?\s*$/;
export const PY_CHAIN = /^\s*(?:The above exception was the direct cause of|During handling of the above exception)/;
/** A line that names an exception, such as "openai.RateLimitError: ..." or "Uncaught TypeError: ...". */
const EXCEPTION = /^\s*(?:Uncaught |Unhandled )?(?:\(in promise\) )?(?:(?:[\w$]+\.)*[A-Za-z_$][\w$]*(?:Error|Exception|Interrupt|Timeout|Exit|Group)(?: \[\w+\])?(?::|\s*$)|Error(?: \[\w+\])?: (?!null|none|0\b))/;
export const namesException = (line: string) => EXCEPTION.test(line);

const COLOUR = /(?:\u001b|\^\[)\[[\d;?]*[A-Za-z]/g;
/** GitHub Actions prints the script of a step in this colour before it runs it. */
const SCRIPT = new RegExp(String.raw`^(?:[^\t]+\t[^\t]+\t)?${TIME}\s(?:\u001b|\^\[)\[36;1m`);
/** Where a line came from: a job and step, a system service, a process of a server, a pod. */
const SOURCE = new RegExp(String.raw`^(?:[^\t]+\t[^\t]+\t(?=\d{4}-)|[A-Z][a-z]{2} [ \d]\d \d{2}:\d{2}:\d{2} \S+ [\w.@-]+\[\d+\]: |\([\w:. -]*\bpid=\d+[^)]*\)\s?|\[pod/[^\]]+\] )`);
/** Pytest marks the lines of an error with a letter. */
const TEST_ERROR = /^E {2,7}(?=\S)/;
const CONTAINER = /^[A-Za-z][\w.-]*\s*\| ?/;
/** The time, or the level, time and file, that some programs repeat on every line of a crash. */
const CRASH_TIME = new RegExp(String.raw`^(?:${TIME}(?: \| | |\t|$)|${LEVEL} \d\d-\d\d ${TIME} \[[^\]]+\](?: |$))`);

export function cleanLines(text: string): string[] {
  let lines = text.split(/\r?\n/).filter((line) => !SCRIPT.test(line)).map((line) => line.replace(COLOUR, "").replace(SOURCE, "").replace(TEST_ERROR, ""));
  const filled = lines.filter((line) => line.trim());
  if (filled.length > 1 && filled.filter((line) => CONTAINER.test(line)).length >= filled.length * 0.8) lines = lines.map((line) => line.replace(CONTAINER, ""));

  // Any other name in front of a crash, such as a pod and its container, is on the next line too.
  const named = lines.findIndex((line, i) => /^\S+ (?:\S+ )?Traceback \(most recent call last\)/.test(line) && lines[i + 1]?.startsWith(`${line.slice(0, line.indexOf("Traceback"))}  File "`));
  if (named >= 0) {
    const name = lines[named].slice(0, lines[named].indexOf("Traceback"));
    lines = lines.map((line) => (line.startsWith(name) ? line.slice(name.length) : line));
  }

  let crash = false;
  return lines.map((line) => {
    const rest = line.replace(CRASH_TIME, "");
    if (/^\s*Traceback \(most recent call last\)/.test(rest) || PY_CHAIN.test(rest)) {
      crash = true;
      return rest;
    }
    if (PY_HEAD.test(line)) {
      crash = true;
      return line;
    }
    if (!crash || !rest.trim() || /^\s/.test(rest)) return crash ? rest : line;
    crash = false;
    return namesException(rest) || /^[a-z_]\w*(?:\.\w+)+: /.test(rest) ? rest : line;
  });
}
