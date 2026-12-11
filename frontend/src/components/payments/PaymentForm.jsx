import { useEffect, useRef, useState } from "react";
import {
  FiAlertCircle,
  FiCheck,
  FiCreditCard,
  FiHome,
  FiSearch,
  FiSmartphone,
} from "react-icons/fi";

import {
  getAdmissions,
} from "../../services/admissionService";
import { getAssetUrl } from "../../utils/assetUrl";
import notification from "../../utils/notification";
import "./PaymentForm.css";

// Local (India) date. toISOString() raat 12 se 5:30 tak kal ki date deta hai.
const getToday = () => {
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().split("T")[0];
};

const initialForm = {
  admission_id: "",
  amount: "",
  payment_date: getToday(),
  payment_mode: "Cash",
  receipt_no: "",
  status: "Verified",
  notes: "",
};

const RupeeIcon = () => <b aria-hidden="true">₹</b>;

const PAYMENT_MODES = [
  { value: "Cash", icon: RupeeIcon },
  { value: "UPI", icon: FiSmartphone },
  { value: "Card", icon: FiCreditCard },
  { value: "Bank Transfer", icon: FiHome },
];

const money = (value) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const getAdmissionId = (admission) =>
  admission?._id || admission || "";

const getStudentName = (admission) =>
  [
    admission?.student_id?.firstName,
    admission?.student_id?.surname,
  ]
    .filter(Boolean)
    .join(" ") || "Unknown Student";

const getStudentInitials = (admission) => {
  const student = admission?.student_id;

  return [
    student?.firstName?.[0],
    student?.surname?.[0],
  ]
    .filter(Boolean)
    .join("")
    .toUpperCase() || "S";
};

const getAdmissionLabel = (admission) => {
  if (!admission) return "";

  const student = admission.student_id;

  return [
    student?.rollNo,
    getStudentName(admission),
    student?.mobile,
  ]
    .filter(Boolean)
    .join(" - ");
};

