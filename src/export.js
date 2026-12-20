// Zero-dependency HTML -> Markdown and standalone HTML export helpers.
// Input HTML is assumed to have already passed sanitize-html allow-listing.

function decodeEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, '&');
}

function escapeHtmlText(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeFilename(title, ext) {
  const base = String(title || 'document')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .toLowerCase()
    .slice(0, 80);
  return `${base || 'document'}.${ext}`;
}

function convertInline(html) {
  let s = html;
  s = s.replace(/<br\s*\/?>/gi, '  \n');
  s = s.replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href, text) => {
    const label = convertInline(text).trim() || href;
    return `[${label}](${decodeEntities(href)})`;
  });
  s = s.replace(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `**${convertInline(inner)}**`);
  s = s.replace(/<(em|i)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `*${convertInline(inner)}*`);
  s = s.replace(/<(s|del|strike)\b[^>]*>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `~~${convertInline(inner)}~~`);
  s = s.replace(/<u\b[^>]*>([\s\S]*?)<\/u>/gi, (_m, inner) => `<u>${convertInline(inner)}</u>`);
  s = s.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, inner) => `\`${decodeEntities(inner.replace(/<[^>]+>/g, ''))}\``);
  s = s.replace(/<[^>]+>/g, '');
  return decodeEntities(s);
}

function convertList(innerHtml, ordered) {
  const items = [];
  const liRe = /<li\b([^>]*)>([\s\S]*?)<\/li>/gi;
  let m;
  let idx = 1;
  while ((m = liRe.exec(innerHtml)) !== null) {
    const attrs = m[1] || '';
    const indentMatch = attrs.match(/ql-indent-(\d)/);
    const indent = indentMatch ? '  '.repeat(Number(indentMatch[1])) : '';
    const text = convertInline(m[2]).replace(/\n+/g, ' ').trim();
    const isOrdered = ordered && !/data-list="bullet"/.test(attrs);
    const marker = isOrdered ? `${idx++}.` : '-';
    items.push(`${indent}${marker} ${text}`);
  }
  return items.join('\n');
}

function htmlToMarkdown(title, html = '') {
  const blocks = [];
  // Extract code blocks first so inline formatting rules don't touch them.
  const placeholders = [];
  let working = String(html).replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner) => {
    const code = decodeEntities(inner.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/i, '$1').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trimEnd();
    const token = `\u0000CODE${placeholders.length}\u0000`;
    placeholders.push(`\`\`\`\n${code}\n\`\`\``);
    return token;
  });

  const blockRe = /\u0000CODE(\d+)\u0000|<(h[1-3]|p|blockquote|ul|ol)\b[^>]*>([\s\S]*?)<\/\2>/gi;
  let match;
  while ((match = blockRe.exec(working)) !== null) {
    if (match[1] !== undefined) {
      blocks.push(placeholders[Number(match[1])]);
      continue;
    }
    const tag = match[2].toLowerCase();
    const inner = match[3];
    if (tag === 'h1') blocks.push(`# ${convertInline(inner).trim()}`);
    else if (tag === 'h2') blocks.push(`## ${convertInline(inner).trim()}`);
    else if (tag === 'h3') blocks.push(`### ${convertInline(inner).trim()}`);
    else if (tag === 'blockquote') {
      const quoted = convertInline(inner)
        .trim()
        .split('\n')
        .map((line) => `> ${line}`)
        .join('\n');
      if (quoted) blocks.push(quoted);
    } else if (tag === 'ul') {
      const list = convertList(inner, false);
      if (list) blocks.push(list);
    } else if (tag === 'ol') {
      const list = convertList(inner, true);
      if (list) blocks.push(list);
    } else {
      const p = convertInline(inner).trim();
      if (p) blocks.push(p);
    }
  }

  const body = blocks.join('\n\n').trim();
  const hasH1 = /^#\s/m.test(body);
  if (title && !hasH1) {
    return body ? `# ${title}\n\n${body}\n` : `# ${title}\n`;
  }
  return body ? `${body}\n` : '';
}

function htmlToStandaloneDocument(title, sanitizedHtml = '') {
  const safeTitle = escapeHtmlText(title || 'Untitled document');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${safeTitle}</title>
  <style>
    body { margin: 0; padding: 48px 20px; background: #f7f6f2; color: #14151a; font: 17px/1.7 Georgia, "Times New Roman", serif; }
    article { max-width: 740px; margin: 0 auto; background: #fff; padding: 56px 64px; border-radius: 12px; border: 1px solid #e6e3dc; box-shadow: 0 12px 36px rgba(20,21,26,.06); }
    h1, h2, h3 { line-height: 1.25; margin-top: 1.2em; }
    h1:first-child { margin-top: 0; }
    blockquote { border-left: 3px solid #4f46e5; padding-left: 16px; color: #4a4d57; margin: 1em 0; font-style: italic; }
    pre { background: #141722; color: #e6e9f5; padding: 14px 18px; border-radius: 8px; overflow-x: auto; font: 13.5px/1.5 ui-monospace, Menlo, monospace; }
    code { background: #f1efe9; padding: 2px 5px; border-radius: 4px; font: 0.88em ui-monospace, Menlo, monospace; }
    pre code { background: none; padding: 0; }
    a { color: #4f46e5; }
    @media (max-width: 640px) { article { padding: 28px 22px; } }
  </style>
</head>
<body>
  <article>
${sanitizedHtml}
  </article>
</body>
</html>
`;
}

module.exports = { htmlToMarkdown, htmlToStandaloneDocument, safeFilename };
