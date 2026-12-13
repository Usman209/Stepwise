import type { SnapshotItem } from '@stepwise/schema';

export type LinkResult = Extract<SnapshotItem, { type: 'link' }>['result'];

/** Fetches a learner's link for the snapshot. The real one must use the SSRF-safe client. */
export interface LinkFetcher {
  fetch(url: string): Promise<LinkResult>;
}

/**
 * Phase 0 default: never touches the network. Every link is recorded as blocked, so the
 * snapshot is honest about what was (not) seen. Replaced by a safeFetch-based fetcher later.
 */
export class DenyAllLinkFetcher implements LinkFetcher {
  readonly calls: string[] = [];

  fetch(url: string): Promise<LinkResult> {
    this.calls.push(url);
    return Promise.resolve({ outcome: 'blocked', reason: 'Link fetching is not enabled yet' });
  }
}
