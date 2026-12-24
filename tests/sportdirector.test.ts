import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abbreviate, parseLicenseSearch, parseReport, seasonIds } from '../src/scraper/sportdirector.ts';

const row = (w: string, l: string, score: string, cls = ['gewonnen', 'verloren']) =>
  `<tr><td class="${cls[0]}">${w}</td><td>:</td><td class="${cls[1]}">${l}</td><td>${score}</td></tr>`;
const report = `<html><body>
<h1>Landesliga Bayern <small> Spieltag 1 vom 24.01.2026</small></h1>
<div class="tafel"><span class="tafel-name heim">Heim 1</span><span class="tafel-name gast">Gast 1</span></div>
<table id="block1doppel"><tbody>
  <tr><td>Wolfrum, A.</td><td rowspan="2">:</td><td>Höllich, T.</td><td rowspan="2">2:1</td></tr>
  <tr><td>Barthelmeß, J.</td><td>Gangl, H.</td></tr>
</tbody></table>
<table id="block1einzel"><tbody>
  ${row('Wolfrum, A.', 'Höllich, T.', '0:2')}
  ${row('Unbekannt, X.', 'Gangl, H.', '2:0')}
  ${row('Wolfrum, A.', 'Gangl, H.', '')}
</tbody></table>
<table><tr><td>H1</td><td>Wolfrum, Andreas</td></tr><tr><td>H2</td><td>Barthelmeß, Julian</td></tr>
<tr><td>G1</td><td>Höllich, Thomas</td></tr><tr><td>G2</td><td>Gangl, Hans</td></tr></table>
</body></html>`;

test('Sport-Director match report: games with full names', () => {
  const r = parseReport(report)!;
  assert.equal(r.league, 'Landesliga Bayern');
  assert.deepEqual(r.date, { year: 2026, month: 1, day: 24 });
  assert.equal(r.home, 'Heim 1');
  assert.deepEqual(r.games, [
    { position: 1, double: true, score1: 2, score2: 1, home: ['Wolfrum, Andreas', 'Barthelmeß, Julian'], away: ['Höllich, Thomas', 'Gangl, Hans'] },
    { position: 2, double: false, score1: 0, score2: 2, home: ['Wolfrum, Andreas'], away: ['Höllich, Thomas'] },
  ]);
  assert.equal(r.warnings.length, 1, 'unknown player: game skipped with a warning; unplayed game skipped silently');
});

test('Sport-Director helpers', () => {
  assert.equal(abbreviate('Friedl, Falk-Rüdiger'), 'Friedl, F.');
  assert.deepEqual(seasonIds('<a href="/sportdirector/saison/anzeigen/12">x</a><a href="/sportdirector/saison/anzeigen/25">y</a>'), [25, 12]);
  const hit = (name: string, nr: string) => `<li class="sd-spielersuche-profil"><h3>${name}</h3><p>Spielernummer <strong>${nr}</strong></p></li>`;
  assert.equal(parseLicenseSearch(`<ul>${hit('Wolfrum, Andreas', '00-2582')}</ul>`, 'Wolfrum, Andreas'), '00-2582');
  assert.equal(parseLicenseSearch('<p>Keine Spielernummer gefunden. Bitte prüfe die Schreibweise.</p>', 'X, Y'), null);
  assert.equal(parseLicenseSearch('<p>Zu viele Anfragen</p>', 'X, Y'), undefined, 'no search result page');
  assert.equal(parseLicenseSearch(`<ul>${hit('Müller, Thomas', '00-1')}${hit('Müller, Thomas', '00-2')}</ul>`, 'Müller, Thomas'), null, 'two people of that name');
});

test('Sport-Director match report: older layout (until about 2020)', () => {
  const r = parseReport(`<h1>Landesliga Nord <small> Spieltag1 vom 21.01.2012</small></h1>
    <div><h2>Kurbelgemeinde Würzburg 2</h2></div><div><h2> gegen </h2></div><div><h2>Kurbelgemeinde Würzburg 1</h2></div>
    <table><tr><td>H1</td><td class="">Summa, Armin</td></tr><tr><td>G1</td><td>Schnarr, Stefan</td></tr></table>
    <table id="einzel16"><tbody><tr><td width="">Summa, A.</td><td>:</td><td width="">Schnarr, S.</td><td>1:1</td></tr></tbody></table>`)!;
  assert.equal(r.home, 'Kurbelgemeinde Würzburg 2');
  assert.equal(r.away, 'Kurbelgemeinde Würzburg 1');
  assert.deepEqual(r.games, [{ position: 1, double: false, score1: 1, score2: 1, home: ['Summa, Armin'], away: ['Schnarr, Stefan'] }]);
});
