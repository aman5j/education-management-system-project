
import { Link } from "react-router-dom";
import {
  FiCheckCircle,
  FiClock,
  FiCreditCard,
  FiEdit2,
  FiEye,
  FiFileText,
  FiHome,
  FiInbox,
  FiSmartphone,
  FiTrash2,
  FiXCircle,
} from "react-icons/fi";

import { LuFileDown } from "react-icons/lu";

const money = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const dayLabel = (value) => {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";

  const now = new Date();

  if (date.toDateString() === now.toDateString()) {
    return "Today";
  }

  now.setDate(now.getDate() - 1);

  if (date.toDateString() === now.toDateString()) {
    return "Yesterday";
  }

  return date.toLocaleDateString("en-IN", {
    weekday: "long",
  });
};

const RupeeIcon = () => <b aria-hidden="true">₹</b>;

const getModeIcon = (mode = "") => {
  const text = mode.toLowerCase();

  if (text.includes("upi") || text.includes("online")) {
    return FiSmartphone;
  }

  if (text.includes("card")) return FiCreditCard;

  if (text.includes("bank") || text.includes("transfer")) {
    return FiHome;
  }

  if (text.includes("cheque")) return FiFileText;

  return RupeeIcon;
};

const getStatusIcon = (status = "") => {
  const text = status.toLowerCase();

  if (text === "verified") return FiCheckCircle;

  if (["rejected", "failed", "cancelled"].includes(text)) {
    return FiXCircle;
  }

  return FiClock;
};

const PaymentTable = ({
  payments = [],
  basePath = "/admin",
  canManagePayments = false,
  deletingId = "",
  onDelete,
  onDownloadReceipt,
  issuingPaymentId = "",
  issuanceStepLabel = "",
}) => {
  if (!payments.length) {
    return (
      <div className="plist-empty">
        <FiInbox />
        <strong>No payments found</strong>
        <span>Try another search or add a new payment.</span>
      </div>
    );
  }

  const pageTotal = payments.reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0
  );

  return (
    <div className="common-card">
      {/* <div className="plist-head">
        <div>
          <h2>Payment Records</h2>
          <span>
            Showing {payments.length} payment
            {payments.length > 1 ? "s" : ""}
          </span>
        </div>

        <div className="plist-total">
          <span>All statuses, this page</span>
          <strong>{money(pageTotal)}</strong>
        </div>
      </div> */}

      <div className="common-table-wrapper">
        <table className="common-table">
          <thead>
            <tr>
              <th>Student</th>
              <th>Course</th>
              <th>Receipt</th>
              <th>Mode</th>
              <th className="plist-right">Amount</th>
              <th>Status</th>
              <th className="plist-right">Actions</th>
            </tr>
          </thead>

          <tbody>
            {payments.map((payment) => {
              const student = payment.student_id;
              const admission = payment.admission_id;

              const name =
                [student?.firstName, student?.surname]
                  .filter(Boolean)
                  .join(" ") || "—";

              const initials =
                `${student?.firstName?.charAt(0) || ""}${student?.surname?.charAt(0) || ""
                  }`.toUpperCase() || "?";

              const tone =
                [...name].reduce(
                  (sum, ch) => sum + ch.charCodeAt(0),
                  0
                ) % 5;

              const status = payment.status || "Unknown";
              const ModeIcon = getModeIcon(payment.payment_mode);
              const StatusIcon = getStatusIcon(status);
              const receipt = payment.receipt_no || "—";

              const isDownloading =
                String(issuingPaymentId) === String(payment._id);

              const canDownload =
                status === "Verified";

              return (
                <tr
                  key={payment._id}
                  className={`is-${status.toLowerCase()}`}
                >
                  <td className="plist-main">
                    {/* <div className="plist-student">
                      <span className={`plist-avatar tone-${tone}`}>
                        {initials}
                      </span>

                      <div>
                        <strong>{name}</strong>
                        <small>
                          Roll No: {student?.rollNo || "—"}
                        </small>
                      </div>
                    </div> */}

                    <div class="student-name-cell">
                      
                      <div class="student-avatar-wrapper">
                        <div class="student-avatar student-avatar-placeholder">
                          {initials}
                        </div>
                        
                        </div>
                        <div>
                          <strong>{name}</strong>
                          Roll No: {student?.rollNo || "—"}</div>
                          </div>

                  </td>

                  <td data-label="Course">
                    <span className="plist-course">
                      {admission?.course_id?.courseTitle ||
                        admission?.course_type ||
                        "—"}
                    </span>
                  </td>

                  <td className="whitespacewrap" data-label="Receipt">
                    <div>
                      <span className="plist-receipt">
                        {receipt}
                      </span>

                     
                        {formatDate(payment.payment_date)}
                        {dayLabel(payment.payment_date) &&
                          ` · ${dayLabel(payment.payment_date)}`}
                     
                    </div>
                  </td>

                  <td data-label="Mode">
                    <span className="plist-mode">
                      <ModeIcon />
                      {payment.payment_mode || "—"}
                    </span>
                  </td>

                  <td data-label="Amount" className="plist-right">
                    <strong className="plist-amount">
                      {money(payment.amount)}
                    </strong>
                  </td>

                  <td data-label="Status">
                    <span
                      className={`plist-status ${status.toLowerCase()}`}
                    >
                      <StatusIcon />
                      {status}
                    </span>
                  </td>

                  <td data-label="Actions" className="plist-right">
                    <div className="plist-btns">
                      <Link
                        to={`${basePath}/payments/${payment._id}`}
                        className="view"
                        title="View payment"
                        aria-label={`View payment ${receipt}`}
                      >
                        <FiEye />
                      </Link>

                      {canManagePayments && (
                        <Link
                          to={`${basePath}/payments/${payment._id}/edit`}
                          className="tablebtn pending"
                          title="Edit payment"
                          aria-label={`Edit payment ${receipt}`}
                        >
                          <FiEdit2 /> Edit
                        </Link>
                      )}

                      {canDownload && (
                        <button
                          type="button"
                          className="tablebtn accept"
                          title={
                            isDownloading
                              ? issuanceStepLabel || "Preparing receipt PDF"
                              : "Download Receipt PDF"
                          }
                          aria-label={`Download Receipt PDF for ${receipt}`}
                          disabled={
                            Boolean(issuingPaymentId) ||
                            Boolean(deletingId)
                          }
                          onClick={() =>
                            onDownloadReceipt?.(payment)
                          }
                        >

                          {isDownloading ? (
                            <FiClock className="plist-download-loading" />
                          ) : (
                            <LuFileDown />
                          )}
                          Fees
                        </button>
                      )}

                      {canManagePayments && (
                        <button
                          type="button"
                          className="tablebtn cancle"
                          title="Delete payment"
                          aria-label={`Delete payment ${receipt}`}
                          disabled={Boolean(deletingId)}
                          onClick={() => onDelete?.(payment._id)}
                        >
                          <FiTrash2 /> Delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default PaymentTable;
