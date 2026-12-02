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
  let submitted: number | null = null;
  let landed: number | null = null;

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

  function sendSeek() {
    if (pending === null || !hasSource || video.readyState === 0 || video.seeking) return;
    const target = Math.min(video.duration, pending);
    if (!Number.isFinite(target)) return;
    // A submitted request is consumed. seeked pumps only a newer request, even if this
    // decoder lands on a nearby frame or its first timestamp is greater than zero.
    pending = null;
    if (Math.abs(target - video.currentTime) < 0.008 ||
        (target === submitted && landed !== null && Math.abs(video.currentTime - landed) < 0.008)) return;
    submitted = target;
    landed = null;
    try { video.currentTime = target; } catch { submitted = null; }
  }

  function pump() {
    if (!hasSource || video.seeking) return;
    if (!scanning) {
      capturing = false;
      sendSeek();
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
  video.addEventListener('seeked', () => {
    if (!scanning && submitted !== null) landed = video.currentTime;
    pump();
  }, listener);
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
      submitted = landed = null;
      capturing = false;
      hasSource = true;
      video.src = objectUrl ?? String(source);
    },
    scan() {
      if (!hasSource || scanning) return;
      scanning = true;
      capturing = false;
      pending = null;
      submitted = landed = null;
      video.pause();
      pump();
    },
    seek(time: number) {
      scanning = false;
      capturing = false;
      pending = time;
      sendSeek();
    },
    discard,
    dispose() {
      events.abort();
      unload();
    },
  };
}
