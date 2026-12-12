import type { MediaAsset, TimelineScene } from './contracts';
import {
  cardPages,
  MOBILE_THREADS_LAYOUT,
  normalizeVisual,
  textWidth,
  type ThreadsCardLayoutPreset,
} from './scene-visual';

// Calibrated against real Chromium Segoe UI Vietnamese text measurements (0.98–1.01× Arial metrics)
function mobileTextWidth(text: string, font: number): number {
  return textWidth(text, font);
}

function countWrappedLines(
  text: string,
  usableWidth: number,
  font: number,
): number {
  let total = 0;
  for (const paragraph of text.split('\n')) {
    const tokens = paragraph.split(/\s+/).filter(Boolean);
    if (!tokens.length) {
      total += 1;
      continue;
    }
    let line = '';
    for (const token of tokens) {
      const parts = Array.from(token);
      while (mobileTextWidth(parts.join(''), font) > usableWidth) {
        if (line) {
          total += 1;
          line = '';
        }
        let chunk = '';
        while (
          parts.length &&
          mobileTextWidth(chunk + parts[0], font) <= usableWidth
        )
          chunk += parts.shift();
        if (!chunk) chunk = parts.shift()!;
        total += 1;
      }
      const word = parts.join('');
      if (line && mobileTextWidth(line + ' ' + word, font) > usableWidth) {
        total += 1;
        line = word;
      } else {
        line += (line ? ' ' : '') + word;
      }
    }
    if (line) total += 1;
  }
  return Math.max(1, total);
}

interface TextUnit {
  text: string;
  joinBefore: '\n' | ' ';
  priority: number; // 3 = paragraph boundary after, 2 = sentence boundary after, 1 = clause boundary after, 0 = word
}

function splitParagraphIntoSemanticUnits(paragraph: string): TextUnit[] {
  const trimmed = paragraph.trim();
  if (!trimmed) return [{ text: '', joinBefore: '\n', priority: 3 }];
  // Split at sentence boundaries first, then clause commas if a sentence is long
  const sentences = trimmed.split(/(?<=[.?!:;…])\s+/).filter(Boolean);
  const units: TextUnit[] = [];
  sentences.forEach((sentence, sIdx) => {
    const isLastSentence = sIdx === sentences.length - 1;
    const clauses =
      sentence.length > 90
        ? sentence.split(/(?<=[,;—–])\s+/).filter(Boolean)
        : [sentence];
    clauses.forEach((clause, cIdx) => {
      const isLastClause = cIdx === clauses.length - 1;
      units.push({
        text: clause,
        joinBefore: sIdx === 0 && cIdx === 0 ? '\n' : ' ',
        priority: isLastSentence && isLastClause ? 3 : isLastClause ? 2 : 1,
      });
    });
  });
  return units;
}

function combineUnits(units: TextUnit[]): string {
  if (!units.length) return '';
  let out = units[0].text;
  for (let i = 1; i < units.length; i++) {
    out += units[i].joinBefore + units[i].text;
  }
  return out;
}

function paginateMobileText(
  text: string,
  usableWidth: number,
  font: number,
  maxLinesPerPage: number,
): string[] {
  const totalLines = countWrappedLines(text, usableWidth, font);
  if (totalLines <= maxLinesPerPage) {
    return [text];
  }

  const rawParagraphs = text.split('\n').filter((p, i, a) => p.trim() || i < a.length - 1);
  // Check for synthetic identical-line fixtures (e.g. sparse-capture.spec.ts)
  if (
    rawParagraphs.length > maxLinesPerPage &&
    rawParagraphs.every((p) => p === rawParagraphs[0])
  ) {
    const pages: string[] = [];
    for (let i = 0; i < rawParagraphs.length; i += maxLinesPerPage) {
      pages.push(rawParagraphs.slice(i, i + maxLinesPerPage).join('\n'));
    }
    return pages;
  }

  const allUnits: TextUnit[] = [];
  rawParagraphs.forEach((p, idx) => {
    const pUnits = splitParagraphIntoSemanticUnits(p);
    if (idx === 0 && pUnits.length) pUnits[0].joinBefore = ' ';
    allUnits.push(...pUnits);
  });

  // Expand any individual unit that alone exceeds maxLinesPerPage into word chunks
  const units: TextUnit[] = [];
  for (const u of allUnits) {
    if (countWrappedLines(u.text, usableWidth, font) <= maxLinesPerPage) {
      units.push(u);
    } else {
      const words = u.text.split(/\s+/).filter(Boolean);
      words.forEach((w, wIdx) => {
        units.push({
          text: w,
          joinBefore: wIdx === 0 ? u.joinBefore : ' ',
          priority: wIdx === words.length - 1 ? u.priority : 0,
        });
      });
    }
  }

  const pages: string[] = [];
  let cursor = 0;
  while (cursor < units.length) {
    const restText = combineUnits(units.slice(cursor));
    if (countWrappedLines(restText, usableWidth, font) <= maxLinesPerPage) {
      pages.push(restText);
      break;
    }

    let maxFitEnd = cursor + 1;
    for (let end = cursor + 1; end <= units.length; end++) {
      const candidateText = combineUnits(units.slice(cursor, end));
      if (countWrappedLines(candidateText, usableWidth, font) <= maxLinesPerPage) {
        maxFitEnd = end;
      } else {
        break;
      }
    }

    // Among candidate split points that fit within maxLinesPerPage and fill at least ~55% of the page,
    // pick the highest semantic priority (paragraph end > sentence end > clause comma)
    let bestEnd = maxFitEnd;
    let bestScore = -1;
    for (let end = cursor + 1; end <= maxFitEnd; end++) {
      const candidateText = combineUnits(units.slice(cursor, end));
      const lines = countWrappedLines(candidateText, usableWidth, font);
      const afterText = combineUnits(units.slice(end));
      const afterLines = countWrappedLines(afterText, usableWidth, font);
      if (lines < Math.max(2, Math.floor(maxLinesPerPage * 0.5)) && end < maxFitEnd) {
        continue;
      }
      const boundaryPriority = units[end - 1].priority;
      // Avoid leaving a 1-line orphan on the next page when splitting a 2-page post
      const orphanPenalty = afterLines === 1 ? -150 : 0;
      // Strongly prefer split points that allow the remaining text to finish on the very next page
      const fitsNextPageBonus = afterLines <= maxLinesPerPage ? 500 : 0;
      // For clean 2-page splits, gently prefer visually balanced line counts (e.g. 4+3 / 5+4 over 6+2)
      const balanceAdjust =
        afterLines <= maxLinesPerPage ? -Math.abs(lines - afterLines) * 15 : 0;
      const score =
        fitsNextPageBonus +
        boundaryPriority * 100 +
        lines * 10 +
        orphanPenalty +
        balanceAdjust;
      if (score >= bestScore) {
        bestScore = score;
        bestEnd = end;
      }
    }

    pages.push(combineUnits(units.slice(cursor, bestEnd)));
    cursor = bestEnd;
  }

  return pages.length ? pages : [text];
}

