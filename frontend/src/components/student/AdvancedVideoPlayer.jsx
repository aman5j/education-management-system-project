import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Hls from "hls.js";
import {
  FiAlertCircle,
  FiCheck,
  FiChevronLeft,
  FiChevronRight,
  FiExternalLink,
  FiMaximize,
  FiMinimize,
  FiMonitor,
  FiPause,
  FiPlay,
  FiRefreshCw,
  FiRotateCcw,
  FiRotateCw,
  FiSettings,
  FiVolume1,
  FiVolume2,
  FiVolumeX,
} from "react-icons/fi";

import {
  PLAYBACK_RATES,
  buildQualityOptions,
  clamp,
  computeSeekTimeFromRatio,
  formatPlayerTime,
  getBufferedPercent,
  loadSavedQualityPreference,
  loadSavedVolume,
  mapHlsLevelsToQualityOptions,
  normalizeSubtitleTracks,
  resolveEffectiveDuration,
  resolveKeyboardAction,
  saveQualityPreference,
  saveVolumePreference,
} from "../../utils/lecturePlayerUtils";

import "./AdvancedVideoPlayer.css";

const CONTROLS_HIDE_DELAY_MS = 3000;
const TOAST_DURATION_MS = 1100;
const STALL_WARNING_DELAY_MS = 10000;

