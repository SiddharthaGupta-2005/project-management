import mongoose from "mongoose";
import { ApiError } from "./api-error.js";

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ALLOWED_FIELDS = {
  key: "issueKey",
  issuekey: "issueKey",
  type: "issueType",
  issuetype: "issueType",
  status: "status",
  category: "category",
  priority: "priority",
  assignee: "assignedTo",
  reporter: "reporter",
  sprint: "sprint",
  epic: "epic",
  labels: "labels",
  label: "labels",
  component: "components",
  fixversion: "fixVersions",
  text: "text",
  summary: "title",
  due: "dueDate",
  duedate: "dueDate",
  created: "createdAt",
  updated: "updatedAt",
  points: "storyPoints",
  storypoints: "storyPoints",
};

const SORTABLE_FIELDS = {
  key: "issueNumber",
  issuekey: "issueNumber",
  type: "issueType",
  issuetype: "issueType",
  status: "status",
  priority: "priority",
  assignee: "assignedTo",
  reporter: "reporter",
  due: "dueDate",
  duedate: "dueDate",
  created: "createdAt",
  updated: "updatedAt",
  points: "storyPoints",
  storypoints: "storyPoints",
  rank: "rank",
};

const KEYWORDS = new Set(["AND", "OR", "NOT", "IN", "IS", "ORDER", "BY", "ASC", "DESC", "EMPTY", "NULL"]);

export function tokenizeJql(input) {
  const src = String(input || "");
  const tokens = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === "(" || ch === ")" || ch === ",") {
      tokens.push({ type: ch, value: ch, pos: i });
      i += 1;
      continue;
    }

    const twoChar = src.slice(i, i + 2);
    if (twoChar === "!=" || twoChar === "!~" || twoChar === ">=" || twoChar === "<=") {
      tokens.push({ type: "OP", value: twoChar, pos: i });
      i += 2;
      continue;
    }
    if (ch === "=" || ch === "~" || ch === ">" || ch === "<") {
      tokens.push({ type: "OP", value: ch, pos: i });
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let val = "";
      let closed = false;
      while (i < src.length) {
        if (src[i] === "\\" && i + 1 < src.length) {
          val += src[i + 1];
          i += 2;
          continue;
        }
        if (src[i] === quote) {
          closed = true;
          i += 1;
          break;
        }
        val += src[i];
        i += 1;
      }
      if (!closed) {
        throw new ApiError(400, `JQL syntax error at position ${start}: unterminated string literal`);
      }
      tokens.push({ type: "STRING", value: val, pos: start });
      continue;
    }

    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(src[i + 1] || ""))) {
      const start = i;
      if (ch === "-") i += 1;
      while (i < src.length && /[0-9.]/.test(src[i])) i += 1;
      const raw = src.slice(start, i);
      const num = Number(raw);
      if (!Number.isFinite(num)) {
        throw new ApiError(400, `JQL syntax error at position ${start}: invalid number "${raw}"`);
      }
      tokens.push({ type: "NUMBER", value: num, pos: start });
      continue;
    }

    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < src.length && /[A-Za-z0-9_.-]/.test(src[i])) i += 1;
      const word = src.slice(start, i);
      const upper = word.toUpperCase();
      if (KEYWORDS.has(upper)) {
        tokens.push({ type: "KEYWORD", value: upper, pos: start });
      } else {
        tokens.push({ type: "IDENT", value: word, pos: start });
      }
      continue;
    }

    throw new ApiError(400, `JQL syntax error at position ${i}: unexpected character "${ch}"`);
  }

  return tokens;
}

/**
 * Compile a JQL string into a safe Mongoose { filter, sort }.
 */
