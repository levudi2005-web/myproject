// Safe spreadsheet-style formula parser & evaluator for Chart Studio.
// No eval / new Function: formulas compile to a small AST interpreted with
// strict whitelists. Supports arithmetic, comparisons, logic, strings, dates.

export class FormulaError extends Error {
  constructor(code, detail = "") {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "FormulaError";
    this.code = code;
    this.detail = detail;
  }
}

const TWO_CHAR_OPS = new Set(["==", "!=", "<>", "<=", ">=", "&&", "||"]);
const ONE_CHAR_OPS = new Set(["+", "-", "*", "/", "%", "^", "(", ")", ",", "<", ">", "=", "!", "&"]);

function tokenize(source) {
  const text = String(source ?? "");
  if (text.length > 2000) throw new FormulaError("formula_too_long");
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = text.slice(i).match(/^(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/);
      if (!match) throw new FormulaError("invalid_number", ch);
      tokens.push({ type: "num", value: Number(match[0]) });
      i += match[0].length;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let value = "";
      i += 1;
      let closed = false;
      while (i < text.length) {
        const c = text[i];
        if (c === "\\" && i + 1 < text.length) {
          value += text[i + 1];
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        value += c;
        i += 1;
      }
      if (!closed) throw new FormulaError("unterminated_string");
      tokens.push({ type: "str", value: value.slice(0, 500) });
      continue;
    }
    if (ch === "[") {
      const end = text.indexOf("]", i + 1);
      if (end === -1) throw new FormulaError("unterminated_column");
      const name = text.slice(i + 1, end).trim();
      if (!name) throw new FormulaError("empty_column");
      tokens.push({ type: "col", value: name.slice(0, 120) });
      i = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const match = text.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      tokens.push({ type: "ident", value: match[0] });
      i += match[0].length;
      continue;
    }
    const two = text.slice(i, i + 2);
    if (TWO_CHAR_OPS.has(two)) {
      tokens.push({ type: "op", value: two === "<>" ? "!=" : two === "=" ? "==" : two });
      i += 2;
      continue;
    }
    if (ONE_CHAR_OPS.has(ch)) {
      tokens.push({ type: "op", value: ch === "=" ? "==" : ch });
      i += 1;
      continue;
    }
    throw new FormulaError("unexpected_character", ch);
  }
  return tokens;
}

const BINARY_PRECEDENCE = {
  "||": 1,
  "&&": 2,
  "==": 3,
  "!=": 3,
  "<": 3,
  "<=": 3,
  ">": 3,
  ">=": 3,
  "&": 4,
  "+": 4,
  "-": 4,
  "*": 5,
  "/": 5,
  "%": 5,
  "^": 6
};

class Parser {
  constructor(tokens, columnMap) {
    this.tokens = tokens;
    this.pos = 0;
    this.columnMap = columnMap;
    this.depth = 0;
  }

  peek() {
    return this.tokens[this.pos];
  }

  next() {
    return this.tokens[this.pos++];
  }

  parse() {
    if (!this.tokens.length) throw new FormulaError("empty_formula");
    const node = this.parseExpression(0);
    if (this.peek()) throw new FormulaError("unexpected_token", String(this.peek().value));
    return node;
  }

  parseExpression(minPrec) {
    this.depth += 1;
    if (this.depth > 80) throw new FormulaError("formula_too_deep");
    let left = this.parseUnary();
    for (;;) {
      const token = this.peek();
      if (!token || token.type !== "op") break;
      const precedence = BINARY_PRECEDENCE[token.value];
      if (precedence === undefined || precedence < minPrec) break;
      this.next();
      const nextMin = token.value === "^" ? precedence : precedence + 1;
      const right = this.parseExpression(nextMin);
      left = { type: "binary", op: token.value, left, right };
    }
    this.depth -= 1;
    return left;
  }

