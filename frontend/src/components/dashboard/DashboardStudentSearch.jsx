import { memo, useEffect, useRef, useState } from "react";
import { FiSearch, FiX } from "react-icons/fi";
import { useNavigate } from "react-router-dom";

import dashboardService from "../../services/dashboardService";

const getFullName = (student) =>
  [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
  "Unnamed student";

const getErrorMessage = (reason, fallback) =>
  reason?.response?.data?.message || reason?.message || fallback;

const DashboardStudentSearch = () => {
  const navigate = useNavigate();

  const [studentSearch, setStudentSearch] = useState("");
  const [studentResults, setStudentResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);

  const searchBox = useRef(null);

  // Search the existing students API while the admin types.
  useEffect(() => {
    const query = studentSearch.trim();
    const controller = new AbortController();
    let cancelled = false;

    if (query.length < 2) {
      return () => {
        cancelled = true;
        controller.abort();
      };
    }

    const timer = setTimeout(async () => {
      setSearchLoading(true);
      setSearchError("");

      try {
        const response = await dashboardService.searchStudents(query, {
          signal: controller.signal,
        });

        if (cancelled) return;

        const rows = response.data?.data?.students;
        setStudentResults(Array.isArray(rows) ? rows : []);
      } catch (requestError) {
        if (
          cancelled ||
          requestError?.code === "ERR_CANCELED" ||
          requestError?.name === "CanceledError"
        ) {
          return;
        }

        setStudentResults([]);
        setSearchError(
          getErrorMessage(
            requestError,
            "Unable to search students. Please try again."
          )
        );
      } finally {
        if (!cancelled) setSearchLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [studentSearch]);

  // Close the result list when clicking outside the search box.
  useEffect(() => {
    const onDown = (event) => {
      if (searchBox.current && !searchBox.current.contains(event.target)) {
        setSearchOpen(false);
      }
    };

    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  const openStudentDetails = (student) => {
    if (!student?._id) {
      setSearchError("Unable to open this student. Student ID is missing.");
      return;
    }

    setSearchOpen(false);
    setSearchError("");
    navigate(`/admin/students/${student._id}/details`);
  };

  const clearStudentSearch = () => {
    setStudentSearch("");
    setStudentResults([]);
    setSearchLoading(false);
    setSearchError("");
    setSearchOpen(false);
  };

  const handleSearchChange = (event) => {
    const nextValue = event.target.value;
    setStudentSearch(nextValue);
    setSearchOpen(true);
    setSearchError("");

    if (nextValue.trim().length < 2) {
      setStudentResults([]);
      setSearchLoading(false);
    } else {
      setSearchLoading(true);
    }
  };

  return (
    <div className="db-search" ref={searchBox}>
      <div className="db-search-box">
        <FiSearch />
        <input
          type="search"
          placeholder="Start typing a student's name..."
          value={studentSearch}
          autoComplete="off"
          aria-label="Search students"
          onFocus={() => setSearchOpen(true)}
          onChange={handleSearchChange}
          onKeyDown={(event) => {
            if (event.key === "Escape") setSearchOpen(false);

            if (event.key === "Enter" && studentResults.length > 0) {
              event.preventDefault();
              openStudentDetails(studentResults[0]);
            }
          }}
        />
        {studentSearch && (
          <button
            type="button"
            aria-label="Clear student search"
            title="Clear search"
            onClick={clearStudentSearch}
          >
            <FiX />
          </button>
        )}
      </div>

      {searchOpen && studentSearch.trim().length >= 2 && (
        <div className="db-results" role="listbox" aria-label="Matching students">
          {searchLoading ? (
            <div className="db-result-msg">Searching students...</div>
          ) : searchError ? (
            <div className="db-result-msg db-error" role="alert">
              {searchError}
            </div>
          ) : studentResults.length === 0 ? (
            <div className="db-result-msg">No matching students found.</div>
          ) : (
            studentResults.map((student) => (
              <button
                key={student._id}
                type="button"
                role="option"
                aria-selected="false"
                className="db-result"
                onClick={() => openStudentDetails(student)}
              >
                <i>{(student.firstName || "S").charAt(0).toUpperCase()}</i>
                <span>
                  <strong>{getFullName(student)}</strong>
                  <small>
                    {student.rollNo || "No roll number"}
                    {student.mobile ? ` · ${student.mobile}` : ""}
                  </small>
                </span>
                <em className={student.status === "active" ? "is-active" : ""}>
                  {student.status || ""}
                </em>
              </button>
            ))
          )}
        </div>
      )}

      {searchError && !searchOpen && (
        <p className="db-hint db-error" role="alert">
          {searchError}
        </p>
      )}

      {studentSearch.trim().length > 0 && studentSearch.trim().length < 2 && (
        <p className="db-hint">Enter at least 2 characters to search.</p>
      )}
    </div>
  );
};

export default memo(DashboardStudentSearch);
