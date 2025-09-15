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
  // Handle formats like: spieler_details&id=42, spielerid=42, player=42
  const match = url.match(/(?:spieler_details&id|spielerid|player)[^=]*=(\d+)/i);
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
  $('a[href*="task=turnierdisziplin&id="]').each((_, element) => {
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
  
  // Scrape TFVB league game structure
  $('tr.sectiontableentry1, tr.sectiontableentry2').each((index, element) => {
    const $row = $(element);
    
    // Get the position number from the first cell
    const positionText = $row.find('td').first().text().trim();
    const position = parseInt(positionText, 10);
    
    if (isNaN(position)) return; // Skip rows without valid position
    
    // Find score in the center cell (format "X:Y")
    const scoreCells = $row.find('td[align="center"]');
    let scoreText = '';
    
    scoreCells.each((_, cell) => {
      const cellText = $(cell).text().trim();
      if (cellText.match(/^\d+:\d+$/)) {
        scoreText = cellText;
        return false; // Break the loop
      }
    });
    
    if (!scoreText) return; // Skip if no score found
    
    const scoreMatch = scoreText.match(/(\d+):(\d+)/);
    if (!scoreMatch) return;
    
    const score1 = parseInt(scoreMatch[1], 10);
    const score2 = parseInt(scoreMatch[2], 10);
    
    // Extract players from the row
    const playerLinks = $row.find('a[href*="spieler_details"]');
    const extractedPlayers: { id: number; name: string }[] = [];
    
    playerLinks.each((_, playerElement) => {
      const $player = $(playerElement);
      const href = $player.attr('href');
      const nameText = $player.text().trim();
      
      if (href && nameText) {
        const playerId = extractPlayerIdFromUrl(href);
        if (playerId) {
          // Parse name format "LastName, FirstName" to "FirstName LastName"
          const nameParts = nameText.split(',').map(part => part.trim());
          const displayName = nameParts.length === 2 
            ? `${nameParts[1]} ${nameParts[0]}` 
            : nameText;
          
          extractedPlayers.push({ id: playerId, name: displayName });
          
          if (!seenPlayers.has(playerId)) {
            const { firstName, lastName } = parsePlayerName(displayName);
            players.push({ id: playerId, firstName, lastName });
            seenPlayers.add(playerId);
          }
        }
      }
    });
    
    if (extractedPlayers.length >= 2) {
      const isDouble = extractedPlayers.length === 4;
      
      if (isDouble) {
        // For doubles: first 2 players are team 1, last 2 are team 2
        const team1 = extractedPlayers.slice(0, 2);
        const team2 = extractedPlayers.slice(2, 4);
        
        matches.push({
          position,
          score1,
          score2,
          players: { team1, team2 },
          isDouble: true
        });
      } else {
        // For singles: first player vs second player
        const team1 = [extractedPlayers[0]];
        const team2 = [extractedPlayers[1]];
        
        matches.push({
          position,
          score1,
          score2,
          players: { team1, team2 },
          isDouble: false
        });
      }
    }
  });
  
  console.log(`Found ${matches.length} matches and ${players.length} unique players`);
  return { matches, players };
}

// Scrape tournament overview - based on C++ scrapeTournamentOverview
export function scrapeTournamentOverview($: cheerio.CheerioAPI): string[] {
  const tournamentUrls: string[] = [];
  
  // Look for links with task=turnierdisziplinen&turnierid= (from C++ version)
  $('a[href*="task=turnierdisziplinen&turnierid="]').each((_, element) => {
    const href = $(element).attr('href');
    if (href && !tournamentUrls.includes(href)) {
      tournamentUrls.push(href);
    }
  });
  
  return tournamentUrls;
}

// Scrape tournament page - based on C++ scrapeTournamentPage  
export function scrapeTournamentPage($: cheerio.CheerioAPI): Tournament[] {
  const tournaments: Tournament[] = [];
  
  // Look for links with task=turnierdisziplin&id= (from C++ version)
  $('a[href*="task=turnierdisziplin&id="]').each((_, element) => {
    const $link = $(element);
    const href = $link.attr('href');
    const name = $link.text().trim();
    
    if (href) {
      // Extract ID from &id= parameter (like C++ version: href.split("&id=").last().toInt())
      const match = href.match(/[&?]id=(\d+)/);
      if (match) {
        const tfvbId = parseInt(match[1], 10);
        tournaments.push({
          tfvbId,
          url: href,
          name: name || `Tournament ${tfvbId}`
        });
      }
    }
  });
  
  return tournaments;
}

// Scrape individual tournament - based on C++ scrapeTournament
export function scrapeTournament($: cheerio.CheerioAPI, tfvbId: number, source: TournamentSource = TournamentSource.TFVB): {
  matches: ScrapedMatch[];
  players: ScrapedPlayer[];
  competitionName: string;
  competitionDate: Date;
} {
  const matches: ScrapedMatch[] = [];
  const players: ScrapedPlayer[] = [];
  const seenPlayers = new Set<number>();
  const playerNameToId = new Map<string, number>();
  
  let competitionName = '';
  let competitionDate = new Date();
  let root: cheerio.Cheerio<any> | null = null;

  if (source === TournamentSource.TFVB) {
    // Find the right sidebar div (from C++ version)
    root = $('#right_sidebar');
    if (root.length === 0) {
      console.warn(`Tournament ${tfvbId}: Didn't find root div elem`);
      return { matches, players, competitionName, competitionDate };
    }

    // Find the tournament details table
    const nameElem = root.find('table.contentpaneopen').first();
    if (nameElem.length === 0) {
      console.warn(`Tournament ${tfvbId}: Didn't find name elem`);
      return { matches, players, competitionName, competitionDate };
    }

    // Extract tournament name and date from header
    const headerTexts = nameElem.text().split('\n').map(t => t.trim()).filter(t => t);
    if (headerTexts.length >= 2) {
      // Parse date from first header text (format: "..., DD.MM.YYYY HH:MM, ...")
      const firstHeader = headerTexts[0];
      const parts = firstHeader.split(', ');
      
      if (parts.length > 2) {
        const dateTimePart = parts[parts.length - 2];
        const dateTimeMatch = dateTimePart.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/);
        
        if (dateTimeMatch) {
          const day = parseInt(dateTimeMatch[1], 10);
          const month = parseInt(dateTimeMatch[2], 10);
          const year = parseInt(dateTimeMatch[3], 10);
          const hour = parseInt(dateTimeMatch[4], 10);
          const minute = parseInt(dateTimeMatch[5], 10);
          
          competitionDate = new Date(year, month - 1, day, hour, minute, 0);
        }
      }
      
      competitionName = headerTexts[1] || `Tournament ${tfvbId}`;
    }
  } else if (source === TournamentSource.DTFB) {
    // DTFB structure (from C++ version)
    const header = $('table.uk-table.contentpaneopen').first();
    if (header.length === 0) {
      console.warn(`Tournament ${tfvbId}: Didn't find root table elem`);
      return { matches, players, competitionName, competitionDate };
    }

    const headerTexts = header.text().split('\n').map(t => t.trim()).filter(t => t);
    if (headerTexts.length >= 2) {
      // Similar date parsing logic as TFVB
      const firstHeader = headerTexts[0];
      const parts = firstHeader.split(', ');
      
      if (parts.length > 2) {
        const dateTimePart = parts[parts.length - 2];
        const dateTimeMatch = dateTimePart.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})\s+(\d{1,2}):(\d{2})/);
        
        if (dateTimeMatch) {
          const day = parseInt(dateTimeMatch[1], 10);
          const month = parseInt(dateTimeMatch[2], 10);
          const year = parseInt(dateTimeMatch[3], 10);
          const hour = parseInt(dateTimeMatch[4], 10);
          const minute = parseInt(dateTimeMatch[5], 10);
          
          competitionDate = new Date(year, month - 1, day, hour, minute, 0);
        }
      }
      
      competitionName = headerTexts[1] || `Tournament ${tfvbId}`;
    }

    root = header.parent().parent();
  }

  if (!root || root.length === 0) {
    console.warn(`Tournament ${tfvbId}: HTML root node not found`);
    return { matches, players, competitionName, competitionDate };
  }

  // Parse tournament participants (from C++ version)
  root.find('a[href*="task=spieler_details"]').each((_, playerElement) => {
    const $player = $(playerElement);
    const href = $player.attr('href');
    const nameText = $player.text().trim();
    
    if (href && nameText) {
      const playerId = extractPlayerIdFromUrl(href);
      if (playerId) {
        playerNameToId.set(nameText, playerId);
        
        if (!seenPlayers.has(playerId)) {
          // Parse name format "LastName, FirstName"
          const nameParts = nameText.split(',').map(part => part.trim());
          if (nameParts.length === 2) {
            const firstName = nameParts[1];
            const lastName = nameParts[0];
            players.push({ id: playerId, firstName, lastName });
          } else {
            console.warn(`Tournament ${tfvbId}: Invalid player name format: ${nameText}`);
          }
          seenPlayers.add(playerId);
        }
      }
    }
  });

  // Parse match results (from C++ version)
  const potentialMatches = root.find('tr.sectiontableentry1, tr.sectiontableentry2');
  let position = 0;
  
  // Process matches in reverse order (from C++ version)
  const matchElements = potentialMatches.toArray().reverse();
  
  for (const element of matchElements) {
    const $row = $(element);
    
    // Look for tbody elements within the row (from C++ version)
    const tbodies = $row.find('tbody');
    if (tbodies.length !== 2) continue;
    
    // Collect player names from both teams
    const team1Names: string[] = [];
    const team2Names: string[] = [];
    
    tbodies.eq(0).find('*').contents().each((_, node) => {
      if (node.type === 'text') {
        const text = $(node).text().trim();
        if (text) team1Names.push(text);
      }
    });
    
    tbodies.eq(1).find('*').contents().each((_, node) => {
      if (node.type === 'text') {
        const text = $(node).text().trim();
        if (text) team2Names.push(text);
      }
    });
    
    if (team1Names.length !== team2Names.length) continue;
    
    // Convert names to IDs
    const allNames = [...team1Names, ...team2Names];
    const ids: number[] = [];
    let allFound = true;
    
    for (const name of allNames) {
      const trimmedName = name.trim();
      const playerId = playerNameToId.get(trimmedName);
      if (playerId) {
        ids.push(playerId);
      } else {
        allFound = false;
        break;
      }
    }
    
    if (!allFound || ids.length < 2) continue;
    
    // Create match based on number of players
    const team1Players: { id: number; name: string }[] = [];
    const team2Players: { id: number; name: string }[] = [];
    
    if (ids.length === 2) {
      // Singles match
      team1Players.push({ id: ids[0], name: team1Names[0] });
      team2Players.push({ id: ids[1], name: team2Names[0] });
      
      matches.push({
        position: position++,
        score1: 1,
        score2: 0,
        players: { team1: team1Players, team2: team2Players },
        isDouble: false
      });
    } else if (ids.length === 4) {
      // Doubles match
      team1Players.push({ id: ids[0], name: team1Names[0] });
      team1Players.push({ id: ids[1], name: team1Names[1] });
      team2Players.push({ id: ids[2], name: team2Names[0] });
      team2Players.push({ id: ids[3], name: team2Names[1] });
      
      matches.push({
        position: position++,
        score1: 1,
        score2: 0,
        players: { team1: team1Players, team2: team2Players },
        isDouble: true
      });
    }
  }

  console.log(`Found ${matches.length} matches and ${players.length} unique players for tournament ${tfvbId}`);
  return { matches, players, competitionName, competitionDate };
}