  parseUnary() {
    const token = this.peek();
    if (token && token.type === "op" && (token.value === "-" || token.value === "+" || token.value === "!")) {
      this.next();
      return { type: "unary", op: token.value, arg: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  parsePrimary() {
    const token = this.next();
    if (!token) throw new FormulaError("unexpected_end");
    if (token.type === "num") return { type: "num", value: token.value };
    if (token.type === "str") return { type: "str", value: token.value };
    if (token.type === "col") return this.resolveColumn(token.value);
    if (token.type === "ident") {
      const upper = token.value.toUpperCase();
      const following = this.peek();
      if (following && following.type === "op" && following.value === "(") {
        this.next();
        const args = [];
        if (this.peek() && this.peek().type === "op" && this.peek().value === ")") {
          this.next();
        } else {
          for (;;) {
            args.push(this.parseExpression(0));
            const sep = this.next();
            if (!sep) throw new FormulaError("unexpected_end");
            if (sep.type === "op" && sep.value === ")") break;
            if (!(sep.type === "op" && sep.value === ",")) throw new FormulaError("expected_comma");
            if (args.length > 24) throw new FormulaError("too_many_arguments");
          }
        }
        return { type: "call", name: upper, args };
      }
      if (upper === "TRUE") return { type: "bool", value: true };
      if (upper === "FALSE") return { type: "bool", value: false };
      if (upper === "NULL") return { type: "null" };
      return this.resolveColumn(token.value);
    }
    if (token.type === "op" && token.value === "(") {
      const node = this.parseExpression(0);
      const close = this.next();
      if (!close || close.type !== "op" || close.value !== ")") throw new FormulaError("expected_close_paren");
      return node;
    }
    throw new FormulaError("unexpected_token", String(token.value));
  }

  resolveColumn(name) {
    const found = this.columnMap.get(String(name).trim().toLowerCase());
    if (!found) throw new FormulaError("unknown_column", name);
    return { type: "col", value: found };
  }
}

export function compileFormula(source, columns = []) {
  const columnMap = new Map();
  for (const column of columns) {
    if (!column) continue;
    if (column.name) columnMap.set(String(column.name).trim().toLowerCase(), column.id || column.name);
    if (column.id) columnMap.set(String(column.id).trim().toLowerCase(), column.id);
  }
  const ast = new Parser(tokenize(source), columnMap).parse();
  const refs = new Set();
  const calls = new Set();
  const walk = (node) => {
    if (!node) return;
    if (node.type === "col") refs.add(node.value);
    else if (node.type === "call") {
      calls.add(node.name);
      node.args.forEach(walk);
    } else if (node.type === "binary") {
      walk(node.left);
      walk(node.right);
    } else if (node.type === "unary") walk(node.arg);
  };
  walk(ast);
  for (const call of calls) {
    if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, call)) throw new FormulaError("unknown_function", call);
  }
  return { ast, refs: [...refs], calls: [...calls] };
}

function toNumber(value) {
  if (value === null || value === undefined || value === "") return NaN;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const text = String(value).trim().replace(/[,$%\s]/g, "");
  if (!text) return NaN;
  const num = Number(text);
  return Number.isFinite(num) ? num : NaN;
}

function toText(value) {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value);
}

function toDate(value) {
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value);
  const text = String(value ?? "").trim();
  if (!text) return null;
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? new Date(parsed) : null;
}

function truthy(value) {
  if (value === null || value === undefined || value === "") return false;
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0 && !Number.isNaN(value);
  const lower = String(value).trim().toLowerCase();
  return !(lower === "false" || lower === "0");
}

function compareValues(a, b) {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
  const da = typeof a === "string" ? toDate(a) : null;
  const db = typeof b === "string" ? toDate(b) : null;
  if (da && db) return da.getTime() - db.getTime();
  return toText(a).localeCompare(toText(b));
}

function roundTo(value, digits) {
  const factor = 10 ** Math.max(0, Math.min(10, Math.trunc(digits || 0)));
  return Math.round(value * factor) / factor;
}

const FUNCTIONS = {
  ABS: (args) => Math.abs(toNumber(args[0])),
  ROUND: (args) => roundTo(toNumber(args[0]), args[1]),
  FLOOR: (args) => Math.floor(toNumber(args[0])),
  CEIL: (args) => Math.ceil(toNumber(args[0])),
  SQRT: (args) => {
    const n = toNumber(args[0]);
    return n < 0 ? null : Math.sqrt(n);
  },
  POW: (args) => Math.pow(toNumber(args[0]), toNumber(args[1])),
  MOD: (args) => {
    const b = toNumber(args[1]);
    return b === 0 ? null : toNumber(args[0]) % b;
  },
  MIN: (args) => {
    const nums = args.map(toNumber).filter((n) => !Number.isNaN(n));
    return nums.length ? Math.min(...nums) : null;
  },
  MAX: (args) => {
    const nums = args.map(toNumber).filter((n) => !Number.isNaN(n));
    return nums.length ? Math.max(...nums) : null;
  },
  IF: (args) => (truthy(args[0]) ? args[1] : args[2] === undefined ? null : args[2]),
  AND: (args) => args.every(truthy),
  OR: (args) => args.some(truthy),
  NOT: (args) => !truthy(args[0]),
  ISBLANK: (args) => args[0] === null || args[0] === undefined || String(args[0]).trim() === "",
  COALESCE: (args) => {
    for (const value of args) if (value !== null && value !== undefined && value !== "") return value;
    return null;
  },
  LEN: (args) => toText(args[0]).length,
  CONCAT: (args) => args.map(toText).join(""),
  UPPER: (args) => toText(args[0]).toUpperCase(),
  LOWER: (args) => toText(args[0]).toLowerCase(),
  TRIM: (args) => toText(args[0]).trim(),
  LEFT: (args) => toText(args[0]).slice(0, Math.max(0, Math.trunc(toNumber(args[1]) || 0))),
  RIGHT: (args) => {
    const n = Math.max(0, Math.trunc(toNumber(args[1]) || 0));
    const text = toText(args[0]);
    return n ? text.slice(-n) : "";
  },
  MID: (args) => {
    const start = Math.max(1, Math.trunc(toNumber(args[1]) || 1)) - 1;
    const count = Math.max(0, Math.trunc(toNumber(args[2]) || 0));
    return toText(args[0]).slice(start, start + count);
  },
  SUBSTITUTE: (args) => toText(args[0]).split(toText(args[1])).join(toText(args[2])),
  NUMBER: (args) => {
    const n = toNumber(args[0]);
    return Number.isNaN(n) ? null : n;
  },
  TEXT: (args) => toText(args[0]),
  YEAR: (args) => {
    const d = toDate(args[0]);
    return d ? d.getUTCFullYear() : null;
  },
  MONTH: (args) => {
    const d = toDate(args[0]);
    return d ? d.getUTCMonth() + 1 : null;
  },
  DAY: (args) => {
    const d = toDate(args[0]);
    return d ? d.getUTCDate() : null;
  },
  DATEDIFF: (args) => {
    const a = toDate(args[0]);
    const b = toDate(args[1]);
    if (!a || !b) return null;
    return Math.round((a.getTime() - b.getTime()) / 86400000);
  }
};

