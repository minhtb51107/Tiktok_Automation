import { ARIAL_METRICS } from './arial-metrics';
export type ThreadsCardLayoutPreset = 'MOBILE_THREADS' | 'DESKTOP_THREADS';
export interface SceneVisual {
  subtitlesEnabled?: boolean;
  backgroundColor?: string;
  imageMode?: 'FULL' | 'PAN';
  imageZoom?: number;
  imagePanX?: number;
  imagePanY?: number;
  card: {
    enabled?:boolean;
    startMs?:number;
    durationMs?:number;
    x: number;
    y: number;
    width: number;
    scale: number;
    padding: number;
    fontSize: number;
    gap: number;
    lineHeight?: number;
    appearance?: 'LIGHT' | 'DARK';
    layoutPreset?: ThreadsCardLayoutPreset;
  };
  meme: {
    lockAspect?:boolean;
    enabled: boolean;
    assetId: string | null;
    width: number;
    height: number;
    gap: number;
    x: number | null;
    y: number | null;
    startMs: number;
    durationMs: number;
  };
  backgroundOverride?:boolean;
  voiceStartMs?:number;
  voiceSourceInMs?:number;
  voiceDurationMs?:number;
  backgroundId: string | null;
  voiceEnabled: boolean;
  voiceVolume: number;
  sfx: {
    enabled: boolean;
    assetId: string | null;
    volume: number;
    startMs: number;
    durationMs?:number;
    sourceInMs?:number;
  };
  bgmEnabled: boolean;
}
export interface BackgroundMusic {
  ducking?:boolean;
  duckVolume?:number;
  sourceInMs?:number;
  durationMs?:number;
  enabled: boolean;
  assetId: string | null;
  volume: number;
  startMs: number;
}
export const THREADS_DARK_GAMEPLAY_PRESET = 'THREADS_DARK_GAMEPLAY' as const;
export function defaultSceneVisual(): SceneVisual {
  return {
    backgroundColor: '#0f1115',
    card: {
      x: 90,
      y: 288,
      width: 900,
      scale: 1,
      padding: 40,
      fontSize: 40,
      gap: 22,
      lineHeight: 1.45,
      appearance: 'DARK',
    },
    meme: {
      enabled: false,
      assetId: null,
      width: 520,
      height: 300,
      gap: 32,
      x: null,
      y: null,
      startMs: 0,
      durationMs: 3000,
    },
    backgroundId: null,
    voiceEnabled: true,
    voiceVolume: 1,
    sfx: { enabled: false, assetId: null, volume: 0.25, startMs: 0 },
    bgmEnabled: true,
  };
}
export const defaultBgm = (): BackgroundMusic => ({
  enabled: false,
  assetId: null,
  volume: 0.06,
  startMs: 0,
  ducking: true,
  duckVolume: 0.025,
});

export const MOBILE_THREADS_LAYOUT = {
  x: 160,
  y: 280,
  width: 760,
  padding: 28,
  fontSize: 37,
  gap: 18,
  lineHeight: 1.42,
} as const;

export function mobileThreadsVisual(
  current?: Partial<SceneVisual>,
  appearance: 'LIGHT' | 'DARK' = 'LIGHT',
): SceneVisual {
  const visual = normalizeVisual(current);
  return {
    ...visual,
    backgroundColor: '#0f1115',
    subtitlesEnabled: false,
    card: {
      ...visual.card,
      layoutPreset: 'MOBILE_THREADS',
      appearance,
      x: MOBILE_THREADS_LAYOUT.x,
      y: MOBILE_THREADS_LAYOUT.y,
      width: MOBILE_THREADS_LAYOUT.width,
      scale: 1,
      padding: MOBILE_THREADS_LAYOUT.padding,
      fontSize: MOBILE_THREADS_LAYOUT.fontSize,
      gap: MOBILE_THREADS_LAYOUT.gap,
      lineHeight: MOBILE_THREADS_LAYOUT.lineHeight,
    },
  };
}

