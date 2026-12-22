export const PLAYBACK_RATES = Object.freeze([0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
export const SEEK_STEP_SECONDS = 10;
export const VOLUME_STEP = 0.05;
export const VOLUME_STORAGE_KEY = "ems_lecture_player_volume";

export const clamp = (value, min, max) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(Math.max(num, min), max);
};

export const formatPlayerTime = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const safe = Math.floor(seconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

export const computeSeekTimeFromRatio = (ratio, duration) => {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return clamp(Number(ratio) || 0, 0, 1) * duration;
};

/**
 * Prefers live browser-reported media duration; falls back to backend-configured
 * lecture duration while metadata loads. Returns 0 when neither is available
 * (never fabricates duration).
 */
export const resolveEffectiveDuration = (mediaDuration, knownDuration = 0) => {
  if (Number.isFinite(mediaDuration) && mediaDuration > 0) {
    return mediaDuration;
  }
  const fallback = Number(knownDuration);
  if (Number.isFinite(fallback) && fallback > 0) {
    return fallback;
  }
  return 0;
};

/**
 * Returns the furthest buffered end percentage (0..100) for a TimeRanges-like object.
 */
export const getBufferedPercent = (bufferedRanges, duration, currentTime = 0) => {
  if (!bufferedRanges || !Number.isFinite(duration) || duration <= 0) {
    return 0;
  }

  const length = Number(bufferedRanges.length || 0);
  if (length <= 0) return 0;

  let bufferedEnd = 0;
  for (let i = 0; i < length; i += 1) {
    try {
      const start = bufferedRanges.start(i);
      const end = bufferedRanges.end(i);
      if (start <= currentTime + 0.5 && end >= bufferedEnd) {
        bufferedEnd = end;
      } else if (i === length - 1 && bufferedEnd === 0) {
        bufferedEnd = end;
      }
    } catch {
      // Ignore out-of-range TimeRanges reads during media resets.
    }
  }

  return clamp((bufferedEnd / duration) * 100, 0, 100);
};

export const classifyResolutionLabel = (videoHeight) => {
  const height = Number(videoHeight);
  if (!Number.isFinite(height) || height <= 0) {
    return { shortLabel: "Source", fullLabel: "Original source", badge: "" };
  }
  if (height >= 2160) {
    return { shortLabel: "2160p", fullLabel: "2160p 4K (Source)", badge: "4K" };
  }
  if (height >= 1440) {
    return { shortLabel: "1440p", fullLabel: "1440p QHD (Source)", badge: "HD" };
  }
  if (height >= 1080) {
    return { shortLabel: "1080p", fullLabel: "1080p Full HD (Source)", badge: "HD" };
  }
  if (height >= 720) {
    return { shortLabel: "720p", fullLabel: "720p HD (Source)", badge: "HD" };
  }
  if (height >= 480) {
    return { shortLabel: "480p", fullLabel: "480p SD (Source)", badge: "" };
  }
  return {
    shortLabel: `${Math.round(height)}p`,
    fullLabel: `${Math.round(height)}p (Source)`,
    badge: "",
  };
};

/**
 * Builds ONLY genuinely available quality options.
 * Never fabricates 360p/480p/720p/1080p entries when only one source file exists.
 */
export const buildQualityOptions = ({
  renditions = [],
  detectedHeight = 0,
  sourceUrl = "",
} = {}) => {
  const validRenditions = Array.isArray(renditions)
    ? renditions
        .filter((item) => item && typeof item.url === "string" && item.url.trim())
        .map((item) => {
          const height = Number(item.height || 0);
          const meta = classifyResolutionLabel(height);
          return {
            id: String(item.id || item.label || height || "source"),
            label: item.label || meta.fullLabel,
            shortLabel: item.shortLabel || meta.shortLabel,
            badge: item.badge ?? meta.badge,
            height,
            url: item.url.trim(),
            isAuto: false,
          };
        })
        .sort((a, b) => b.height - a.height)
    : [];

  const detected = classifyResolutionLabel(detectedHeight);

  if (validRenditions.length > 1) {
    return [
      {
        id: "auto",
        label: "Auto (Best available)",
        shortLabel: "Auto",
        badge: validRenditions[0].badge || "",
        height: validRenditions[0].height,
        url: validRenditions[0].url,
        isAuto: true,
      },
      ...validRenditions,
    ];
  }

  return [
    {
      id: "auto",
      label:
        detectedHeight > 0
          ? `Auto (${detected.fullLabel})`
          : "Auto (Original source)",
      shortLabel: detectedHeight > 0 ? `Auto · ${detected.shortLabel}` : "Auto",
      badge: detected.badge,
      height: Number(detectedHeight || 0),
      url: validRenditions[0]?.url || sourceUrl || "",
      isAuto: true,
    },
  ];
};

/**
 * Validates optional WebVTT subtitle tracks. Returns empty array if none exist.
 */
export const normalizeSubtitleTracks = (tracks = []) => {
  if (!Array.isArray(tracks)) return [];
  return tracks
    .filter(
      (track) =>
        track &&
        typeof track.src === "string" &&
        track.src.trim().length > 0 &&
        typeof track.label === "string" &&
        track.label.trim().length > 0
    )
    .map((track, idx) => ({
      id: String(track.id || track.srclang || idx),
      src: track.src.trim(),
      label: track.label.trim(),
      srclang: typeof track.srclang === "string" ? track.srclang.trim() : "en",
      default: Boolean(track.default),
    }));
};

export const isEditableElement = (target) => {
  if (!target || typeof target !== "object") return false;
  const tagName = String(target.tagName || "").toUpperCase();
  if (tagName === "INPUT" || tagName === "TEXTAREA" || tagName === "SELECT") {
    return true;
  }
  if (target.isContentEditable === true) {
    return true;
  }
  if (typeof target.getAttribute === "function") {
    const editable = target.getAttribute("contenteditable");
    if (editable === "" || editable === "true") return true;
  }
  return false;
};

/**
 * Maps a keyboard event to an explicit player action, ignoring editable inputs
 * and modifier combos (Ctrl/Alt/Meta).
 */
export const resolveKeyboardAction = (event) => {
  if (!event || event.ctrlKey || event.metaKey || event.altKey) {
    return null;
  }
  if (isEditableElement(event.target)) {
    return null;
  }

  const key = String(event.key || "");
  const lower = key.toLowerCase();
  const tagName = String(event.target?.tagName || "").toUpperCase();

  // Do not hijack Space when a button or link is focused so keyboard activation works.
  if (key === " " && (tagName === "BUTTON" || tagName === "A")) {
    return null;
  }

  if (key === " " || lower === "k") return { type: "togglePlay" };
  if (key === "ArrowLeft") return { type: "seekRelative", delta: -SEEK_STEP_SECONDS };
  if (key === "ArrowRight") return { type: "seekRelative", delta: SEEK_STEP_SECONDS };
  if (key === "ArrowUp") return { type: "volumeRelative", delta: VOLUME_STEP };
  if (key === "ArrowDown") return { type: "volumeRelative", delta: -VOLUME_STEP };
  if (lower === "m") return { type: "toggleMute" };
  if (lower === "f") return { type: "toggleFullscreen" };
  if (lower === "t") return { type: "toggleTheatre" };
  if (key === "Escape") return { type: "escape" };
  return null;
};

export const loadSavedVolume = () => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return 1;
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw === null) return 1;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clamp(parsed, 0, 1) : 1;
  } catch {
    return 1;
  }
};

export const saveVolumePreference = (volume) => {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(
      VOLUME_STORAGE_KEY,
      String(Math.round(clamp(volume, 0, 1) * 100) / 100)
    );
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
};