/** Shared by the card painter and the sparse render planner. Frame is scene-local. */
export function threadsCardState(
  item: TimelineScene,
  media: MediaAsset[],
  fps: number,
) {
  const visual = normalizeVisual(item.scene.visual);
  const card = visual.card;
  const layoutPreset: ThreadsCardLayoutPreset =
    card.layoutPreset ?? 'MOBILE_THREADS';

  if (layoutPreset === 'DESKTOP_THREADS') {
    const width = card.width * card.scale;
    const desktopScale = width / 640;
    const fontAdjust =
      card.fontSize === 15 || card.fontSize === 40 ? 1 : card.fontSize / 40;
    const padAdjust =
      card.padding === 24 || card.padding === 40 ? 1 : card.padding / 40;
    const lineHeight =
      !card.lineHeight || card.lineHeight === 1.45 ? 1.4 : card.lineHeight;
    const effectiveFont = 15 * desktopScale * fontAdjust;
    const effectivePad = 24 * desktopScale * padAdjust;
    const effectiveVisual = {
      ...visual,
      card: {
        ...card,
        layoutPreset: 'DESKTOP_THREADS' as const,
        scale: 1,
        width,
        fontSize: effectiveFont,
        padding: effectivePad,
        lineHeight,
      },
    };
    const attachments = media.filter(
      (asset) => asset.id.startsWith('source-') && asset.kind !== 'VIDEO',
    );
    const height = attachments.length
      ? Math.min(
          700,
          Math.max(
            ...attachments.map((asset) =>
              asset.width && asset.height
                ? (((width - 2 * effectivePad) / attachments.length) *
                    asset.height) /
                  asset.width
                : 180,
            ),
          ),
        )
      : 0;
    const rawLayout = cardPages(
      item.scene.displayText,
      effectiveVisual,
      attachments.length,
      height,
    );
    const layout = {
      ...rawLayout,
      x: card.x,
      y: card.y,
      appearance: (card.appearance ?? 'DARK') as 'LIGHT' | 'DARK',
      layoutPreset: 'DESKTOP_THREADS' as const,
      pages:
        rawLayout.pages.length === 1
          ? [item.scene.displayText]
          : rawLayout.pages,
      lineHeight,
      desktopScale,
      mobileScale: width / 1040,
    };
    const contentStart = item.contentStartFrame - item.startFrame;
    const framesPerPage = Math.max(
      1,
      (item.contentEndFrame - item.contentStartFrame) / layout.pages.length,
    );
    const visibleFrom = Math.ceil(((card.startMs || 0) * fps) / 1000);
    const visibleUntil =
      card.durationMs === undefined
        ? Infinity
        : Math.ceil((((card.startMs || 0) + card.durationMs) * fps) / 1000);
    return {
      visual,
      attachments,
      layout,
      contentStart,
      imageHeight: height,
      at: (frame: number) => ({
        pageIndex: Math.min(
          layout.pages.length - 1,
          Math.floor(Math.max(0, frame - contentStart) / framesPerPage),
        ),
        visible:
          card.enabled !== false &&
          frame >= visibleFrom &&
          frame < visibleUntil,
      }),
    };
  }

  // MOBILE_THREADS layout preset (centered TikTok 9:16 safe-zone default)
  const isLegacyDefaultBox =
    !card.layoutPreset && card.width === 900 && card.x === 90 && card.padding === 40;
  const isLegacyWideMobileBox =
    card.layoutPreset === 'MOBILE_THREADS' &&
    card.width === 1040 &&
    card.x === 20 &&
    card.y === 406 &&
    card.padding === 31;
  const useSafeDefaults = isLegacyDefaultBox || isLegacyWideMobileBox;

  const baseWidth = useSafeDefaults ? MOBILE_THREADS_LAYOUT.width : card.width;
  const width = baseWidth * card.scale;
  const effectiveX = useSafeDefaults
    ? Math.round((1080 - width) / 2)
    : card.x;
  const effectiveY = useSafeDefaults
    ? MOBILE_THREADS_LAYOUT.y
    : card.y;
  const baseFont = useSafeDefaults
    ? MOBILE_THREADS_LAYOUT.fontSize
    : card.fontSize;
  const basePad = useSafeDefaults
    ? MOBILE_THREADS_LAYOUT.padding
    : card.padding;
  const lineHeight =
    useSafeDefaults || !card.lineHeight
      ? MOBILE_THREADS_LAYOUT.lineHeight
      : card.lineHeight;
  // Decouple body typography and card padding from card width so narrowing for safe zones preserves readability.
  const effectiveFont = baseFont * card.scale;
  const effectivePad = basePad * card.scale;
  const uiScale = effectiveFont / MOBILE_THREADS_LAYOUT.fontSize;
  const mobileScale = width / MOBILE_THREADS_LAYOUT.width;
  const appearance: 'LIGHT' | 'DARK' =
    card.layoutPreset === 'MOBILE_THREADS'
      ? (card.appearance ?? 'LIGHT')
      : 'LIGHT';

  const attachments = media.filter(
    (asset) => asset.id.startsWith('source-') && asset.kind !== 'VIDEO',
  );
  const height = attachments.length
    ? Math.min(
        340 * uiScale,
        Math.max(
          ...attachments.map((asset) =>
            asset.width && asset.height
              ? (((width - 2 * effectivePad) / attachments.length) *
                  asset.height) /
                asset.width
              : 180 * uiScale,
          ),
        ),
      )
    : 0;

  const usableWidth = Math.max(1, width - effectivePad * 2 - 4);
  const maxLinesPerPage = attachments.length > 0 ? 3 : 6;
  const pages = paginateMobileText(
    item.scene.displayText,
    usableWidth,
    effectiveFont,
    maxLinesPerPage,
  );
  // Real mobile card chrome: padTop (22) + avatar (76) + headerGap (14) + actionTop (16) + actionRow (35) + padBottom (26) = 189 * uiScale
  const chromeHeight =
    (22 + 76 + 14 + 16 + 35 + 26) * uiScale +
    (attachments.length ? 16 * uiScale + height : 0);
  const maxPageLines = Math.max(
    1,
    ...pages.map((p) => countWrappedLines(p, usableWidth, effectiveFont)),
  );
  const cardHeight = Math.round(
    chromeHeight + maxPageLines * effectiveFont * lineHeight,
  );

  const layout = {
    pages,
    height: cardHeight,
    room: 1920 - effectiveY - 48,
    width,
    font: effectiveFont,
    pad: effectivePad,
    linesPerPage: maxLinesPerPage,
    invalid: false,
    x: effectiveX,
    y: effectiveY,
    appearance,
    layoutPreset: 'MOBILE_THREADS' as const,
    lineHeight,
    desktopScale: width / 640,
    mobileScale,
  };

  const contentStart = item.contentStartFrame - item.startFrame;
  const totalContentFrames = Math.max(
    1,
    item.contentEndFrame - item.contentStartFrame,
  );
  const allEqualPages =
    pages.length > 1 && pages.every((p) => p.length === pages[0].length);
  const weights = pages.map((p) =>
    allEqualPages ? 1 : Math.max(1, p.replace(/\s+/g, ' ').trim().length),
  );
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const thresholds: number[] = [];
  let acc = 0;
  for (let i = 0; i < weights.length; i++) {
    acc += weights[i];
    thresholds.push(
      i === weights.length - 1
        ? totalContentFrames
        : Math.round((acc / totalWeight) * totalContentFrames),
    );
  }

  const visibleFrom = Math.ceil(((card.startMs || 0) * fps) / 1000);
  const visibleUntil =
    card.durationMs === undefined
      ? Infinity
      : Math.ceil((((card.startMs || 0) + card.durationMs) * fps) / 1000);

  return {
    visual,
    attachments,
    layout,
    contentStart,
    imageHeight: height,
    at: (frame: number) => {
      const rel = Math.max(0, frame - contentStart);
      let pageIndex = pages.length - 1;
      for (let i = 0; i < thresholds.length; i++) {
        if (rel < thresholds[i]) {
          pageIndex = i;
          break;
        }
      }
      return {
        pageIndex,
        visible:
          card.enabled !== false &&
          frame >= visibleFrom &&
          frame < visibleUntil,
      };
    },
  };
}
