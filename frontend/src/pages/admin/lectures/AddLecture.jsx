import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { FiArrowLeft, FiPlayCircle } from "react-icons/fi";

import Breadcrumb from "../../../common/Breadcrumb";
import LectureForm from "../../../components/lectures/LectureForm";
import { useAuth } from "../../../context/AuthContext";
import { createLecture } from "../../../services/lectureService";
import {
  buildCreateLecturePayload,
  getLectureBasePath,
} from "../../../utils/lectureUtils";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import "./Lectures.css";

const AddLecture = () => {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const basePath = getLectureBasePath(location.pathname);

  const [submitting, setSubmitting] = useState(false);

  const handleCreate = async (form) => {
    if (submitting) return;
    setSubmitting(true);

    try {
      const payload = buildCreateLecturePayload(form);
      const created = await createLecture(payload);
      notification.success("Lecture saved as Draft.");

      if (created?.id) {
        navigate(`${basePath}/${created.id}`, { replace: true });
      } else {
        navigate(basePath, { replace: true });
      }
    } catch (err) {
      notification.error(getApiErrorMessage(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="lec-page">
      <Breadcrumb currentPage="Add Lecture" />

      <header className="lec-header">
        <div className="lec-title-group">
          <span className="lec-header-icon" aria-hidden="true">
            <FiPlayCircle />
          </span>
          <div>
            <h1>Add Lecture</h1>
            <p>
              Create a new Draft lecture linked to a verified video in your
              institute&apos;s Google Drive Lecture Library.
            </p>
          </div>
        </div>

        <div className="lec-header-actions">
          <Link to={basePath} className="lec-btn lec-btn-secondary">
            <FiArrowLeft aria-hidden="true" />
            Back to Library
          </Link>
        </div>
      </header>

      <LectureForm
        mode="create"
        isAdmin={user?.role === "admin"}
        submitting={submitting}
        onSubmit={handleCreate}
        onCancel={() => navigate(basePath)}
      />
    </div>
  );
};

export default AddLecture;
