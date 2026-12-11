import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import {
  FiAlertCircle,
  FiCamera,
  FiCameraOff,
  FiCheckCircle,
  FiSquare,
  FiXCircle,
} from "react-icons/fi";

import { createAttendance } from "../../services/attendanceService";

import notification, {
  getApiErrorMessage,
} from "../../utils/notification";

const QR_FORMAT = /^EMS-STUDENT:([a-f\d]{24})$/i;
const READER_ID = "attendance-qr-reader";
const COOLDOWN_MS = 4000; // ignore the same QR for a few seconds
const MAX_HISTORY = 6;

const timeNow = () =>
  new Date().toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });

const AttendanceQRScanner = ({
  courseId,
  batchId,
  date,
  onSuccess,
  students = [],
  contextLabel = "",
}) => {
  const scannerRef = useRef(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(false);
  const startingRef = useRef(false);
  const lastScanRef = useRef({ text: "", time: 0 });
  const handlerRef = useRef(null);

  const [scanning, setScanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [facing, setFacing] = useState("environment");
  const [keepScanning, setKeepScanning] = useState(true);

  const [feedback, setFeedback] = useState(null); // {type, text}
  const [history, setHistory] = useState([]);
  const [markedCount, setMarkedCount] = useState(0);

  const ready = Boolean(courseId && batchId && date);

  const nameById = useMemo(
    () =>
      new Map(
        students.map((student) => [
          student._id,
          `${student.firstName || ""} ${student.surname || ""}`.trim() ||
            "Student",
        ])
      ),
    [students]
  );

  /* ---------------- Scanner lifecycle ---------------- */

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;

    if (scanner) {
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
      } catch (stopError) {
        console.warn("Unable to stop QR scanner:", stopError);
      }

      try {
        scanner.clear();
      } catch {
        // Scanner may already have been cleared.
      }
    }

    if (mountedRef.current) {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      const scanner = scannerRef.current;
      scannerRef.current = null;

      if (scanner) {
        const cleanup = async () => {
          try {
            if (scanner.isScanning) {
              await scanner.stop();
            }
          } catch {
            // Camera may already be stopped.
          }

          try {
            scanner.clear();
          } catch {
            // Already cleared.
          }
        };

        void cleanup();
      }
    };
  }, []);

  /* ---------------- Result helpers ---------------- */

  const pushResult = (type, text, title) => {
    setFeedback({ type, text });

    setHistory((previous) =>
      [
        {
          id: `${Date.now()}-${Math.random()}`,
          type,
          title: title || (type === "success" ? "Marked present" : "Not recorded"),
          text,
          time: timeNow(),
        },
        ...previous,
      ].slice(0, MAX_HISTORY)
    );
  };

  /* ---------------- Handle a scanned code ---------------- */

  const handleDecodedQR = useCallback(
    async (decodedText) => {
      if (busyRef.current) return;

      const raw = String(decodedText || "").trim();
      const now = Date.now();

      // The same QR stays in front of the camera for many frames.
      if (
        lastScanRef.current.text === raw &&
        now - lastScanRef.current.time < COOLDOWN_MS
      ) {
        return;
      }

      lastScanRef.current = { text: raw, time: now };
      busyRef.current = true;

      try {
        const match = raw.match(QR_FORMAT);

        if (!match) {
          pushResult(
            "error",
            "This is not an official EMS student QR code.",
            "Invalid QR"
          );
          return;
        }

        if (!ready) {
          pushResult(
            "error",
            "Select a course, batch, and date first.",
            "Not ready"
          );
          return;
        }

        const studentId = match[1];
        const studentName = nameById.get(studentId);

        setFeedback({ type: "info", text: "QR detected. Recording attendance..." });

        try {
          await createAttendance({
            student_id: studentId,
            course_id: courseId,
            batch_id: batchId,
            attendance_date: date,
            status: "Present",
            remarks: "Recorded by QR scan",
          });
        } catch (requestError) {
          if (!mountedRef.current) return;

          pushResult(
            "error",
            getApiErrorMessage(requestError),
            studentName || "Could not record"
          );
          return;
        }

        if (!mountedRef.current) return;

        setMarkedCount((previous) => previous + 1);

        pushResult(
          "success",
          studentName
            ? `${studentName} is marked present.`
            : "Attendance recorded successfully.",
          studentName || "Marked present"
        );

        if (typeof navigator !== "undefined" && navigator.vibrate) {
          navigator.vibrate(120);
        }

        if (!keepScanning) {
          await stopScanner();
        }

        if (mountedRef.current && typeof onSuccess === "function") {
          await onSuccess();
        }
      } finally {
        busyRef.current = false;
      }
    },
    [courseId, batchId, date, ready, nameById, keepScanning, onSuccess, stopScanner]
  );

  // The camera callback is created once, so always call the latest handler
  // (otherwise it would keep using the old course / batch / date).
  useEffect(() => {
    handlerRef.current = handleDecodedQR;
  }, [handleDecodedQR]);

  /* ---------------- Start ---------------- */

  const startScanner = async () => {
    if (startingRef.current || scannerRef.current) return;

    if (!ready) {
      setFeedback({
        type: "error",
        text: "Select a course, batch, and date first.",
      });
      return;
    }

    startingRef.current = true;
    setStarting(true);
    setFeedback(null);

    let scanner;

    try {
      scanner = new Html5Qrcode(READER_ID);
      scannerRef.current = scanner;

      await scanner.start(
        { facingMode: facing },
        {
          fps: 10,
          qrbox: (width, height) => {
            const size = Math.floor(Math.min(width, height) * 0.7);
            return { width: size, height: size };
          },
        },
        (text) => handlerRef.current?.(text),
        () => {
          // Ignore normal camera frames without a QR code.
        }
      );

      if (!mountedRef.current || scannerRef.current !== scanner) {
        try {
          if (scanner.isScanning) await scanner.stop();
        } catch {
          // Ignore cleanup errors.
        }

        try {
          scanner.clear();
        } catch {
          // Already cleared.
        }

        return;
      }

      setScanning(true);
    } catch (requestError) {
      if (scannerRef.current === scanner) {
        scannerRef.current = null;
      }

      try {
        if (scanner?.isScanning) {
          await scanner.stop();
        }
      } catch {
        // Camera may not have started.
      }

      try {
        scanner?.clear();
      } catch {
        // Already cleared.
      }

      if (mountedRef.current) {
        setScanning(false);

        const text =
          "Could not start the camera. Allow camera permission and make sure the page is opened over HTTPS or localhost.";

        setFeedback({ type: "error", text });
        notification.error(text);
      }
    } finally {
      startingRef.current = false;

      if (mountedRef.current) {
        setStarting(false);
      }
    }
  };

  /* ---------------- UI ---------------- */

  const FeedbackIcon =
    feedback?.type === "success"
      ? FiCheckCircle
      : feedback?.type === "error"
        ? FiXCircle
        : FiAlertCircle;

  return (
    <section className="att-card att-qr common-card">
      {/* Header */}
    
        <div className="panel-header">
         

          <div className="aligndiv">
             <span className="att-qr-icon">
            <FiCamera />
          </span>
            <div><h3>Scan QR to mark present</h3>
            <p>Hold a student's ID QR code in front of the camera.</p></div>
          </div>


            {!scanning ? (
          <button
            type="button"
            className="att-save-btn"
            onClick={startScanner}
            disabled={starting || !ready}
          >
            <FiCamera />
            {starting ? "Starting..." : "Start scanner"}
          </button>
        ) : (
          <button
            type="button"
            className="att-stop-btn"
            onClick={stopScanner}
          >
            <FiSquare />
            Stop scanner
          </button>
        )}

        </div>

      
   

        <div className="cardbody">
          {/* Context line */}
      {ready ? (
        <div className="">
         
        </div>
      ) : (
        <div className="att-qr-context">
          <FiAlertCircle />
          <span>Select a course and batch above to enable the scanner.</span>
        </div>
      )}

      {/* Options */}
      <div className="att-qr-options">
        <div className="att-qr-camera" role="group" aria-label="Camera">
          <button
            type="button"
            className={facing === "environment" ? "active" : ""}
            onClick={() => setFacing("environment")}
            disabled={scanning || starting}
          >
            Back Camera
          </button>

          <button
            type="button"
            className={facing === "user" ? "active" : ""}
            onClick={() => setFacing("user")}
            disabled={scanning || starting}
          >
            Front Camera
          </button>
        </div>

        <label className="att-switch">
          <input
            type="checkbox"
            checked={keepScanning}
            onChange={(event) => setKeepScanning(event.target.checked)}
          />
          <span className="att-switch-track" aria-hidden="true" />
          Keep scanning after each student
        </label>
      </div>

      {/* Camera + results */}
      <div className="att-qr-grid">
        <div className="att-qr-stage">
          <div id={READER_ID} className="att-qr-reader" />

          {!scanning && (
            <div className="att-qr-idle">
              <FiCameraOff />
              <strong>Camera is off</strong>
              <span>
                {ready
                  ? "Press “Start scanner” to begin."
                  : "Choose course and batch first."}
              </span>
            </div>
          )}

          {scanning && (
            <span className="att-qr-live">
              <i /> Live
            </span>
          )}
        </div>

        <div className="att-qr-side">
          <div className="att-qr-counter">
            <strong>{markedCount}</strong>
            <span>marked in this session</span>
          </div>

          {feedback && (
            <div
              className={`att-qr-feedback ${feedback.type}`}
              role={feedback.type === "error" ? "alert" : "status"}
            >
              <FeedbackIcon />
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="att-qr-history">
            <h3>Recent scans</h3>

            {history.length === 0 ? (
              <p className="att-qr-history-empty">
                Scanned students will appear here.
              </p>
            ) : (
              <ul>
                {history.map((item) => (
                  <li key={item.id} className={item.type}>
                    {item.type === "success" ? <FiCheckCircle /> : <FiXCircle />}

                    <div>
                      <strong>{item.title}</strong>
                      <small>{item.text}</small>
                    </div>

                    <time>{item.time}</time>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
        </div>
    </section>
  );
};

export default AttendanceQRScanner;