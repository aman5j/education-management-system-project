export const EMPTY_FIELD_PLACEHOLDER = "—";
export const PREVIEW_VERIFICATION_CODE = "PREVIEW-ONLY";
export const PREVIEW_VERIFICATION_URL =
  "PREVIEW ONLY — Available after official issuance";
export const PREVIEW_VERIFICATION_QR_LABEL =
  "PREVIEW ONLY — NOT A REAL VERIFICATION QR";

const safeText = (value, fallback = EMPTY_FIELD_PLACEHOLDER) => {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || fallback;
  }

  if (value === null || value === undefined) {
    return fallback;
  }

  const normalized = String(value).trim();
  return normalized || fallback;
};

export const formatPaymentDate = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (!value) return fallback;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
};

export const formatPaymentCurrency = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  return `Rs. ${numeric.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
};

export const formatPaymentNumber = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }

  return numeric.toLocaleString("en-IN");
};

const formatCourseDuration = (course) => {
  if (!course) return EMPTY_FIELD_PLACEHOLDER;

  const amount = Number(course.duration);
  const unit = safeText(course.durationUnit, "");

  if (!Number.isFinite(amount) || amount <= 0) {
    return EMPTY_FIELD_PLACEHOLDER;
  }

  return unit ? `${amount} ${unit}` : String(amount);
};

const defaultResolveAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";
  return filePath.trim();
};

const getPopulatedObject = (value) =>
  value && typeof value === "object" && !Array.isArray(value) ? value : null;

const buildStudentName = (student) => {
  if (!student) return EMPTY_FIELD_PLACEHOLDER;

  const fullName = [student.firstName, student.surname]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");

  return fullName || EMPTY_FIELD_PLACEHOLDER;
};

const resolveRemainingAmount = (admission) => {
  if (!admission) return null;

  if (
    admission.remaining_amount !== undefined &&
    admission.remaining_amount !== null &&
    Number.isFinite(Number(admission.remaining_amount))
  ) {
    return Number(admission.remaining_amount);
  }

  if (
    admission.final_amount !== undefined &&
    admission.final_amount !== null &&
    Number.isFinite(Number(admission.final_amount))
  ) {
    const finalAmount = Number(admission.final_amount);
    const paidAmount = Number(admission.paid_amount || 0);
    return Number(Math.max(finalAmount - paidAmount, 0).toFixed(2));
  }

  return null;
};

export const formatPaymentOption = (payment = {}) => {
  const student = getPopulatedObject(payment?.student_id);
  const admission = getPopulatedObject(payment?.admission_id);
  const course = getPopulatedObject(admission?.course_id);

  return {
    id:
      typeof payment?._id === "string"
        ? payment._id
        : String(payment?._id || ""),
    receiptNo: safeText(payment?.receipt_no),
    studentName: buildStudentName(student),
    rollNo: safeText(student?.rollNo),
    amountFormatted: formatPaymentCurrency(payment?.amount),
    paymentDate: formatPaymentDate(payment?.payment_date),
    paymentMode: safeText(payment?.payment_mode, ""),
    status: safeText(payment?.status, ""),
    courseTitle: safeText(course?.courseTitle, ""),
  };
};

export const normalizePaymentReceiptPreviewData = ({
  payment = null,
  instituteSettings = null,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const warnings = [];
  const student = getPopulatedObject(payment?.student_id);
  const admission = getPopulatedObject(payment?.admission_id);
  const course = getPopulatedObject(admission?.course_id);
  const batch = getPopulatedObject(admission?.batch_id);
  const settings = getPopulatedObject(instituteSettings);

  if (!payment) {
    warnings.push("Payment details are unavailable.");
  } else {
    if (!student) {
      warnings.push(
        "Linked student record is missing or unavailable for this payment."
      );
    }
    if (!admission) {
      warnings.push(
        "Linked admission record is missing or unavailable for this payment."
      );
    }
  }

  const resolveUrl = (path) => {
    if (typeof path !== "string") return "";
    const trimmed = path.trim();
    if (!trimmed) return "";
    return resolveAssetUrlFn(trimmed) || "";
  };

  // Individual payment values (payment.amount is strictly this receipt's amount).
  const receiptNo = safeText(payment?.receipt_no);
  const rawPaymentAmount = Number.isFinite(Number(payment?.amount))
    ? Number(payment.amount)
    : null;
  const paymentAmount = formatPaymentCurrency(rawPaymentAmount);
  const paymentDate = formatPaymentDate(payment?.payment_date);
  const paymentMode = safeText(payment?.payment_mode);
  const paymentStatus = safeText(payment?.status);
  const paymentNotes = safeText(payment?.notes);
  const paymentCreatedAt = formatPaymentDate(payment?.createdAt);

  // Student
  const studentName = buildStudentName(student);
  const firstName = safeText(student?.firstName);
  const surname = safeText(student?.surname);
  const rollNo = safeText(student?.rollNo);
  const fatherName = safeText(student?.fatherName);
  const motherName = safeText(student?.motherName);
  const phone = safeText(student?.mobile);
  const email = safeText(student?.email);
  const photo = resolveUrl(student?.profileImage);

  // Admission financial figures (authoritative cumulative values preserved separately).
  const admissionDate = formatPaymentDate(admission?.admission_date);
  const admissionStatus = safeText(admission?.status);
  const admissionCourseType = safeText(admission?.course_type);
  const courseFee = formatPaymentCurrency(admission?.course_fee);
  const discountType = safeText(admission?.discount_type);
  const discountValue = formatPaymentNumber(admission?.discount_value);
  const gstAmount = formatPaymentCurrency(admission?.gst_amount);
  const admissionFee = formatPaymentCurrency(admission?.admission_fee);
  const rawFinalAmount = Number.isFinite(Number(admission?.final_amount))
    ? Number(admission.final_amount)
    : null;
  const finalAmount = formatPaymentCurrency(rawFinalAmount);
  const rawPaidAmount = Number.isFinite(Number(admission?.paid_amount))
    ? Number(admission.paid_amount)
    : null;
  const paidAmount = formatPaymentCurrency(rawPaidAmount);
  const rawRemainingAmount = resolveRemainingAmount(admission);
  const remainingAmount = formatPaymentCurrency(rawRemainingAmount);

  // Course & Batch
  const courseName = safeText(course?.courseTitle);
  const courseType = safeText(course?.courseType);
  const courseDuration = formatCourseDuration(course);
  const batchName = safeText(batch?.batch_name);
  const batchStatus = safeText(batch?.status);

  // Institute
  const instituteName = safeText(
    settings?.instituteName || settings?.legalName
  );
  const instituteLegalName = safeText(settings?.legalName);
  const instituteRegistrationNumber = safeText(settings?.registrationNumber);
  const instituteAddress = safeText(settings?.address);
  const instituteCity = safeText(settings?.city);
  const instituteState = safeText(settings?.state);
  const institutePostalCode = safeText(settings?.postalCode);
  const instituteCountry = safeText(settings?.country);
  const institutePhone = safeText(settings?.phone);
  const instituteAlternatePhone = safeText(settings?.alternatePhone);
  const instituteEmail = safeText(settings?.email);
  const instituteWebsite = safeText(settings?.website);
  const instituteOwnerName = safeText(settings?.ownerName);
  const instituteLogo = resolveUrl(settings?.logoUrl);
  const instituteStamp = resolveUrl(settings?.stampUrl);
  const instituteOwnerSignature = resolveUrl(settings?.ownerSignatureUrl);

  if (student && !photo) {
    warnings.push(
      "Student photo is not uploaded; preview shows a fallback placeholder."
    );
  }

  if (!instituteLogo) {
    warnings.push(
      "Institute logo is not configured; preview shows a fallback placeholder."
    );
  }

  const raw = {
    paymentAmount: rawPaymentAmount,
    finalAmount: rawFinalAmount,
    paidAmount: rawPaidAmount,
    remainingAmount: rawRemainingAmount,
  };

  const values = {
    payment: {
      receiptNo,
      amount: paymentAmount,
      date: paymentDate,
      mode: paymentMode,
      status: paymentStatus,
      notes: paymentNotes,
      createdAt: paymentCreatedAt,
    },
    student: {
      name: studentName,
      firstName,
      surname,
      rollNo,
      fatherName,
      motherName,
      phone,
      email,
      photo,
    },
    admission: {
      date: admissionDate,
      status: admissionStatus,
      courseType: admissionCourseType,
      courseFee,
      discountType,
      discountValue,
      gstAmount,
      admissionFee,
      finalAmount,
      paidAmount,
      remainingAmount,
    },
    course: {
      name: courseName,
      type: courseType,
      duration: courseDuration,
    },
    batch: {
      name: batchName,
      status: batchStatus,
    },
    institute: {
      name: instituteName,
      legalName: instituteLegalName,
      registrationNumber: instituteRegistrationNumber,
      address: instituteAddress,
      city: instituteCity,
      state: instituteState,
      postalCode: institutePostalCode,
      country: instituteCountry,
      phone: institutePhone,
      alternatePhone: instituteAlternatePhone,
      email: instituteEmail,
      website: instituteWebsite,
      ownerName: instituteOwnerName,
      logo: instituteLogo,
      stamp: instituteStamp,
      ownerSignature: instituteOwnerSignature,
    },
    verification: {
      qr: "",
      qrLabel: PREVIEW_VERIFICATION_QR_LABEL,
      code: PREVIEW_VERIFICATION_CODE,
      url: PREVIEW_VERIFICATION_URL,
    },
  };

  const tokenValues = {
    "{{payment.receiptNo}}": receiptNo,
    "{{payment.amount}}": paymentAmount,
    "{{payment.date}}": paymentDate,
    "{{payment.mode}}": paymentMode,
    "{{payment.status}}": paymentStatus,
    "{{payment.notes}}": paymentNotes,
    "{{payment.createdAt}}": paymentCreatedAt,

    "{{student.name}}": studentName,
    "{{student.firstName}}": firstName,
    "{{student.surname}}": surname,
    "{{student.rollNo}}": rollNo,
    "{{student.fatherName}}": fatherName,
    "{{student.motherName}}": motherName,
    "{{student.phone}}": phone,
    "{{student.email}}": email,
    "{{student.photo}}": photo,

    "{{admission.date}}": admissionDate,
    "{{admission.status}}": admissionStatus,
    "{{admission.courseType}}": admissionCourseType,
    "{{admission.courseFee}}": courseFee,
    "{{admission.discountType}}": discountType,
    "{{admission.discountValue}}": discountValue,
    "{{admission.gstAmount}}": gstAmount,
    "{{admission.admissionFee}}": admissionFee,
    "{{admission.finalAmount}}": finalAmount,
    "{{admission.paidAmount}}": paidAmount,
    "{{admission.remainingAmount}}": remainingAmount,

    "{{course.name}}": courseName,
    "{{course.type}}": courseType,
    "{{course.duration}}": courseDuration,

    "{{batch.name}}": batchName,
    "{{batch.status}}": batchStatus,

    "{{institute.name}}": instituteName,
    "{{institute.legalName}}": instituteLegalName,
    "{{institute.registrationNumber}}": instituteRegistrationNumber,
    "{{institute.address}}": instituteAddress,
    "{{institute.city}}": instituteCity,
    "{{institute.state}}": instituteState,
    "{{institute.postalCode}}": institutePostalCode,
    "{{institute.country}}": instituteCountry,
    "{{institute.phone}}": institutePhone,
    "{{institute.alternatePhone}}": instituteAlternatePhone,
    "{{institute.email}}": instituteEmail,
    "{{institute.website}}": instituteWebsite,
    "{{institute.ownerName}}": instituteOwnerName,
    "{{institute.logo}}": instituteLogo,
    "{{institute.stamp}}": instituteStamp,
    "{{institute.ownerSignature}}": instituteOwnerSignature,

    "{{verification.qr}}": "",
    "{{verification.code}}": PREVIEW_VERIFICATION_CODE,
    "{{verification.url}}": PREVIEW_VERIFICATION_URL,
  };

  return {
    raw,
    relations: {
      hasPayment: Boolean(payment),
      hasStudent: Boolean(student),
      hasAdmission: Boolean(admission),
    },
    values,
    tokenValues,
    summary: {
      receiptNo,
      studentName,
      rollNo,
      amount: paymentAmount,
      paymentDate,
      paymentMode: safeText(payment?.payment_mode, ""),
      paymentStatus: safeText(payment?.status, ""),
      courseTitle: safeText(course?.courseTitle, ""),
    },
    warnings,
  };
};

export const createPaymentReceiptProvider = ({
  getPaymentsFn,
  getPaymentFn,
  getSettingsFn,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const fetchPaymentOptions = async ({
    search = "",
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await getPaymentsFn({
      status: "Verified",
      search: String(search || "").trim(),
      page,
      limit,
      sort: "-payment_date",
    });

    const payload = response?.data?.data || {};
    const rawPayments = Array.isArray(payload.payments)
      ? payload.payments
      : [];
    const rawPagination = payload.pagination || {};

    // Enforce Verified-only selection client-side as defense-in-depth.
    const verifiedItems = rawPayments
      .filter((item) => item && item.status === "Verified")
      .map(formatPaymentOption)
      .filter((item) => item.id);

    return {
      items: verifiedItems,
      pagination: {
        page: Number(rawPagination.page) || 1,
        limit: Number(rawPagination.limit) || limit,
        total: Number(rawPagination.total) || 0,
        totalPages: Math.max(Number(rawPagination.totalPages) || 1, 1),
      },
    };
  };

  const loadPaymentReceiptPreviewData = async (paymentId) => {
    const normalizedId = String(paymentId || "").trim();
    if (!normalizedId) {
      throw new Error("Select a verified payment record to preview.");
    }

    const [paymentResult, settingsResult] = await Promise.allSettled([
      getPaymentFn(normalizedId),
      getSettingsFn(),
    ]);

    if (paymentResult.status === "rejected") {
      const reason = paymentResult.reason;
      const message =
        reason?.response?.data?.message ||
        reason?.message ||
        "Unable to load payment details for preview.";
      throw new Error(message);
    }

    const payment = paymentResult.value?.data?.data || null;
    if (!payment) {
      throw new Error("Payment record was not found.");
    }

    if (payment.status !== "Verified") {
      throw new Error(
        `Only Verified payments can be previewed as receipts. Current status: ${payment.status || "Unknown"}.`
      );
    }

    const instituteSettings =
      settingsResult.status === "fulfilled" ? settingsResult.value : null;

    const normalized = normalizePaymentReceiptPreviewData({
      payment,
      instituteSettings,
      resolveAssetUrlFn,
    });

    if (settingsResult.status === "rejected") {
      normalized.warnings.push(
        "Institute branding settings could not be loaded."
      );
    }

    return normalized;
  };

  return {
    fetchPaymentOptions,
    loadPaymentReceiptPreviewData,
  };
};
