import { memo } from "react";
import { FiArrowRight, FiCalendar, FiClock, FiVideo } from "react-icons/fi";
import { useNavigate } from "react-router-dom";

const formatClassTime = (value) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
};

const TodaysClasses = ({ classes = [], error = "" }) => {
  const navigate = useNavigate();

  return (
    <section className="dashboard-panel">
      <div className="panel-header">
        <div>
          <h3>Today's Classes</h3>
          <p>Scheduled live classes for today</p>
        </div>

        <button
          type="button"
          className="panel-link-button"
          onClick={() => navigate("/admin/live-classes")}
        >
          View all <FiArrowRight />
        </button>
      </div>

      {error ? (
        <div className="dashboard-empty-state compact">
          <div className="empty-state-icon">
            <FiCalendar />
          </div>
          <strong>Unable to load classes</strong>
          <span>{error}</span>
        </div>
      ) : classes.length === 0 ? (
        <div className="dashboard-empty-state compact">
          <div className="empty-state-icon">
            <FiClock />
          </div>

          <strong>No classes scheduled</strong>

          <span>
            Live classes scheduled for today will appear here.
          </span>
        </div>
      ) : (
        <ul className="db-exams">
          {classes.map((item) => {
            const isLive = item.status === "Live";
            const startLabel = formatClassTime(item.scheduledStartAt);
            const endLabel = formatClassTime(item.scheduledEndAt);
            const meta = [
              item.courseName,
              item.batchName,
              item.facultyName,
              startLabel && endLabel ? `${startLabel} – ${endLabel}` : startLabel,
            ]
              .filter(Boolean)
              .join(" · ");

            return (
              <li
                key={item.id}
                className={isLive ? "is-live" : ""}
              >
                <div>
                  <strong>{item.title}</strong>
                  <small>{meta || "Scheduled today"}</small>
                </div>

                {isLive ? (
                  <span className="db-live">
                    <i /> LIVE
                  </span>
                ) : (
                  <span className="db-soon">
                    <FiVideo /> {item.status || "Scheduled"}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

export default memo(TodaysClasses);
