import type { CheerioAPI } from 'cheerio';
import { load } from './html.js';

export interface DownloadOptions {
  cookies?: Record<string, string>;
}

const USER_AGENT = 'kicker-elo-scraper (+https://github.com/robinboehm/kicker-elo)';

/** Sequential, polite HTTP downloader with retries. */
export class Downloader {
  constructor(
    private readonly delayMs = 500,
    private readonly retries = 3,
    private readonly timeoutMs = 30000
  ) {}

  private lastRequest = 0;
  requestCount = 0;

  async download(url: string, options: DownloadOptions = {}): Promise<CheerioAPI> {
    return load(await this.fetchText(url, options));
  }

  async fetchText(url: string, options: DownloadOptions = {}): Promise<string> {
    const headers: Record<string, string> = { 'User-Agent': USER_AGENT };
    if (options.cookies) {
      headers.Cookie = Object.entries(options.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= this.retries; attempt++) {
      const wait = this.lastRequest + this.delayMs - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      this.lastRequest = Date.now();
      this.requestCount++;
      try {
        const response = await fetch(url, { headers, signal: AbortSignal.timeout(this.timeoutMs) });
        if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
        return await response.text();
      } catch (error) {
        lastError = error;
        console.warn(`Download failed (attempt ${attempt}/${this.retries}) ${url}: ${error}`);
        await new Promise(r => setTimeout(r, 1000 * attempt));
      }
    }
    throw lastError;
  }
}