const PaymentForm = ({
  initialData = null,
  onSubmit,
  submitting = false,
  submitLabel = "Create Payment",
}) => {
  const [form, setForm] = useState(initialForm);

  const [admissions, setAdmissions] = useState([]);
  const [selectedAdmission, setSelectedAdmission] = useState(
    initialData?.admission_id &&
      typeof initialData.admission_id === "object"
      ? initialData.admission_id
      : null
  );

  const [search, setSearch] = useState(
    initialData?.admission_id &&
      typeof initialData.admission_id === "object"
      ? getAdmissionLabel(initialData.admission_id)
      : ""
  );

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [loadingAdmissions, setLoadingAdmissions] = useState(false);

  const [imageFailed, setImageFailed] = useState(false);

  const wrapperRef = useRef(null);

  // !!!!! INSERTION START: SEARCH ACTIVE ADMISSIONS !!!!!
  useEffect(() => {
    const searchValue = search.trim();

    if (searchValue.length < 2 || selectedAdmission) {
      setAdmissions([]);
      setLoadingAdmissions(false);
      return;
    }

    let active = true;

    // Turant "Searching" dikhao, warna pehle "not found" flash hota hai
    setLoadingAdmissions(true);

    const timer = setTimeout(async () => {
      try {
        const response = await getAdmissions({
          search: searchValue,
          page: 1,
          limit: 10,
          status: "Active",
        });

        if (!active) return;

        const list =
          response?.data?.data?.admissions ??
          response?.data?.admissions ??
          [];

        setAdmissions(Array.isArray(list) ? list : []);
      } catch (error) {
        console.error("Admission search error:", error);

        if (active) {
          setAdmissions([]);
        }
      } finally {
        if (active) {
          setLoadingAdmissions(false);
        }
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, selectedAdmission]);
  // !!!!! INSERTION END: SEARCH ACTIVE ADMISSIONS !!!!!

  // !!!!! INSERTION START: CLOSE ADMISSION SEARCH OUTSIDE CLICK !!!!!
  useEffect(() => {
    const handleOutsideClick = (event) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(event.target)
      ) {
        setDropdownOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);

    return () => {
      document.removeEventListener(
        "mousedown",
        handleOutsideClick
      );
    };
  }, []);
  // !!!!! INSERTION END: CLOSE ADMISSION SEARCH OUTSIDE CLICK !!!!!

  useEffect(() => {
    if (!initialData) {
      setForm(initialForm);
      setSelectedAdmission(null);
      setSearch("");
      return;
    }

    const admission = initialData.admission_id;

    const admissionId = getAdmissionId(admission);

    setForm({
      admission_id: admissionId,
      amount: initialData.amount ?? "",
      payment_date: initialData.payment_date
        ? new Date(initialData.payment_date)
            .toISOString()
            .split("T")[0]
        : getToday(),
      payment_mode: initialData.payment_mode || "Cash",
      receipt_no: initialData.receipt_no || "",
      status: initialData.status || "Verified",
      notes: initialData.notes || "",
    });

    if (admission && typeof admission === "object") {
      setSelectedAdmission(admission);
      setSearch(getAdmissionLabel(admission));
    }
  }, [initialData]);

  const handleAdmissionSearch = (event) => {
    const value = event.target.value;

    setSearch(value);
    setDropdownOpen(true);

    if (selectedAdmission || form.admission_id) {
      setSelectedAdmission(null);

      setForm((previous) => ({
        ...previous,
        admission_id: "",
        amount: "",
      }));
    }
  };

  const handleAdmissionSelect = (admission) => {
    setSelectedAdmission(admission);
    setSearch(getAdmissionLabel(admission));
    setDropdownOpen(false);
    setImageFailed(false);

    setForm((previous) => ({
      ...previous,
      admission_id: admission._id,
      amount: "",
    }));
  };

  const clearAdmission = () => {
    setSelectedAdmission(null);
    setSearch("");
    setForm((previous) => ({
      ...previous,
      admission_id: "",
      amount: "",
    }));
  };

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const finalAmount = Number(
    selectedAdmission?.final_amount ||
      initialData?.admission_id?.final_amount ||
      0
  );

  const paidAmount = Number(
    selectedAdmission?.paid_amount ||
      initialData?.admission_id?.paid_amount ||
      0
  );

  // Edit me: is payment ka purana Verified amount paid_amount me pehle se juda hai
  const previousAmount =
    initialData?.status === "Verified" ? Number(initialData.amount || 0) : 0;

  const otherPaid = Math.max(paidAmount - previousAmount, 0);
  const remainingAmount = Math.max(finalAmount - otherPaid, 0);
  const enteredAmount = Number(form.amount) || 0;
  const countsAsPaid = form.status === "Verified";

  const remainingAfterPayment = Math.max(
    remainingAmount - (countsAsPaid ? enteredAmount : 0),
    0
  );

  const paidPercent = finalAmount
    ? Math.min(
        Math.floor(
          ((finalAmount - remainingAfterPayment) / finalAmount) * 100
        ),
        100
      )
    : 0;

  const exceedsDue =
    Boolean(selectedAdmission) &&
    countsAsPaid &&
    enteredAmount > remainingAmount;

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (submitting) return;

    if (!form.admission_id) {
      notification.warning("Please select an admission.");
      return;
    }

    if (!form.payment_date) {
      notification.warning("Please select a payment date.");
      return;
    }

    if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
      notification.warning(
        "Payment amount must be greater than zero."
      );
      return;
    }

    if (exceedsDue) {
      notification.warning(
        `Payment cannot exceed ₹${remainingAmount.toFixed(2)}.`
      );
      return;
    }

    try {
      await onSubmit({
        admission_id: form.admission_id,
        student_id:
          selectedAdmission?.student_id?._id ||
          selectedAdmission?.student_id ||
          initialData?.student_id?._id ||
          initialData?.student_id,
        amount: enteredAmount,
        payment_date: form.payment_date,
        payment_mode: form.payment_mode,
        receipt_no: form.receipt_no,
        status: form.status,
        notes: form.notes,
      });
    } catch {
      // The Add/Edit page owns API error notifications.
    }
  };

  // Edit me student kabhi payment.student_id me aata hai, admission ke andar nahi
  const student = selectedAdmission?.student_id?.firstName
    ? selectedAdmission.student_id
    : initialData?.student_id?.firstName
      ? initialData.student_id
      : selectedAdmission?.student_id;

  const shownAdmission = { ...selectedAdmission, student_id: student };

  return (
    <form className="pf" onSubmit={handleSubmit} noValidate>
      <div className="pf-main">
        {/* 1. STUDENT */}
        <section className="common-card">
          <header className="panel-header">
           
            <div>
              <h3>Student</h3>
              <p>
                {initialData
                  ? "This payment belongs to the admission below."
                  : "Find the admission you are collecting fee for."}
              </p>
            </div>
          </header>

          <div className="cardbody">
                    {selectedAdmission ? (
            <div className="pf-student">
              <div className="pf-avatar">
                {student?.profileImage && !imageFailed ? (
                  <img
                    src={getAssetUrl(student.profileImage)}
                    alt={getStudentName(shownAdmission)}
                    onError={() => setImageFailed(true)}
                  />
                ) : (
                  getStudentInitials(shownAdmission)
                )}
              </div>

              <div className="pf-student-info">
                <strong>{getStudentName(shownAdmission)}</strong>
                <span>
                  Roll No: {student?.rollNo || "—"} · Mobile:{" "}
                  {student?.mobile || "—"}
                </span>
                <span>
                  {selectedAdmission.course_id?.courseTitle || "—"}
                </span>
              </div>

              {!initialData && (
                <button
                  type="button"
                  className="pf-link"
                  onClick={clearAdmission}
                >
                  Change
                </button>
              )}
            </div>
          ) : initialData ? (
            <p className="pf-note">Admission details are not available.</p>
          ) : (
            <div className="input-search" ref={wrapperRef}>
              {/* <label className="pf-box">  </label> */}
                <FiSearch />
                <input
                  type="text"
                  value={search}
                  onChange={handleAdmissionSearch}
                  onFocus={() => setDropdownOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                    if (event.key === "Escape") setDropdownOpen(false);
                  }}
                  placeholder="Roll number, student name, mobile or course"
                  aria-label="Search admission"
                  autoComplete="off"
                />
            

              {dropdownOpen && (
                <div className="pf-results">
                  {search.trim().length < 2 ? (
                    <div className="pf-message">
                      Type at least 2 characters.
                    </div>
                  ) : loadingAdmissions ? (
                    <div className="pf-message">Searching admissions...</div>
                  ) : admissions.length > 0 ? (
                    admissions.map((admission) => (
                      <button
                        type="button"
                        key={admission._id}
                        className="pf-option"
                        onClick={() => handleAdmissionSelect(admission)}
                      >
                        <span>
                          <strong>{getStudentName(admission)}</strong>
                          <small>
                            {admission.student_id?.rollNo || "No Roll No"} ·{" "}
                            {admission.student_id?.mobile || "No mobile"} ·{" "}
                            {admission.course_id?.courseTitle || "Course"}
                          </small>
                        </span>
                        <b>
                          Due{" "}
                          {money(
                            Math.max(
                              Number(admission.final_amount || 0) -
                                Number(admission.paid_amount || 0),
                              0
                            )
                          )}
                        </b>
                      </button>
                    ))
                  ) : (
                    <div className="pf-message">
                      No active admission found for "{search}".
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {initialData && (
            <p className="pf-note">
              Admission cannot be changed while editing a payment.
            </p>
          )}
          </div>

        </section>

        {/* 2. PAYMENT */}
        <section className="pf-card common-card">
          <header className="panel-header">
            <div>
              <h3>Payment</h3>
              <p>Enter the amount and how it was paid.</p>
            </div>
          </header>

         <div className="cardbody">
           <div className="pf-field">
            <label htmlFor="pf-amount">Amount *</label>
            <div className={`pf-box pf-amount ${exceedsDue ? "error" : ""}`}>
              <b>₹</b>
              <input
                id="pf-amount"
                type="number"
                name="amount"
                value={form.amount}
                onChange={handleChange}
                onWheel={(event) => event.currentTarget.blur()}
                min="0.01"
                step="0.01"
                placeholder="0.00"
              />
            </div>

            {exceedsDue && (
              <small className="pf-error">
                <FiAlertCircle /> Amount is more than the due{" "}
                {money(remainingAmount)}.
              </small>
            )}

            {selectedAdmission && remainingAmount > 0 && (
              <div className="pf-quick">
                <button
                  type="button"
                  className="pf-chip"
                  onClick={() =>
                    setForm((previous) => ({
                      ...previous,
                      amount: remainingAmount.toFixed(2),
                    }))
                  }
                >
                  Full due {money(remainingAmount)}
                </button>
                <button
                  type="button"
                  className="pf-chip"
                  onClick={() =>
                    setForm((previous) => ({
                      ...previous,
                      amount: (remainingAmount / 2).toFixed(2),
                    }))
                  }
                >
                  Half {money(remainingAmount / 2)}
                </button>
              </div>
            )}
          </div>

          <fieldset className="pf-field">
            <legend>Payment mode *</legend>
            <div className="pf-modes">
              {PAYMENT_MODES.map(({ value, icon: Icon }) => (
                <label
                  key={value}
                  className={form.payment_mode === value ? "active" : ""}
                >
                  <input
                    type="radio"
                    name="payment_mode"
                    value={value}
                    checked={form.payment_mode === value}
                    onChange={handleChange}
                  />
                  <Icon />
                  {value}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="pf-two">
            <div className="input-felid">
              <label htmlFor="pf-date">Payment date *</label>
              <input
                id="pf-date"
                type="date"
                name="payment_date"
                value={form.payment_date}
                onChange={handleChange}
              />
            </div>

            <div className="input-felid">
              <label htmlFor="pf-status">Status</label>
              <select
                id="pf-status"
                name="status"
                value={form.status}
                onChange={handleChange}
              >
                <option value="Verified">Verified</option>
                <option value="Pending">Pending</option>
                <option value="Failed">Failed</option>
                <option value="Overdue">Overdue</option>
              </select>
            </div>
          </div>

          <div className="input-felid">
            <label htmlFor="pf-receipt">Receipt number</label>
            <input
              id="pf-receipt"
              type="text"
              name="receipt_no"
              value={form.receipt_no}
              onChange={handleChange}
              placeholder="Leave blank to auto-generate"
            />
          </div>


          <div className="input-felid" style={{ marginTop:15 }}>
            <label htmlFor="pf-notes">Notes</label>
            <textarea
              id="pf-notes"
              name="notes"
              value={form.notes}
              onChange={handleChange}
              rows="3"
              placeholder="Transaction ID or any remark (optional)"
            />
          </div>
         </div>

        </section>
      </div>

      {/* SUMMARY */}
      <aside className="pf-side">
        <div className="common-card">
          <div className="panel-header">
            <div>
              <h3>Fee summary</h3>
            </div>
          </div>
              <div className="cardbody">
              <div className="pf-card">
          

          <div className="pf-paying">
            <span>This payment</span>
            <strong>{money(enteredAmount)}</strong>
            <small>
              {form.payment_mode} · {form.status}
            </small>
          </div>

          <dl className="pf-lines">
            <div>
              <dt>Total fee</dt>
              <dd>{money(finalAmount)}</dd>
            </div>
            <div>
              <dt>{initialData ? "Paid by other payments" : "Already paid"}</dt>
              <dd>{money(otherPaid)}</dd>
            </div>
            <div>
              <dt>Current due</dt>
              <dd>{money(remainingAmount)}</dd>
            </div>
            <div className="pf-after">
              <dt>Due after payment</dt>
              <dd>{money(remainingAfterPayment)}</dd>
            </div>
          </dl>

          <div className="pf-bar">
            <i style={{ width: `${paidPercent}%` }} />
          </div>
          <p className="pf-note">{paidPercent}% of fee paid after this</p>

          {!countsAsPaid && (
            <p className="pf-note">
              Only Verified payments reduce the due amount.
            </p>
          )}

        
        </div>
              </div>
        </div>
          <button
            type="submit"
            className="themebtn fullwidth"
            disabled={submitting || exceedsDue}
          >
            
            {submitting ? "Saving..." : submitLabel}
          </button>
      </aside>
    </form>
  );
};

export default PaymentForm;