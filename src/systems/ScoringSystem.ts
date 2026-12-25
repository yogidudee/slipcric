import type { Outcome } from '../core/DeliverySim';
import { CFG } from '../core/Config';

/** Running totals for one innings. Pure bookkeeping - no rendering, no storage. */
export class ScoringSystem {
  runs = 0;
  balls = 0;
  wickets = 0;
  sixes = 0;
  fours = 0;
  edges = 0;
  perfect = 0;
  dropped = 0;
  hits = 0;
  qualitySum = 0;
  longest = 0;
  maxBalls = Infinity;
  maxWickets = Infinity;
  history: Outcome[] = [];

  reset(maxBalls = Infinity, maxWickets = Infinity) {
    this.runs = this.balls = this.wickets = this.sixes = this.fours = 0;
    this.edges = this.perfect = this.dropped = this.hits = this.qualitySum = this.longest = 0;
    this.maxBalls = maxBalls;
    this.maxWickets = maxWickets;
    this.history.length = 0;
  }

  record(o: Outcome) {
    this.balls++;
    this.runs += o.runs;
    if (o.wicket) this.wickets++;
    if (o.type === 'six') this.sixes++;
    if (o.type === 'four') this.fours++;
    if (o.edge) this.edges++;
    if (o.dropped) this.dropped++;
    if (o.hit) {
      this.hits++;
      this.qualitySum += o.quality;
      if (o.quality >= CFG.contact.six) this.perfect++;
      this.longest = Math.max(this.longest, o.distance);
    }
    this.history.push(o);
  }

  get ballsLeft() {
    return Math.max(0, this.maxBalls - this.balls);
  }
  get wicketsLeft() {
    return Math.max(0, this.maxWickets - this.wickets);
  }
  get isOver() {
    return this.balls >= this.maxBalls || this.wickets >= this.maxWickets;
  }
  get strikeRate() {
    return this.balls ? (this.runs / this.balls) * 100 : 0;
  }
  get avgQuality() {
    return this.hits ? this.qualitySum / this.hits : 0;
  }
}
