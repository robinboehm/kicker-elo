import * as cheerio from 'cheerio';

export interface LeagueGame {
  tfvbId: number;
  url: string;
  name?: string;
}

export interface Tournament {
  tfvbId: number;
  url: string;
  name: string;
}

export interface ScrapedMatch {
  position: number;
  score1: number;
  score2: number;
  players: {
    team1: { id: number; name: string }[];
    team2: { id: number; name: string }[];
  };
  isDouble: boolean;
}

export interface ScrapedPlayer {
  id: number;
  firstName: string;
  lastName: string;
}

export enum TournamentSource {
  TFVB = 'tfvb',
  DTFB = 'dtfb'
}

// Utility functions for parsing player names and IDs
export function parsePlayerName(fullName: string): { firstName: string; lastName: string } {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) {
    return { firstName: parts[0], lastName: '' };
  }
  
  const lastName = parts.pop() || '';
  const firstName = parts.join(' ');
  
  return { firstName, lastName };
}

export function extractPlayerIdFromUrl(url: string): number | null {
  // Extract player ID from TFVB/DTFB URLs
  const match = url.match(/spieler[^=]*=(\d+)/i) || url.match(/player[^=]*=(\d+)/i);
  return match ? parseInt(match[1], 10) : null;
}

export function extractTfvbIdFromUrl(url: string): number | null {
  const match = url.match(/veranstaltungid=(\d+)/i);
  return match ? parseInt(match[1], 10) : null;
}

// Scrape league season overview
export function scrapeLeagueSeason($: cheerio.CheerioAPI): LeagueGame[] {
  const games: LeagueGame[] = [];
  
  // This is a simplified version - the actual implementation would need to be 
  // adapted based on the specific HTML structure of TFVB/DTFB pages
  $('a[href*="veranstaltungid"]').each((_, element) => {
    const $link = $(element);
    const href = $link.attr('href');
    const text = $link.text().trim();
    
    if (href) {
      const tfvbId = extractTfvbIdFromUrl(href);
      if (tfvbId) {
        games.push({
          tfvbId,
          url: href,
          name: text || undefined
        });
      }
    }
  });
  
  return games;
}

// Scrape individual league game
export function scrapeLeagueGame($: cheerio.CheerioAPI): {
  matches: ScrapedMatch[];
  players: ScrapedPlayer[];
} {
  const matches: ScrapedMatch[] = [];
  const players: ScrapedPlayer[] = [];
  const seenPlayers = new Set<number>();
  
  // This is a simplified version - would need to be adapted for actual TFVB/DTFB HTML
  $('.match-row, .game-row, tr').each((index, element) => {
    const $row = $(element);
    
    // Try to extract match data from the row
    const scoreText = $row.find('.score, .result').text().trim();
    const scoreMatch = scoreText.match(/(\d+)\s*:\s*(\d+)/);
    
    if (scoreMatch) {
      const score1 = parseInt(scoreMatch[1], 10);
      const score2 = parseInt(scoreMatch[2], 10);
      
      // Extract players (this would need to be adapted based on actual HTML structure)
      const playerLinks = $row.find('a[href*="spieler"]');
      const extractedPlayers: { id: number; name: string }[] = [];
      
      playerLinks.each((_, playerElement) => {
        const $player = $(playerElement);
        const href = $player.attr('href');
        const name = $player.text().trim();
        
        if (href && name) {
          const playerId = extractPlayerIdFromUrl(href);
          if (playerId) {
            extractedPlayers.push({ id: playerId, name });
            
            if (!seenPlayers.has(playerId)) {
              const { firstName, lastName } = parsePlayerName(name);
              players.push({ id: playerId, firstName, lastName });
              seenPlayers.add(playerId);
            }
          }
        }
      });
      
      if (extractedPlayers.length >= 2) {
        const isDouble = extractedPlayers.length === 4;
        const team1 = isDouble ? extractedPlayers.slice(0, 2) : [extractedPlayers[0]];
        const team2 = isDouble ? extractedPlayers.slice(2, 4) : [extractedPlayers[1]];
        
        matches.push({
          position: index,
          score1,
          score2,
          players: { team1, team2 },
          isDouble
        });
      }
    }
  });
  
  return { matches, players };
}

// Scrape tournament overview
export function scrapeTournamentOverview($: cheerio.CheerioAPI): string[] {
  const tournamentUrls: string[] = [];
  
  $('a[href*="turnier"], a[href*="tournament"]').each((_, element) => {
    const href = $(element).attr('href');
    if (href && !tournamentUrls.includes(href)) {
      tournamentUrls.push(href);
    }
  });
  
  return tournamentUrls;
}

// Scrape tournament page
export function scrapeTournamentPage($: cheerio.CheerioAPI): Tournament[] {
  const tournaments: Tournament[] = [];
  
  $('a[href*="veranstaltungid"]').each((_, element) => {
    const $link = $(element);
    const href = $link.attr('href');
    const name = $link.text().trim();
    
    if (href && name) {
      const tfvbId = extractTfvbIdFromUrl(href);
      if (tfvbId) {
        tournaments.push({
          tfvbId,
          url: href,
          name
        });
      }
    }
  });
  
  return tournaments;
}

// Scrape individual tournament
export function scrapeTournament($: cheerio.CheerioAPI): {
  matches: ScrapedMatch[];
  players: ScrapedPlayer[];
} {
  // Similar to scrapeLeagueGame but might have different HTML structure for tournaments
  return scrapeLeagueGame($);
}
