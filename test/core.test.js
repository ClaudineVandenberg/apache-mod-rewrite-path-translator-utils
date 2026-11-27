import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseDirective, parseDirectives } from '../src/index.js';

test('parses a RewriteRule with flags', () => {
  const result = parseDirective('RewriteRule ^/old/(.*)$ /new/$1 [R=301,L,NC]');
  assert.deepEqual(result, {
    directive: 'RewriteRule',
    pattern: '^/old/(.*)$',
    substitution: '/new/$1',
    flags: [
      { name: 'R', value: '301' },
      { name: 'L', value: null },
      { name: 'NC', value: null },
    ],
  });
});

test('parses a RewriteRule without flags', () => {
  const result = parseDirective('RewriteRule ^/a$ /b');
  assert.equal(result.directive, 'RewriteRule');
  assert.equal(result.pattern, '^/a$');
  assert.equal(result.substitution, '/b');
  assert.deepEqual(result.flags, []);
});

test('parses a RewriteCond with a flag value containing a colon', () => {
  const result = parseDirective('RewriteCond %{HTTP_HOST} ^example\\.org$ [NC]');
  assert.equal(result.directive, 'RewriteCond');
  assert.equal(result.pattern, '%{HTTP_HOST}');
  assert.equal(result.substitution, '^example\\.org$');
  assert.deepEqual(result.flags, [{ name: 'NC', value: null }]);
});

test('keeps quoted patterns containing spaces intact', () => {
  const result = parseDirective('RewriteRule "^/with space$" /replacement [L]');
  assert.equal(result.pattern, '^/with space$');
  assert.equal(result.substitution, '/replacement');
  assert.deepEqual(result.flags, [{ name: 'L', value: null }]);
});

test('parses RewriteEngine with no pattern or substitution', () => {
  const result = parseDirective('RewriteEngine On');
  assert.deepEqual(result, {
    directive: 'RewriteEngine',
    pattern: 'On',
    substitution: null,
    flags: [],
  });
});

test('parses RewriteBase', () => {
  const result = parseDirective('RewriteBase /app/');
  assert.deepEqual(result, {
    directive: 'RewriteBase',
    pattern: '/app/',
    substitution: null,
    flags: [],
  });
});

test('parses RewriteOptions with multiple words', () => {
  const result = parseDirective('RewriteOptions Inherit Downcase')
  assert.equal(result.directive, 'RewriteOptions');
  assert.equal(result.pattern, 'Inherit Downcase');
  assert.equal(result.substitution, null);
  assert.deepEqual(result.flags, []);
});

test('parses RewriteMap with three positional arguments', () => {
  const result = parseDirective('RewriteMap examplemap txt:/etc/apache2/map.txt');
  assert.equal(result.directive, 'RewriteMap');
  assert.equal(result.pattern, 'examplemap');
  assert.equal(result.substitution, 'txt:/etc/apache2/map.txt');
  assert.deepEqual(result.flags, []);
});

test('rejects an unknown directive', () => {
  assert.throws(() => parseDirective('RewriteFoo bar'), /Unknown mod_rewrite directive/);
});

test('rejects a RewriteRule missing its substitution', () => {
  assert.throws(() => parseDirective('RewriteRule ^/a$'), /RewriteRule requires/);
});

test('rejects an empty directive', () => {
  assert.throws(() => parseDirective('   '), /empty directive/);
});

test('parseDirectives skips blanks and comments', () => {
  const results = parseDirectives([
    '# a comment',
    '',
    'RewriteEngine On',
    'RewriteRule ^/a$ /b [L]',
  ]);
  assert.equal(results.length, 2);
  assert.equal(results[0].directive, 'RewriteEngine');
  assert.equal(results[1].directive, 'RewriteRule');
});

test('parseDirectives accepts a newline-delimited string', () => {
  const results = parseDirectives('RewriteEngine On\n# comment\nRewriteRule ^/a$ /b');
  assert.equal(results.length, 2);
  assert.equal(results[0].directive, 'RewriteEngine');
  assert.equal(results[1].pattern, '^/a$');
});

test('parseDirectives rejects non-string, non-array input', () => {
  assert.throws(() => parseDirectives(42), /expects a string or an array/);
});
