/**
 * Math (KaTeX) and diagrams (Mermaid) are large, so the visual editor loads each only when
 * a document actually uses it. These helpers decide what a document needs.
 */
export interface Needs {
  math: boolean;
  diagram: boolean;
  /** A fenced code block with a language (other than mermaid, which is a diagram). */
  code: boolean;
}

export function detectNeeds(text: string): Needs {
  return {
    // $$ block, or $inline$ with no space just inside the dollars (so "$5 and $10" is not math)
    math: /^\s*\$\$/m.test(text) || /(^|[^\\$\w])\$[^\s$][^$\n]*[^\s$\\]\$(?!\w)|(^|[^\\$\w])\$[^\s$\\]\$(?!\w)/m.test(text),
    diagram: /^[ \t]*(`{3,}|~{3,})[ \t]*mermaid\b/m.test(text),
    code: /^[ \t]*(`{3,}|~{3,})[ \t]*(?!mermaid\b)[A-Za-z][\w+#.-]*/m.test(text),
  };
}
