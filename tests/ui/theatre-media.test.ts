import { expect, it } from 'vitest';
import { createTheatreMedia } from '../../src/ui/theatre-media.ts';

it('consumes a seek that lands at 0.041 and only sends newer queued targets', () => {
  class FakeVideo extends EventTarget {
    readyState = 1;
    duration = 10;
    seeking = false;
    time = 2;
    requests: number[] = [];
    get currentTime() { return this.time; }
    set currentTime(time: number) {
      this.requests.push(time);
      this.seeking = true;
    }
    land(time: number) {
      this.time = time;
      this.seeking = false;
      this.dispatchEvent(new Event('seeked'));
    }
    pause() {}
    removeAttribute() {}
    load() {}
  }
  const video = new FakeVideo();
  const media = createTheatreMedia(video as unknown as HTMLVideoElement, [], [], () => {}, () => {});
  media.load('/demo/toprope.mp4');
  media.seek(0);
  media.seek(0);
  video.land(0.041016);
  media.seek(0);
  expect(video.requests).toEqual([0]);
  expect(media.seeking).toBe(false);
  media.seek(3);
  media.seek(4);
  media.seek(5);
  video.land(3.041016);
  expect(video.requests).toEqual([0, 3, 5]);
  video.land(5.041016);
  expect(media.seeking).toBe(false);
  media.dispose();
});
