/** One model's tokens, by kind, as ORC-4007 counts them. */
export interface ModelUse {
  readonly model: string;
  readonly input: number;
  readonly cacheWrite: number;
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
  readonly output: number;
}

/** What a session spent so far, the most context one of its turns read since `since`, and the newest message counted. */
export interface SessionSpend {
  readonly usage: readonly ModelUse[];
  readonly peak: number;
  readonly through?: string;
}

export function spendOf(transcripts: readonly string[], since?: string): SessionSpend;
export function transcriptsOf(transcript: string): string[];
