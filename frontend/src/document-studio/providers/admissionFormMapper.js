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
  const rollNo = safeText(student?.rollNo);
  const photo = resolveUrl(student?.profileImage);
  const dateOfBirth = formatAdmissionDate(student?.dob);
  const phone = safeText(student?.mobile);
  const email = safeText(student?.email);

  const instituteName = safeText(
    settings?.instituteName || settings?.legalName
  );
  const instituteLogo = resolveUrl(settings?.logoUrl);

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
      rollNo,
      photo,
      dateOfBirth,
      phone,
      email,
    },
    institute: {
      name: instituteName,
      logo: instituteLogo,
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
    "{{student.rollNo}}": rollNo,
    "{{student.photo}}": photo,
    "{{student.dateOfBirth}}": dateOfBirth,
    "{{student.phone}}": phone,
    "{{student.email}}": email,
    "{{institute.name}}": instituteName,
    "{{institute.logo}}": instituteLogo,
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
      admissionDate: formatAdmissionDate(admission?.admission_date),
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
