import fetch from 'node-fetch';
import * as cheerio from 'cheerio';

export interface DownloadOptions {
  timeout?: number;
  userAgent?: string;
  cookies?: Record<string, string>;
}

export class Downloader {
  private pendingRequests = 0;
  private completedCallbacks: (() => void)[] = [];

  async download(url: string, options: DownloadOptions = {}): Promise<cheerio.CheerioAPI> {
    this.pendingRequests++;

    try {
      const headers: Record<string, string> = {
        'User-Agent': options.userAgent || 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      };

      if (options.cookies) {
        const cookieString = Object.entries(options.cookies)
          .map(([key, value]) => `${key}=${value}`)
          .join('; ');
        headers['Cookie'] = cookieString;
      }

      // Create AbortController for timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), options.timeout || 30000);

      const response = await fetch(url, {
        headers,
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const html = await response.text();
      const $ = cheerio.load(html);

      return $;
    } catch (error) {
      console.error(`Failed to download ${url}:`, error);
      throw error;
    } finally {
      this.pendingRequests--;
      if (this.pendingRequests === 0) {
        this.completedCallbacks.forEach(callback => callback());
        this.completedCallbacks = [];
      }
    }
  }

  onCompleted(callback: () => void) {
    if (this.pendingRequests === 0) {
      callback();
    } else {
      this.completedCallbacks.push(callback);
    }
  }

  get isActive(): boolean {
    return this.pendingRequests > 0;
  }
}