export default function AdvancedVideoPlayer({
  videoRef,
  src,
  hlsUrl = "",
  title = "",
  knownDurationSeconds = 0,
  renditions = [],
  subtitleTracks = [],
  loading = false,
  error = "",
  theatreMode = false,
  onToggleTheatre,
  onRetry,
  onLoadedMetadata,
  onPlay,
  onPause,
  onSeeking,
  onSeeked,
  onTimeUpdate,
  onWaiting,
  onEnded,
  onError,
}) {
  const containerRef = useRef(null);
  const timelineRef = useRef(null);
  const hideTimerRef = useRef(null);
  const toastTimerRef = useRef(null);
  const stallTimerRef = useRef(null);
  const draggingRef = useRef(false);
  const lastNonZeroVolumeRef = useRef(loadSavedVolume() || 1);
  const pendingRenditionRestoreRef = useRef(null);
  const hlsInstanceRef = useRef(null);
  const hlsRecoveryAttemptedRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [isStalledLong, setIsStalledLong] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setMediaDuration] = useState(0);
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [volume, setVolume] = useState(() => loadSavedVolume());
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [detectedHeight, setDetectedHeight] = useState(0);
  const [selectedQualityId, setSelectedQualityId] = useState(() =>
    loadSavedQualityPreference()
  );
  const [hlsLevels, setHlsLevels] = useState([]);
  const [hlsAutoHeight, setHlsAutoHeight] = useState(0);
  const [hlsFallbackActive, setHlsFallbackActive] = useState(false);
  const [activeCaptionId, setActiveCaptionId] = useState("off");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPiP, setIsPiP] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [menuView, setMenuView] = useState(null); // null | "main" | "speed" | "quality" | "captions"
  const [hoverState, setHoverState] = useState({ visible: false, ratio: 0, time: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [toastText, setToastText] = useState("");

  const duration = resolveEffectiveDuration(mediaDuration, knownDurationSeconds);

  const safeTracks = useMemo(
    () => normalizeSubtitleTracks(subtitleTracks),
    [subtitleTracks]
  );

  const usingHlsUrl = Boolean(hlsUrl && !hlsFallbackActive);
  const useHlsJs = Boolean(usingHlsUrl && Hls.isSupported());

  const hlsQualityOptions = useMemo(
    () => (useHlsJs ? mapHlsLevelsToQualityOptions(hlsLevels, hlsAutoHeight) : []),
    [useHlsJs, hlsLevels, hlsAutoHeight]
  );

  const qualityOptions = useMemo(() => {
    if (hlsQualityOptions.length > 0) {
      return hlsQualityOptions;
    }
    return buildQualityOptions({
      renditions,
      detectedHeight,
      sourceUrl: src,
    });
  }, [hlsQualityOptions, renditions, detectedHeight, src]);

  const activeQuality = useMemo(
    () =>
      qualityOptions.find((opt) => opt.id === selectedQualityId) ||
      qualityOptions[0],
    [qualityOptions, selectedQualityId]
  );

  const activeSourceUrl = usingHlsUrl
    ? useHlsJs
      ? src
      : hlsUrl
    : qualityOptions.length > 1 && activeQuality?.url
      ? activeQuality.url
      : src;

  const videoElementSrc = useHlsJs ? undefined : activeSourceUrl;

  const canPiP = useMemo(
    () =>
      typeof document !== "undefined" &&
      Boolean(document.pictureInPictureEnabled),
    []
  );

  const canFullscreen = useMemo(
    () =>
      typeof document !== "undefined" &&
      Boolean(
        document.fullscreenEnabled ||
          document.webkitFullscreenEnabled
      ),
    []
  );

  const showToast = useCallback((text) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastText(text);
    toastTimerRef.current = window.setTimeout(() => {
      setToastText("");
    }, TOAST_DURATION_MS);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleControlsHide = useCallback(() => {
    clearHideTimer();
    if (!isPlaying || menuView || isDragging) return;
    hideTimerRef.current = window.setTimeout(() => {
      setControlsVisible(false);
    }, CONTROLS_HIDE_DELAY_MS);
  }, [clearHideTimer, isPlaying, menuView, isDragging]);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    scheduleControlsHide();
  }, [scheduleControlsHide]);

  useEffect(() => {
    scheduleControlsHide();
    return () => clearHideTimer();
  }, [isPlaying, menuView, isDragging, scheduleControlsHide, clearHideTimer]);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const beginBuffering = useCallback(() => {
    setIsBuffering(true);
    clearStallTimer();
    stallTimerRef.current = window.setTimeout(() => {
      setIsStalledLong(true);
    }, STALL_WARNING_DELAY_MS);
  }, [clearStallTimer]);

  const endBuffering = useCallback(() => {
    clearStallTimer();
    setIsBuffering(false);
    setIsStalledLong(false);
  }, [clearStallTimer]);

  useEffect(() => {
    return () => {
      clearHideTimer();
      clearStallTimer();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [clearHideTimer, clearStallTimer]);

  // Apply saved volume & playbackRate cleanly when the video node mounts.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.volume = clamp(volume, 0, 1);
    el.muted = isMuted;
  }, [videoRef, volume, isMuted]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.playbackRate = playbackRate;
  }, [videoRef, playbackRate]);

  // Apply subtitle track mode strictly when real tracks are provided.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !el.textTracks || safeTracks.length === 0) return;

    for (let i = 0; i < el.textTracks.length; i += 1) {
      const track = el.textTracks[i];
      const match = safeTracks[i];
      if (activeCaptionId === "off") {
        track.mode = "disabled";
      } else if (match && match.id === activeCaptionId) {
        track.mode = "showing";
      } else {
        track.mode = "disabled";
      }
    }
  }, [videoRef, safeTracks, activeCaptionId]);

  // Track Fullscreen API state changes.
  useEffect(() => {
    const onFsChange = () => {
      const fsEl =
        document.fullscreenElement || document.webkitFullscreenElement || null;
      setIsFullscreen(Boolean(fsEl && fsEl === containerRef.current));
    };

    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  // Attach hls.js ABR engine when an authenticated HLS master manifest URL is ready.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !useHlsJs || !hlsUrl) {
      return undefined;
    }

    hlsRecoveryAttemptedRef.current = false;
    const hls = new Hls({
      enableWorker: true,
      lowLatencyMode: false,
      backBufferLength: 30,
      startLevel: -1,
      capLevelToPlayerSize: false,
    });
    hlsInstanceRef.current = hls;

    hls.attachMedia(el);
    hls.on(Hls.Events.MEDIA_ATTACHED, () => {
      hls.loadSource(hlsUrl);
    });

    hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
      const levels = Array.isArray(data?.levels) ? data.levels : hls.levels || [];
      setHlsLevels(levels);

      const savedPref = loadSavedQualityPreference();
      if (savedPref !== "auto") {
        const matchIdx = levels.findIndex(
          (lvl) => String(lvl?.height || "") === savedPref
        );
        if (matchIdx >= 0) {
          hls.currentLevel = matchIdx;
          setSelectedQualityId(savedPref);
        } else {
          hls.currentLevel = -1;
          setSelectedQualityId("auto");
        }
      } else {
        hls.currentLevel = -1;
      }
    });

    hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
      const switched = hls.levels?.[data?.level];
      if (switched?.height > 0) {
        setHlsAutoHeight(switched.height);
        setDetectedHeight(switched.height);
      }
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!data?.fatal) return;

      if (!hlsRecoveryAttemptedRef.current) {
        hlsRecoveryAttemptedRef.current = true;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
          hls.startLoad();
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
      }

      // Graceful fallback to secure original MP4 stream preserving time & speed.
      pendingRenditionRestoreRef.current = {
        time: el.currentTime || 0,
        rate: el.playbackRate || 1,
        wasPlaying: Boolean(!el.paused && !el.ended),
      };
      setHlsLevels([]);
      setHlsFallbackActive(true);
      showToast("Switched to original stream");
    });

    return () => {
      hlsInstanceRef.current = null;
      hls.destroy();
    };
  }, [videoRef, useHlsJs, hlsUrl, showToast]);

  // Track Picture-in-Picture enter/exit events.
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return undefined;

    const handleEnterPiP = () => setIsPiP(true);
    const handleLeavePiP = () => setIsPiP(false);
    el.addEventListener("enterpictureinpicture", handleEnterPiP);
    el.addEventListener("leavepictureinpicture", handleLeavePiP);

    return () => {
      el.removeEventListener("enterpictureinpicture", handleEnterPiP);
      el.removeEventListener("leavepictureinpicture", handleLeavePiP);
    };
  }, [videoRef, activeSourceUrl]);

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || loading || error || !activeSourceUrl) return;

    if (el.paused || el.ended) {
      el.play()
        .then(() => {
          revealControls();
        })
        .catch(() => {
          setIsPlaying(false);
          setControlsVisible(true);
        });
    } else {
      el.pause();
      setControlsVisible(true);
    }
  }, [videoRef, loading, error, activeSourceUrl, revealControls]);

  const seekToTime = useCallback(
    (targetSeconds, { silentToast = true } = {}) => {
      const el = videoRef.current;
      if (!el) return;
      const maxDur =
        Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      if (!Number.isFinite(maxDur) || maxDur <= 0) return;

      const clamped = clamp(targetSeconds, 0, maxDur);
      try {
        el.currentTime = clamped;
      } catch {
        // Ignore seek error before media is ready.
      }
      setCurrentTime(clamped);
      if (!silentToast) {
        showToast(formatPlayerTime(clamped));
      }
    },
    [videoRef, duration, showToast]
  );

  const seekRelative = useCallback(
    (delta) => {
      const el = videoRef.current;
      if (!el) return;
      seekToTime((el.currentTime || 0) + delta);
      showToast(delta > 0 ? `+${delta}s` : `${delta}s`);
      revealControls();
    },
    [videoRef, seekToTime, showToast, revealControls]
  );

  const changeVolume = useCallback(
    (nextVol, { announce = false } = {}) => {
      const clamped = clamp(nextVol, 0, 1);
      setVolume(clamped);
      if (clamped > 0) {
        lastNonZeroVolumeRef.current = clamped;
        setIsMuted(false);
      } else {
        setIsMuted(true);
      }
      saveVolumePreference(clamped);
      if (announce) {
        showToast(clamped === 0 ? "Muted" : `Volume ${Math.round(clamped * 100)}%`);
      }
    },
    [showToast]
  );

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      const restore = lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 1;
      setIsMuted(false);
      setVolume(restore);
      saveVolumePreference(restore);
      showToast(`Volume ${Math.round(restore * 100)}%`);
    } else {
      lastNonZeroVolumeRef.current = volume;
      setIsMuted(true);
      showToast("Muted");
    }
    revealControls();
  }, [isMuted, volume, showToast, revealControls]);

  const toggleFullscreen = useCallback(() => {
    const container = containerRef.current;
    if (!container || !canFullscreen) return;

    const fsEl =
      document.fullscreenElement || document.webkitFullscreenElement || null;

    if (fsEl) {
      const exitFn = document.exitFullscreen || document.webkitExitFullscreen;
      if (typeof exitFn === "function") {
        Promise.resolve(exitFn.call(document)).catch(() => {});
      }
    } else {
      const reqFn =
        container.requestFullscreen || container.webkitRequestFullscreen;
      if (typeof reqFn === "function") {
        Promise.resolve(reqFn.call(container)).catch(() => {});
      }
    }
    revealControls();
  }, [canFullscreen, revealControls]);

  const togglePiP = useCallback(() => {
    const el = videoRef.current;
    if (!el || !canPiP) return;

    if (document.pictureInPictureElement) {
      Promise.resolve(document.exitPictureInPicture()).catch(() => {});
    } else if (typeof el.requestPictureInPicture === "function") {
      Promise.resolve(el.requestPictureInPicture()).catch(() => {});
    }
    revealControls();
  }, [videoRef, canPiP, revealControls]);

  const handleSpeedSelect = (rate) => {
    setPlaybackRate(rate);
    const el = videoRef.current;
    if (el) el.playbackRate = rate;
    setMenuView(null);
    showToast(`Speed ${rate}x`);
    revealControls();
  };

  const handleQualitySelect = (option) => {
    if (!option || option.id === selectedQualityId) {
      setMenuView(null);
      return;
    }

    // Real HLS adaptive / manual switching via hls.js — zero lecture restart.
    if (useHlsJs && hlsInstanceRef.current && hlsQualityOptions.length > 0) {
      const hls = hlsInstanceRef.current;
      if (option.isAuto) {
        hls.currentLevel = -1;
        setSelectedQualityId("auto");
        saveQualityPreference("auto");
        showToast("Quality: Auto");
      } else if (Number.isInteger(option.levelIndex) && option.levelIndex >= 0) {
        hls.currentLevel = option.levelIndex;
        setSelectedQualityId(option.id);
        saveQualityPreference(option.id);
        showToast(`Quality: ${option.shortLabel}`);
      }
      setMenuView(null);
      revealControls();
      return;
    }

    // Only switch media source when multiple genuine renditions exist.
    if (qualityOptions.length > 1) {
      const el = videoRef.current;
      pendingRenditionRestoreRef.current = {
        time: el?.currentTime || 0,
        rate: playbackRate,
        wasPlaying: Boolean(el && !el.paused && !el.ended),
      };
      setSelectedQualityId(option.id);
      saveQualityPreference(option.id);
      showToast(option.shortLabel);
    }
    setMenuView(null);
    revealControls();
  };

  // Keyboard shortcuts (ignored inside editable elements).
  useEffect(() => {
    const handleKeyDown = (event) => {
      const action = resolveKeyboardAction(event);
      if (!action) return;

      if (action.type === "escape") {
        if (menuView) {
          setMenuView(null);
          return;
        }
        return; // Browser handles exiting fullscreen natively.
      }

      event.preventDefault();

      if (action.type === "togglePlay") togglePlay();
      else if (action.type === "seekRelative") seekRelative(action.delta);
      else if (action.type === "volumeRelative") {
        changeVolume(volume + action.delta, { announce: true });
        revealControls();
      } else if (action.type === "toggleMute") toggleMute();
      else if (action.type === "toggleFullscreen") toggleFullscreen();
      else if (action.type === "toggleTheatre") onToggleTheatre?.();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    menuView,
    togglePlay,
    seekRelative,
    changeVolume,
    volume,
    toggleMute,
    toggleFullscreen,
    onToggleTheatre,
    revealControls,
  ]);

  // Close settings menu on outside click inside player.
  const handleSurfaceClick = () => {
    if (menuView) {
      setMenuView(null);
      revealControls();
      return;
    }
    togglePlay();
  };

  // Timeline pointer scrubbing (mouse + touch).
  const getTimelineRatio = (clientX) => {
    const rect = timelineRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return clamp((clientX - rect.left) / rect.width, 0, 1);
  };

  const handleTimelinePointerDown = (event) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    event.preventDefault();
    draggingRef.current = true;
    setIsDragging(true);
    setControlsVisible(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);

    const ratio = getTimelineRatio(event.clientX);
    const target = computeSeekTimeFromRatio(ratio, duration);
    setCurrentTime(target);
    setHoverState({ visible: true, ratio, time: target });
  };

  const handleTimelinePointerMove = (event) => {
    if (!Number.isFinite(duration) || duration <= 0) return;
    const ratio = getTimelineRatio(event.clientX);
    const time = computeSeekTimeFromRatio(ratio, duration);
    setHoverState({ visible: true, ratio, time });

    if (draggingRef.current) {
      setCurrentTime(time);
    }
  };

  const handleTimelinePointerUp = (event) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    event.currentTarget.releasePointerCapture?.(event.pointerId);

    const ratio = getTimelineRatio(event.clientX);
    const target = computeSeekTimeFromRatio(ratio, duration);
    seekToTime(target);
    scheduleControlsHide();
  };

  const handleTimelineKeyDown = (event) => {
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      seekRelative(-5);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      seekRelative(5);
    }
  };

  const syncMediaMetrics = (el) => {
    if (!el) return;
    if (Number.isFinite(el.duration) && el.duration > 0) {
      setMediaDuration(el.duration);
    }
    if (el.videoHeight > 0) {
      setDetectedHeight(el.videoHeight);
    }
    setBufferedPercent(
      getBufferedPercent(el.buffered, el.duration, el.currentTime)
    );
  };

  // Video element event handlers (relay cleanly to parent Phase 6/7 hooks).
  const handleLoadedMetadataEvent = (event) => {
    const el = videoRef.current;
    if (el) {
      syncMediaMetrics(el);

      if (pendingRenditionRestoreRef.current) {
        const { time, rate, wasPlaying } = pendingRenditionRestoreRef.current;
        pendingRenditionRestoreRef.current = null;
        try {
          el.currentTime = clamp(time, 0, el.duration || time);
          el.playbackRate = rate;
        } catch {
          // Ignore seek restore failures.
        }
        if (wasPlaying) {
          el.play().catch(() => {});
        }
      }
    }
    onLoadedMetadata?.(event);
  };

  const handleLoadedDataEvent = () => {
    syncMediaMetrics(videoRef.current);
    endBuffering();
  };

  const handleDurationChangeEvent = () => {
    syncMediaMetrics(videoRef.current);
  };

  const handlePlayEvent = (event) => {
    setIsPlaying(true);
    const el = videoRef.current;
    if (el && el.readyState >= 3) {
      endBuffering();
    }
    onPlay?.(event);
  };

  const handlePauseEvent = (event) => {
    setIsPlaying(false);
    endBuffering();
    setControlsVisible(true);
    onPause?.(event);
  };

  const handleTimeUpdateEvent = (event) => {
    const el = videoRef.current;
    if (el && !draggingRef.current) {
      setCurrentTime(el.currentTime || 0);
      setBufferedPercent(
        getBufferedPercent(el.buffered, el.duration, el.currentTime)
      );
      if (isBuffering && el.readyState >= 3) {
        endBuffering();
      }
    }
    onTimeUpdate?.(event);
  };

  const handleProgressEvent = () => {
    const el = videoRef.current;
    if (el) {
      setBufferedPercent(
        getBufferedPercent(el.buffered, el.duration, el.currentTime)
      );
    }
  };

  const handleWaitingEvent = (event) => {
    beginBuffering();
    onWaiting?.(event);
  };

  const handleCanPlayEvent = () => {
    endBuffering();
  };

  const handleSeekingEvent = (event) => {
    const el = videoRef.current;
    // Only show buffering indicator when the target position is not already buffered.
    if (!el || el.readyState < 3) {
      beginBuffering();
    }
    onSeeking?.(event);
  };

  const handleSeekedEvent = (event) => {
    endBuffering();
    onSeeked?.(event);
  };

  const handleEndedEvent = (event) => {
    setIsPlaying(false);
    endBuffering();
    setControlsVisible(true);
    onEnded?.(event);
  };

  const handleErrorEvent = (event) => {
    setIsPlaying(false);
    endBuffering();
    setControlsVisible(true);
    onError?.(event);
  };

  const playedPercent =
    Number.isFinite(duration) && duration > 0
      ? clamp((currentTime / duration) * 100, 0, 100)
      : 0;

  const effectiveVolume = isMuted ? 0 : volume;
  const VolumeIcon =
    effectiveVolume === 0
      ? FiVolumeX
      : effectiveVolume < 0.5
        ? FiVolume1
        : FiVolume2;

  const shouldShowControls =
    controlsVisible || !isPlaying || isBuffering || isDragging || Boolean(menuView);

  return (
    <div>
      <div
        ref={containerRef}
        className={[
          "avp-root",
          isFullscreen ? "avp-fullscreen" : "",
          theatreMode && !isFullscreen ? "avp-theatre" : "",
          isPlaying && !shouldShowControls ? "avp-hide-cursor" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        tabIndex={0}
        aria-label={title ? `Video player: ${title}` : "Lecture video player"}
        onMouseMove={revealControls}
        onMouseLeave={() => {
          if (isPlaying && !menuView && !isDragging) {
            setControlsVisible(false);
          }
          setHoverState((prev) => ({ ...prev, visible: false }));
        }}
      >
        {/* Loading / error states */}
        {loading ? (
          <div className="avp-status-overlay" role="status">
            <FiRefreshCw size={28} className="avp-spin" aria-hidden="true" />
            <p>Starting secure playback session...</p>
          </div>
        ) : error || !activeSourceUrl ? (
          <div className="avp-status-overlay" role="alert">
            <FiAlertCircle size={30} aria-hidden="true" />
            <p>
              {error || "Video stream is currently unavailable. Please retry."}
            </p>
            {onRetry && (
              <button
                type="button"
                className="avp-retry-btn"
                onClick={onRetry}
              >
                <FiRefreshCw aria-hidden="true" />
                Retry Playback
              </button>
            )}
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              className="avp-video"
              controlsList="nodownload"
              preload="metadata"
              playsInline
              src={videoElementSrc}
              onLoadedMetadata={handleLoadedMetadataEvent}
              onLoadedData={handleLoadedDataEvent}
              onDurationChange={handleDurationChangeEvent}
              onPlay={handlePlayEvent}
              onPause={handlePauseEvent}
              onTimeUpdate={handleTimeUpdateEvent}
              onProgress={handleProgressEvent}
              onWaiting={handleWaitingEvent}
              onStalled={handleWaitingEvent}
              onPlaying={handleCanPlayEvent}
              onCanPlay={handleCanPlayEvent}
              onSeeking={handleSeekingEvent}
              onSeeked={handleSeekedEvent}
              onEnded={handleEndedEvent}
              onError={handleErrorEvent}
            >
              {safeTracks.map((track) => (
                <track
                  key={track.id}
                  kind="subtitles"
                  src={track.src}
                  srcLang={track.srclang}
                  label={track.label}
                  default={track.default}
                />
              ))}
              Your browser does not support HTML5 video playback.
            </video>

            {/* Surface click/double-click layer */}
            <div
              className="avp-hit-surface"
              aria-hidden="true"
              onClick={handleSurfaceClick}
              onDoubleClick={toggleFullscreen}
            />

            {/* Top bar (visible on interaction / fullscreen) */}
            {(isFullscreen || theatreMode) && title && (
              <div className={`avp-top-bar${shouldShowControls ? " visible" : ""}`}>
                <p className="avp-top-title">{title}</p>
              </div>
            )}

            {/* Transient action toast */}
            {toastText && (
              <div className="avp-toast" role="status" aria-live="polite">
                {toastText}
              </div>
            )}

            {/* Center play button or buffering indicator */}
            <div className="avp-center-overlay">
              {isBuffering ? (
                <div className="avp-buffering-stack" role="status">
                  <div className="avp-buffering-pill">
                    <FiRefreshCw className="avp-spin" aria-hidden="true" />
                    {isStalledLong
                      ? "Still loading — connection may be slow..."
                      : "Buffering..."}
                  </div>
                  {isStalledLong && onRetry && (
                    <button
                      type="button"
                      className="avp-stall-retry-btn"
                      onClick={onRetry}
                    >
                      <FiRefreshCw aria-hidden="true" />
                      Retry Stream
                    </button>
                  )}
                </div>
              ) : !isPlaying ? (
                <button
                  type="button"
                  className="avp-center-btn"
                  aria-label="Play video"
                  onClick={togglePlay}
                >
                  <FiPlay style={{ marginLeft: 3 }} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {/* Bottom control chrome */}
            <div className={`avp-controls${shouldShowControls ? " visible" : ""}`}>
              {/* Seek timeline */}
              <div
                ref={timelineRef}
                className={`avp-timeline-wrap${isDragging ? " dragging" : ""}`}
                role="slider"
                tabIndex={0}
                aria-label="Seek timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(duration || 0)}
                aria-valuenow={Math.round(currentTime || 0)}
                aria-valuetext={`${formatPlayerTime(currentTime)} of ${formatPlayerTime(duration)}`}
                onPointerDown={handleTimelinePointerDown}
                onPointerMove={handleTimelinePointerMove}
                onPointerUp={handleTimelinePointerUp}
                onPointerLeave={() => {
                  if (!draggingRef.current) {
                    setHoverState((prev) => ({ ...prev, visible: false }));
                  }
                }}
                onKeyDown={handleTimelineKeyDown}
              >
                {hoverState.visible && duration > 0 && (
                  <span
                    className="avp-hover-preview"
                    style={{
                      left: `${clamp(hoverState.ratio * 100, 4, 96)}%`,
                    }}
                  >
                    {formatPlayerTime(hoverState.time)}
                  </span>
                )}
                <div className="avp-timeline-track">
                  <div
                    className="avp-timeline-buffered"
                    style={{ width: `${bufferedPercent}%` }}
                  />
                  <div
                    className="avp-timeline-played"
                    style={{ width: `${playedPercent}%` }}
                  />
                  <div
                    className="avp-timeline-thumb"
                    style={{ left: `${playedPercent}%` }}
                  />
                </div>
              </div>

              {/* Toolbar */}
              <div className="avp-toolbar">
                <div className="avp-group">
                  <button
                    type="button"
                    className="avp-icon-btn"
                    aria-label={isPlaying ? "Pause video" : "Play video"}
                    title={isPlaying ? "Pause (K / Space)" : "Play (K / Space)"}
                    onClick={togglePlay}
                  >
                    {isPlaying ? <FiPause aria-hidden="true" /> : <FiPlay aria-hidden="true" />}
                  </button>

                  <button
                    type="button"
                    className="avp-icon-btn avp-skip-btn"
                    aria-label="Seek backward 10 seconds"
                    title="Back 10s (Left Arrow)"
                    onClick={() => seekRelative(-10)}
                  >
                    <FiRotateCcw aria-hidden="true" />
                  </button>

                  <button
                    type="button"
                    className="avp-icon-btn avp-skip-btn"
                    aria-label="Seek forward 10 seconds"
                    title="Forward 10s (Right Arrow)"
                    onClick={() => seekRelative(10)}
                  >
                    <FiRotateCw aria-hidden="true" />
                  </button>

                  <div className="avp-volume-group">
                    <button
                      type="button"
                      className="avp-icon-btn"
                      aria-label={isMuted || volume === 0 ? "Unmute" : "Mute"}
                      title="Mute / Unmute (M)"
                      onClick={toggleMute}
                    >
                      <VolumeIcon aria-hidden="true" />
                    </button>

                    <input
                      type="range"
                      className="avp-volume-slider"
                      min={0}
                      max={1}
                      step={0.05}
                      value={effectiveVolume}
                      aria-label="Volume"
                      onChange={(e) => changeVolume(Number(e.target.value))}
                    />
                  </div>

                  <span className="avp-time" aria-live="off">
                    {formatPlayerTime(currentTime)} <span>/ {formatPlayerTime(duration)}</span>
                  </span>
                </div>

                <div className="avp-group">
                  {safeTracks.length > 0 && (
                    <button
                      type="button"
                      className={`avp-badge-btn${activeCaptionId !== "off" ? " active" : ""}`}
                      aria-label="Captions settings"
                      onClick={() =>
                        setMenuView((prev) => (prev === "captions" ? null : "captions"))
                      }
                    >
                      CC
                    </button>
                  )}

                  <div className="avp-menu-anchor">
                    <button
                      type="button"
                      className={`avp-badge-btn${menuView ? " active" : ""}`}
                      aria-label="Player settings"
                      aria-expanded={Boolean(menuView)}
                      title="Settings (Speed & Quality)"
                      onClick={() =>
                        setMenuView((prev) => (prev ? null : "main"))
                      }
                    >
                      <FiSettings aria-hidden="true" />
                      {playbackRate !== 1 && <span>{playbackRate}x</span>}
                      {activeQuality?.badge && (
                        <span className="avp-quality-chip">{activeQuality.badge}</span>
                      )}
                    </button>

                    {menuView && (
                      <div className="avp-menu" role="menu" aria-label="Playback settings">
                        {menuView === "main" && (
                          <>
                            <button
                              type="button"
                              className="avp-menu-item"
                              role="menuitem"
                              onClick={() => setMenuView("speed")}
                            >
                              <span>Playback speed</span>
                              <span className="avp-menu-item-meta">
                                {playbackRate === 1 ? "Normal" : `${playbackRate}x`}
                                <FiChevronRight aria-hidden="true" />
                              </span>
                            </button>

                            <button
                              type="button"
                              className="avp-menu-item"
                              role="menuitem"
                              onClick={() => setMenuView("quality")}
                            >
                              <span>Quality</span>
                              <span className="avp-menu-item-meta">
                                {activeQuality?.shortLabel || "Auto"}
                                <FiChevronRight aria-hidden="true" />
                              </span>
                            </button>

                            {safeTracks.length > 0 && (
                              <button
                                type="button"
                                className="avp-menu-item"
                                role="menuitem"
                                onClick={() => setMenuView("captions")}
                              >
                                <span>Captions</span>
                                <span className="avp-menu-item-meta">
                                  {activeCaptionId === "off"
                                    ? "Off"
                                    : safeTracks.find((t) => t.id === activeCaptionId)?.label || "On"}
                                  <FiChevronRight aria-hidden="true" />
                                </span>
                              </button>
                            )}
                          </>
                        )}

                        {menuView === "speed" && (
                          <>
                            <button
                              type="button"
                              className="avp-menu-header"
                              onClick={() => setMenuView("main")}
                            >
                              <FiChevronLeft aria-hidden="true" />
                              Playback speed
                            </button>
                            {PLAYBACK_RATES.map((rate) => (
                              <button
                                key={rate}
                                type="button"
                                className="avp-menu-item"
                                role="menuitemradio"
                                aria-checked={playbackRate === rate}
                                onClick={() => handleSpeedSelect(rate)}
                              >
                                <span>{rate === 1 ? "Normal (1x)" : `${rate}x`}</span>
                                {playbackRate === rate && <FiCheck aria-hidden="true" />}
                              </button>
                            ))}
                          </>
                        )}

                        {menuView === "quality" && (
                          <>
                            <button
                              type="button"
                              className="avp-menu-header"
                              onClick={() => setMenuView("main")}
                            >
                              <FiChevronLeft aria-hidden="true" />
                              Quality
                            </button>
                            {qualityOptions.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className="avp-menu-item"
                                role="menuitemradio"
                                aria-checked={activeQuality?.id === opt.id}
                                onClick={() => handleQualitySelect(opt)}
                              >
                                <span>{opt.label}</span>
                                {activeQuality?.id === opt.id && <FiCheck aria-hidden="true" />}
                              </button>
                            ))}
                            {qualityOptions.length <= 1 && (
                              <div className="avp-menu-note">
                                Streaming the original verified institute video. Additional resolution options appear only when multi-rendition streams are available.
                              </div>
                            )}
                          </>
                        )}

                        {menuView === "captions" && safeTracks.length > 0 && (
                          <>
                            <button
                              type="button"
                              className="avp-menu-header"
                              onClick={() => setMenuView("main")}
                            >
                              <FiChevronLeft aria-hidden="true" />
                              Captions
                            </button>
                            <button
                              type="button"
                              className="avp-menu-item"
                              role="menuitemradio"
                              aria-checked={activeCaptionId === "off"}
                              onClick={() => {
                                setActiveCaptionId("off");
                                setMenuView(null);
                              }}
                            >
                              <span>Off</span>
                              {activeCaptionId === "off" && <FiCheck aria-hidden="true" />}
                            </button>
                            {safeTracks.map((track) => (
                              <button
                                key={track.id}
                                type="button"
                                className="avp-menu-item"
                                role="menuitemradio"
                                aria-checked={activeCaptionId === track.id}
                                onClick={() => {
                                  setActiveCaptionId(track.id);
                                  setMenuView(null);
                                }}
                              >
                                <span>{track.label}</span>
                                {activeCaptionId === track.id && <FiCheck aria-hidden="true" />}
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {canPiP && (
                    <button
                      type="button"
                      className={`avp-icon-btn${isPiP ? " active" : ""}`}
                      aria-label={isPiP ? "Exit Picture-in-Picture" : "Picture-in-Picture"}
                      title="Picture-in-Picture"
                      onClick={togglePiP}
                    >
                      <FiExternalLink aria-hidden="true" />
                    </button>
                  )}

                  {onToggleTheatre && !isFullscreen && (
                    <button
                      type="button"
                      className={`avp-icon-btn avp-theatre-btn${theatreMode ? " active" : ""}`}
                      aria-label={theatreMode ? "Exit theatre mode" : "Theatre mode"}
                      title="Theatre mode (T)"
                      onClick={onToggleTheatre}
                    >
                      <FiMonitor aria-hidden="true" />
                    </button>
                  )}

                  {canFullscreen && (
                    <button
                      type="button"
                      className="avp-icon-btn"
                      aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                      title="Fullscreen (F)"
                      onClick={toggleFullscreen}
                    >
                      {isFullscreen ? (
                        <FiMinimize aria-hidden="true" />
                      ) : (
                        <FiMaximize aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {!loading && !error && activeSourceUrl && (
        <div className="avp-shortcuts-bar" aria-label="Keyboard shortcuts">
          <span><kbd>Space</kbd>/<kbd>K</kbd> Play/Pause</span>
          <span><kbd>←</kbd>/<kbd>→</kbd> ±10s</span>
          <span><kbd>↑</kbd>/<kbd>↓</kbd> Volume</span>
          <span><kbd>M</kbd> Mute</span>
          <span><kbd>F</kbd> Fullscreen</span>
          <span><kbd>T</kbd> Theatre</span>
        </div>
      )}
    </div>
  );
}
