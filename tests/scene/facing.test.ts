import { describe, expect, it } from 'vitest';
import { chooseAzimuth, KEEP_SHARE, MIN_SEEN, sensiblePolar, TURNS, turnsFor, unwrapAngle } from '../../src/scene/facing.ts';

const deg = (d: number) => (d * Math.PI) / 180;
const DEFAULT_VIEW = Math.atan2(0.32, 1); // the opening camera: front, a little from the subject's left

describe('chooseAzimuth', () => {
  it('tries staying, a quarter turn either way and a half turn for one side', () => {
    expect(TURNS).toEqual([0, Math.PI / 2, -Math.PI / 2, Math.PI]);
    expect(turnsFor(false)).toEqual([...TURNS]);
  });
  it('faces front or back for both sides: stay or a half turn, never a quarter turn', () => {
    expect(turnsFor(true)).toEqual([0, Math.PI]);
    // teres minor picked on both sides: the side view shows one of them best, the back shows both
    expect(chooseAzimuth(DEFAULT_VIEW, turnsFor(true), [19, 75])).toBeCloseTo(DEFAULT_VIEW + Math.PI);
  });
  it('turns the front view round to a muscle on the back (latissimus picked on both sides)', () => {
    expect(chooseAzimuth(DEFAULT_VIEW, TURNS, [900, 1500, 1400, 5200])).toBeCloseTo(DEFAULT_VIEW + Math.PI);
  });
  it('keeps the view when it already shows enough of the muscle', () => {
    expect(chooseAzimuth(DEFAULT_VIEW, TURNS, [4000, 1000, 900, 300])).toBeNull(); // FDP from the front
    expect(chooseAzimuth(DEFAULT_VIEW, TURNS, [KEEP_SHARE * 1000, 1000, 0, 0])).toBeNull(); // at the threshold
  });
  it('keeps the view when the muscle is not seen from anywhere (behind bone)', () => {
    expect(chooseAzimuth(1, TURNS, [0, 0, 0, 0])).toBeNull();
    expect(chooseAzimuth(1, TURNS, [])).toBeNull();
  });
  it('does not turn for a glimpse: the best turn must show at least MIN_SEEN pixels', () => {
    // mylohyoid (floor of the mouth, seen from below) on both sides: 0 in front, 27 px from behind
    expect(chooseAzimuth(DEFAULT_VIEW, turnsFor(true), [0, 27])).toBeNull();
    expect(chooseAzimuth(DEFAULT_VIEW, turnsFor(true), [0, MIN_SEEN])).toBeCloseTo(DEFAULT_VIEW + Math.PI);
  });
  it('turns a quarter round to the side that shows the muscle, either way', () => {
    expect(chooseAzimuth(deg(170), TURNS, [10, 800, 50, 20])).toBeCloseTo(deg(260)); // written next to 170°: no wrap jump
    expect(chooseAzimuth(deg(-30), TURNS, [10, 50, 800, 20])).toBeCloseTo(deg(-120));
  });
  it('prefers the earlier (smaller) turn on a tie', () => {
    expect(chooseAzimuth(0, TURNS, [0, 500, 500, 500])).toBeCloseTo(Math.PI / 2);
  });
});

describe('sensiblePolar', () => {
  it('keeps a view near the horizon and brings a view from straight above or below back toward it', () => {
    expect(sensiblePolar(deg(85))).toBeCloseTo(deg(85));
    expect(sensiblePolar(deg(10))).toBeCloseTo(deg(55));
    expect(sensiblePolar(deg(170))).toBeCloseTo(deg(115));
  });
});

describe('unwrapAngle', () => {
  it('leaves an angle already within half a turn of the start', () => {
    expect(unwrapAngle(deg(100), deg(30))).toBeCloseTo(deg(100));
    expect(unwrapAngle(deg(-40), deg(30))).toBeCloseTo(deg(-40));
  });
  it('turns the short way when the view moved between the probe and the tween', () => {
    // chose 170° + 90° = 260° from 170°, but the user orbited on to -170° (= 190°) meanwhile
    expect(unwrapAngle(deg(260), deg(-170))).toBeCloseTo(deg(-100));
    // a target several turns away (orbit spun round) comes back next to the start
    expect(unwrapAngle(deg(30 + 720), deg(10))).toBeCloseTo(deg(30));
    expect(unwrapAngle(deg(30 - 1080), deg(10))).toBeCloseTo(deg(30));
  });
  it('never turns more than half round, from any start', () => {
    for (let from = -10; from <= 10; from += 0.37) {
      for (let to = -20; to <= 20; to += 0.53) {
        const t = unwrapAngle(to, from);
        expect(Math.abs(t - from)).toBeLessThanOrEqual(Math.PI + 1e-9);
        // the same direction: differs from `to` by whole turns only
        const turns = (t - to) / (2 * Math.PI);
        expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-9);
      }
    }
  });
  it('keeps the half turn of a both-sides pick a half turn', () => {
    expect(Math.abs(unwrapAngle(chooseAzimuth(DEFAULT_VIEW, turnsFor(true), [19, 75])!, DEFAULT_VIEW) - DEFAULT_VIEW)).toBeCloseTo(Math.PI);
  });
});
