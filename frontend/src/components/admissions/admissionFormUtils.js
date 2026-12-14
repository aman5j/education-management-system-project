export const ADMISSION_PAYMENT_MODES = Object.freeze([
  "Cash",
  "UPI",
  "Card",
  "Bank Transfer",
]);

export const getLocalTodayDate = (nowInput = new Date()) => {
  const now = new Date(nowInput);
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  return now.toISOString().split("T")[0];
};

export const createAdmissionIdempotencyKey = () => {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `adm-${globalThis.crypto.randomUUID()}`;
  }
  return `adm-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
};

export const calculateAdmissionFormTotals = (form = {}) => {
  const courseFee = Math.max(Number(form.course_fee) || 0, 0);
  const discountValue = Math.max(Number(form.discount_value) || 0, 0);

  let discountAmount = 0;
  if (form.discount_type === "Percentage") {
    discountAmount = (courseFee * Math.min(discountValue, 100)) / 100;
  } else {
    discountAmount = discountValue;
  }
  discountAmount = Math.min(discountAmount, courseFee);

  const taxableAmount = courseFee - discountAmount;

  const gstRate = form.is_gst_taken
    ? Math.max(Number(form.gst_rate) || 0, 0)
    : 0;
  const gstAmount = (taxableAmount * gstRate) / 100;

  const admissionFee = Math.max(Number(form.admission_fee) || 0, 0);
  const calculatedFinalAmount = taxableAmount + gstAmount + admissionFee;
  const finalAmount = Math.floor(Number(calculatedFinalAmount.toFixed(2)));

  const paidAmount = Number(
    Math.max(Number(form.paid_amount) || 0, 0).toFixed(2)
  );
  const remainingAmount = Number(
    Math.max(finalAmount - paidAmount, 0).toFixed(2)
  );

  return {
    courseFee,
    discountAmount,
    taxableAmount,
    gstAmount,
    admissionFee,
    finalAmount,
    paidAmount,
    remainingAmount,
  };
};

export const validateAdmissionForm = (
  form = {},
  calculations,
  { isEditMode = false } = {}
) => {
  if (!form.student_id) return "Please select a student.";
  if (!form.course_id) return "Please select a course.";
  if (!form.batch_id) return "Please select a batch.";
  if (Number(form.course_fee) < 0) return "Course fee cannot be negative.";
  if (Number(form.discount_value) < 0) {
    return "Discount value cannot be negative.";
  }
  if (
    form.discount_type === "Percentage" &&
    Number(form.discount_value) > 100
  ) {
    return "Percentage discount cannot exceed 100%.";
  }
  if (Number(form.gst_rate) < 0) return "GST rate cannot be negative.";
  if (Number(form.admission_fee) < 0) {
    return "Admission fee cannot be negative.";
  }

  if (isEditMode) {
    if (calculations.finalAmount < calculations.paidAmount) {
      return `Final amount cannot be less than already paid amount (₹${calculations.paidAmount.toFixed(
        2
      )}).`;
    }
    return null;
  }

  const rawPaid = form.paid_amount === "" ? 0 : Number(form.paid_amount);
  if (!Number.isFinite(rawPaid) || rawPaid < 0) {
    return "Paid amount cannot be negative.";
  }
  if (rawPaid > 0 && calculations.paidAmount < 0.01) {
    return "Paid amount must be at least ₹0.01.";
  }
  if (calculations.paidAmount > calculations.finalAmount) {
    return "Paid amount cannot be greater than final amount.";
  }

  if (calculations.paidAmount > 0) {
    if (!ADMISSION_PAYMENT_MODES.includes(form.payment_mode)) {
      return "Please select a payment mode.";
    }
    if (!form.payment_date) {
      return "Please select a payment date.";
    }
  }

  return null;
};

export const buildAdmissionSubmitPayload = (
  form = {},
  calculations,
  { isEditMode = false, idempotencyKey = "" } = {}
) => {
  const basePayload = {
    student_id: form.student_id,
    course_id: form.course_id,
    batch_id: form.batch_id,
    course_type: form.course_type,
    course_fee: calculations.courseFee,
    discount_type: form.discount_type,
    discount_value: Number(form.discount_value) || 0,
    is_gst_taken: form.is_gst_taken,
    gst_amount: Number(calculations.gstAmount.toFixed(2)),
    admission_fee: calculations.admissionFee,
    admission_date: form.admission_date,
    referral_source: form.referral_source,
    status: form.status,
    remark: form.remark,
  };

  if (isEditMode) {
    return basePayload;
  }

  return {
    ...basePayload,
    paid_amount: calculations.paidAmount,
    ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}),
    ...(calculations.paidAmount > 0
      ? {
          payment_mode: form.payment_mode,
          payment_date: form.payment_date,
        }
      : {}),
  };
};
