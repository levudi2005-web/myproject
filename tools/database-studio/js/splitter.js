// SQL statement splitter with line tracking.
// Understands single/double quotes, backticks, bracket identifiers, line/block comments,
// PostgreSQL dollar-quoted strings, nested parentheses and SQL Server GO batches.

export const SPLITTER_LIMITS = {
  maxSqlLength: 2 * 1024 * 1024,
  maxStatements: 5000
};

function isLineCommentStart(sql, index, dialect) {
  const char = sql[index];
  const next = sql[index + 1];
  if (char === "-" && next === "-") return true;
  if (char === "#" && (dialect === "mysql" || dialect === "mariadb")) return true;
  return false;
}

function readDollarTag(sql, index) {
  if (sql[index] !== "$") return null;
  let cursor = index + 1;
  if (cursor < sql.length && sql[cursor] === "$") return "$$";
  while (cursor < sql.length && /[A-Za-z0-9_]/.test(sql[cursor])) cursor += 1;
  if (cursor < sql.length && sql[cursor] === "$" && cursor > index + 1) {
    return sql.slice(index, cursor + 1);
  }
  return null;
}

/**
 * Splits SQL text into statements.
 * @returns {{statements: Array<{index:number,text:string,startLine:number,endLine:number}>, truncated:boolean, errors: Array}}
 */
export function splitSqlStatements(sql, dialect = "postgres") {
  const source = String(sql ?? "");
  const statements = [];
  const errors = [];
  let truncated = source.length > SPLITTER_LIMITS.maxSqlLength;
  const text = truncated ? source.slice(0, SPLITTER_LIMITS.maxSqlLength) : source;

  let start = 0;
  let line = 1;
  let startLine = 1;
  let index = 0;
  let depth = 0;
  let hasContent = false;
  let lineStart = 0;

  const pushStatement = (endIndex, endLine) => {
    const raw = text.slice(start, endIndex);
    const trimmed = raw.trim();
    if (trimmed) {
      const leading = raw.match(/^\s*\n?/);
      const contentLine = startLine + (leading ? (leading[0].match(/\n/g) || []).length : 0);
      statements.push({ index: statements.length, text: trimmed, startLine: contentLine, endLine });
      if (statements.length >= SPLITTER_LIMITS.maxStatements) truncated = true;
    }
    start = endIndex + 1;
    startLine = endLine;
    hasContent = false;
  };

  while (index < text.length) {
    if (statements.length >= SPLITTER_LIMITS.maxStatements) {
      truncated = true;
      break;
    }
    const char = text[index];
    const next = text[index + 1];

    if (char === "\n") {
      line += 1;
      index += 1;
      lineStart = index;
      continue;
    }

    // SQL Server batch separator: a line that contains only GO (optionally with a comment).
    if (dialect === "sqlserver" && depth === 0 && index === lineStart) {
      const lineEnd = text.indexOf("\n", index) === -1 ? text.length : text.indexOf("\n", index);
      const lineText = text.slice(index, lineEnd);
      if (/^[ \t]*[Gg][Oo][ \t]*(?:--[^\n]*)?$/.test(lineText)) {
        const splitAt = Math.max(start, index - 1);
        if (text.slice(start, splitAt).trim()) pushStatement(splitAt, line);
        else {
          start = lineEnd + 1;
          startLine = line + 1;
        }
        index = lineEnd + 1;
        line += 1;
        lineStart = index;
        continue;
      }
    }

    if (isLineCommentStart(text, index, dialect)) {
      const newline = text.indexOf("\n", index);
      if (newline === -1) {
        index = text.length;
      } else {
        index = newline;
      }
      continue;
    }

    if (char === "/" && next === "*") {
      const close = text.indexOf("*/", index + 2);
      if (close === -1) {
        errors.push({ line, message: "Unterminated block comment" });
        index = text.length;
      } else {
        const chunk = text.slice(index, close + 2);
        line += (chunk.match(/\n/g) || []).length;
        index = close + 2;
        if (chunk.includes("\n")) {
          const lastNewline = text.lastIndexOf("\n", index);
          lineStart = lastNewline + 1;
        }
      }
      continue;
    }

    if (char === "'" || char === '"' || char === "`") {
      const quote = char;
      index += 1;
      let closed = false;
      while (index < text.length) {
        const current = text[index];
        if (current === "\n") line += 1;
        if (current === "\\" && dialect !== "postgres" && dialect !== "sqlite") {
          index += 2;
          continue;
        }
        if (current === quote) {
          if (text[index + 1] === quote) {
            index += 2;
            continue;
          }
          closed = true;
          index += 1;
          break;
        }
        index += 1;
      }
      if (!closed) {
        errors.push({
          line,
          message: `Unterminated ${quote === "'" ? "string" : quote === "`" ? "backtick identifier" : "quoted identifier"}`
        });
      }
      hasContent = true;
      continue;
    }

    if (char === "[" && dialect === "sqlserver") {
      const close = text.indexOf("]", index + 1);
      if (close === -1) {
        errors.push({ line, message: "Unterminated bracket identifier" });
        index = text.length;
      } else {
        const chunk = text.slice(index, close + 1);
        line += (chunk.match(/\n/g) || []).length;
        index = close + 1;
        if (chunk.includes("\n")) lineStart = text.lastIndexOf("\n", index) + 1;
      }
      hasContent = true;
      continue;
    }

    if (char === "$" && dialect === "postgres") {
      const tag = readDollarTag(text, index);
      if (tag) {
        const close = text.indexOf(tag, index + tag.length);
        if (close === -1) {
          errors.push({ line, message: "Unterminated dollar-quoted string" });
          index = text.length;
        } else {
          const chunk = text.slice(index, close + tag.length);
          line += (chunk.match(/\n/g) || []).length;
          index = close + tag.length;
          if (chunk.includes("\n")) lineStart = text.lastIndexOf("\n", index) + 1;
        }
        hasContent = true;
        continue;
      }
    }

    if (char === "(") {
      depth += 1;
      hasContent = true;
      index += 1;
      continue;
    }
    if (char === ")") {
      depth = Math.max(0, depth - 1);
      hasContent = true;
      index += 1;
      continue;
    }
    if (char === ";" && depth === 0) {
      pushStatement(index, line);
      index += 1;
      continue;
    }
    if (!/\s/.test(char)) hasContent = true;
    index += 1;
  }

  if (hasContent || (start < text.length && text.slice(start).trim())) {
    if (statements.length < SPLITTER_LIMITS.maxStatements) {
      pushStatement(text.length, line);
    } else {
      truncated = true;
    }
  }
  if (truncated) {
    errors.push({
      line,
      message:
        statements.length >= SPLITTER_LIMITS.maxStatements ? "Statement limit reached" : "SQL length limit reached"
    });
  }
  return { statements, truncated, errors };
}

export function stripComments(text) {
  return String(text)
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/(^|\s)--[^\n]*/g, "$1 ")
    .trim();
}
