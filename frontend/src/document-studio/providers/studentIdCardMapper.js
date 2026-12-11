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

export const formatStudentIdCardDate = (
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

const formatStudentStatus = (value) => {
  const raw = safeText(value, "");
  if (!raw) return EMPTY_FIELD_PLACEHOLDER;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
};

export const formatStudentIdCardOption = (admission = {}) => {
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
    admissionDate: formatStudentIdCardDate(admission?.admission_date),
  };
};

export const normalizeStudentIdCardPreviewData = ({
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
    warnings.push("Admission record is unavailable.");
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

  // Student fields appropriate for ID Card
  const studentName = buildStudentName(student);
  const rollNo = safeText(student?.rollNo);
  const fatherName = safeText(student?.fatherName);
  const phone = safeText(student?.mobile);
  const studentStatus = formatStudentStatus(student?.status);
  const photo = resolveUrl(student?.profileImage);

  // Admission, Course, Batch
  const admissionDate = formatStudentIdCardDate(admission?.admission_date);
  const admissionStatus = safeText(admission?.status);
  const courseName = safeText(course?.courseTitle);
  const batchName = safeText(batch?.batch_name);

  // Institute branding & contact
  const instituteName = safeText(
    settings?.instituteName || settings?.legalName
  );
  const instituteAddress = safeText(settings?.address);
  const instituteCity = safeText(settings?.city);
  const instituteState = safeText(settings?.state);
  const institutePostalCode = safeText(settings?.postalCode);
  const institutePhone = safeText(settings?.phone);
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

  const values = {
    student: {
      name: studentName,
      rollNo,
      fatherName,
      phone,
      status: studentStatus,
      photo,
    },
    admission: {
      date: admissionDate,
      status: admissionStatus,
    },
    course: {
      name: courseName,
    },
    batch: {
      name: batchName,
    },
    institute: {
      name: instituteName,
      address: instituteAddress,
      city: instituteCity,
      state: instituteState,
      postalCode: institutePostalCode,
      phone: institutePhone,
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
    "{{student.name}}": studentName,
    "{{student.rollNo}}": rollNo,
    "{{student.fatherName}}": fatherName,
    "{{student.phone}}": phone,
    "{{student.status}}": studentStatus,
    "{{student.photo}}": photo,

    "{{admission.date}}": admissionDate,
    "{{admission.status}}": admissionStatus,

    "{{course.name}}": courseName,
    "{{batch.name}}": batchName,

    "{{institute.name}}": instituteName,
    "{{institute.address}}": instituteAddress,
    "{{institute.city}}": instituteCity,
    "{{institute.state}}": instituteState,
    "{{institute.postalCode}}": institutePostalCode,
    "{{institute.phone}}": institutePhone,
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
    relations: {
      hasAdmission: Boolean(admission),
      hasStudent: Boolean(student),
      hasCourse: Boolean(course),
      hasBatch: Boolean(batch),
    },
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

export const createStudentIdCardProvider = ({
  getAdmissionsFn,
  getAdmissionFn,
  getSettingsFn,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const fetchStudentIdCardOptions = async ({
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
        .map(formatStudentIdCardOption)
        .filter((item) => item.id),
      pagination: {
        page: Number(rawPagination.page) || 1,
        limit: Number(rawPagination.limit) || limit,
        total: Number(rawPagination.total) || 0,
        totalPages: Math.max(Number(rawPagination.totalPages) || 1, 1),
      },
    };
  };

  const loadStudentIdCardPreviewData = async (admissionId) => {
    const normalizedId = String(admissionId || "").trim();
    if (!normalizedId) {
      throw new Error("Select an admission record to load Student ID Card data.");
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
        "Unable to load student admission details for ID Card.";
      throw new Error(message);
    }

    const admission = admissionResult.value?.data?.data || null;
    if (!admission) {
      throw new Error("Admission record was not found.");
    }

    const instituteSettings =
      settingsResult.status === "fulfilled" ? settingsResult.value : null;

    const normalized = normalizeStudentIdCardPreviewData({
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
    fetchStudentIdCardOptions,
    loadStudentIdCardPreviewData,
  };
};
