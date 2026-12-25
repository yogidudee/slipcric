import type { GameMode } from '../modes/Modes';
import type { ScoringSystem } from '../systems/ScoringSystem';
import { $, onTap, show } from './dom';

export class ResultsScreen {
  constructor(onAgain: () => void, onMenu: () => void) {
    onTap($('res-again'), onAgain);
    onTap($('res-menu'), onMenu);
  }

  hide() {
    show($('results'), false);
  }

  open(score: ScoringSystem, mode: GameMode, best: number, isNewBest: boolean) {
    $('res-mode').textContent = mode.title.toUpperCase();
    $('res-runs').textContent = String(score.runs);
    $('res-best').textContent = mode.id === 'practice' ? 'Practice session' : `Personal best ${best} runs`;
    show($('res-new'), isNewBest);
    const cells: [string, string][] = [
      ['Balls faced', String(score.balls)],
      ['Sixes', String(score.sixes)],
      ['Fours', String(score.fours)],
      ['Wickets', String(score.wickets)],
      ['Strike rate', score.strikeRate.toFixed(0)],
      ['Avg accuracy', score.hits ? `${score.avgQuality.toFixed(0)}%` : '—'],
      ['Perfect middles', String(score.perfect)],
      ['Edges', String(score.edges)],
      ['Longest hit', score.longest ? `${Math.round(score.longest)} m` : '—'],
    ];
    $('res-grid').innerHTML = cells.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
    show($('results'), true);
  }
}
