# apache-mod-rewrite-path-translator-utils

Parses Apache mod_rewrite directive strings into structured objects of flags and substitution patterns.

```js
import { parseDirective, parseDirectives } from 'apache-mod-rewrite-path-translator-utils';

const rule = parseDirective('RewriteRule ^/old/(.*)$ /new/$1 [R=301,L,NC]');
// {
//   directive: 'RewriteRule',
//   pattern: '^/old/(.*)$',
//   substitution: '/new/$1',
//   flags: [
//     { name: 'R', value: '301' },
//     { name: 'L', value: null },
//     { name: 'NC', value: null }
//   ]
// }

const rules = parseDirectives([
  'RewriteEngine On',
  '# rewrite old paths',
  'RewriteRule ^/old/(.*)$ /new/$1 [L]'
]);
// rules.length === 2
```

## Why this exists

Tooling that rewrites or audits Apache configuration needs to see a directive as data, not as a line of text. Reimplementing mod_rewrite's tokenizer in every tool leads to subtle disagreements about quoting, escaping, and flag syntax. This library centralises that one job: turn a directive string into `{ directive, pattern, substitution, flags }` and nothing more.

The trade-off is deliberate: the parser does not validate regexes, resolve `RewriteMap` sources, or expand variables. It is a structural parser. That means it accepts some syntactically odd but well-formed directives, and it rejects lines whose first token is not one of the known mod_rewrite directives. If you need semantic validation, layer it on top of this output.

## The awkward edge

Flags are only recognised when they are the final token and are wrapped in `[` and `]`. Apache requires flags to be last, so this matches real configurations, but a malformed line such as `RewriteRule ^/a$ [L] /b` will treat `[L]` as the substitution rather than raising an error. The parser trusts the directive shape rather than policing it.

Quoted sections are honoured: `RewriteRule "^/with space$" /replacement [L]` keeps the pattern as a single token. A backslash escapes the next character inside or outside quotes, which means a literal backslash in a pattern must be written `\\` in the source string you pass in.

## Performance

The window keeps a bounded buffer, so `push` is constant time and memory does not
grow with the length of the stream. `peak` and `trough` are linear in the window
size, which is the trade that keeps `push` cheap.