export function parseJqlToMongoose(jqlString, context = {}) {
  const {
    currentUserId = null,
    openSprintIds = [],
    usernamesToIds = new Map(),
    sprintNamesToIds = new Map(),
    componentNamesToIds = new Map(),
    versionNamesToIds = new Map(),
    epicKeysToIds = new Map(),
    categoryToStatuses = {
      todo: ["todo"],
      in_progress: ["in_progress", "in_review"],
      done: ["done"],
    },
    now = new Date(),
  } = context;

  const trimmed = String(jqlString || "").trim();
  if (!trimmed) {
    return { filter: {}, sort: { updatedAt: -1 } };
  }
  if (trimmed.length > 2000) {
    throw new ApiError(400, "JQL query exceeds maximum length of 2000 characters");
  }

  const tokens = tokenizeJql(trimmed);
  let pos = 0;

  const peek = (offset = 0) => tokens[pos + offset] || null;
  const consume = () => tokens[pos++] || null;

  const resolveValue = (rawToken, fieldKey) => {
    if (rawToken.type === "FUNC") {
      const fn = rawToken.value.toLowerCase();
      if (fn === "currentuser") {
        if (!currentUserId) {
          throw new ApiError(400, "JQL error: currentUser() requires an authenticated user");
        }
        return new mongoose.Types.ObjectId(currentUserId);
      }
      if (fn === "opensprints") {
        return openSprintIds.map((id) => new mongoose.Types.ObjectId(id));
      }
      if (fn === "now") {
        return now;
      }
      throw new ApiError(400, `JQL syntax error at position ${rawToken.pos}: unknown function "${rawToken.value}()"`);
    }

    if (rawToken.type === "KEYWORD" && (rawToken.value === "EMPTY" || rawToken.value === "NULL")) {
      return null;
    }

    const val = rawToken.value;

    if (fieldKey === "issueKey") {
      return String(val).toUpperCase();
    }
    if (fieldKey === "issueType" || fieldKey === "priority" || fieldKey === "status" || fieldKey === "category") {
      return String(val).toLowerCase();
    }
    if (fieldKey === "storyPoints") {
      const n = Number(val);
      if (!Number.isFinite(n)) {
        throw new ApiError(400, `JQL error at position ${rawToken.pos}: points requires a numeric value`);
      }
      return n;
    }
    if (fieldKey === "dueDate" || fieldKey === "createdAt" || fieldKey === "updatedAt") {
      const d = new Date(String(val));
      if (Number.isNaN(d.getTime())) {
        throw new ApiError(400, `JQL error at position ${rawToken.pos}: invalid date "${val}"`);
      }
      return d;
    }
    if (fieldKey === "assignedTo" || fieldKey === "reporter") {
      const s = String(val);
      if (mongoose.Types.ObjectId.isValid(s)) return new mongoose.Types.ObjectId(s);
      const mapped = usernamesToIds.get(s.toLowerCase());
      if (mapped) return new mongoose.Types.ObjectId(mapped);
      return new mongoose.Types.ObjectId(); // non-matching id if user unknown
    }
    if (fieldKey === "sprint") {
      const s = String(val);
      if (mongoose.Types.ObjectId.isValid(s)) return new mongoose.Types.ObjectId(s);
      const mapped = sprintNamesToIds.get(s.toLowerCase());
      if (mapped) return new mongoose.Types.ObjectId(mapped);
      return new mongoose.Types.ObjectId();
    }
    if (fieldKey === "components") {
      const s = String(val);
      if (mongoose.Types.ObjectId.isValid(s)) return new mongoose.Types.ObjectId(s);
      const mapped = componentNamesToIds.get(s.toLowerCase());
      if (mapped) return new mongoose.Types.ObjectId(mapped);
      return new mongoose.Types.ObjectId();
    }
    if (fieldKey === "fixVersions") {
      const s = String(val);
      if (mongoose.Types.ObjectId.isValid(s)) return new mongoose.Types.ObjectId(s);
      const mapped = versionNamesToIds.get(s.toLowerCase());
      if (mapped) return new mongoose.Types.ObjectId(mapped);
      return new mongoose.Types.ObjectId();
    }
    if (fieldKey === "epic") {
      const s = String(val);
      if (mongoose.Types.ObjectId.isValid(s)) return new mongoose.Types.ObjectId(s);
      const mapped = epicKeysToIds.get(s.toUpperCase());
      if (mapped) return new mongoose.Types.ObjectId(mapped);
      return new mongoose.Types.ObjectId();
    }

    return String(val);
  };

  const parseValueToken = () => {
    const tok = peek();
    if (!tok) {
      throw new ApiError(400, "JQL syntax error: unexpected end of query, expected value");
    }
    if (tok.type === "IDENT" && peek(1)?.type === "(") {
      consume(); // ident
      consume(); // (
      const close = consume();
      if (!close || close.type !== ")") {
        throw new ApiError(400, `JQL syntax error at position ${tok.pos}: expected ")" after function name "${tok.value}("`);
      }
      return { type: "FUNC", value: tok.value, pos: tok.pos };
    }
    if (tok.type === "STRING" || tok.type === "NUMBER" || tok.type === "IDENT") {
      return consume();
    }
    if (tok.type === "KEYWORD" && (tok.value === "EMPTY" || tok.value === "NULL")) {
      return consume();
    }
    throw new ApiError(400, `JQL syntax error at position ${tok.pos}: unexpected token "${tok.value}"`);
  };

  const buildComparison = (fieldKey, op, rawVal, tokPos) => {
    if (fieldKey === "text") {
      if (op !== "~" && op !== "!~" && op !== "=") {
        throw new ApiError(400, `JQL syntax error at position ${tokPos}: text field only supports ~, !~, or =`);
      }
      const rx = new RegExp(escapeRegex(String(rawVal)), "i");
      if (op === "!~") {
        return { $and: [{ title: { $not: rx } }, { description: { $not: rx } }] };
      }
      return { $or: [{ title: rx }, { description: rx }, { issueKey: rx }] };
    }

    if (fieldKey === "category") {
      const statuses = categoryToStatuses[String(rawVal).toLowerCase()] || [String(rawVal).toLowerCase()];
      if (op === "!=") {
        return { status: { $nin: statuses } };
      }
      return { status: { $in: statuses } };
    }

    if (op === "~" || op === "!~") {
      if (fieldKey !== "title" && fieldKey !== "issueKey" && fieldKey !== "labels") {
        throw new ApiError(400, `JQL syntax error at position ${tokPos}: operator "${op}" is not supported for this field`);
      }
      const rx = new RegExp(escapeRegex(String(rawVal)), "i");
      return op === "~" ? { [fieldKey]: rx } : { [fieldKey]: { $not: rx } };
    }

    if (rawVal === null) {
      if (op === "=" || op === "IS") {
        return { $or: [{ [fieldKey]: null }, { [fieldKey]: { $exists: false } }] };
      }
      if (op === "!=" || op === "IS NOT") {
        return { [fieldKey]: { $ne: null, $exists: true } };
      }
    }

    if (Array.isArray(rawVal)) {
      if (op === "=") return { [fieldKey]: { $in: rawVal } };
      if (op === "!=") return { [fieldKey]: { $nin: rawVal } };
    }

    switch (op) {
      case "=":
      case "IS":
        return { [fieldKey]: rawVal };
      case "!=":
      case "IS NOT":
        return { [fieldKey]: { $ne: rawVal } };
      case ">":
        return { [fieldKey]: { $gt: rawVal } };
      case ">=":
        return { [fieldKey]: { $gte: rawVal } };
      case "<":
        return { [fieldKey]: { $lt: rawVal } };
      case "<=":
        return { [fieldKey]: { $lte: rawVal } };
      default:
        throw new ApiError(400, `JQL syntax error at position ${tokPos}: unsupported operator "${op}"`);
    }
  };

  const parseComparison = () => {
    const fieldTok = peek();
    if (!fieldTok || fieldTok.type !== "IDENT") {
      throw new ApiError(
        400,
        `JQL syntax error at position ${fieldTok ? fieldTok.pos : trimmed.length}: expected field name`
      );
    }
    consume();
    const fieldKey = ALLOWED_FIELDS[fieldTok.value.toLowerCase()];
    if (!fieldKey) {
      throw new ApiError(400, `JQL syntax error at position ${fieldTok.pos}: unknown or disallowed field "${fieldTok.value}"`);
    }

    const opTok = peek();
    if (!opTok) {
      throw new ApiError(400, `JQL syntax error at position ${fieldTok.pos}: expected operator after "${fieldTok.value}"`);
    }

    if (opTok.type === "KEYWORD" && opTok.value === "IS") {
      consume();
      let negated = false;
      if (peek()?.type === "KEYWORD" && peek().value === "NOT") {
        consume();
        negated = true;
      }
      const valTok = parseValueToken();
      const val = resolveValue(valTok, fieldKey);
      if (val !== null) {
        throw new ApiError(400, `JQL syntax error at position ${valTok.pos}: IS/IS NOT must be followed by EMPTY or NULL`);
      }
      return buildComparison(fieldKey, negated ? "IS NOT" : "IS", null, opTok.pos);
    }

    if (
      (opTok.type === "KEYWORD" && opTok.value === "IN") ||
      (opTok.type === "KEYWORD" && opTok.value === "NOT" && peek(1)?.type === "KEYWORD" && peek(1).value === "IN")
    ) {
      let negated = false;
      if (opTok.value === "NOT") {
        consume();
        negated = true;
      }
      consume(); // IN
      const items = [];
      if (peek()?.type === "IDENT" && peek(1)?.type === "(") {
        const valTok = parseValueToken();
        const resolved = resolveValue(valTok, fieldKey);
        if (Array.isArray(resolved)) {
          items.push(...resolved);
        } else {
          items.push(resolved);
        }
      } else {
        const openParen = consume();
        if (!openParen || openParen.type !== "(") {
          throw new ApiError(400, `JQL syntax error at position ${opTok.pos}: expected "(" after IN`);
        }
        while (peek() && peek().type !== ")") {
          const valTok = parseValueToken();
          const resolved = resolveValue(valTok, fieldKey);
          if (Array.isArray(resolved)) {
            items.push(...resolved);
          } else {
            items.push(resolved);
          }
          if (peek()?.type === ",") {
            consume();
          } else if (peek()?.type !== ")") {
            throw new ApiError(400, `JQL syntax error at position ${peek()?.pos ?? opTok.pos}: expected "," or ")" in IN list`);
          }
        }
        const closeParen = consume();
        if (!closeParen || closeParen.type !== ")") {
          throw new ApiError(400, `JQL syntax error at position ${openParen.pos}: unclosed "(" in IN list`);
        }
      }
      if (fieldKey === "category") {
        const statuses = items.flatMap((c) => categoryToStatuses[String(c).toLowerCase()] || [String(c).toLowerCase()]);
        return negated ? { status: { $nin: statuses } } : { status: { $in: statuses } };
      }
      return negated ? { [fieldKey]: { $nin: items } } : { [fieldKey]: { $in: items } };
    }

    if (opTok.type === "OP") {
      consume();
      const valTok = parseValueToken();
      const val = resolveValue(valTok, fieldKey);
      return buildComparison(fieldKey, opTok.value, val, opTok.pos);
    }

    throw new ApiError(400, `JQL syntax error at position ${opTok.pos}: expected operator, got "${opTok.value}"`);
  };

  const parsePrimary = () => {
    const tok = peek();
    if (!tok) {
      throw new ApiError(400, "JQL syntax error: unexpected end of query");
    }
    if (tok.type === "(") {
      consume();
      const expr = parseOr();
      const close = consume();
      if (!close || close.type !== ")") {
        throw new ApiError(400, `JQL syntax error at position ${tok.pos}: expected closing ")"`);
      }
      return expr;
    }
    if (tok.type === "KEYWORD" && tok.value === "NOT") {
      consume();
      const inner = parsePrimary();
      return { $nor: [inner] };
    }
    return parseComparison();
  };

  const parseAnd = () => {
    const clauses = [parsePrimary()];
    while (peek()?.type === "KEYWORD" && peek().value === "AND") {
      consume();
      clauses.push(parsePrimary());
    }
    return clauses.length === 1 ? clauses[0] : { $and: clauses };
  };

  const parseOr = () => {
    const clauses = [parseAnd()];
    while (peek()?.type === "KEYWORD" && peek().value === "OR") {
      consume();
      clauses.push(parseAnd());
    }
    return clauses.length === 1 ? clauses[0] : { $or: clauses };
  };

  let filter = {};
  if (!(peek()?.type === "KEYWORD" && peek().value === "ORDER")) {
    filter = parseOr();
  }

  let sort = { updatedAt: -1 };
  if (peek()?.type === "KEYWORD" && peek().value === "ORDER") {
    const orderTok = consume();
    const byTok = consume();
    if (!byTok || byTok.type !== "KEYWORD" || byTok.value !== "BY") {
      throw new ApiError(400, `JQL syntax error at position ${orderTok.pos}: expected BY after ORDER`);
    }
    sort = {};
    while (peek()) {
      const sortFieldTok = consume();
      if (!sortFieldTok || sortFieldTok.type !== "IDENT") {
        throw new ApiError(400, `JQL syntax error at position ${sortFieldTok?.pos ?? orderTok.pos}: expected field name in ORDER BY`);
      }
      const sortField = SORTABLE_FIELDS[sortFieldTok.value.toLowerCase()];
      if (!sortField) {
        throw new ApiError(400, `JQL syntax error at position ${sortFieldTok.pos}: cannot sort by "${sortFieldTok.value}"`);
      }
      let dir = 1;
      if (peek()?.type === "KEYWORD" && (peek().value === "ASC" || peek().value === "DESC")) {
        dir = consume().value === "DESC" ? -1 : 1;
      }
      sort[sortField] = dir;
      if (peek()?.type === ",") {
        consume();
      } else {
        break;
      }
    }
  }

  if (peek()) {
    const extra = peek();
    throw new ApiError(400, `JQL syntax error at position ${extra.pos}: unexpected token "${extra.value}"`);
  }

  return { filter, sort };
}
