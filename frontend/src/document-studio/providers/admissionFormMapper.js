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

export const formatAdmissionDate = (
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

export const formatAdmissionCurrency = (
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

export const formatAdmissionNumber = (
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

export const formatAdmissionBoolean = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  return value ? "Yes" : "No";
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

export const formatAdmissionOption = (admission = {}) => {
  const student = getPopulatedObject(admission?.student_id);
  const course = getPopulatedObject(admission?.course_id);
  const batch = getPopulatedObject(admission?.batch_id);

  return {
    id:
      typeof admission?._id === "string"
        ? admission._id
        : String(admission?._id || ""),
    studentName: buildStudentName(student),
    rollNo: safeText(student?.rollNo),
    courseTitle: safeText(course?.courseTitle, ""),
    batchName: safeText(batch?.batch_name, ""),
    admissionStatus: safeText(admission?.status, ""),
    admissionDate: formatAdmissionDate(admission?.admission_date),
  };
};

export const normalizeAdmissionPreviewData = ({
  admission = null,
  instituteSettings = null,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const warnings = [];
  const student = getPopulatedObject(admission?.student_id);
  const course = getPopulatedObject(admission?.course_id);
  const batch = getPopulatedObject(admission?.batch_id);
  const settings = getPopulatedObject(instituteSettings);

  if (!admission) {
    warnings.push("Admission details are unavailable.");
  } else if (!student) {
    warnings.push(
      "Linked student record is missing or unavailable for this admission."
    );
  }

  const resolveUrl = (path) => {
    if (typeof path !== "string") return "";
    const trimmed = path.trim();
    if (!trimmed) return "";
    return resolveAssetUrlFn(trimmed) || "";
  };

  const studentName = buildStudentName(student);
  const firstName = safeText(student?.firstName);
  const surname = safeText(student?.surname);
  const rollNo = safeText(student?.rollNo);
  const fatherName = safeText(student?.fatherName);
  const motherName = safeText(student?.motherName);
  const relationship = safeText(student?.relationship);
  const dateOfBirth = formatAdmissionDate(student?.dob);
  const gender = safeText(student?.gender);
  const phone = safeText(student?.mobile);
  const alternatePhone = safeText(student?.alternateMobile);
  const email = safeText(student?.email);
  const address = safeText(student?.address);
  const pincode = safeText(student?.pincode);
  const photo = resolveUrl(student?.profileImage);
  const studentSignature = resolveUrl(student?.signature);

  const admissionDate = formatAdmissionDate(admission?.admission_date);
  const admissionStatus = safeText(admission?.status);
  const admissionCourseType = safeText(admission?.course_type);
  const referralSource = safeText(admission?.referral_source);
  const remark = safeText(admission?.remark);

  const courseName = safeText(course?.courseTitle);
  const courseType = safeText(course?.courseType);
  const courseCategory = safeText(course?.courseCategory);
  const courseDuration = formatCourseDuration(course);
  const courseMrp = formatAdmissionCurrency(course?.mrp);
  const coursePrice = formatAdmissionCurrency(course?.price);

  const batchName = safeText(batch?.batch_name);
  const batchStatus = safeText(batch?.status);
  const batchMaxSeats = formatAdmissionNumber(batch?.max_seats);
  const batchAvailableSeats = formatAdmissionNumber(batch?.available_seats);

  const courseFee = formatAdmissionCurrency(admission?.course_fee);
  const discountType = safeText(admission?.discount_type);
  const discountValue = formatAdmissionNumber(admission?.discount_value);
  const gstApplicable = formatAdmissionBoolean(admission?.is_gst_taken);
  const gstAmount = formatAdmissionCurrency(admission?.gst_amount);
  const admissionFee = formatAdmissionCurrency(admission?.admission_fee);
  const finalAmount = formatAdmissionCurrency(admission?.final_amount);
  const paidAmount = formatAdmissionCurrency(admission?.paid_amount);
  const remainingAmount = formatAdmissionCurrency(
    resolveRemainingAmount(admission)
  );

  const instituteName = safeText(
    settings?.instituteName || settings?.legalName
  );
  const instituteLegalName = safeText(settings?.legalName);
  const instituteRegistrationNumber = safeText(settings?.registrationNumber);
  const instituteDesignation = safeText(settings?.designation);
  const instituteEmail = safeText(settings?.email);
  const institutePhone = safeText(settings?.phone);
  const instituteAlternatePhone = safeText(settings?.alternatePhone);
  const instituteWebsite = safeText(settings?.website);
  const instituteAddress = safeText(settings?.address);
  const instituteCity = safeText(settings?.city);
  const instituteState = safeText(settings?.state);
  const institutePostalCode = safeText(settings?.postalCode);
  const instituteCountry = safeText(settings?.country);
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

  const values = {
    student: {
      name: studentName,
      firstName,
      surname,
      rollNo,
      fatherName,
      motherName,
      relationship,
      dateOfBirth,
      gender,
      phone,
      alternatePhone,
      email,
      address,
      pincode,
      photo,
      signature: studentSignature,
    },
    admission: {
      date: admissionDate,
      status: admissionStatus,
      courseType: admissionCourseType,
      referralSource,
      remark,
    },
    course: {
      name: courseName,
      type: courseType,
      category: courseCategory,
      duration: courseDuration,
      mrp: courseMrp,
      price: coursePrice,
    },
    batch: {
      name: batchName,
      status: batchStatus,
      maxSeats: batchMaxSeats,
      availableSeats: batchAvailableSeats,
    },
    fee: {
      courseFee,
      discountType,
      discountValue,
      gstApplicable,
      gstAmount,
      admissionFee,
      finalAmount,
      paidAmount,
      remainingAmount,
    },
    institute: {
      name: instituteName,
      legalName: instituteLegalName,
      registrationNumber: instituteRegistrationNumber,
      designation: instituteDesignation,
      email: instituteEmail,
      phone: institutePhone,
      alternatePhone: instituteAlternatePhone,
      website: instituteWebsite,
      address: instituteAddress,
      city: instituteCity,
      state: instituteState,
      postalCode: institutePostalCode,
      country: instituteCountry,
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
    "{{student.name}}": studentName,
    "{{student.firstName}}": firstName,
    "{{student.surname}}": surname,
    "{{student.rollNo}}": rollNo,
    "{{student.fatherName}}": fatherName,
    "{{student.motherName}}": motherName,
    "{{student.relationship}}": relationship,
    "{{student.dateOfBirth}}": dateOfBirth,
    "{{student.gender}}": gender,
    "{{student.phone}}": phone,
    "{{student.alternatePhone}}": alternatePhone,
    "{{student.email}}": email,
    "{{student.address}}": address,
    "{{student.pincode}}": pincode,
    "{{student.photo}}": photo,
    "{{student.signature}}": studentSignature,

    "{{admission.date}}": admissionDate,
    "{{admission.status}}": admissionStatus,
    "{{admission.courseType}}": admissionCourseType,
    "{{admission.referralSource}}": referralSource,
    "{{admission.remark}}": remark,

    "{{course.name}}": courseName,
    "{{course.type}}": courseType,
    "{{course.category}}": courseCategory,
    "{{course.duration}}": courseDuration,
    "{{course.mrp}}": courseMrp,
    "{{course.price}}": coursePrice,

    "{{batch.name}}": batchName,
    "{{batch.status}}": batchStatus,
    "{{batch.maxSeats}}": batchMaxSeats,
    "{{batch.availableSeats}}": batchAvailableSeats,

    "{{fee.courseFee}}": courseFee,
    "{{fee.discountType}}": discountType,
    "{{fee.discountValue}}": discountValue,
    "{{fee.gstApplicable}}": gstApplicable,
    "{{fee.gstAmount}}": gstAmount,
    "{{fee.admissionFee}}": admissionFee,
    "{{fee.finalAmount}}": finalAmount,
    "{{fee.paidAmount}}": paidAmount,
    "{{fee.remainingAmount}}": remainingAmount,

    "{{institute.name}}": instituteName,
    "{{institute.legalName}}": instituteLegalName,
    "{{institute.registrationNumber}}": instituteRegistrationNumber,
    "{{institute.designation}}": instituteDesignation,
    "{{institute.email}}": instituteEmail,
    "{{institute.phone}}": institutePhone,
    "{{institute.alternatePhone}}": instituteAlternatePhone,
    "{{institute.website}}": instituteWebsite,
    "{{institute.address}}": instituteAddress,
    "{{institute.city}}": instituteCity,
    "{{institute.state}}": instituteState,
    "{{institute.postalCode}}": institutePostalCode,
    "{{institute.country}}": instituteCountry,
    "{{institute.ownerName}}": instituteOwnerName,
    "{{institute.logo}}": instituteLogo,
    "{{institute.stamp}}": instituteStamp,
    "{{institute.ownerSignature}}": instituteOwnerSignature,

    "{{verification.qr}}": "",
    "{{verification.code}}": PREVIEW_VERIFICATION_CODE,
    "{{verification.url}}": PREVIEW_VERIFICATION_URL,
  };

  return {
    values,
    tokenValues,
    summary: {
      studentName,
      rollNo,
      courseTitle: safeText(course?.courseTitle, ""),
      batchName: safeText(batch?.batch_name, ""),
      admissionStatus: safeText(admission?.status, ""),
      admissionDate,
    },
    warnings,
  };
};

export const createAdmissionFormProvider = ({
  getAdmissionsFn,
  getAdmissionFn,
  getSettingsFn,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const fetchAdmissionOptions = async ({
    search = "",
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await getAdmissionsFn({
      search: String(search || "").trim(),
      page,
      limit,
      sortBy: "admission_date",
      sortOrder: "desc",
    });

    const payload = response?.data?.data || {};
    const rawAdmissions = Array.isArray(payload.admissions)
      ? payload.admissions
      : [];
    const rawPagination = payload.pagination || {};

    return {
      items: rawAdmissions
        .map(formatAdmissionOption)
        .filter((item) => item.id),
      pagination: {
        page: Number(rawPagination.page) || 1,
        limit: Number(rawPagination.limit) || limit,
        total: Number(rawPagination.total) || 0,
        totalPages: Math.max(Number(rawPagination.totalPages) || 1, 1),
      },
    };
  };

  const loadAdmissionPreviewData = async (admissionId) => {
    const normalizedId = String(admissionId || "").trim();
    if (!normalizedId) {
      throw new Error("Select an admission record to preview.");
    }

    const [admissionResult, settingsResult] = await Promise.allSettled([
      getAdmissionFn(normalizedId),
      getSettingsFn(),
    ]);

    if (admissionResult.status === "rejected") {
      const reason = admissionResult.reason;
      const message =
        reason?.response?.data?.message ||
        reason?.message ||
        "Unable to load admission details for preview.";
      throw new Error(message);
    }

    const admission = admissionResult.value?.data?.data || null;
    if (!admission) {
      throw new Error("Admission record was not found.");
    }

    const instituteSettings =
      settingsResult.status === "fulfilled" ? settingsResult.value : null;

    const normalized = normalizeAdmissionPreviewData({
      admission,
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
    fetchAdmissionOptions,
    loadAdmissionPreviewData,
  };
};
