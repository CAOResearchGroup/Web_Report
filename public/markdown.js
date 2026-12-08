(function (global) {
  'use strict';

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed, 'https://example.com');
      if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
        return trimmed;
      }
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return trimmed;
      }
      return null;
    } catch {
      return null;
    }
  }

  function extractDriveFileId(url) {
    if (!url || typeof url !== 'string') return null;
    const patterns = [
      /drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
      /drive\.google\.com\/open\?(?:.*&)?id=([a-zA-Z0-9_-]+)/,
      /drive\.google\.com\/uc\?(?:.*&)?id=([a-zA-Z0-9_-]+)/,
      /docs\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/,
    ];
    for (const re of patterns) {
      const m = url.match(re);
      if (m && m[1]) return m[1];
    }
    return null;
  }

  function toDriveEmbedUrl(url) {
    const id = extractDriveFileId(url);
    if (!id) return null;
    return `https://drive.google.com/file/d/${id}/preview`;
  }

  function slugify(text, usedSlugs) {
    const base =
      text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9\s-]/g, '')
        .trim()
        .replace(/\s+/g, '-') || 'muc';
    let candidate = base;
    let i = 2;
    while (usedSlugs.has(candidate)) {
      candidate = `${base}-${i}`;
      i += 1;
    }
    usedSlugs.add(candidate);
    return candidate;
  }

  function renderMathTex(tex, displayMode) {
    const clean = tex.trim();
    if (global.katex && typeof global.katex.renderToString === 'function') {
      try {
        const rendered = global.katex.renderToString(clean, {
          displayMode,
          throwOnError: false,
          strict: false,
        });
        return displayMode ? `<div class="math-block">${rendered}</div>` : rendered;
      } catch {
        // Fallback below
      }
    }
    const tag = displayMode ? 'div' : 'code';
    const cls = displayMode ? 'math-block math-fallback' : 'math-fallback';
    return `<${tag} class="${cls}">${escapeHtml(clean)}</${tag}>`;
  }

  function render(markdownText) {
    const src = String(markdownText || '').replace(/\r\n?/g, '\n');
    if (!src.trim()) {
      return {
        html: '<p class="empty-muted">Chưa có nội dung báo cáo.</p>',
        toc: [],
      };
    }

    const codeBlocks = [];
    const inlineCodes = [];
    const mathBlocks = [];

    const makeToken = (kind, idx) => `\u0000${kind}_${idx}\u0000`;

    // 1. Extract fenced code blocks ```...```
    let text = src.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      codeBlocks.push({ lang: lang || '', code });
      return makeToken('CODEBLOCK', idx);
    });

    // 2. Extract inline code spans `...`
    text = text.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push(code);
      return makeToken('INLINECODE', idx);
    });

    // 3. Extract display math $$...$$ and \[...\]
    text = text.replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => {
      const idx = mathBlocks.length;
      mathBlocks.push({ tex, display: true });
      return `\n${makeToken('MATH', idx)}\n`;
    });

    text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, tex) => {
      const idx = mathBlocks.length;
      mathBlocks.push({ tex, display: true });
      return `\n${makeToken('MATH', idx)}\n`;
    });

    // 4. Extract inline math \(...\) and $...$
    text = text.replace(/\\\(([\s\S]+?)\\\)/g, (_, tex) => {
      const idx = mathBlocks.length;
      mathBlocks.push({ tex, display: false });
      return makeToken('MATH', idx);
    });

    text = text.replace(/(^|[^\\])\$([^\n$]+?)\$/g, (match, prefix, tex) => {
      // Avoid matching currency-like "$ 100" when trailing space follows opening $
      if (/^\s/.test(tex) && /\s$/.test(tex)) return match;
      const idx = mathBlocks.length;
      mathBlocks.push({ tex, display: false });
      return `${prefix}${makeToken('MATH', idx)}`;
    });

    // Restore escaped dollar sign \$
    text = text.replace(/\\\$/g, '$');

    // 5. Escape HTML in remaining prose
    text = escapeHtml(text);

    // Helper for inline markdown (runs on already HTML-escaped lines)
    function formatInline(line) {
      let out = line;
      // Images ![alt](url)
      out = out.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, rawUrl) => {
        const unescapedUrl = rawUrl.replace(/&amp;/g, '&');
        const safe = sanitizeUrl(unescapedUrl);
        if (!safe) return escapeHtml(alt);
        const driveId = extractDriveFileId(safe);
        const imgSrc = driveId
          ? `https://drive.google.com/uc?export=view&id=${driveId}`
          : safe;
        return `<img src="${escapeHtml(imgSrc)}" alt="${alt}" loading="lazy" />`;
      });
      // Links [text](url)
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, rawUrl) => {
        const unescapedUrl = rawUrl.replace(/&amp;/g, '&');
        const safe = sanitizeUrl(unescapedUrl);
        if (!safe) return label;
        return `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
      });
      // Bold **...** and __...__
      out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
      out = out.replace(/__(.+?)__/g, '<strong>$1</strong>');
      // Strikethrough ~~...~~
      out = out.replace(/~~(.+?)~~/g, '<del>$1</del>');
      // Italic *...* and _..._
      out = out.replace(/(^|[^*])\*([^*\n]+?)\*(?!\*)/g, '$1<em>$2</em>');
      out = out.replace(/(^|[^_])_([^_\n]+?)_(?!_)/g, '$1<em>$2</em>');
      return out;
    }

    // 6. Block-level parser
    const lines = text.split('\n');
    const htmlParts = [];
    const toc = [];
    const usedSlugs = new Set();

    let i = 0;
    const isTableSep = (s) => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(s);
    const splitTableRow = (s) => {
      let row = s.trim();
      if (row.startsWith('|')) row = row.slice(1);
      if (row.endsWith('|')) row = row.slice(0, -1);
      return row.split('|').map((c) => c.trim());
    };

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Standalone CODEBLOCK token
      if (/^\u0000CODEBLOCK_\d+\u0000$/.test(trimmed)) {
        htmlParts.push(trimmed);
        i += 1;
        continue;
      }

      // Standalone display MATH token
      if (/^\u0000MATH_\d+\u0000$/.test(trimmed)) {
        htmlParts.push(trimmed);
        i += 1;
        continue;
      }

      // Headings (# to #####)
      const hMatch = line.match(/^(#{1,5})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        const rawHeadingText = hMatch[2].replace(/\s+#+\s*$/, '').trim();
        const plainText = rawHeadingText.replace(/\u0000[A-Z]+_\d+\u0000/g, '').trim() || `Mục ${toc.length + 1}`;
        const id = slugify(plainText, usedSlugs);
        toc.push({ level, text: plainText, id });
        htmlParts.push(`<h${level} id="${id}">${formatInline(rawHeadingText)}</h${level}>`);
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        htmlParts.push('<hr />');
        i += 1;
        continue;
      }

      // Blockquote
      if (trimmed.startsWith('&gt;')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('&gt;')) {
          quoteLines.push(lines[i].trim().replace(/^&gt;\s?/, ''));
          i += 1;
        }
        htmlParts.push(`<blockquote>${quoteLines.map(formatInline).join('<br />')}</blockquote>`);
        continue;
      }

      // Table
      if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
        const headers = splitTableRow(line);
        i += 2; // skip header & separator
        const bodyRows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          bodyRows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${formatInline(h)}</th>`).join('')}</tr></thead>`;
        const tbody = `<tbody>${bodyRows
          .map(
            (r) =>
              `<tr>${headers
                .map((_, ci) => `<td>${formatInline(r[ci] || '')}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody>`;
        htmlParts.push(`<table>${thead}${tbody}</table>`);
        continue;
      }

      // Unordered list
      if (/^\s*[-*+]\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*[-*+]\s+/, ''));
          i += 1;
        }
        htmlParts.push(`<ul>${items.map((it) => `<li>${formatInline(it)}</li>`).join('')}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\s*\d+\.\s+/.test(line)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
          i += 1;
        }
        htmlParts.push(`<ol>${items.map((it) => `<li>${formatInline(it)}</li>`).join('')}</ol>`);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() !== '' &&
        !/^(#{1,5})\s+/.test(lines[i]) &&
        !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('&gt;') &&
        !/^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*\d+\.\s+/.test(lines[i]) &&
        !/^\u0000CODEBLOCK_\d+\u0000$/.test(lines[i].trim()) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1]))
      ) {
        paraLines.push(lines[i]);
        i += 1;
      }
      if (paraLines.length > 0) {
        htmlParts.push(`<p>${paraLines.map(formatInline).join('<br />')}</p>`);
      }
    }

    let finalHtml = htmlParts.join('\n');

    // 7. Restore math tokens
    finalHtml = finalHtml.replace(/\u0000MATH_(\d+)\u0000/g, (_, idxStr) => {
      const m = mathBlocks[Number(idxStr)];
      return m ? renderMathTex(m.tex, m.display) : '';
    });

    // 8. Restore inline code tokens
    finalHtml = finalHtml.replace(/\u0000INLINECODE_(\d+)\u0000/g, (_, idxStr) => {
      const code = inlineCodes[Number(idxStr)];
      return code !== undefined ? `<code>${escapeHtml(code)}</code>` : '';
    });

    // 9. Restore fenced code blocks
    finalHtml = finalHtml.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_, idxStr) => {
      const block = codeBlocks[Number(idxStr)];
      if (!block) return '';
      const cls = block.lang ? ` class="language-${escapeHtml(block.lang)}"` : '';
      return `<pre><code${cls}>${escapeHtml(block.code.replace(/\n$/, ''))}</code></pre>`;
    });

    return { html: finalHtml, toc };
  }

  global.MarkdownRenderer = {
    render,
    extractDriveFileId,
    toDriveEmbedUrl,
  };
})(window);
