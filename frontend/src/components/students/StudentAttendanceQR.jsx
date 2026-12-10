
import { useState } from "react";
import QRCode from "qrcode";
import { FiDownload, FiGrid, FiRefreshCw } from "react-icons/fi";

import "./StudentAttendanceQR.css";

export default function StudentAttendanceQR({ student }) {
  const [qrImage, setQrImage] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const studentName =
    [student?.firstName, student?.surname].filter(Boolean).join(" ") ||
    "Student";

  const generateQR = async () => {
    if (!student?._id) {
      setError("Student ID is missing. Unable to generate QR code.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      // Must match AttendanceQRScanner.jsx format.
      const qrText = `EMS-STUDENT:${student._id}`;

      const image = await QRCode.toDataURL(qrText, {
        width: 360,
        margin: 2,
        errorCorrectionLevel: "H",
      });

      setQrImage(image);
    } catch (generationError) {
      console.error("Student attendance QR generation failed:", generationError);
      setError("Unable to generate the student's QR code. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const downloadQR = () => {
    if (!qrImage || !student?._id) return;

    const link = document.createElement("a");
    link.href = qrImage;
    link.download = `EMS-Student-${student.rollNo || student._id}-Attendance-QR.png`;

    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  return (
    <div className="student-attendance-qr">
      <div className="student-attendance-qr-heading">
        <span className="student-attendance-qr-icon">
          <FiGrid />
        </span>

        <div>
          <h3>Student Attendance QR Code</h3>
          <p>
            Display this QR code to the admin or staff member to record
            your attendance using the EMS QR scanner.
          </p>
        </div>
      </div>

      <div className="student-attendance-qr-details">
        <div>
          <span>Student Name</span>
          <strong>{studentName}</strong>
        </div>

        <div>
          <span>Roll Number</span>
          <strong>{student?.rollNo || "—"}</strong>
        </div>
      </div>

      {!qrImage ? (
        <div className="student-attendance-qr-action">
          <button
            type="button"
            className="student-attendance-qr-button"
            onClick={generateQR}
            disabled={loading}
          >
            {loading ? <FiRefreshCw className="student-qr-spinning" /> : <FiGrid />}
            {loading ? "Generating QR Code..." : "Show QR Code"}
          </button>
        </div>
      ) : (
        <div className="student-attendance-qr-display">
          <img
            src={qrImage}
            alt={`Attendance QR code for ${studentName}`}
          />

          <strong>{studentName}</strong>
          <span>Roll No: {student?.rollNo || "—"}</span>

          <div className="student-attendance-qr-actions">
            <button
              type="button"
              className="student-attendance-qr-button"
              onClick={downloadQR}
            >
              <FiDownload />
              Download QR
            </button>

            <button
              type="button"
              className="student-attendance-qr-secondary"
              onClick={() => setQrImage("")}
            >
              Hide QR
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="student-attendance-qr-error" role="alert">
          {error}
        </p>
      )}

      <p className="student-attendance-qr-note">
        This is your official EMS attendance QR code. Keep it available
        when your institute records attendance.
      </p>
    </div>
  );
}
