// SQL tokenizer shared by the built-in DDL parser (all six supported dialects).

export class SqlSyntaxError extends Error {
  constructor(message, token = null) {
    super(message);
    this.name = "SqlSyntaxError";
    this.token = token;
  }
}

function isIdentStart(char) {
  return /[A-Za-z_\u0080-\uFFFF@#]/.test(char);
}

function isIdentPart(char) {
  return /[A-Za-z0-9_$\u0080-\uFFFF@#]/.test(char);
}

export function tokenize(sql, dialect = "postgres") {
  const tokens = [];
  let index = 0;
  let line = 1;
  const length = sql.length;

  while (index < length) {
    const char = sql[index];
    const next = sql[index + 1];

    if (char === "\n") {
      line += 1;
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "-" && next === "-") {
      const close = sql.indexOf("\n", index);
      index = close === -1 ? length : close;
      continue;
    }
    if (char === "#" && (dialect === "mysql" || dialect === "mariadb")) {
      const close = sql.indexOf("\n", index);
      index = close === -1 ? length : close;
      continue;
    }
    if (char === "/" && next === "*") {
      const close = sql.indexOf("*/", index + 2);
      const end = close === -1 ? length : close + 2;
      line += (sql.slice(index, end).match(/\n/g) || []).length;
      index = end;
      continue;
    }

    if (char === "'") {
      let cursor = index + 1;
      let value = "";
      let closed = false;
      while (cursor < length) {
        const current = sql[cursor];
        if (current === "\\" && dialect !== "postgres" && dialect !== "sqlite" && cursor + 1 < length) {
          value += current + sql[cursor + 1];
          if (sql[cursor + 1] === "\n") line += 1;
          cursor += 2;
          continue;
        }
        if (current === "'") {
          if (sql[cursor + 1] === "'") {
            value += "'";
            cursor += 2;
            continue;
          }
          closed = true;
          cursor += 1;
          break;
        }
        if (current === "\n") line += 1;
        value += current;
        cursor += 1;
      }
      if (!closed) throw new SqlSyntaxError("Unterminated string literal", { line });
      tokens.push({ type: "string", value, raw: sql.slice(index, cursor), line, quoted: true });
      index = cursor;
      continue;
    }

    if (char === '"' || char === "`") {
      const quote = char;
      let cursor = index + 1;
      let value = "";
      let closed = false;
      while (cursor < length) {
        const current = sql[cursor];
        if (current === quote) {
          if (sql[cursor + 1] === quote) {
            value += quote;
            cursor += 2;
            continue;
          }
          closed = true;
          cursor += 1;
          break;
        }
        if (current === "\n") line += 1;
        value += current;
        cursor += 1;
      }
      if (!closed) throw new SqlSyntaxError("Unterminated quoted identifier", { line });
      tokens.push({ type: "word", value, raw: sql.slice(index, cursor), line, quoted: true, quote });
      index = cursor;
      continue;
    }

    if (char === "[" && dialect === "sqlserver") {
      const close = sql.indexOf("]", index + 1);
      if (close === -1) throw new SqlSyntaxError("Unterminated bracket identifier", { line });
      const value = sql.slice(index + 1, close).replace(/\]\]/g, "]");
      tokens.push({ type: "word", value, raw: sql.slice(index, close + 1), line, quoted: true, quote: "]" });
      index = close + 1;
      continue;
    }

    if (char === "$" && dialect === "postgres") {
      const match = /^\$[A-Za-z0-9_]*\$/.exec(sql.slice(index));
      if (match) {
        const tag = match[0];
        const close = sql.indexOf(tag, index + tag.length);
        if (close === -1) throw new SqlSyntaxError("Unterminated dollar-quoted string", { line });
        const value = sql.slice(index + tag.length, close);
        const valueLine = line;
        line += (value.match(/\n/g) || []).length;
        tokens.push({ type: "string", value, raw: sql.slice(index, close + tag.length), line: valueLine });
        index = close + tag.length;
        continue;
      }
    }

    if (/[0-9]/.test(char) || (char === "." && /[0-9]/.test(next || ""))) {
      const match = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(sql.slice(index));
      const raw = match[0];
      tokens.push({ type: "number", value: raw, raw, line });
      index += raw.length;
      continue;
    }

    if (isIdentStart(char)) {
      let cursor = index + 1;
      while (cursor < length && isIdentPart(sql[cursor])) cursor += 1;
      const value = sql.slice(index, cursor);
      tokens.push({ type: "word", value, raw: value, line, quoted: false });
      index = cursor;
      continue;
    }

    if (char === ":" && next === ":") {
      tokens.push({ type: "punct", value: "::", raw: "::", line });
      index += 2;
      continue;
    }
    if ((char === "<" || char === ">" || char === "!" || char === "|") && next === "=") {
      tokens.push({ type: "op", value: char + next, raw: char + next, line });
      index += 2;
      continue;
    }
    if ((char === "<" && next === ">") || (char === "!" && next === "=")) {
      tokens.push({ type: "op", value: char + next, raw: char + next, line });
      index += 2;
      continue;
    }
    if (char === "|" && next === "|") {
      tokens.push({ type: "op", value: "||", raw: "||", line });
      index += 2;
      continue;
    }
    tokens.push({ type: "punct", value: char, raw: char, line });
    index += 1;
  }

  tokens.push({ type: "eof", value: "", raw: "", line });
  return tokens;
}

// Consumes tokens until the matching closing parenthesis (cursor must be on "(").
export function readParenthesized(tokens, cursor) {
  if (!tokens[cursor] || tokens[cursor].value !== "(") {
    throw new SqlSyntaxError("Expected '('", tokens[cursor]);
  }
  let depth = 0;
  let index = cursor;
  while (index < tokens.length && tokens[index].type !== "eof") {
    const value = tokens[index].value;
    if (value === "(") depth += 1;
    else if (value === ")") {
      depth -= 1;
      if (depth === 0) return { tokens: tokens.slice(cursor + 1, index), next: index + 1 };
    }
    index += 1;
  }
  throw new SqlSyntaxError("Unbalanced parentheses", tokens[cursor]);
}

export function rawTokens(tokens) {
  return tokens.map((token) => token.raw).join(" ").replace(/\s+([,.)])/g, "$1").replace(/\(\s+/g, "(");
}
