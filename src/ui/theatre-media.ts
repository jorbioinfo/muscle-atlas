/** One decoder for both the scan and playback. Only successful captures allocate a thumbnail. */
export function createTheatreMedia(
  video: HTMLVideoElement, strip: readonly HTMLElement[], samples: readonly number[], invalidate: () => void,
  failed: () => void,
) {
  const events = new AbortController();
  const listener = { signal: events.signal };
  let objectUrl: string | undefined;
  let hasSource = false;
  let scanning = false;
  let unavailable = false;
  let sample = 0;
  let capturing = false;
  let pending: number | null = null;

  function capture() {
    const target = strip[sample]!;
    const scale = Math.min(1, 160 / Math.max(video.videoWidth, video.videoHeight));
    const thumb = document.createElement('canvas');
    thumb.width = Math.max(1, Math.round(video.videoWidth * scale));
    thumb.height = Math.max(1, Math.round(video.videoHeight * scale));
    const ctx = thumb.getContext('2d');
    if (!ctx) return;
    try {
      ctx.drawImage(video, 0, 0, thumb.width, thumb.height);
      ctx.getImageData(0, 0, 1, 1); // Verify the frame is readable before exposing it.
      target.append(thumb);
    } catch {
      unavailable = true; // the existing ticks stay in place
    }
  }

  function seek(time: number, force = false) {
    pending = time;
    if (!hasSource || video.readyState === 0 || (video.seeking && !force)) return;
    const target = Math.min(video.duration, time);
    if (Number.isFinite(target) && Math.abs(target - video.currentTime) > 0.005) {
      try { video.currentTime = target; } catch { /* a later media event retries */ }
    }
    if (!video.seeking && Math.abs(video.currentTime - target) <= 0.005) pending = null;
  }

  function pump() {
    if (!hasSource || video.seeking) return;
    if (!scanning) {
      capturing = false;
      if (pending !== null) seek(pending);
      invalidate();
      return;
    }
    if (unavailable || video.readyState < 2 || !video.videoWidth || !Number.isFinite(video.duration)) return;
    if (capturing) {
      capture();
      sample++;
      capturing = false;
    }
    while (sample < samples.length && !unavailable) {
      const at = samples[sample]!;
      if (at >= video.duration) break;
      if (Math.abs(video.currentTime - at) > 0.005) {
        capturing = true;
        try { video.currentTime = at; } catch { unavailable = true; }
        if (video.seeking || unavailable) break;
        capturing = false;
      }
      capture();
      sample++;
    }
  }

  video.addEventListener('loadeddata', pump, listener);
  video.addEventListener('loadedmetadata', () => { if (!scanning) pump(); }, listener);
  video.addEventListener('seeked', pump, listener);
  video.addEventListener('durationchange', invalidate, listener);
  video.addEventListener('ended', invalidate, listener);
  video.addEventListener('error', discard, listener);

  function discard() {
    if (!hasSource) return;
    scanning = false;
    unload();
    failed();
    invalidate();
  }

  function unload() {
    hasSource = false;
    video.pause();
    video.removeAttribute('src');
    video.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }

  return {
    get hasSource() { return hasSource; },
    get seeking() { return pending !== null || video.seeking; },
    load(source: string | File) {
      unload();
      if (typeof source !== 'string') objectUrl = URL.createObjectURL(source);
      for (const tick of strip) tick.replaceChildren();
      sample = 0;
      unavailable = false;
      pending = null;
      capturing = false;
      hasSource = true;
      video.src = objectUrl ?? String(source);
    },
    scan() {
      if (!hasSource || scanning) return;
      scanning = true;
      capturing = false;
      pending = null;
      video.pause();
      pump();
    },
    seek(time: number, force = false) {
      scanning = false;
      capturing = false;
      seek(time, force);
    },
    discard,
    dispose() {
      events.abort();
      unload();
    },
  };
}
