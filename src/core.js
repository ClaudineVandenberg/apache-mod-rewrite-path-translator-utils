// Core parsing logic for Apache mod_rewrite directive strings.
//
// A directive like:
//   RewriteRule ^/old/(.*)$ /new/$1 [R=301,L,NC]
// is split into its structural pieces: the directive name, the pattern,
// the substitution, and the flag list. The parser deliberately does not
// interpret the regex or the substitution; it only tokenises them. That
// keeps the library useful for tooling (linters, transformers, path
// translators) that need the shape of a directive without reimplementing
// Apache's regex engine.

/**
 * Split a directive line into whitespace-separated tokens, honouring
 * double-quoted sections so that patterns containing spaces survive.
 *
 * Why hand-rolled instead of a regex: quoted strings can contain escaped
 * quotes (\"), and a single regex for that is harder to read than this
 * small state machine.
 *
 * @param {string} line
 * @returns {string[]}
 */
function tokenize(line) {
  const tokens = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];

    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      // In Apache config, backslash escapes the next character only when
      // it would otherwise be special (space or quote). We keep the
      // backslash in the token because the regex/substitution consumers
      // need it, but we use it to prevent the next char from ending a
      // token.
      current += ch;
      escaped = true;
      continue;
    }

    if (ch === '"') {
      inQuotes = !inQuotes;
      // Quotes themselves are structural, not part of the value.
      continue;
    }

    if (!inQuotes && /\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }

  return tokens;
}

/**
 * Parse a single flag token such as `R=301`, `L`, or `NC`.
 *
 * Apache allows a bare flag (`L`) and a flag with a numeric or string
 * value (`R=301`, `E=VAR:value`). We preserve both forms rather than
 * trying to validate every flag, because mod_rewrite has grown flags
 * over many versions and a strict allow-list would reject valid configs.
 *
 * @param {string} token
 * @returns {{name: string, value: string | null}}
 */
function parseFlag(token) {
  const eq = token.indexOf('=');
  if (eq === -1) {
    return { name: token, value: null };
  }
  return {
    name: token.slice(0, eq),
    value: token.slice(eq + 1),
  };
}

const DIRECTIVE_NAMES = new Set([
  'RewriteRule',
  'RewriteCond',
  'RewriteMap',
  'RewriteBase',
  'RewriteEngine',
  'RewriteOptions',
]);

/**
 * Parse one Apache mod_rewrite directive string into a structured object.
 *
 * The returned object always has the same shape so callers can destructure
 * without branching:
 *   { directive, pattern, substitution, flags }
 *
 * `pattern` is null when the directive has no pattern (RewriteEngine,
 * RewriteBase, RewriteOptions). `substitution` is null when the directive
 * has no substitution (RewriteCond, RewriteEngine, RewriteBase,
 * RewriteOptions). `flags` is always an array, empty when no `[ ... ]`
 * section is present.
 *
 * @param {string} input
 * @returns {{directive: string, pattern: string | null, substitution: string | null, flags: Array<{name: string, value: string | null}>}}
 */
export function parseDirective(input) {
  if (typeof input !== 'string') {
    throw new TypeError('parseDirective expects a string');
  }

  const trimmed = input.trim();
  if (trimmed.length === 0) {
    throw new Error('parseDirective received an empty directive');
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) {
    throw new Error('parseDirective received a directive with no tokens');
  }

  const directive = tokens[0];
  if (!DIRECTIVE_NAMES.has(directive)) {
    throw new Error(`Unknown mod_rewrite directive: ${directive}`);
  }

  // The flag section is the final token if it starts with `[` and ends
  // with `]`. Apache requires the flags to be last, so we can peel them
  // off before assigning positional arguments.
  let flagToken = null;
  const body = tokens.slice(1);

  if (body.length > 0) {
    const last = body[body.length - 1];
    if (last.startsWith('[') && last.endsWith(']')) {
      flagToken = last.slice(1, -1);
      body.pop();
    }
  }

  const flags = [];
  if (flagToken !== null && flagToken.length > 0) {
    for (const raw of flagToken.split(',')) {
      const flag = raw.trim();
      if (flag.length > 0) {
        flags.push(parseFlag(flag));
      }
    }
  }

  let pattern = null;
  let substitution = null;

  switch (directive) {
    case 'RewriteRule':
      if (body.length < 2) {
        throw new Error('RewriteRule requires a pattern and a substitution');
      }
      pattern = body[0];
      substitution = body[1];
      break;
    case 'RewriteCond':
      if (body.length < 2) {
        throw new Error('RewriteCond requires a test string and a condition pattern');
      }
      pattern = body[0];
      substitution = body[1];
      break;
    case 'RewriteMap':
      if (body.length < 2) {
        throw new Error('RewriteMap requires a name and a source');
      }
      pattern = body[0];
      substitution = body[1];
      break;
    case 'RewriteBase':
      if (body.length < 1) {
        throw new Error('RewriteBase requires a path');
      }
      pattern = body[0];
      break;
    case 'RewriteOptions':
      if (body.length < 1) {
        throw new Error('RewriteOptions requires at least one option');
      }
      pattern = body.join(' ');
      break;
    case 'RewriteEngine':
      if (body.length < 1) {
        throw new Error('RewriteEngine requires a value');
      }
      pattern = body[0];
      break;
    default:
      // Unreachable because of the DIRECTIVE_NAMES check above.
      throw new Error(`Unhandled directive: ${directive}`);
  }

  return { directive, pattern, substitution, flags };
}

/**
 * Parse an array of directive strings (or a single newline-delimited
 * string) into an array of structured objects.
 *
 * Blank lines and lines whose first non-whitespace character is `#` are
 * skipped. This matches how Apache config files are read in practice.
 *
 * @param {string | string[]} input
 * @returns {Array<ReturnType<typeof parseDirective>>}
 */
export function parseDirectives(input) {
  let lines;
  if (typeof input === 'string') {
    lines = input.split(/\r?\n/);
  } else if (Array.isArray(input)) {
    lines = input;
  } else {
    throw new TypeError('parseDirectives expects a string or an array of strings');
  }

  const results = [];
  for (const line of lines) {
    if (typeof line !== 'string') {
      throw new TypeError('parseDirectives received a non-string entry');
    }
    const trimmed = line.trim();
    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }
    results.push(parseDirective(trimmed));
  }
  return results;
}
