import Markdoc from '@markdoc/markdoc';
import { createHighlighterCoreSync } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import ts from 'shiki/langs/typescript.mjs';
import js from 'shiki/langs/javascript.mjs';
import bash from 'shiki/langs/bash.mjs';
import json from 'shiki/langs/json.mjs';
import css from 'shiki/langs/css.mjs';
import html from 'shiki/langs/html.mjs';
import md from 'shiki/langs/markdown.mjs';
import py from 'shiki/langs/python.mjs';
import rs from 'shiki/langs/rust.mjs';
import go from 'shiki/langs/go.mjs';
import yaml from 'shiki/langs/yaml.mjs';
import diff from 'shiki/langs/diff.mjs';
import lightTheme from 'shiki/themes/github-light-default.mjs';
import darkTheme from 'shiki/themes/github-dark-default.mjs';

const highlighter = createHighlighterCoreSync({
  themes: [lightTheme, darkTheme],
  langs: [ts, js, bash, json, css, html, md, py, rs, go, yaml, diff],
  engine: createJavaScriptRegexEngine(),
});

const THEMES = { light: 'github-light-default', dark: 'github-dark-default' };

const unescapeHtml = (value: string) =>
  value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

const highlight = (code: string, lang: string) => {
  const language = lang && highlighter.getLoadedLanguages().includes(lang) ? lang : 'text';
  return highlighter.codeToHtml(code, {
    lang: language,
    themes: THEMES,
    defaultColor: false,
  });
};

const INDENT_MARK = '\uE000';

/**
 * Keep leading tabs (used as author indentation) through Markdoc parsing,
 * which otherwise strips them from paragraph continuation lines.
 */
function protectIndent(source: string): string {
  const lines = source.split('\n');
  let fence: string | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fenceMatch = line.match(/^\s*(```+|~~~+)/);
    if (fenceMatch) {
      const marker = fenceMatch[1][0];
      if (!fence) fence = marker;
      else if (marker === fence) fence = null;
      continue;
    }
    if (fence) continue;

    const match = line.match(/^(\t+)(.*)$/);
    if (!match) continue;
    const depth = match[1].length;
    // A ">" typed at the start of an indented line is Markdown quote syntax;
    // keep the indentation flow without adding the theme's decorative quote.
    const text = match[2].replace(/^>\s?/, '');
    lines[i] = INDENT_MARK.repeat(depth) + text;
  }

  return lines.join('\n');
}

/** A single newline in the source is an intended line break, not a soft wrap. */
function softbreaksToHardbreaks(node: Markdoc.Node): void {
  for (const child of node.children ?? []) {
    if (child.type === 'softbreak') child.type = 'hardbreak';
    softbreaksToHardbreaks(child);
  }
}

/** Wrap each line that belongs to an indented block so wrapped text stays indented. */
function applyIndent(html: string): string {
  return html.replace(/<p>([\s\S]*?)<\/p>/g, (match, inner: string) => {
    if (!inner.includes(INDENT_MARK)) return match;
    const rendered = inner.split(/<br\s*\/?>/).map((line) => {
      const lead = line.match(new RegExp(`^${INDENT_MARK}+`));
      const depth = lead ? lead[0].length : 0;
      const content = lead ? line.slice(depth) : line;
      const style = depth > 0 ? ` style="margin-left:${depth * 2}em"` : '';
      return `<span class="prose-line"${style}>${content}</span>`;
    });
    return `<p>${rendered.join('')}</p>`;
  });
}

export function renderMarkdoc(source: string): string {
  const ast = Markdoc.parse(protectIndent(source));
  softbreaksToHardbreaks(ast);
  const html = applyIndent(
    Markdoc.renderers
      .html(Markdoc.transform(ast))
      .replace(/^<article>/, '')
      .replace(/<\/article>$/, '')
  );

  return html.replace(
    /<pre data-language="([^"]*)">([\s\S]*?)<\/pre>/g,
    (match, lang: string, body: string) => highlight(unescapeHtml(body), lang)
  );
}

/** Inner HTML of every top-level blockquote in the document, in order. */
export function extractQuotes(source: string, limit = 3): string[] {
  const ast = Markdoc.parse(source);
  const quotes: string[] = [];

  for (const node of ast.children) {
    if (node.type !== 'blockquote') continue;
    const html = Markdoc.renderers.html(Markdoc.transform(node));
    const inner = html.replace(/^\s*<blockquote>/, '').replace(/<\/blockquote>\s*$/, '').trim();
    if (inner) quotes.push(inner);
    if (quotes.length >= limit) break;
  }

  return quotes;
}
