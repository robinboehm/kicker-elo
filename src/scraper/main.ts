#!/usr/bin/env node

import { readFileSync } from 'fs';
import { program } from 'commander';
import { ScraperDatabase } from './database.js';
import { Downloader } from './downloader.js';
import { 
  scrapeLeagueSeason, 
  scrapeLeagueGame, 
  scrapeTournamentOverview, 
  scrapeTournamentPage,
  scrapeTournament,
  TournamentSource
} from './scrape-utils.js';
import { CompetitionType } from '../types/database.js';


function readSourceFiles(paths: string[]): string[] {
  const urls: string[] = [];
  
  for (const path of paths) {
    try {
      const content = readFileSync(path, 'utf-8');
      const lines = content.split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#'));
      
      urls.push(...lines);
    } catch (error) {
      console.error(`Failed to read source file ${path}:`, error);
    }
  }
  
  return urls;
}

function prepend(str: string, prefix: string): string {
  return str.startsWith(prefix) ? str : prefix + str;
}

async function main() {
  program
    .name('tfvb-scraper')
    .version('2.0.0')
    .description('Scrapes foosball data from TFVB/DTFB websites')
    .argument('<sqlite>', 'Path to SQLite database')
    .option('-l, --league-sources <paths...>', 'Sources for league games')
    .option('-t, --tournament-season <season>', 'Season to query for tournaments (1-15)', '21')
    .option('-s, --tournament-source <source>', 'Tournament source (dtfb, tfvb)', 'tfvb')
    .option('--kleague <k>', 'k-factor for league games', '18')
    .option('--ktournament <k>', 'k-factor for tournament games', '24')
    .option('-r, --recompute', 'Force recomputation of ELO')
    .parse();

  const options = program.opts();
  const sqlitePath = program.args[0];

  if (!sqlitePath) {
    console.error('SQLite database path is required');
    process.exit(1);
  }

  const kLeague = parseFloat(options.kleague);
  const kTournament = parseFloat(options.ktournament);
  
  if (isNaN(kLeague) || isNaN(kTournament)) {
    console.error('Invalid k-factors');
    process.exit(1);
  }

  console.log(`kLeague = ${kLeague}`);
  console.log(`kTournament = ${kTournament}`);

  const database = new ScraperDatabase(sqlitePath, kLeague, kTournament);
  const downloader = new Downloader();
  let recomputeElo = options.recompute || false;

  try {
    // Process league sources
    if (options.leagueSources && options.leagueSources.length > 0) {
      const leagueUrls = readSourceFiles(options.leagueSources);
      console.log(`Scraping ${leagueUrls.length} League URLs`);

      for (const sourceUrl of leagueUrls) {
        try {
          const url = new URL(sourceUrl);
          const prefix = `${url.protocol}//${url.host}`;

          console.log(`Fetching league overview: ${sourceUrl}`);
          const $ = await downloader.download(sourceUrl);
          const games = scrapeLeagueSeason($);
          
          console.log(`Found ${games.length} games from ${sourceUrl}`);

          for (const game of games) {
            const existingCount = database.competitionGameCount(game.tfvbId, CompetitionType.League);
            
            if (existingCount > 0) {
              console.log(`Skipping ${game.tfvbId} (from ${sourceUrl}): has ${existingCount} matches already`);
              continue;
            }

            const fullUrl = prepend(game.url, prefix);
            console.log(`Scraping league game: ${game.tfvbId} from ${fullUrl}`);

            try {
              const gameHtml = await downloader.download(fullUrl);
              const { matches, players, competitionName, competitionDate } = scrapeLeagueGame(gameHtml);

              if (matches.length === 0) {
                console.log(`No matches found for ${game.tfvbId}`);
                continue;
              }

              if (!competitionDate) {
                console.warn(`Invalid match date for ${game.tfvbId}, skipping`);
                continue;
              }

              // Add competition with extracted name and date
              const competitionId = database.addCompetition(
                game.tfvbId,
                CompetitionType.League,
                competitionName || `League Game ${game.tfvbId}`,
                competitionDate
              );

              // Add players
              for (const player of players) {
                database.addPlayer(player.id, player.firstName, player.lastName);
              }

              // Add matches
              for (const match of matches) {
                if (match.isDouble && match.players.team1.length === 2 && match.players.team2.length === 2) {
                  database.addDoubleMatch(
                    competitionId,
                    match.position,
                    match.score1,
                    match.score2,
                    match.players.team1[0].id,
                    match.players.team1[1].id,
                    match.players.team2[0].id,
                    match.players.team2[1].id
                  );
                } else if (!match.isDouble && match.players.team1.length === 1 && match.players.team2.length === 1) {
                  database.addSingleMatch(
                    competitionId,
                    match.position,
                    match.score1,
                    match.score2,
                    match.players.team1[0].id,
                    match.players.team2[0].id
                  );
                }
              }

              console.log(`Added ${matches.length} matches for ${game.tfvbId}`);
              recomputeElo = true;

            } catch (error) {
              console.error(`Failed to scrape game ${game.tfvbId}:`, error);
            }

            // Add delay to be nice to the server
            await new Promise(resolve => setTimeout(resolve, 1000));
          }

        } catch (error) {
          console.error(`Failed to process league source ${sourceUrl}:`, error);
        }
      }
    }

    // Process tournaments
    if (options.tournamentSeason) {
      const season = parseInt(options.tournamentSeason, 10);
      if (isNaN(season)) {
        console.error('Invalid tournament season');
        process.exit(1);
      }

      const tournamentSource = options.tournamentSource.toLowerCase();
      let baseUrl: string;

      if (tournamentSource === 'dtfb') {
        baseUrl = 'https://dtfb.de/wettbewerbe/turnierserie/turnierergebnisse';
      } else if (tournamentSource === 'tfvb') {
        baseUrl = 'https://tfvb.de/index.php/turniere';
      } else {
        console.error('Tournament source must be "dtfb" or "tfvb"');
        process.exit(1);
      }

      console.log(`Scraping tournaments from ${tournamentSource} for season ${season}`);

      try {
        const cookies = {
          'sportsmanager_filter_saison_id': season.toString()
        };

        const $ = await downloader.download(baseUrl, { cookies });
        const tournamentPages = scrapeTournamentOverview($);
        
        console.log(`Found ${tournamentPages.length} tournament pages for season ${season}`);

        const url = new URL(baseUrl);
        const prefix = `${url.protocol}//${url.host}`;

        for (const tournamentPageUrl of tournamentPages) {
          const fullTournamentPageUrl = prepend(tournamentPageUrl, prefix);
          
          try {
            const tournamentPageHtml = await downloader.download(fullTournamentPageUrl);
            const tournaments = scrapeTournamentPage(tournamentPageHtml);

            for (const tournament of tournaments) {
              const existingCount = database.competitionGameCount(tournament.tfvbId, CompetitionType.Tournament);
              
              if (existingCount > 0) {
                console.log(`Skipping tournament ${tournament.tfvbId}: has ${existingCount} matches already`);
                continue;
              }

              const fullTournamentUrl = prepend(tournament.url, prefix);
              console.log(`Scraping tournament: ${tournament.tfvbId} from ${fullTournamentUrl}`);

              try {
                const tournamentHtml = await downloader.download(fullTournamentUrl);
                const tournamentSourceEnum = tournamentSource === 'dtfb' ? TournamentSource.DTFB : TournamentSource.TFVB;
                const { matches, players, competitionName, competitionDate } = scrapeTournament(tournamentHtml, tournament.tfvbId, tournamentSourceEnum);

                if (matches.length === 0) {
                  console.log(`No matches found for tournament ${tournament.tfvbId}`);
                  continue;
                }

                // Add competition with extracted name and date
                const competitionId = database.addCompetition(
                  tournament.tfvbId,
                  CompetitionType.Tournament,
                  competitionName || tournament.name,
                  competitionDate
                );

                // Add players and matches (similar to league processing)
                for (const player of players) {
                  database.addPlayer(player.id, player.firstName, player.lastName);
                }

                for (const match of matches) {
                  if (match.isDouble && match.players.team1.length === 2 && match.players.team2.length === 2) {
                    database.addDoubleMatch(
                      competitionId,
                      match.position,
                      match.score1,
                      match.score2,
                      match.players.team1[0].id,
                      match.players.team1[1].id,
                      match.players.team2[0].id,
                      match.players.team2[1].id
                    );
                  } else if (!match.isDouble && match.players.team1.length === 1 && match.players.team2.length === 1) {
                    database.addSingleMatch(
                      competitionId,
                      match.position,
                      match.score1,
                      match.score2,
                      match.players.team1[0].id,
                      match.players.team2[0].id
                    );
                  }
                }

                console.log(`Added ${matches.length} matches for tournament ${tournament.tfvbId}`);
                recomputeElo = true;

              } catch (error) {
                console.error(`Failed to scrape tournament ${tournament.tfvbId}:`, error);
              }

              // Add delay
              await new Promise(resolve => setTimeout(resolve, 1000));
            }

          } catch (error) {
            console.error(`Failed to process tournament page ${tournamentPageUrl}:`, error);
          }
        }

      } catch (error) {
        console.error(`Failed to scrape tournaments from ${baseUrl}:`, error);
      }
    }

    // Wait for all downloads to complete
    await new Promise<void>(resolve => {
      if (!downloader.isActive) {
        resolve();
      } else {
        downloader.onCompleted(() => resolve());
      }
    });

    // Recompute ELO if needed
    if (recomputeElo || options.recompute) {
      console.log('Recomputing ELO ratings...');
      database.recompute();
    } else {
      console.log('Not recomputing, since nothing changed');
    }

  } catch (error) {
    console.error('Scraper failed:', error);
    process.exit(1);
  } finally {
    database.close();
  }

  console.log('Scraping completed successfully');
}

// Add commander package to dependencies
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}
