import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiCheckCircle,
  FiPlay,
  FiPlayCircle,
  FiRefreshCw,
  FiRotateCcw,
} from "react-icons/fi";

import {
  createStudentPlaybackSession,
  flushStudentLectureProgressKeepalive,
  getStudentLectureById,
  getStudentLectureProgress,
  updateStudentLectureProgress,
} from "../../services/studentLectureService";
import { formatDuration, formatLectureDate } from "../../utils/lectureUtils";
import { getApiErrorMessage } from "../../utils/notification";

import "./StudentLectures.css";

const PROGRESS_HEARTBEAT_INTERVAL_MS = 15000;
const RESUME_MIN_SECONDS = 5;
const MAX_STEP_DELTA_SECONDS = 3;

const formatTimestamp = (seconds) => {
  const safe = Math.max(Math.floor(Number(seconds) || 0), 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${mins}:${String(secs).padStart(2, "0")}`;
};

const createHeartbeatId = () =>
  `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export default function StudentLecturePlayer() {
  const { id } = useParams();
  const videoRef = useRef(null);
  const resumeTimeRef = useRef(0);
  const autoRefreshAttemptedRef = useRef(false);

  // Playback progress tracking refs (avoid re-rendering on every timeupdate).
  const isPlayingRef = useRef(false);
  const isSeekingRef = useRef(false);
  const lastSampleTimeRef = useRef(null);
  const watchedDeltaRef = useRef(0);
  const lastPositionRef = useRef(0);
  const durationRef = useRef(0);
  const inFlightRef = useRef(false);
  const pendingEventRef = useRef(null);
  const heartbeatTimerRef = useRef(null);
  const sendProgressUpdateRef = useRef(null);

  const [lecture, setLecture] = useState(null);
  const [progress, setProgress] = useState(null);
  const [resumePromptPosition, setResumePromptPosition] = useState(0);
  const [streamUrl, setStreamUrl] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingStream, setLoadingStream] = useState(false);
  const [error, setError] = useState("");
  const [playbackError, setPlaybackError] = useState("");
  const [progressSaveError, setProgressSaveError] = useState("");

  const stopHeartbeat = useCallback(() => {
    if (heartbeatTimerRef.current) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }, []);

  const buildProgressPayload = useCallback((eventType, { consumeDelta = true } = {}) => {
    const videoEl = videoRef.current;
    const position = Number.isFinite(videoEl?.currentTime)
      ? Math.max(videoEl.currentTime, 0)
      : Math.max(lastPositionRef.current || 0, 0);
    const rawDuration = Number.isFinite(videoEl?.duration) && videoEl.duration > 0
      ? videoEl.duration
      : durationRef.current;

    const delta = consumeDelta ? Math.min(Math.max(watchedDeltaRef.current, 0), 120) : 0;
    if (consumeDelta) {
      watchedDeltaRef.current = 0;
    }

    const payload = {
      positionSeconds: Math.round(position * 100) / 100,
      watchedDeltaSeconds: Math.round(delta * 100) / 100,
      eventType,
      heartbeatId: createHeartbeatId(),
    };

    if (rawDuration > 0) {
      payload.durationSeconds = Math.round(rawDuration * 100) / 100;
    }

    return payload;
  }, []);

  const sendProgressUpdate = useCallback(
    async (eventType, { keepalive = false } = {}) => {
      if (!id) return;

      if (keepalive) {
        const payload = buildProgressPayload(eventType, { consumeDelta: true });
        flushStudentLectureProgressKeepalive(id, payload);
        return;
      }

      if (inFlightRef.current) {
        // Queue only high-value lifecycle events; drop redundant heartbeats.
        if (eventType !== "heartbeat") {
          pendingEventRef.current = eventType;
        }
        return;
      }

      const payload = buildProgressPayload(eventType, { consumeDelta: true });
      // Skip empty heartbeat updates to avoid unnecessary DB writes.
      if (
        eventType === "heartbeat" &&
        payload.watchedDeltaSeconds <= 0 &&
        payload.positionSeconds <= 0
      ) {
        return;
      }

      inFlightRef.current = true;
      try {
        const saved = await updateStudentLectureProgress(id, payload);
        if (saved) {
          setProgress(saved);
        }
        setProgressSaveError("");
      } catch {
        // Never interrupt video playback on transient progress-save errors.
        // Restore unpersisted delta briefly for next heartbeat retry.
        if (payload.watchedDeltaSeconds > 0 && eventType !== "seek" && eventType !== "reset") {
          watchedDeltaRef.current = Math.min(
            watchedDeltaRef.current + payload.watchedDeltaSeconds,
            120
          );
        }
        setProgressSaveError("Progress sync delayed. Playback will continue normally.");
      } finally {
        inFlightRef.current = false;
        const queued = pendingEventRef.current;
        pendingEventRef.current = null;
        if (queued) {
          sendProgressUpdateRef.current?.(queued);
        }
      }
    },
    [id, buildProgressPayload]
  );

  useEffect(() => {
    sendProgressUpdateRef.current = sendProgressUpdate;
  }, [sendProgressUpdate]);

  const startHeartbeat = useCallback(() => {
    stopHeartbeat();
    heartbeatTimerRef.current = window.setInterval(() => {
      if (isPlayingRef.current && !isSeekingRef.current) {
        sendProgressUpdate("heartbeat");
      }
    }, PROGRESS_HEARTBEAT_INTERVAL_MS);
  }, [sendProgressUpdate, stopHeartbeat]);

  const requestPlaybackSession = useCallback(
    async ({ preserveTime = false } = {}) => {
      if (preserveTime && videoRef.current) {
        resumeTimeRef.current = videoRef.current.currentTime || lastPositionRef.current || 0;
      }

      setLoadingStream(true);
      setPlaybackError("");

      try {
        const session = await createStudentPlaybackSession(id);
        setStreamUrl(session.resolvedStreamUrl);
        setExpiresAt(session.expiresAt || "");
        autoRefreshAttemptedRef.current = false;
      } catch (err) {
        setStreamUrl("");
        setPlaybackError(getApiErrorMessage(err));
      } finally {
        setLoadingStream(false);
      }
    },
    [id]
  );

  useEffect(() => {
    let active = true;

    const loadInitial = async () => {
      let loadedLecture = null;
      try {
        loadedLecture = await getStudentLectureById(id);
        if (!active) return;
        setLecture(loadedLecture);
        setError("");
        if (loadedLecture?.durationSeconds) {
          durationRef.current = loadedLecture.durationSeconds;
        }

        // Load saved progress and playback session together; progress failure
        // should never block the student from watching the lecture.
        setLoadingStream(true);
        const [sessionResult, progressResult] = await Promise.allSettled([
          createStudentPlaybackSession(id),
          getStudentLectureProgress(id),
        ]);

        if (!active) return;

        if (progressResult.status === "fulfilled" && progressResult.value) {
          const saved = progressResult.value;
          setProgress(saved);
          const savedPos = Number(saved.lastPositionSeconds || 0);
          lastPositionRef.current = savedPos;
          if (savedPos >= RESUME_MIN_SECONDS) {
            setResumePromptPosition(savedPos);
          }
        }

        if (sessionResult.status === "fulfilled") {
          setStreamUrl(sessionResult.value.resolvedStreamUrl);
          setExpiresAt(sessionResult.value.expiresAt || "");
          setPlaybackError("");
        } else {
          setPlaybackError(getApiErrorMessage(sessionResult.reason));
        }
      } catch (err) {
        if (!active) return;
        const message = getApiErrorMessage(err);
        if (!loadedLecture) {
          setError(message);
        } else {
          setPlaybackError(message);
        }
      } finally {
        if (active) {
          setLoading(false);
          setLoadingStream(false);
        }
      }
    };

    loadInitial();

    return () => {
      active = false;
    };
  }, [id]);

  // Flush final progress on pagehide / beforeunload / route unmount.
  useEffect(() => {
    const handleUnload = () => {
      stopHeartbeat();
      if (isPlayingRef.current || watchedDeltaRef.current > 0) {
        sendProgressUpdate("leave", { keepalive: true });
      }
    };

    window.addEventListener("pagehide", handleUnload);
    window.addEventListener("beforeunload", handleUnload);

    return () => {
      window.removeEventListener("pagehide", handleUnload);
      window.removeEventListener("beforeunload", handleUnload);
      stopHeartbeat();
      if (isPlayingRef.current || watchedDeltaRef.current > 0) {
        sendProgressUpdate("leave", { keepalive: true });
      }
    };
  }, [sendProgressUpdate, stopHeartbeat]);

  const handleLoadedMetadata = () => {
    const videoEl = videoRef.current;
    if (!videoEl) return;

    if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
      durationRef.current = videoEl.duration;
    }

    if (resumeTimeRef.current > 0) {
      try {
        videoEl.currentTime = resumeTimeRef.current;
      } catch {
        // Ignore seek errors before media is ready.
      }
      lastSampleTimeRef.current = resumeTimeRef.current;
      lastPositionRef.current = resumeTimeRef.current;
      resumeTimeRef.current = 0;
    }
  };

  const handleResumeFromSaved = () => {
    const target = resumePromptPosition;
    setResumePromptPosition(0);
    if (!videoRef.current || target <= 0) return;

    const maxDuration =
      Number.isFinite(videoRef.current.duration) && videoRef.current.duration > 0
        ? Math.max(videoRef.current.duration - 1, 0)
        : target;
    const clampedTarget = Math.min(target, maxDuration);

    try {
      videoRef.current.currentTime = clampedTarget;
      lastSampleTimeRef.current = clampedTarget;
      lastPositionRef.current = clampedTarget;
      videoRef.current.play?.().catch(() => {});
    } catch {
      resumeTimeRef.current = clampedTarget;
    }
  };

  const handleStartFromBeginning = () => {
    setResumePromptPosition(0);
    if (!videoRef.current) return;

    try {
      videoRef.current.currentTime = 0;
      lastSampleTimeRef.current = 0;
      lastPositionRef.current = 0;
      watchedDeltaRef.current = 0;
      sendProgressUpdate("reset");
      videoRef.current.play?.().catch(() => {});
    } catch {
      resumeTimeRef.current = 0;
    }
  };

  const handlePlay = () => {
    isPlayingRef.current = true;
    const current = videoRef.current?.currentTime;
    if (Number.isFinite(current)) {
      lastSampleTimeRef.current = current;
      lastPositionRef.current = current;
    }
    startHeartbeat();
  };

  const handlePause = () => {
    isPlayingRef.current = false;
    stopHeartbeat();
    const videoEl = videoRef.current;
    if (videoEl && Number.isFinite(videoEl.currentTime)) {
      lastPositionRef.current = videoEl.currentTime;
    }
    lastSampleTimeRef.current = null;
    if (!videoEl?.ended) {
      sendProgressUpdate("pause");
    }
  };

  const handleSeeking = () => {
    isSeekingRef.current = true;
    lastSampleTimeRef.current = null;
  };

  const handleSeeked = () => {
    isSeekingRef.current = false;
    const current = videoRef.current?.currentTime;
    if (Number.isFinite(current)) {
      lastSampleTimeRef.current = current;
      lastPositionRef.current = current;
      sendProgressUpdate("seek");
    }
  };

  const handleTimeUpdate = () => {
    const videoEl = videoRef.current;
    if (!videoEl || !Number.isFinite(videoEl.currentTime)) return;

    const current = videoEl.currentTime;
    lastPositionRef.current = current;

    if (!isPlayingRef.current || isSeekingRef.current) {
      lastSampleTimeRef.current = current;
      return;
    }

    if (lastSampleTimeRef.current !== null) {
      const step = current - lastSampleTimeRef.current;
      // Ignore backwards seeks and large forward jumps so seeking never inflates watch time.
      if (step > 0 && step <= MAX_STEP_DELTA_SECONDS) {
        watchedDeltaRef.current += step;
      }
    }

    lastSampleTimeRef.current = current;
  };

  const handleEnded = () => {
    isPlayingRef.current = false;
    stopHeartbeat();
    if (videoRef.current && Number.isFinite(videoRef.current.currentTime)) {
      lastPositionRef.current = videoRef.current.currentTime;
    }
    lastSampleTimeRef.current = null;
    sendProgressUpdate("ended");
  };

  const handleVideoError = () => {
    isPlayingRef.current = false;
    stopHeartbeat();

    const isExpired =
      expiresAt &&
      Number.isFinite(Date.parse(expiresAt)) &&
      Date.parse(expiresAt) <= Date.now() + 5000;

    if (!autoRefreshAttemptedRef.current && (isExpired || streamUrl)) {
      autoRefreshAttemptedRef.current = true;
      requestPlaybackSession({ preserveTime: true });
      return;
    }

    setPlaybackError(
      "Video playback encountered an error. Please retry to start a fresh playback session."
    );
  };

  const completionPercent = Math.min(
    Math.max(Number(progress?.completionPercent || 0), 0),
    100
  );
  const isCompleted = Boolean(progress?.isCompleted);

  return (
    <div className="stu-lec-page">
      <header className="stu-lec-header">
        <div className="stu-lec-title-group">
          <span className="stu-lec-header-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
          <div>
            <h1>{lecture?.title || "Lecture Player"}</h1>
            {lecture?.course?.title && (
              <p>
                {lecture.course.title}
                {lecture.subject?.name ? ` · ${lecture.subject.name}` : ""}
                {lecture.chapterTitle ? ` · ${lecture.chapterTitle}` : ""}
              </p>
            )}
          </div>
        </div>

        <Link
          to="/student/lectures"
          className="stu-lec-btn stu-lec-btn-secondary"
        >
          <FiArrowLeft aria-hidden="true" />
          Back to Lecture Library
        </Link>
      </header>

      {loading ? (
        <section className="stu-lec-card">
          <div className="stu-lec-state" role="status">
            <FiRefreshCw size={24} className="stu-lec-spin" aria-hidden="true" />
            <p>Preparing secure video playback...</p>
          </div>
        </section>
      ) : error || !lecture ? (
        <section className="stu-lec-card">
          <div className="stu-lec-state" role="alert">
            <FiAlertCircle size={28} aria-hidden="true" />
            <h3>Lecture unavailable</h3>
            <p>{error || "This lecture could not be found or is unavailable."}</p>
            <Link
              to="/student/lectures"
              className="stu-lec-btn stu-lec-btn-secondary"
            >
              Back to Lecture Library
            </Link>
          </div>
        </section>
      ) : (
        <>
          {resumePromptPosition >= RESUME_MIN_SECONDS && !playbackError && (
            <section className="stu-lec-resume-banner" role="region" aria-label="Resume playback">
              <div>
                <strong>Continue where you left off</strong>
                <p>
                  You last watched up to {formatTimestamp(resumePromptPosition)}.
                </p>
              </div>
              <div className="stu-lec-resume-actions">
                <button
                  type="button"
                  className="stu-lec-btn stu-lec-btn-primary"
                  onClick={handleResumeFromSaved}
                >
                  <FiPlay aria-hidden="true" />
                  Resume from {formatTimestamp(resumePromptPosition)}
                </button>
                <button
                  type="button"
                  className="stu-lec-btn stu-lec-btn-secondary"
                  onClick={handleStartFromBeginning}
                >
                  <FiRotateCcw aria-hidden="true" />
                  Start from Beginning
                </button>
              </div>
            </section>
          )}

          <section className="stu-lec-card">
            <div className="stu-lec-player-shell">
              {loadingStream ? (
                <div className="stu-lec-player-overlay" role="status">
                  <FiRefreshCw
                    size={28}
                    className="stu-lec-spin"
                    aria-hidden="true"
                  />
                  <p>Starting secure playback session...</p>
                </div>
              ) : playbackError || !streamUrl ? (
                <div className="stu-lec-player-overlay" role="alert">
                  <FiAlertCircle size={30} aria-hidden="true" />
                  <p>
                    {playbackError ||
                      "Video stream is currently unavailable. Please retry."}
                  </p>
                  <button
                    type="button"
                    className="stu-lec-btn stu-lec-btn-primary"
                    onClick={() => requestPlaybackSession({ preserveTime: true })}
                  >
                    <FiRefreshCw aria-hidden="true" />
                    Retry Playback
                  </button>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  className="stu-lec-video"
                  controls
                  controlsList="nodownload"
                  disablePictureInPicture
                  preload="metadata"
                  playsInline
                  src={streamUrl}
                  onLoadedMetadata={handleLoadedMetadata}
                  onPlay={handlePlay}
                  onPause={handlePause}
                  onSeeking={handleSeeking}
                  onSeeked={handleSeeked}
                  onTimeUpdate={handleTimeUpdate}
                  onEnded={handleEnded}
                  onError={handleVideoError}
                >
                  Your browser does not support HTML5 video playback.
                </video>
              )}
            </div>

            <div className="stu-lec-progress-panel">
              <div className="stu-lec-progress-top">
                <div className="stu-lec-progress-label">
                  {isCompleted ? (
                    <span className="stu-lec-complete-badge">
                      <FiCheckCircle aria-hidden="true" />
                      Completed
                    </span>
                  ) : (
                    <span>Watch Progress</span>
                  )}
                  <strong>{Math.round(completionPercent)}%</strong>
                </div>
                {progress?.watchedSeconds > 0 && (
                  <span className="stu-lec-progress-meta">
                    Estimated watched: {formatDuration(progress.watchedSeconds)}
                  </span>
                )}
              </div>
              <div
                className="stu-lec-progress-track"
                role="progressbar"
                aria-valuenow={Math.round(completionPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className={`stu-lec-progress-fill${isCompleted ? " completed" : ""}`}
                  style={{ width: `${completionPercent}%` }}
                />
              </div>
              {isCompleted && (
                <p className="stu-lec-complete-note">
                  Great work! You have completed this lecture. You can rewatch it anytime.
                </p>
              )}
              {progressSaveError && (
                <p className="stu-lec-progress-warning">{progressSaveError}</p>
              )}
            </div>
          </section>

          <section className="stu-lec-card">
            <div className="stu-lec-card-body">
              <div className="stu-lec-detail-grid">
                <div className="stu-lec-detail-item">
                  <span className="stu-lec-detail-label">Course</span>
                  <span className="stu-lec-detail-value">
                    {lecture.course?.title || "—"}
                  </span>
                </div>

                <div className="stu-lec-detail-item">
                  <span className="stu-lec-detail-label">Subject</span>
                  <span className="stu-lec-detail-value">
                    {lecture.subject?.name || "General Course"}
                  </span>
                </div>

                <div className="stu-lec-detail-item">
                  <span className="stu-lec-detail-label">Chapter</span>
                  <span className="stu-lec-detail-value">
                    {lecture.chapterTitle || "—"}
                  </span>
                </div>

                <div className="stu-lec-detail-item">
                  <span className="stu-lec-detail-label">Duration</span>
                  <span className="stu-lec-detail-value">
                    {formatDuration(lecture.durationSeconds)}
                  </span>
                </div>

                <div className="stu-lec-detail-item">
                  <span className="stu-lec-detail-label">Published</span>
                  <span className="stu-lec-detail-value">
                    {formatLectureDate(lecture.publishedAt)}
                  </span>
                </div>
              </div>

              <p className="stu-lec-full-desc">
                {lecture.description || "No description provided."}
              </p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
