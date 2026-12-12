import {
  useEffect,
  useState,
} from "react";

import {
  Link,
  useLocation,
  useParams,
} from "react-router-dom";


import {
  FiArrowLeft,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEye,
  FiMessageCircle,
  FiShare2,
  FiShield,
} from "react-icons/fi";

import {
  getStudentPaymentHistory,
} from "../../../services/paymentService";

import { downloadPaymentReceiptFromDocumentStudio } from "../../../utils/downloadPaymentReceiptFromDocumentStudio";
import { runOfficialIssuanceAction } from "../../../utils/officialIssuanceUiAction";
import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

import {
  getAssetUrl,
} from "../../../utils/assetUrl";

import "../../../styles/PaymentManagement.css";

const StudentPaymentHistory = () => {
  const { studentId } = useParams();

  const location = useLocation();
  const basePath = location.pathname.startsWith("/staff")
    ? "/staff"
    : "/admin";

  const [student, setStudent] =
    useState(null);

  const [admission, setAdmission] =
    useState(null);

  const [summary, setSummary] =
    useState({
      totalFee: 0,
      totalPaid: 0,
      remainingAmount: 0,
      totalPayments: 0,
    });

  const [payments, setPayments] =
    useState([]);

  const [loading, setLoading] =
    useState(true);

  const [error, setError] =
    useState("");

  const [downloadingPaymentId, setDownloadingPaymentId] =
    useState("");
  const [issuingPaymentId, setIssuingPaymentId] = useState("");
  const [issuanceStepLabel, setIssuanceStepLabel] = useState("");

  useEffect(() => {
    const loadHistory = async () => {
      try {
        setLoading(true);
        setError("");

        const response =
          await getStudentPaymentHistory(
            studentId
          );

        const data =
          response?.data?.data;

        setStudent(
          data?.student || null
        );

        setAdmission(
          data?.admission || null
        );

        setSummary(
          data?.summary || {
            totalFee: 0,
            totalPaid: 0,
            remainingAmount: 0,
            totalPayments: 0,
          }
        );

        setPayments(
          Array.isArray(data?.payments)
            ? data.payments
            : []
        );
      } catch (loadError) {
        console.error(
          "Load student payment history error:",
          loadError
        );

        setError(
          loadError?.response?.data?.message ||
            "Unable to load payment history."
        );
      } finally {
        setLoading(false);
      }
    };

    if (studentId) {
      loadHistory();
    }
  }, [studentId]);

  const getStudentName = () => {
    if (!student) {
      return "-";
    }

    return [
      student.firstName,
      student.surname,
    ]
      .filter(Boolean)
      .join(" ");
  };

  const getCourseName = () => {
    return (
      admission?.course_id?.courseTitle ||
      admission?.course_type ||
      "-"
    );
  };

  const getBatchName = () => {
    return (
      admission?.batch_id?.batch_name ||
      "-"
    );
  };

  const formatDate = (date) => {
    if (!date) {
      return "-";
    }

    return new Date(date).toLocaleDateString(
      "en-IN",
      {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }
    );
  };

  const formatCurrency = (amount) => {
    return `₹${Number(
      amount || 0
    ).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  };

const handleDownloadReceipt = async (payment) => {
  if (!payment?._id || downloadingPaymentId) {
    return;
  }

  if (payment.status !== "Verified") {
    notification.warning(
      "Receipt can only be downloaded for verified payments."
    );

    return;
  }

  try {
    setDownloadingPaymentId(payment._id);

    const result = await downloadPaymentReceiptFromDocumentStudio(payment._id);

    notification.success(
      `Receipt downloaded using "${result.designName}" template.`
    );
    notification.info(
      "Official verification QR issuance is pending; any verification fields show preview-only placeholders."
    );
  } catch (downloadError) {
    notification.error(getApiErrorMessage(downloadError));
  } finally {
    setDownloadingPaymentId("");
  }
};

const handleIssueOfficialReceipt = async (payment) => {
  if (!payment?._id || issuingPaymentId || downloadingPaymentId) {
    return;
  }

  if (payment.status !== "Verified") {
    notification.warning(
      "Official receipt can only be issued for verified payments."
    );
    return;
  }

  try {
    setIssuingPaymentId(payment._id);
    setIssuanceStepLabel("Checking existing PDF");
    await runOfficialIssuanceAction({
      documentType: "paymentReceipt",
      recordOrId: payment._id,
      subjectLabel: payment.receipt_no || "",
      requireConfirmation: false,
      onStepChange: setIssuanceStepLabel,
    });
  } finally {
    setIssuingPaymentId("");
    setIssuanceStepLabel("");
  }
};

// const handleShareReceipt = (payment) => {
//   if (!payment) {
//     return;
//   }

//   /*
//   |--------------------------------------------------------------------------
//   | Only verified payments can be shared
//   |--------------------------------------------------------------------------
//   */

//   if (payment.status !== "Verified") {
//     alert(
//       "Receipt can only be shared for verified payments."
//     );

//     return;
//   }

//   /*
//   |--------------------------------------------------------------------------
//   | Student registered mobile number
//   |--------------------------------------------------------------------------
//   */

//   const rawMobile = String(
//     student?.mobile || ""
//   ).trim();

//   if (!rawMobile) {
//     alert(
//       "Student mobile number is not available."
//     );

//     return;
//   }

//   /*
//   |--------------------------------------------------------------------------
//   | Normalize Indian WhatsApp number
//   |--------------------------------------------------------------------------
//   */

//   let mobile = rawMobile.replace(
//     /\D/g,
//     ""
//   );

//   if (mobile.length === 10) {
//     mobile = `91${mobile}`;
//   }

//   if (mobile.length !== 12) {
//     alert(
//       "Please check the student's mobile number. " +
//       "A valid Indian mobile number must contain 10 digits."
//     );

//     return;
//   }

//   /*
//   |--------------------------------------------------------------------------
//   | Receipt number
//   |--------------------------------------------------------------------------
//   */

//   const receiptNo =
//     payment?.receipt_no ||
//     payment?.receiptNo ||
//     "";

//   if (!receiptNo) {
//     alert(
//       "Receipt number is missing."
//     );

//     return;
//   }

//   /*
//   |--------------------------------------------------------------------------
//   | Fee Slip / Student Portal URL
//   |--------------------------------------------------------------------------
//   |
//   | Replace this URL with your actual student
//   | login / fee slip page before production.
//   |
//   */

//   const feeSlipUrl =
//     "https://www.xyz.com";

//   /*
//   |--------------------------------------------------------------------------
//   | WhatsApp Message
//   |--------------------------------------------------------------------------
//   */

//   const message = [
//     "🏫 IT Learning Institute",
//     "",
//     "🧾 Payment Receipt",
//     "",
//     `👤 Student: ${getStudentName()}`,
//     `🎓 Roll No: ${student?.rollNo || "-"}`,
//     "",
//     `📚 Course: ${getCourseName()}`,
//     `🗓️ Batch: ${getBatchName()}`,
//     "",
//     "💳 Payment Details",
//     "",
//     `🧾 Receipt No: ${receiptNo}`,
//     `💵 Amount: ${formatCurrency(payment?.amount)}`,
//     `📅 Payment Date: ${formatDate(payment?.payment_date)}`,
//     `💳 Payment Mode: ${payment?.payment_mode || "-"}`,
//     `✅ Status: ${payment?.status || "-"}`,
//     "",
//     "📄 Download Receipt:",
//     "To download your fee slip, click the link below and log in with your registered details.",
//     feeSlipUrl,
//     "",
//     "Thank you for choosing",
//     "IT Learning Institute",
//   ].join("\n");

//   /*
//   |--------------------------------------------------------------------------
//   | Open WhatsApp directly for student's registered number
//   |--------------------------------------------------------------------------
//   */

//   const whatsappUrl =
//     `https://wa.me/${mobile}` +
//     `?text=${encodeURIComponent(message)}`;

//   window.open(
//     whatsappUrl,
//     "_blank",
//     "noopener,noreferrer"
//   );
// };

// const handleShareWhatsApp = () => {
//   try {
//     if (!student) {
//       alert("Student information is not available.");
//       return;
//     }

//     if (!payments.length) {
//       alert(
//         "No payment history is available to share."
//       );
//       return;
//     }

//     const studentName = getStudentName();
//     const courseName = getCourseName();
//     const batchName = getBatchName();

//     const paymentLines = payments
//       .map((payment, index) => {
//         return [
//           `${index + 1}. ${payment?.receipt_no || "-"}`,
//           `   Date: ${formatDate(
//             payment?.payment_date
//           )}`,
//           `   Mode: ${
//             payment?.payment_mode || "-"
//           }`,
//           `   Amount: ${formatCurrency(
//             payment?.amount
//           )}`,
//           `   Status: ${
//             payment?.status || "-"
//           }`,
//         ].join("\n");
//       })
//       .join("\n\n");

//     const message = [
//       "🏫 IT Learning Institute",
//       "",
//       "📋 *Student Payment History*",
//       "",
//       `👤 Student: ${studentName}`,
//       `🎓 Roll No: ${student?.rollNo || "-"}`,
//       `📱 Mobile: ${student?.mobile || "-"}`,
//       `📧 Email: ${student?.email || "-"}`,
//       "",
//       `📚 Course: ${courseName}`,
//       `🗓️ Batch: ${batchName}`,
//       `📅 Admission Date: ${formatDate(
//         admission?.admission_date
//       )}`,
//       "",
//       "💰 *Payment Summary*",
//       `Total Course Fee: ${formatCurrency(
//         summary.totalFee
//       )}`,
//       `Total Paid: ${formatCurrency(
//         summary.totalPaid
//       )}`,
//       `Remaining: ${formatCurrency(
//         summary.remainingAmount
//       )}`,
//       `Total Transactions: ${
//         summary.totalPayments || 0
//       }`,
//       "",
//       "💳 *Payment History*",
//       "",
//       paymentLines,
//       "",
//       "Thank you.",
//       "IT Learning Institute",
//     ].join("\n");

//     // const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(
//     //   message
//     // )}`;

//     // Open WhatsApp directly for this student
//     const whatsappUrl =
//       `https://wa.me/${student?.mobile}` +
//       `?text=${encodeURIComponent(message)}`;

//     window.open(
//       whatsappUrl,
//       "_blank",
//       "noopener,noreferrer"
//     );
//   } catch (error) {
//     console.error(
//       "WhatsApp share error:",
//       error
//     );

//     alert(
//       "Unable to prepare WhatsApp payment history."
//     );
//   }
// };


const handleShareReceipt = (payment) => {
  if (!payment) {
    return;
  }

  if (payment.status !== "Verified") {
    alert(
      "Receipt can only be shared for verified payments."
    );
    return;
  }

  const rawMobile = String(
    student?.mobile || ""
  ).trim();

  if (!rawMobile) {
    alert(
      "Student mobile number is not available."
    );
    return;
  }

  let mobile = rawMobile.replace(/\D/g, "");

  if (mobile.length === 10) {
    mobile = `91${mobile}`;
  }

  if (mobile.length !== 12) {
    alert(
      "Please check the student's mobile number. " +
      "A valid Indian mobile number must contain 10 digits."
    );
    return;
  }

  const receiptNo =
    payment?.receipt_no ||
    payment?.receiptNo ||
    "";

  if (!receiptNo) {
    alert("Receipt number is missing.");
    return;
  }

  /*
  |--------------------------------------------------------------------------
  | Unicode emoji characters
  |--------------------------------------------------------------------------
  | Using code points avoids emoji/source-encoding problems
  | with some desktop WhatsApp clients.
  |--------------------------------------------------------------------------
  */

  const EMOJI = {
    institute: String.fromCodePoint(0x1F3EB), // 🏫
    receipt: String.fromCodePoint(0x1F9FE),   // 🧾
    student: String.fromCodePoint(0x1F464),   // 👤
    graduation: String.fromCodePoint(0x1F393), // 🎓
    course: String.fromCodePoint(0x1F4DA),    // 📚
    calendar: String.fromCodePoint(0x1F5D3),  // 🗓️
    payment: String.fromCodePoint(0x1F4B3),   // 💳
    money: String.fromCodePoint(0x1F4B5),     // 💵
    date: String.fromCodePoint(0x1F4C5),      // 📅
    check: String.fromCodePoint(0x2705),      // ✅
    document: String.fromCodePoint(0x1F4C4),  // 📄
  };

  const feeSlipUrl =
    "https://www.xyz.com";

  const message = [
    `${EMOJI.institute} IT Learning Institute`,
    "",
    `${EMOJI.receipt} Payment Receipt`,
    "",
    `${EMOJI.student} Student: ${getStudentName()}`,
    `${EMOJI.graduation} Roll No: ${student?.rollNo || "-"}`,
    "",
    `${EMOJI.course} Course: ${getCourseName()}`,
    `${EMOJI.calendar} Batch: ${getBatchName()}`,
    "",
    `${EMOJI.payment} Payment Details`,
    "",
    `${EMOJI.receipt} Receipt No: ${receiptNo}`,
    `${EMOJI.money} Amount: ${formatCurrency(payment?.amount)}`,
    `${EMOJI.date} Payment Date: ${formatDate(payment?.payment_date)}`,
    `${EMOJI.payment} Payment Mode: ${payment?.payment_mode || "-"}`,
    `${EMOJI.check} Status: ${payment?.status || "-"}`,
    "",
    `${EMOJI.document} Download Receipt:`,
    "To download your fee slip, click the link below and log in with your registered details.",
    feeSlipUrl,
    "",
    "Thank you for choosing",
    "IT Learning Institute",
  ].join("\n");

  const encodedMessage =
    encodeURIComponent(message);

  /*
  |--------------------------------------------------------------------------
  | Desktop vs Mobile WhatsApp
  |--------------------------------------------------------------------------
  */

  const isDesktop =
    !/Android|iPhone|iPad|iPod|Windows Phone/i.test(
      navigator.userAgent
    );

  const whatsappUrl = isDesktop
    ? `https://web.whatsapp.com/send?phone=${mobile}&text=${encodedMessage}`
    : `https://wa.me/${mobile}?text=${encodedMessage}`;

  window.open(
    whatsappUrl,
    "_blank",
    "noopener,noreferrer"
  );
};


// const handleShareWhatsApp = () => {
//   try {
//     if (!student) {
//       alert("Student information is not available.");
//       return;
//     }

//     if (!payments.length) {
//       alert(
//         "No payment history is available to share."
//       );
//       return;
//     }

//     // Get student's own mobile number
//     const rawMobile = String(
//       student?.mobile || ""
//     ).trim();

//     if (!rawMobile) {
//       alert(
//         "Student mobile number is not available."
//       );
//       return;
//     }

//     // Keep only digits
//     let mobile = rawMobile.replace(/\D/g, "");

//     /*
//      * India WhatsApp numbers should contain
//      * country code 91.
//      *
//      * Example:
//      * 9876543210
//      * becomes
//      * 919876543210
//      */

//     if (mobile.length === 10) {
//       mobile = `91${mobile}`;
//     }

//     if (mobile.length !== 12) {
//       alert(
//         "Please check the student's mobile number. " +
//         "A valid Indian mobile number must contain 10 digits."
//       );
//       return;
//     }

//     const studentName = getStudentName();
//     const courseName = getCourseName();
//     const batchName = getBatchName();

//     const paymentLines = payments
//       .map((payment, index) => {
//         return [
//           `${index + 1}. ${
//             payment?.receipt_no || "-"
//           }`,
//           `   Date: ${formatDate(
//             payment?.payment_date
//           )}`,
//           `   Mode: ${
//             payment?.payment_mode || "-"
//           }`,
//           `   Amount: ${formatCurrency(
//             payment?.amount
//           )}`,
//           `   Status: ${
//             payment?.status || "-"
//           }`,
//         ].join("\n");
//       })
//       .join("\n\n");

//     const message = [
//       "🏫 IT Learning Institute",
//       "",
//       "📋 *Student Payment History*",
//       "",
//       `👤 Student: ${studentName}`,
//       `🎓 Roll No: ${student?.rollNo || "-"}`,
//       `📱 Mobile: ${student?.mobile || "-"}`,
//       "",
//       `📚 Course: ${courseName}`,
//       `🗓️ Batch: ${batchName}`,
//       `📅 Admission Date: ${formatDate(
//         admission?.admission_date
//       )}`,
//       "",
//       "💰 *Payment Summary*",
//       `Total Course Fee: ${formatCurrency(
//         summary.totalFee
//       )}`,
//       `Total Paid: ${formatCurrency(
//         summary.totalPaid
//       )}`,
//       `Remaining: ${formatCurrency(
//         summary.remainingAmount
//       )}`,
//       `Total Transactions: ${
//         summary.totalPayments || 0
//       }`,
//       "",
//       "💳 *Payment History*",
//       "",
//       paymentLines,
//       "",
//       "Thank you.",
//       "IT Learning Institute",
//     ].join("\n");

//     // Open WhatsApp directly for this student
//     const whatsappUrl =
//       `https://wa.me/${student?.mobile}` +
//       `?text=${encodeURIComponent(message)}`;

//     //  const whatsappUrl = isDesktop
//     // ? `https://web.whatsapp.com/send?phone=${mobile}&text=${encodedMessage}`
//     // : `https://wa.me/${mobile}?text=${encodedMessage}`;

//     window.open(
//       whatsappUrl,
//       "_blank",
//       "noopener,noreferrer"
//     );
//   } catch (error) {
//     console.error(
//       "WhatsApp share error:",
//       error
//     );

//     alert(
//       "Unable to prepare WhatsApp payment history."
//     );
//   }
// };

const handleShareWhatsApp = () => {
  try {
    if (!student) {
      alert("Student information is not available.");
      return;
    }

    if (!payments.length) {
      alert(
        "No payment history is available to share."
      );
      return;
    }

    // Get student's own mobile number
    const rawMobile = String(
      student?.mobile || ""
    ).trim();

    if (!rawMobile) {
      alert(
        "Student mobile number is not available."
      );
      return;
    }

    // Keep only digits
    let mobile = rawMobile.replace(/\D/g, "");

    // Add India country code
    if (mobile.length === 10) {
      mobile = `91${mobile}`;
    }

    if (mobile.length !== 12) {
      alert(
        "Please check the student's mobile number. " +
        "A valid Indian mobile number must contain 10 digits."
      );
      return;
    }

    const studentName = getStudentName();
    const courseName = getCourseName();
    const batchName = getBatchName();

    /*
    |--------------------------------------------------------------------------
    | Unicode emoji characters
    |--------------------------------------------------------------------------
    | Same approach used in handleShareReceipt.
    | This prevents emoji encoding problems on WhatsApp Desktop.
    |--------------------------------------------------------------------------
    */

    const EMOJI = {
      institute: String.fromCodePoint(0x1F3EB),   // 🏫
      history: String.fromCodePoint(0x1F4CB),     // 📋
      student: String.fromCodePoint(0x1F464),     // 👤
      graduation: String.fromCodePoint(0x1F393),  // 🎓
      mobile: String.fromCodePoint(0x1F4F1),      // 📱
      course: String.fromCodePoint(0x1F4DA),      // 📚
      calendar: String.fromCodePoint(0x1F5D3),    // 🗓️
      date: String.fromCodePoint(0x1F4C5),        // 📅
      money: String.fromCodePoint(0x1F4B0),       // 💰
      payment: String.fromCodePoint(0x1F4B3),     // 💳
    };

    /*
    |--------------------------------------------------------------------------
    | Payment history rows
    |--------------------------------------------------------------------------
    */

    const paymentLines = payments
      .map((payment, index) => {
        return [
          `${index + 1}. ${
            payment?.receipt_no || "-"
          }`,
          `   Date: ${formatDate(
            payment?.payment_date
          )}`,
          `   Mode: ${
            payment?.payment_mode || "-"
          }`,
          `   Amount: ${formatCurrency(
            payment?.amount
          )}`,
          `   Status: ${
            payment?.status || "-"
          }`,
        ].join("\n");
      })
      .join("\n\n");

    /*
    |--------------------------------------------------------------------------
    | WhatsApp Message
    |--------------------------------------------------------------------------
    */

    const message = [
      `${EMOJI.institute} IT Learning Institute`,
      "",
      `${EMOJI.history} *Student Payment History*`,
      "",
      `${EMOJI.student} Student: ${studentName}`,
      `${EMOJI.graduation} Roll No: ${
        student?.rollNo || "-"
      }`,
      `${EMOJI.mobile} Mobile: ${
        student?.mobile || "-"
      }`,
      "",
      `${EMOJI.course} Course: ${courseName}`,
      `${EMOJI.calendar} Batch: ${batchName}`,
      `${EMOJI.date} Admission Date: ${formatDate(
        admission?.admission_date
      )}`,
      "",
      `${EMOJI.money} *Payment Summary*`,
      `Total Course Fee: ${formatCurrency(
        summary.totalFee
      )}`,
      `Total Paid: ${formatCurrency(
        summary.totalPaid
      )}`,
      `Remaining: ${formatCurrency(
        summary.remainingAmount
      )}`,
      `Total Transactions: ${
        summary.totalPayments || 0
      }`,
      "",
      `${EMOJI.payment} *Payment History*`,
      "",
      paymentLines,
      "",
      "Thank you.",
      "IT Learning Institute",
    ].join("\n");

    /*
    |--------------------------------------------------------------------------
    | Encode complete message
    |--------------------------------------------------------------------------
    */

    const encodedMessage =
      encodeURIComponent(message);

    /*
    |--------------------------------------------------------------------------
    | Desktop vs Mobile WhatsApp
    |--------------------------------------------------------------------------
    */

    const isDesktop =
      !/Android|iPhone|iPad|iPod|Windows Phone/i.test(
        navigator.userAgent
      );

    const whatsappUrl = isDesktop
      ? `https://web.whatsapp.com/send?phone=${mobile}&text=${encodedMessage}`
      : `https://wa.me/${mobile}?text=${encodedMessage}`;

    /*
    |--------------------------------------------------------------------------
    | Open WhatsApp
    |--------------------------------------------------------------------------
    */

    window.open(
      whatsappUrl,
      "_blank",
      "noopener,noreferrer"
    );
  } catch (error) {
    console.error(
      "WhatsApp share error:",
      error
    );

    alert(
      "Unable to prepare WhatsApp payment history."
    );
  }
};

  if (loading) {
    return (
      <div className="payment-page">
        <div className="payment-state">
          Loading payment history...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="payment-page">
        <div className="payment-error">
          {error}
        </div>

        <Link
          to={`${basePath}/students`}
          className="payment-secondary-button"
        >
          <FiArrowLeft />
          Back to Students
        </Link>
      </div>
    );
  }

  return (
    <div className="payment-page">
      {/* Header */}

      {/* <div className="payment-page-header">
        <div>
          <div className="payment-back-link">
            <Link to="/admin/students">
              <FiArrowLeft />
              Back to Students
            </Link>
          </div>

          <h1>
            Student Payment History
          </h1>

          <p>
            View all payment transactions
            for this student.
          </p>
        </div>
      </div> */}

      <div className="payment-page-header">
        <div>
          <div className="payment-back-link">
            <Link to="/admin/students">
              <FiArrowLeft />
              Back to Students
            </Link>
          </div>

          <h1>
            Student Payment History
          </h1>

          <p>
            View all payment transactions
            for this student.
          </p>
        </div>

        <div className="student-payment-header-actions">
          <button
            type="button"
            className="student-whatsapp-button"
            onClick={handleShareWhatsApp}
            disabled={!payments.length}
            title="Share payment history on WhatsApp"
          >
            <FiMessageCircle />
            Share on WhatsApp
          </button>
        </div>
      </div>

      {/* Student Card */}

      <div className="payment-card payment-student-card">
        <div className="payment-student-profile">
          <div className="payment-student-image">
            {student?.profileImage ? (
              <img
                src={getAssetUrl(
                  student.profileImage
                )}
                alt={getStudentName()}
              />
            ) : (
              <div className="payment-student-avatar">
                {student?.firstName
                  ?.charAt(0)
                  ?.toUpperCase() || "S"}
              </div>
            )}
          </div>

          <div>
            <h2>
              {getStudentName()}
            </h2>

            <div className="payment-student-meta">
              <span>
                Roll No:{" "}
                <strong>
                  {student?.rollNo || "-"}
                </strong>
              </span>

              <span>
                Mobile:{" "}
                <strong>
                  {student?.mobile || "-"}
                </strong>
              </span>

              <span>
                Email:{" "}
                <strong>
                  {student?.email || "-"}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="payment-admission-info">
          <div>
            <span>Course</span>
            <strong>
              {getCourseName()}
            </strong>
          </div>

          <div>
            <span>Batch</span>
            <strong>
              {getBatchName()}
            </strong>
          </div>

          <div>
            <span>Admission Date</span>
            <strong>
              {formatDate(
                admission?.admission_date
              )}
            </strong>
          </div>
        </div>
      </div>

      {/* Summary */}

      <div className="payment-summary-grid">
        <div className="payment-summary-card">
          <span>
            Total Course Fee
          </span>

          <strong>
            {formatCurrency(
              summary.totalFee
            )}
          </strong>
        </div>

        <div className="payment-summary-card">
          <span>
            Total Paid
          </span>

          <strong>
            {formatCurrency(
              summary.totalPaid
            )}
          </strong>
        </div>

        <div className="payment-summary-card">
          <span>
            Remaining
          </span>

          <strong>
            {formatCurrency(
              summary.remainingAmount
            )}
          </strong>
        </div>

        <div className="payment-summary-card">
          <span>
            Total Transactions
          </span>

          <strong>
            {summary.totalPayments}
          </strong>
        </div>
      </div>

      {/* Payment History */}

      <div className="payment-card">
        <div className="payment-section-header">
          <div>
            <h2>
              Payment History
            </h2>

            <p>
              Complete transaction history
              for this student.
            </p>
          </div>
        </div>

        {payments.length === 0 ? (
          <div className="payment-state">
            No payment transactions found.
          </div>
        ) : (
          <div className="payment-table-wrapper">
            <table className="payment-table">
              <thead>
                <tr>
                  <th>
                    Receipt No.
                  </th>

                  <th>
                    Payment Date
                  </th>

                  <th>
                    Payment Mode
                  </th>

                  <th>
                    Amount
                  </th>

                  <th>
                    Status
                  </th>

                  <th>
                    Actions
                  </th>
                </tr>
              </thead>

              <tbody>
                {payments.map(
                  (payment) => (
                    <tr
                      key={payment._id}
                    >
                      <td>
                        <strong>
                          {
                            payment.receipt_no
                          }
                        </strong>
                      </td>

                      <td>
                        {formatDate(
                          payment.payment_date
                        )}
                      </td>

                      <td>
                        {
                          payment.payment_mode
                        }
                      </td>

                      <td>
                        <strong>
                          {formatCurrency(
                            payment.amount
                          )}
                        </strong>
                      </td>

                      <td>
                        <span
                          className={`payment-status payment-status-${String(
                            payment.status ||
                              ""
                          ).toLowerCase()}`}
                        >
                          {payment.status ===
                          "Verified" ? (
                            <FiCheckCircle />
                          ) : (
                            <FiClock />
                          )}

                          {
                            payment.status
                          }
                        </span>
                      </td>

                      <td>
                        <div className="payment-action-buttons">
                        {/* View Payment */}
                          <Link
                            to={`${basePath}/payments/${payment._id}`}
                            className="payment-action-button"
                            title="View Payment"
                          >
                            <FiEye />
                          </Link>
                        
                          {/* Download Receipt */}
                          {/* {payment.status ===
                            "Verified" && (
                            <button
                              type="button"
                              className="payment-action-button"
                              title="Download Receipt"
                              onClick={() =>
                                    handleDownloadReceipt(payment)
                                }
                            >
                              <FiDownload />
                            </button>
                          )} */}

                          {/* Download Receipt */}
                          {payment.status === "Verified" && (
                            <>
                              <button
                                type="button"
                                className="payment-action-button"
                                disabled={
                                  Boolean(downloadingPaymentId) ||
                                  Boolean(issuingPaymentId)
                                }
                                title={
                                  downloadingPaymentId === payment._id
                                    ? "Preparing Preview Payment Receipt..."
                                    : "Download Preview Receipt PDF"
                                }
                                onClick={() =>
                                  handleDownloadReceipt(payment)
                                }
                              >
                                <FiDownload />
                              </button>

                              <button
                                type="button"
                                className="payment-action-button"
                                disabled={
                                  Boolean(downloadingPaymentId) ||
                                  Boolean(issuingPaymentId)
                                }
                                title={
                                  issuingPaymentId === payment._id
                                    ? issuanceStepLabel || "Preparing PDF..."
                                    : "Download Official Payment Receipt PDF"
                                }
                                onClick={() =>
                                  handleIssueOfficialReceipt(payment)
                                }
                              >
                                <FiShield />
                              </button>

                              {/* Share Receipt */}
                              <button
                                type="button"
                                className="payment-action-button payment-share-receipt"
                                title="Share Receipt"
                                onClick={() =>
                                  handleShareReceipt(payment)
                                }
                              >
                                <FiShare2 />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default StudentPaymentHistory;