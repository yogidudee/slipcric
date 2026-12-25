import type { ModeId } from '../modes/Modes';
import type { Bests } from '../systems/Storage';
import { $, onTap, show } from './dom';

export class MainMenu {
  constructor(onPlay: (mode: ModeId) => void, onSettings: () => void) {
    document.querySelectorAll<HTMLElement>('#menu [data-mode]').forEach((b) => onTap(b, () => onPlay(b.dataset.mode as ModeId)));
    onTap($('menu-settings'), onSettings);
  }
  show(on: boolean, bests?: Bests, controlLabel?: string) {
    show($('menu'), on);
    if (bests) {
      $('best-challenge').textContent = String(bests.challenge);
      $('best-survival').textContent = String(bests.survivalRuns);
      $('best-main').textContent = String(Math.max(bests.challenge, bests.survivalRuns));
    }
    if (controlLabel) $('menu-control').textContent = controlLabel;
  }
}
