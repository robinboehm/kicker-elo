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
  // Extract player ID from TFVB/DTFB URLs: task=spieler_details&id=42
  const match = url.match(/(?:spieler_details&id|spielerid|player)[^=]*=(\d+)/i);
  return match ? parseInt(match[1], 10) : null;
}

// Extract ID from the last &id= segment of a URL (matches C++ href.split("&id=").last().toInt())
function extractIdFromLastSegment(url: string): number | null {
  const parts = url.split('&id=');
  if (parts.length < 2) return null;
  const id = parseInt(parts[parts.length - 1], 10);
  return isNaN(id) || id <= 0 ? null : id;
}

// Scrape league season overview – mirrors C++ scrapeLeagueSeason()
// Looks for links containing "begegnung_spielplan", skips live/unconfirmed games
export function scrapeLeagueSeason($: cheerio.CheerioAPI): LeagueGame[] {
  const games: LeagueGame[] = [];
  const doneIds = new Set<number>();
  const liveGameIds = new Set<number>();

  $('a').each((_, element) => {
    const $link = $(element);
    const href = $link.attr('href');
    if (!href || !href.includes('begegnung_spielplan')) return;

    const id = extractIdFromLastSegment(href);
    if (!id) return;

    // Check parent element texts for live / unconfirmed markers
    const parentText = $link.parent().text();
    const texts = $link.parent().contents().toArray()
      .filter(n => n.type === 'text')
      .map(n => (n as any).data?.trim() ?? '');
    const isLive = texts.some(t => t === 'live' || t.includes('unbest'))
      || parentText.includes('live') || parentText.includes('unbest');

    if (isLive) {
      console.warn(`Skipping live game ${id}`);
      liveGameIds.add(id);
    }

    if (!doneIds.has(id)) {
      games.push({ tfvbId: id, url: href });
      doneIds.add(id);
    }
  });

  return games.filter(game => !liveGameIds.has(game.tfvbId));
}

// Parse a date/time string from TFVB/DTFB format:
// "Weekday, DD.MM.YYYY HH:MM, Location" -> Date
function parseTfvbDateTime(text: string): Date | null {
  const parts = text.trim().split(', ');
  if (parts.length < 3) return null;

  // Date/time is in the second position (index 1), format: "DD.MM.YYYY HH:MM"
  const dateTimeParts = parts[1].split(' ');
  if (dateTimeParts.length < 2) return null;

  const dateParts = dateTimeParts[0].split('.');
  const timeParts = dateTimeParts[1].split(':');
  if (dateParts.length !== 3 || timeParts.length !== 2) return null;

  const day = parseInt(dateParts[0], 10);
  const month = parseInt(dateParts[1], 10);
  const year = parseInt(dateParts[2], 10);
  const hour = parseInt(timeParts[0], 10);
  const minute = parseInt(timeParts[1], 10);

  if ([day, month, year, hour, minute].some(isNaN)) return null;
  return new Date(year, month - 1, day, hour, minute, 0);
}