export function desktopThreadsVisual(
  current?: Partial<SceneVisual>,
  appearance: 'LIGHT' | 'DARK' = 'DARK',
): SceneVisual {
  const visual = normalizeVisual(current);
  return {
    ...visual,
    backgroundColor: '#0f1115',
    subtitlesEnabled: false,
    card: {
      ...visual.card,
      layoutPreset: 'DESKTOP_THREADS',
      appearance,
      x: 90,
      y: 288,
      width: 900,
      scale: 1,
      padding: 40,
      fontSize: 40,
      gap: 22,
      lineHeight: 1.45,
    },
  };
}

/**
 * Visual-only part of the Threads gameplay preset. The caller must attach an
 * explicitly rights-reviewed local background asset; this helper never picks
 * or downloads footage on its own.
 */
export function threadsDarkGameplayVisual(
  current?: Partial<SceneVisual>,
): SceneVisual {
  const visual = normalizeVisual(current);
  if (visual.card.layoutPreset === 'DESKTOP_THREADS') {
    return {
      ...visual,
      backgroundColor: '#0f1115',
      subtitlesEnabled: false,
      card: {
        ...visual.card,
        layoutPreset: 'DESKTOP_THREADS',
        appearance: visual.card.appearance ?? 'DARK',
        x: Math.max(48, Math.min(visual.card.x, 90)),
        y: Math.max(220, visual.card.y),
        width: Math.min(900, visual.card.width),
      },
    };
  }
  return mobileThreadsVisual(
    visual,
    visual.card.layoutPreset === 'MOBILE_THREADS'
      ? (visual.card.appearance ?? 'LIGHT')
      : 'LIGHT',
  );
}
export function dateLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  if (/^\d+\s*(?:giờ|phút|giây|ngày|tuần|tháng|năm|[smhdwy])$/i.test(trimmed))
    return trimmed;
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}
export function normalizeVisual(value?: Partial<SceneVisual>): SceneVisual {
  const d = defaultSceneVisual();
  return {
    ...d,
    ...value,
    card: { ...d.card, ...value?.card },
    meme: { ...d.meme, ...value?.meme },
    sfx: { ...d.sfx, ...value?.sfx },
  };
}
export function textWidth(text: string, font: number): number {
  return (
    Array.from(text.normalize('NFC')).reduce(
      (sum, c) =>
        sum + (/[\u0300-\u036f]/.test(c) ? 0 : (ARIAL_METRICS[c] ?? 1)),
      0,
    ) * font
  );
}
// Shared measured glyph advances, not a character-count width heuristic.
export function cardPages(
  text: string,
  visual: SceneVisual,
  sourceMediaCount = 0,
  attachmentHeight?: number,
) {
  const { card, meme } = visual,
    width = card.width * card.scale,
    font = card.fontSize * card.scale,
    pad = card.padding * card.scale;
  const room = 1920 - card.y - 48 - (meme.enabled ? meme.height + meme.gap : 0);
  const mediaHeight = sourceMediaCount ? attachmentHeight ?? 180 : 0,
    headerFooter = 220 + pad * 2 + mediaHeight;
  const usableWidth = Math.max(1, width - pad * 2 - 4),
    lineHeight = card.lineHeight ?? 1.45;
  const linesPerPage = Math.max(
    1,
    Math.floor((room - headerFooter) / (font * lineHeight)),
  );
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const token of paragraph.split(/\s+/).filter(Boolean)) {
      const parts = Array.from(token);
      while (textWidth(parts.join(''), font) > usableWidth) {
        if (line) {
          lines.push(line);
          line = '';
        }
        let chunk = '';
        while (parts.length && textWidth(chunk + parts[0], font) <= usableWidth)
          chunk += parts.shift();
        if (!chunk) chunk = parts.shift()!;
        lines.push(chunk);
      }
      const word = parts.join('');
      if (line && textWidth(line + ' ' + word, font) > usableWidth) {
        lines.push(line);
        line = word;
      } else line += (line ? ' ' : '') + word;
    }
    lines.push(line);
  }
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerPage)
    pages.push(lines.slice(i, i + linesPerPage).join('\n'));
  const count = Math.min(linesPerPage, lines.length),
    height = headerFooter + count * font * lineHeight;
  return {
    pages: pages.length ? pages : [''],
    height,
    room,
    width,
    font,
    pad,
    linesPerPage,
    invalid: room < headerFooter + font * lineHeight,
  };
}
