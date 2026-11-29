import type { ReactNode } from "react";

/**
 * A small Markdown reader for the Swarm's report.md: headings, paragraphs, lists, tables, quotes, code blocks, bold,
 * italics, inline code and http(s) links. It builds React elements only, never HTML strings, so report text cannot
 * inject markup or script.
 */
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined);

function inline(s: string, k = 0): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\)|\*([^*\s][^*]*)\*|(https?:\/\/[^\s)<>]+))/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index));
    const key = `${k}-${i++}`;
    if (m[2]) out.push(<strong key={key}>{inline(m[2], i)}</strong>);
    else if (m[3]) out.push(<code key={key}>{m[3]}</code>);
    else if (m[4]) { const u = safeUrl(m[5]); out.push(u ? <a key={key} href={u} target="_blank" rel="noreferrer">{inline(m[4], i)}</a> : m[4]); }
    else if (m[6]) out.push(<em key={key}>{m[6]}</em>);
    else if (m[7]) out.push(<a key={key} href={m[7]} target="_blank" rel="noreferrer">{m[7]}</a>);
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const out: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const key = `b${i}`;
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) {
      const body: string[] = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) body.push(lines[i++]);
      i++; out.push(<pre key={key} className="md-code">{body.join("\n")}</pre>); continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { const lvl = Math.min(h[1].length + 1, 4); const T = `h${lvl}` as "h2" | "h3" | "h4"; out.push(<T key={key}>{inline(h[2])}</T>); i++; continue; }
    if (/^\s*\|/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = cells(l); i += 2;
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(cells(lines[i++]));
      out.push(<div key={key} className="md-table" tabIndex={0} role="region" aria-label="Table"><table><thead><tr>{head.map((c, j) => <th key={j} scope="col">{inline(c)}</th>)}</tr></thead>
        <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d+\.)\s+/, ""));
      const L = ordered ? "ol" : "ul";
      out.push(<L key={key} className="dots">{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</L>);
      continue;
    }
    if (/^>\s?/.test(l)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ""));
      out.push(<blockquote key={key}>{inline(q.join(" "))}</blockquote>); continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(l)) { out.push(<hr key={key} />); i++; continue; }
    const p: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>\s?|\s*\||\s*([-*+]|\d+\.)\s+)/.test(lines[i])) p.push(lines[i++]);
    if (!p.length) { out.push(<p key={key}>{inline(lines[i++])}</p>); continue; }
    out.push(<p key={key}>{inline(p.join(" "))}</p>);
  }
  return <div className="md">{out}</div>;
}
