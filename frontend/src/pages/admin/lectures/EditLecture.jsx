import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  FiArrowLeft,
  FiEdit2,
  FiRefreshCw,
  FiRotateCcw,
} from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import LectureForm from "../../../components/lectures/LectureForm";
import { useAuth } from "../../../context/AuthContext";
import {
  getLectureById,
  unpublishLecture,
  updateLecture,
} from "../../../services/lectureService";
import {
  buildUpdateLecturePayload,
  canEditLecture,
  canUnpublishLecture,
  getLectureBasePath,
} from "../../../utils/lectureUtils";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./Lectures.css";

const EditLecture = () => {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = getLectureBasePath(location.pathname);

  const [lecture, setLecture] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;

    const load = async () => {
      try {
        const doc = await getLectureById(id);
        if (!active) return;
        setLecture(doc);
        setError("");
      } catch (err) {
        if (!active) return;
        setError(getApiErrorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    return () => {
      active = false;
    };
  }, [id]);

  const handleUpdate = async (form) => {
    if (submitting || !lecture) return;
    setSubmitting(true);

    try {
      const payload = buildUpdateLecturePayload(form, lecture);
      await updateLecture(lecture.id, payload);
      notification.success("Lecture updated successfully.");
      navigate(`${basePath}/${lecture.id}`, { replace: true });
    } catch (err) {
      notification.error(getApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  const handleUnpublish = async () => {
    if (!lecture || submitting) return;

    const confirmed = await notification.confirm({
      title: "Unpublish lecture?",
      text: "Moving this lecture back to Draft unlocks course, subject, batch, and video editing.",
      confirmText: "Unpublish",
      cancelText: "Cancel",
      icon: "warning",
      confirmButtonColor: "#d97706",
    });

    if (!confirmed) return;

    setSubmitting(true);
    try {
      const updated = await unpublishLecture(lecture.id);
      setLecture(updated);
      notification.success("Lecture unpublished. Core fields are now editable.");
    } catch (err) {
      notification.error(getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="lec-page">
      <Breadcrumb currentPage="Edit Lecture" />

      <header className="lec-header">
        <div className="lec-title-group">
          <span className="lec-header-icon" aria-hidden="true">
            <FiEdit2 />
          </span>
          <div>
            <h1>Edit Lecture</h1>
            <p>
              Update lecture details or, for Draft lectures, change academic
              mapping and video selection.
            </p>
          </div>
        </div>

        <div className="lec-header-actions">
          {lecture && canUnpublishLecture(lecture, user) && (
            <button
              type="button"
              className="lec-btn lec-btn-warning"
              onClick={handleUnpublish}
              disabled={submitting}
            >
              <FiRotateCcw aria-hidden="true" />
              Unpublish to Edit Video
            </button>
          )}

          <Link
            to={lecture ? `${basePath}/${lecture.id}` : basePath}
            className="lec-btn lec-btn-secondary"
          >
            <FiArrowLeft aria-hidden="true" />
            Back
          </Link>
        </div>
      </header>

      {loading ? (
        <section className="lec-card">
          <div className="lec-state" role="status">
            <FiRefreshCw size={24} className="lec-spin" aria-hidden="true" />
            <p>Loading lecture...</p>
          </div>
        </section>
      ) : error || !lecture ? (
        <section className="lec-card">
          <div className="lec-state" role="alert">
            <h3>Unable to load lecture</h3>
            <p>{error || "Lecture not found."}</p>
            <Link to={basePath} className="lec-btn lec-btn-secondary">
              Return to Library
            </Link>
          </div>
        </section>
      ) : lecture.status !== "Archived" && !canEditLecture(lecture, user) ? (
        <section className="lec-card">
          <div className="lec-state" role="alert">
            <h3>Access denied</h3>
            <p>You do not have permission to edit this lecture.</p>
            <Link
              to={`${basePath}/${lecture.id}`}
              className="lec-btn lec-btn-secondary"
            >
              View Lecture
            </Link>
          </div>
        </section>
      ) : (
        <LectureForm
          key={`${lecture.id}-${lecture.status}`}
          mode="edit"
          initialLecture={lecture}
          isAdmin={user?.role === "admin"}
          submitting={submitting}
          onSubmit={handleUpdate}
          onCancel={() => navigate(`${basePath}/${lecture.id}`)}
        />
      )}
    </div>
  );
};

export default EditLecture;
