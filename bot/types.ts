import type { HighlightFile } from '../src/logic/highlight.ts';

/** The bot's settings, read from ~/.muscle-atlas-bot/config.json (never from the repo). */
export interface BotConfig {
  telegramToken: string;
  anthropicApiKey: string;
  allowedUserId: number | null; // null = pairing mode: nobody is served
  siteUrl: string; // default 'https://jorbioinfo.github.io/muscle-atlas/'
  model: string; // default 'claude-opus-5-5'
  effort: 'low' | 'medium' | 'high' | 'xhigh' | 'max'; // default 'high'
  maxFrames: number; // default 40
  frameLongSide: number; // default 768
  dailyLimit: number; // default 20
  maxVideoBytes: number; // default 20 * 1024 * 1024
}

export interface AnalysisTarget {
  key: string;
  value: number;
}

export interface AnalysisPriority {
  key: string;
  reason: string;
}

/** What Claude is asked to return. Untrusted until `checkAnalysis` has run. */
export interface RawAnalysis {
  notClimbing: boolean;
  title: string;
  summary: string;
  targets: AnalysisTarget[]; // array, not a map: structured outputs need fixed keys
  priorities: AnalysisPriority[]; // at most 5
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
}

export interface CheckedAnalysis {
  file: HighlightFile; // { version: 1, title, targets }
  title: string;
  summary: string;
  priorities: { name: string; reason: string }[]; // catalog Chinese names, with 左/右/左右兩側 where sided
  confidence: RawAnalysis['confidence'];
  confidenceReason: string;
  dropped: string[]; // keys removed as unknown/invalid
}
