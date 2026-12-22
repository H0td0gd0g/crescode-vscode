/** Finds where a function is defined, by reading the text. No language server is needed. */

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = '[\\p{L}\\p{N}_$]';
const word = (name: string) => `(?<!${WORD})${escape(name)}(?!${WORD})`;

/** Languages that announce a function with a keyword. N stands for the name. */
const KEYWORD: Record<string, string> = {
  py: '^\\s*(?:async\\s+)?(?:def|class)\\s+N',
  go: '^func\\s+(?:\\([^)]*\\)\\s*)?N',
  rs: '^[^/]*(?<!\\w)fn\\s+N',
  kt: '^[^/]*(?<!\\w)fun\\s+(?:<[^>]*>\\s*)?(?:[\\w<>?]+\\.)?N',
  rb: '^\\s*def\\s+(?:self\\.)?N',
  php: '^[^/#]*(?<!\\w)function\\s+&?N',
  swift: '^[^/]*(?<!\\w)func\\s+N',
  lua: '^(?!\\s*--).*(?<!\\w)function\\s+(?:\\w+[.:])*N',
  sh: '^\\s*(?:function\\s+N|N\\s*\\(\\s*\\))',
};
const JS = '^\\s*(?:export\\s+)?(?:(?:const|let|var)\\s+N\\s*(?::[^=]+)?=|(?:(?:public|private|protected|static|readonly)\\s+)*N\\s*=\\s*(?:async\\s*)?(?:function|\\(|\\w+\\s*=>))';
const BRACES = new Set(['c', 'cc', 'cpp', 'cxx', 'h', 'hh', 'hpp', 'hxx', 'ino', 'java', 'cs', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts', 'dart']);
const JS_LIKE = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'mts', 'cts']);
const HEADERS = new Set(['h', 'hh', 'hpp', 'hxx']);
const ALIASES: Record<string, string> = { pyw: 'py', pyi: 'py', kts: 'kt', bash: 'sh', zsh: 'sh' };