// Scrape individual league game – mirrors C++ scrapeLeageGame()
// Extracts competition name, date, players and match results.
export function scrapeLeagueGame($: cheerio.CheerioAPI): {
  matches: ScrapedMatch[];
  players: ScrapedPlayer[];
  competitionName: string;
  competitionDate: Date | null;
} {
  const matches: ScrapedMatch[] = [];
  const players: ScrapedPlayer[] = [];
  const seenPlayers = new Set<number>();

  // -----------------------------------------------------------------------
  // Competition name: from th.sectiontableheader[align=left] where the last
  // text node contains "vs."  (mirrors C++ isPotentialHeader check)
  // -----------------------------------------------------------------------
  let competitionName = '';
  $('th.sectiontableheader[align="left"]').each((_, elem) => {
    const texts = $(elem).text().split('\n').map(t => t.trim()).filter(Boolean);
    const last = texts[texts.length - 1] ?? '';
    if (last.includes('vs.')) {
      // C++: texts.last().mid(2).trimmed().replace("vs.", " vs. ")
      competitionName = last.slice(2).trim().replace('vs.', ' vs. ');
    }
  });

  // -----------------------------------------------------------------------
  // Competition date: from table.contentpaneopen where exactly one text node
  // (mirrors C++ isPotentialDate check)
  // -----------------------------------------------------------------------
  let competitionDate: Date | null = null;
  $('table.contentpaneopen').each((_, elem) => {
    if (competitionDate) return; // already found
    // Collect only direct text fragments (like C++ collectTexts)
    const fullText = $(elem).text().trim();
    // C++ requires texts.size() == 1, i.e. a single text block
    const date = parseTfvbDateTime(fullText);
    if (date) competitionDate = date;
  });

  // -----------------------------------------------------------------------
  // Match rows: tr.sectiontableentry*  (same as C++)
  // Position is a counter, NOT parsed from cell content (matches C++ pos++)
  // Score is from the middle td (tds[tds.size()/2])
  // -----------------------------------------------------------------------
  let pos = 0;
  $('tr.sectiontableentry1, tr.sectiontableentry2').each((_, element) => {
    const $row = $(element);
    const tds = $row.find('td');
    const playerLinks = $row.find('a[href*="spieler_details"]');

    const tdCount = tds.length;
    const linkCount = playerLinks.length;

    // C++: CHECK(tds.size() == 6 || tds.size() == 4, ...)
    if (tdCount !== 6 && tdCount !== 4) return;
    // C++: CHECK(playerLinks.size() == 2 || playerLinks.size() == 4, ...)
    if (linkCount !== 2 && linkCount !== 4) return;

    // C++: getFirstText(tds[tds.size() / 2]) – middle td
    const scoreTd = tds.eq(Math.floor(tdCount / 2));
    const scoreStr = scoreTd.text().trim();
    const scoreMatch = scoreStr.match(/^(\d+):(\d+)$/);
    if (!scoreMatch) return;

    const score1 = parseInt(scoreMatch[1], 10);
    const score2 = parseInt(scoreMatch[2], 10);

    let playersOk = true;
    const playerIds: number[] = [];
    const playerFirstNames: string[] = [];
    const playerLastNames: string[] = [];

    playerLinks.each((_, playerElement) => {
      const $player = $(playerElement);
      const href = $player.attr('href') ?? '';
      // C++: href.split("&id=").last().toInt()
      const id = extractIdFromLastSegment(href);
      if (!id) { playersOk = false; return; }
      playerIds.push(id);

      const nameText = $player.text().trim();
      // C++ format: "LastName, FirstName"
      const firstLast = nameText.split(', ');
      if (firstLast.length === 2) {
        playerLastNames.push(firstLast[0]);
        playerFirstNames.push(firstLast[1]);
      } else {
        playersOk = false;
      }
    });

    if (!playersOk) return;

    // Register players (same order as C++)
    for (let i = 0; i < playerIds.length; i++) {
      if (!seenPlayers.has(playerIds[i])) {
        players.push({ id: playerIds[i], firstName: playerFirstNames[i], lastName: playerLastNames[i] });
        seenPlayers.add(playerIds[i]);
      }
    }

    const makePlayer = (i: number) => ({ id: playerIds[i], name: `${playerFirstNames[i]} ${playerLastNames[i]}` });

    if (linkCount === 2) {
      matches.push({
        position: pos++,
        score1, score2,
        players: { team1: [makePlayer(0)], team2: [makePlayer(1)] },
        isDouble: false
      });
    } else {
      matches.push({
        position: pos++,
        score1, score2,
        players: { team1: [makePlayer(0), makePlayer(1)], team2: [makePlayer(2), makePlayer(3)] },
        isDouble: true
      });
    }
  });

  console.log(`Found ${matches.length} matches and ${players.length} unique players`);
  return { matches, players, competitionName, competitionDate };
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

  // Parse tournament participants – mirrors C++ linksToPlayerPage loop
  // C++: href.split("&id=").last().toInt()
  root.find('a[href*="task=spieler_details"]').each((_, playerElement) => {
    const $player = $(playerElement);
    const href = $player.attr('href') ?? '';
    const nameText = $player.text().trim();

    if (!nameText) return;

    const playerId = extractIdFromLastSegment(href);
    if (!playerId) return;

    playerNameToId.set(nameText, playerId);

    if (!seenPlayers.has(playerId)) {
      // C++ format: "LastName, FirstName"
      const parts = nameText.split(', ');
      if (parts.length === 2) {
        players.push({ id: playerId, firstName: parts[1], lastName: parts[0] });
      } else {
        console.warn(`Tournament ${tfvbId}: Invalid player name format: ${nameText}`);
      }
      seenPlayers.add(playerId);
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
