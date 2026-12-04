import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  FiAlertCircle,
  FiArrowLeft,
  FiCheck,
  FiMinus,
  FiRefreshCw,
  FiX,
} from "react-icons/fi";

import { getExamResultReview } from "../../../services/examResultService";

import "../../../styles/ExamAnswerSheet.css";


const BACK_PATH = "/admin/exams/update-marks";

const STATE = {
  correct: { label: "Correct Answer", icon: <FiCheck /> },
  incorrect: { label: "Incorrect Answer", icon: <FiX /> },
  unanswered: { label: "Unanswered Answer", icon: <FiMinus /> },
};

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const format = (value) =>
  Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });

const stateOf = (answer) => {
  if (!answer.selectedAnswer) return "unanswered";
  return answer.selectedAnswer === answer.correctAnswer
    ? "correct"
    : "incorrect";
};

const keyOf = (answer) => `${answer.subjectId}-${answer.questionId}`;

export default function ExamAnswerSheet() {
  const { resultId } = useParams();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("all");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await getExamResultReview(resultId);
      setData(unwrap(response));
    } catch (err) {
      setError(
        err?.response?.data?.message ||
          err?.message ||
          "Unable to load this answer sheet."
      );
    } finally {
      setLoading(false);
    }
  }, [resultId]);

  useEffect(() => {
    setData(null);
    setFilter("all");
    load();
  }, [load]);

  if (!data) {
    return (
      <main className="um-page as-page">

        {loading ? (
          <div className="as-loading" aria-label="Loading answer sheet">
            {[1, 2, 3].map((row) => (
              <div key={row} className="um-skeleton as-skeleton" />
            ))}
          </div>
        ) : (
          <div className="um-card um-empty as-loading">
            <FiAlertCircle />
            <h3>Answer sheet not available</h3>
            <p role="alert">{error || "No data was found."}</p>
            <button type="button" className="um-btn um-btn-primary" onClick={load}>
              <FiRefreshCw /> Try again
            </button>
          </div>
        )}
      </main>
    );
  }

  const answers = data.answers || [];

  const counts = answers.reduce(
    (acc, answer) => {
      acc[stateOf(answer)] += 1;
      return acc;
    },
    { correct: 0, incorrect: 0, unanswered: 0 }
  );

  const visible = answers.filter(
    (answer) => filter === "all" || stateOf(answer) === filter
  );

  const name = data.student?.name || "Student";
  const percent = Math.min(100, Math.max(0, Number(data.percentage || 0)));
  const tone =
    data.passStatus === "Pass"
      ? "pass"
      : data.passStatus === "Fail"
        ? "fail"
        : "pending";
  const published = data.resultStatus === "Published";

  const filters = [
    { value: "all", label: "All", count: answers.length },
    ...Object.entries(STATE).map(([value, item]) => ({
      value,
      label: item.label,
      count: counts[value],
    })),
  ];

  const jumpTo = (answer) => {
    document
      .getElementById(`q-${keyOf(answer)}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <main className="um-page as-page">

      

      <div className="page-header">
        <div>
          <h1>Answer Sheet</h1>
        </div>

        <div>
          <button onClick={() => navigate(BACK_PATH)} className="themebtn">
            Back to List
          </button>
        </div>
      </div>

      {error && (
        <p className="as-alert" role="alert">
          <FiAlertCircle /> {error}
        </p>
      )}

           <section className={`asb asb-${tone}`}>
        <div className="asb-cover">
          <span className="asb-tag">Answer Sheet</span>
          <span className={`asb-status ${published ? "is-published" : ""}`}>
            {data.resultStatus || "Draft"}
          </span>
        </div>

        <div className="asb-profile">
          <div className="asb-avatar">
            <span aria-hidden="true">
              {name
                .split(" ")
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0].toUpperCase())
                .join("")}
            </span>

            {data.student?.profileImage && (
              <img
                key={data.student.profileImage}
                src={data.student.profileImage}
                alt={name}
                onError={(event) => {
                  event.currentTarget.style.display = "none";
                }}
              />
            )}
          </div>

          <div className="asb-identity">
            <h1>{name}</h1>
            <ul>
              <li>
                Roll No. <b>{data.student?.rollNo || "—"}</b>
              </li>
              <li>
                Course <b>{data.course || "—"}</b>
              </li>
            </ul>
          </div>

          <span className="asb-result">{data.passStatus || "Pending"}</span>
        </div>

        <dl className="asb-stats">
          <div>
            <dt>Marks obtained</dt>
            <dd>
              {format(data.obtainedMarks)}
              <small> / {format(data.totalMarks)}</small>
            </dd>
          </div>

          <div>
            <dt>Percentage</dt>
            <dd>{format(data.percentage)}%</dd>
            <div className="asb-bar" aria-hidden="true">
              <i style={{ width: `${percent}%` }} />
            </div>
          </div>

          <div>
            <dt>Grade</dt>
            <dd className="asb-grade">{data.grade || "—"}</dd>
          </div>
        </dl>
      </section>

      <div className="student-profile__tabs" role="group" aria-label="Filter questions">
        {filters.map((item) => (
          <button
            key={item.value}
            type="button"
            className={`asi-filter as---${item.value} ${
              filter === item.value ? "active" : ""
            }`}
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
          >
           {item.label} 
            <span>{item.count}</span>
          </button>
        ))}
      </div>

      <div className="as-layout">
        <div className="as-list">
          {visible.length === 0 && (
            <div className="um-card um-empty">
              <h3>No questions here</h3>
              <p>Choose another filter to see more answers.</p>
            </div>
          )}

          {visible.map((answer) => {
            const state = stateOf(answer);
            const options = answer.options || [];

            return (
              <article
                id={`q-${keyOf(answer)}`}
                key={keyOf(answer)}
                className={`common-card as-question as-${state}`}
              >
                <header>
                  <div>
                    <strong>Question {answer.number}</strong>
                    {answer.subjectName && <small>{answer.subjectName}</small>}
                  </div>
                  <span className="as-chip">
                    {STATE[state].icon} {STATE[state].label}
                  </span>
                </header>

                <h2>{answer.questionText}</h2>

                {options.length === 0 ? (
                  <p className="as-text-answer">
                    <b>Student answer:</b>{" "}
                    {answer.selectedAnswer || "Not answered"}
                    <br />
                    <b>Correct answer:</b> {answer.correctAnswer || "—"}
                  </p>
                ) : (
                  <ul>
                    {options.map((option) => {
                      const chosen = option.key === answer.selectedAnswer;
                      const right = option.key === answer.correctAnswer;

                      return (
                        <li
                          key={option.key}
                          className={right ? "right" : chosen ? "wrong" : ""}
                        >
                          <b>{option.key}</b>
                          <span>{option.text}</span>
                          {(chosen || right) && (
                            <em>
                              {right ? <FiCheck /> : <FiX />}
                              {chosen && right
                                ? "Student's answer · Correct"
                                : chosen
                                  ? "Student's answer"
                                  : "Correct answer"}
                            </em>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                <footer>
                  Marks awarded <strong>{format(answer.marksAwarded)}</strong> /{" "}
                  {format(answer.maxMarks)}
                </footer>
              </article>
            );
          })}
        </div>

        {visible.length > 0 && (
          <aside className="um-card as-nav">
            <h3>Jump to question</h3>
            <div>
              {visible.map((answer) => (
                <button
                  key={keyOf(answer)}
                  type="button"
                  className={`as-${stateOf(answer)}`}
                  onClick={() => jumpTo(answer)}
                  aria-label={`Question ${answer.number}, ${STATE[stateOf(answer)].label}`}
                >
                  {answer.number}
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>
    </main>
  );
}