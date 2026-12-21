import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiPlayCircle,
  FiRefreshCw,
} from "react-icons/fi";

import {
  createStudentPlaybackSession,
  getStudentLectureById,
} from "../../services/studentLectureService";
import { formatDuration, formatLectureDate } from "../../utils/lectureUtils";
import { getApiErrorMessage } from "../../utils/notification";

import "./StudentLectures.css";

export default function StudentLecturePlayer() {
  const { id } = useParams();
  const videoRef = useRef(null);
  const resumeTimeRef = useRef(0);
  const autoRefreshAttemptedRef = useRef(false);

  const [lecture, setLecture] = useState(null);
  const [streamUrl, setStreamUrl] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingStream, setLoadingStream] = useState(false);
  const [error, setError] = useState("");
  const [playbackError, setPlaybackError] = useState("");

  const requestPlaybackSession = useCallback(
    async ({ preserveTime = false } = {}) => {
      if (preserveTime && videoRef.current) {
        resumeTimeRef.current = videoRef.current.currentTime || 0;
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

        setLoadingStream(true);
        const session = await createStudentPlaybackSession(id);
        if (!active) return;
        setStreamUrl(session.resolvedStreamUrl);
        setExpiresAt(session.expiresAt || "");
        setPlaybackError("");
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

  const handleLoadedMetadata = () => {
    if (resumeTimeRef.current > 0 && videoRef.current) {
      try {
        videoRef.current.currentTime = resumeTimeRef.current;
      } catch {
        // Ignore seek errors before media is ready.
      }
      resumeTimeRef.current = 0;
    }
  };

  const handleVideoError = () => {
    // If the playback ticket may have expired, automatically refresh it once
    // while preserving the student's current playback timestamp.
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
                  onError={handleVideoError}
                >
                  Your browser does not support HTML5 video playback.
                </video>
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