export const FORMULA_FUNCTIONS = Object.keys(FUNCTIONS);

function evaluateNode(node, row) {
  switch (node.type) {
    case "num":
    case "str":
    case "bool":
      return node.value;
    case "null":
      return null;
    case "col": {
      const value = row ? row[node.value] : undefined;
      return value === undefined ? null : value;
    }
    case "unary": {
      const value = evaluateNode(node.arg, row);
      if (node.op === "!") return !truthy(value);
      const num = toNumber(value);
      if (Number.isNaN(num)) return null;
      return node.op === "-" ? -num : num;
    }
    case "binary": {
      const left = evaluateNode(node.left, row);
      if (node.op === "&&") return truthy(left) && truthy(evaluateNode(node.right, row));
      if (node.op === "||") return truthy(left) || truthy(evaluateNode(node.right, row));
      const right = evaluateNode(node.right, row);
      switch (node.op) {
        case "&":
          return toText(left) + toText(right);
        case "+": {
          const a = toNumber(left);
          const b = toNumber(right);
          if (!Number.isNaN(a) && !Number.isNaN(b)) return a + b;
          return toText(left) + toText(right);
        }
        case "-": {
          const a = toNumber(left);
          const b = toNumber(right);
          return Number.isNaN(a) || Number.isNaN(b) ? null : a - b;
        }
        case "*": {
          const a = toNumber(left);
          const b = toNumber(right);
          return Number.isNaN(a) || Number.isNaN(b) ? null : a * b;
        }
        case "/": {
          const a = toNumber(left);
          const b = toNumber(right);
          return Number.isNaN(a) || Number.isNaN(b) || b === 0 ? null : a / b;
        }
        case "%": {
          const a = toNumber(left);
          const b = toNumber(right);
          return Number.isNaN(a) || Number.isNaN(b) || b === 0 ? null : a % b;
        }
        case "^": {
          const a = toNumber(left);
          const b = toNumber(right);
          return Number.isNaN(a) || Number.isNaN(b) ? null : a ** b;
        }
        case "==":
          return compareValues(left, right) === 0;
        case "!=":
          return compareValues(left, right) !== 0;
        case "<":
          return compareValues(left, right) < 0;
        case "<=":
          return compareValues(left, right) <= 0;
        case ">":
          return compareValues(left, right) > 0;
        case ">=":
          return compareValues(left, right) >= 0;
        default:
          return null;
      }
    }
    case "call": {
      const fn = FUNCTIONS[node.name];
      if (!fn) throw new FormulaError("unknown_function", node.name);
      const args = node.args.map((arg) => evaluateNode(arg, row));
      if (args.length > 24) throw new FormulaError("too_many_arguments");
      return fn(args);
    }
    default:
      return null;
  }
}

export function evaluateFormula(compiled, row = {}) {
  return evaluateNode(compiled.ast, row);
}

export function testFormula(source, columns, sampleRows = []) {
  try {
    const compiled = compileFormula(source, columns);
    const sample = sampleRows.slice(0, 3).map((row) => evaluateFormula(compiled, row));
    return { ok: true, compiled, sample };
  } catch (error) {
    return { ok: false, code: error.code || "formula_error", detail: error.detail || String(error.message || error) };
  }
}