const NOT_A_TYPE = /^\s*(?:return|else|throw|new|delete|case|goto|await|yield|typeof|co_await|co_return|if|while|for|switch|do)(?![\w$])/;
const PREFIX = /^[\p{L}\p{N}_$\s:<>,*&~[\]@#?]*$/u;
/** What may stand between the closing parenthesis and the body. */
const BEFORE_BODY = /^\s*(?:\{|:|->|=>|(?:const|noexcept|override|final|volatile|throws|try|requires|async|sync)(?![\w$])|&{1,2}\s*\{)/;
const LOOK_AHEAD = 40;

/** The text after the parenthesis that closes the one at `open`. */
function afterParentheses(text: string, open: number): string | undefined {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    if (text[i] === ')' && --depth === 0) return text.slice(i + 1);
  }
  return undefined;
}

/** In languages like C, only what surrounds the name tells a definition from a call. */
function bracesMatch(lines: string[], row: number, name: RegExp, declarations: boolean, owner?: string): number | undefined {
  const line = lines[row];
  const match = name.exec(line);
  if (!match || /^\s*(?:\/\/|\*|\/\*)/.test(line)) return undefined;
  const prefix = line.slice(0, match.index);
  if (!PREFIX.test(prefix) || NOT_A_TYPE.test(prefix)) return undefined;
  if (owner && !new RegExp(`${word(owner)}(?:<[^>]*>)?::~?$`, 'u').test(prefix)) return undefined;
  const open = match.index + match[0].length - 1;
  const rest = afterParentheses([line, ...lines.slice(row + 1, row + LOOK_AHEAD)].join('\n'), open);
  if (rest === undefined) return undefined;
  const end = /[{;]|=>/.exec(rest)?.[0];
  if (BEFORE_BODY.test(rest) && end !== ';' && end !== undefined) return match.index;
  // Some put the brace after an attribute or macro; a type in front still makes it a definition.
  return declarations && prefix.trim() && end === ';' ? match.index : undefined;
}

const indentOf = (line: string) => /^\s*/.exec(line)![0].length;

/** The line ranges that belong to a class, struct, or similar. */
function bodies(lines: string[], owner: string): [number, number][] {
  const start = new RegExp(`^[^/#*]*(?<!\\w)(?:class|struct|interface|object|impl|trait|enum|record|extension|module)\\s+(?:.*\\s)?${word(owner)}`, 'u');
  const ranges: [number, number][] = [];
  lines.forEach((line, row) => {
    if (!start.test(line) || line.trimEnd().endsWith(';')) return;
    const indent = indentOf(line);
    let end = row + 1;
    while (end < lines.length) {
      const next = lines[end];
      const outside = next.trim() !== '' && indentOf(next) <= indent && !/^\s*(?:[{})\]#]|\/\/|\/?\*|public:|private:|protected:)/.test(next);
      if (outside) break;
      end++;
    }
    ranges.push([row + 1, end]);
  });
  return ranges;
}

export interface Position {
  line: number;
  character: number;
}

/** `fileName` picks the language. `name` may be qualified, as in "User.save" or "User::save". */
export function locate(text: string, fileName: string, name: string): Position | undefined {
  const parts = name.replace(/\(.*$/s, '').split(/\.|::|#/).map((p) => p.trim()).filter(Boolean);
  const own = parts.pop();
  if (!own) return undefined;
  const owner = parts.pop();
  const lines = text.split(/\r\n|\r|\n/);
  const written = /\.([^./\\]+)$/.exec(fileName)?.[1].toLowerCase() ?? '';
  const extension = ALIASES[written] ?? written;

  const at = (row: number, column: number): Position => ({ line: row, character: column });
  const nameAt = new RegExp(word(own), 'u');
  const call = new RegExp(`${word(own)}\\s*(?:<[^()]*>)?\\s*\\(`, 'u');
  const keyword = KEYWORD[extension] ?? (JS_LIKE.has(extension) ? JS : undefined);
  const pattern = keyword && new RegExp(keyword.replaceAll('N', () => word(own)), 'u');

  const search = (from: number, to: number, declarations: boolean, qualifier?: string) => {
    for (let row = from; row < to; row++) {
      if (pattern && !qualifier && pattern.test(lines[row])) {
        // The last match: in "def self.x" or "fun A.x" the name comes at the end.
        const head = pattern.exec(lines[row])!;
        const column = head.index + head[0].search(nameAt);
        return at(row, column);
      }
      if (BRACES.has(extension)) {
        const column = bracesMatch(lines, row, call, declarations, qualifier);
        if (column !== undefined) return at(row, column);
      }
    }
    return undefined;
  };

  if (!keyword && !BRACES.has(extension)) {
    const row = lines.findIndex((line) => nameAt.test(line));
    return row < 0 ? undefined : at(row, lines[row].search(nameAt));
  }
  const tries = HEADERS.has(extension) ? [false, true] : [false];
  for (const declarations of tries) {
    if (!owner) {
      const found = search(0, lines.length, declarations);
      if (found) return found;
      continue;
    }
    if (extension === 'go') {
      const method = new RegExp(`^func\\s+\\([^)]*${word(owner)}[^)]*\\)\\s*${word(own)}`, 'u');
      const row = lines.findIndex((line) => method.test(line));
      return row < 0 ? undefined : at(row, lines[row].search(new RegExp(`${word(own)}\\s*[(\\[]`, 'u')));
    }
    const outside = search(0, lines.length, declarations, owner);
    if (outside) return outside;
    for (const [from, to] of bodies(lines, owner)) {
      const found = search(from, to, declarations);
      if (found) return found;
    }
  }
  return undefined;
}

/** A design's file name as a relative path that never leaves the folder. */
export function relativePath(name: string): string {
  const path: string[] = [];
  for (const part of name.split(/[\\/]/).map((p) => p.trim())) {
    if (part === '..') path.pop();
    else if (part && !/^\.+$/.test(part) && !/^[A-Za-z]:$/.test(part)) path.push(part);
  }
  return path.join('/');
}
