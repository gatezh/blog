// The one _headers parser for the build checks and unit tests.

export interface HeaderRule {
  path: string;
  /** [lowercased name, value], in file order; a name may repeat. */
  headers: [string, string][];
}

/** Cloudflare's _headers format: an unindented path, then its indented `Name: value` lines. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split("\n")) {
    if (/^\s*(#|$)/.test(line)) continue;
    if (/^\s/.test(line)) {
      const i = line.indexOf(":");
      rules.at(-1)?.headers.push([line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim()]);
    } else rules.push({ path: line.trim(), headers: [] });
  }
  return rules;
}

/** Every value of one header (lowercased name) in a rule. */
export const headerValues = (rule: HeaderRule, name: string): string[] =>
  rule.headers.filter(([n]) => n === name).map(([, v]) => v);
