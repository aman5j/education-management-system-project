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

export const formatHallTicketDate = (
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

export const formatHallTicketTime = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (typeof value !== "string") return fallback;

  const trimmed = value.trim();
  if (!trimmed) return fallback;

  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) {
    return trimmed;
  }

  const [hours, minutes] = trimmed.split(":").map(Number);
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 || 12;

  return `${String(hour12).padStart(2, "0")}:${String(minutes).padStart(
    2,
    "0"
  )} ${suffix}`;
};

export const formatHallTicketNumber = (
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

  return Number.isInteger(numeric)
    ? numeric.toLocaleString("en-IN")
    : Number(numeric.toFixed(2)).toLocaleString("en-IN");
};

const defaultResolveAssetUrl = (filePath) => {
  if (typeof filePath !== "string") return "";
  return filePath.trim();
};

const isUsableAssetPath = (filePath) => {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript):/i.test(trimmed)) return false;
  return true;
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

export const formatHallTicketOption = (ticket = {}) => {
  const student = getPopulatedObject(ticket?.student_id);
  const course = getPopulatedObject(ticket?.course_id);

  return {
    id:
      typeof ticket?._id === "string"
        ? ticket._id
        : String(ticket?._id || ""),
    hallTicketNo: safeText(ticket?.hallTicketNo),
    studentName: buildStudentName(student),
    rollNo: safeText(student?.rollNo),
    courseTitle: safeText(course?.courseTitle, ""),
    examDate: formatHallTicketDate(ticket?.examDate),
    status: safeText(ticket?.status, ""),
  };
};

export const normalizeHallTicketPreviewData = ({
  hallTicket = null,
  instituteSettings = null,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const warnings = [];
  const student = getPopulatedObject(hallTicket?.student_id);
  const course = getPopulatedObject(hallTicket?.course_id);
  const exam = getPopulatedObject(hallTicket?.exam_id);
  const settings = getPopulatedObject(instituteSettings);

  if (!hallTicket) {
    warnings.push("Hall ticket record is unavailable.");
  } else {
    if (!student) {
      warnings.push(
        "Linked student record is missing or unavailable for this hall ticket."
      );
    }
    if (!course) {
      warnings.push(
        "Linked course record is missing or unavailable for this hall ticket."
      );
    }
    if (!exam) {
      warnings.push(
        "Linked examination record is missing or unavailable for this hall ticket."
      );
    }
  }

  const resolveUrl = (path) => {
    if (!isUsableAssetPath(path)) return "";
    const resolved = resolveAssetUrlFn(path.trim());
    return typeof resolved === "string" ? resolved.trim() : "";
  };

  // Hall ticket fields
  const hallTicketNo = safeText(hallTicket?.hallTicketNo);
  const hallTicketStatus = safeText(hallTicket?.status);
  const issuedDate = formatHallTicketDate(hallTicket?.createdAt);

  // Student fields (verified Student model fields only)
  const studentName = buildStudentName(student);
  const rollNo = safeText(student?.rollNo);
  const fatherName = safeText(student?.fatherName);
  const studentPhoto = resolveUrl(student?.profileImage);
  const studentSignature = resolveUrl(student?.signature);

  // Course field
  const courseName = safeText(course?.courseTitle);

  // Examination schedule & paper metrics (verified Exam & HallTicket fields only)
  const examDate = formatHallTicketDate(hallTicket?.examDate);
  const reportingTime = formatHallTicketTime(hallTicket?.reportingTime);
  const startTime = formatHallTicketTime(hallTicket?.startTime);
  const endTime = formatHallTicketTime(hallTicket?.endTime);
  const totalQuestions = formatHallTicketNumber(exam?.totalQuestions);
  const totalMarks = formatHallTicketNumber(exam?.totalMarks);
  const marksPerQuestion = formatHallTicketNumber(exam?.marksPerQuestion);

  // Institute branding & contact (verified InstituteSettings fields only)
  const instituteName = safeText(
    settings?.instituteName || settings?.legalName
  );
  const instituteAddress = safeText(settings?.address);
  const institutePhone = safeText(settings?.phone);
  const instituteEmail = safeText(settings?.email);
  const instituteWebsite = safeText(settings?.website);
  const instituteOwnerName = safeText(settings?.ownerName);
  const instituteLogo = resolveUrl(settings?.logoUrl);
  const instituteStamp = resolveUrl(settings?.stampUrl);
  const instituteOwnerSignature = resolveUrl(settings?.ownerSignatureUrl);

  if (student && !studentPhoto) {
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
    hallTicket: {
      number: hallTicketNo,
      status: hallTicketStatus,
      issuedDate,
    },
    student: {
      name: studentName,
      rollNo,
      fatherName,
      photo: studentPhoto,
      signature: studentSignature,
    },
    course: {
      name: courseName,
    },
    exam: {
      date: examDate,
      reportingTime,
      startTime,
      endTime,
      totalQuestions,
      totalMarks,
      marksPerQuestion,
    },
    institute: {
      name: instituteName,
      logo: instituteLogo,
      address: instituteAddress,
      phone: institutePhone,
      email: instituteEmail,
      website: instituteWebsite,
      stamp: instituteStamp,
      ownerName: instituteOwnerName,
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
    "{{hallTicket.number}}": hallTicketNo,
    "{{hallTicket.status}}": hallTicketStatus,
    "{{hallTicket.issuedDate}}": issuedDate,

    "{{student.name}}": studentName,
    "{{student.rollNo}}": rollNo,
    "{{student.fatherName}}": fatherName,
    "{{student.photo}}": studentPhoto,
    "{{student.signature}}": studentSignature,

    "{{course.name}}": courseName,

    "{{exam.date}}": examDate,
    "{{exam.reportingTime}}": reportingTime,
    "{{exam.startTime}}": startTime,
    "{{exam.endTime}}": endTime,
    "{{exam.totalQuestions}}": totalQuestions,
    "{{exam.totalMarks}}": totalMarks,
    "{{exam.marksPerQuestion}}": marksPerQuestion,

    "{{institute.name}}": instituteName,
    "{{institute.logo}}": instituteLogo,
    "{{institute.address}}": instituteAddress,
    "{{institute.phone}}": institutePhone,
    "{{institute.email}}": instituteEmail,
    "{{institute.website}}": instituteWebsite,
    "{{institute.stamp}}": instituteStamp,
    "{{institute.ownerName}}": instituteOwnerName,
    "{{institute.ownerSignature}}": instituteOwnerSignature,

    "{{verification.qr}}": "",
    "{{verification.code}}": PREVIEW_VERIFICATION_CODE,
    "{{verification.url}}": PREVIEW_VERIFICATION_URL,
  };

  return {
    relations: {
      hasHallTicket: Boolean(hallTicket),
      hasStudent: Boolean(student),
      hasCourse: Boolean(course),
      hasExam: Boolean(exam),
    },
    values,
    tokenValues,
    summary: {
      hallTicketNo,
      status: hallTicketStatus,
      studentName,
      rollNo,
      courseTitle: safeText(course?.courseTitle, ""),
      examDate,
      reportingTime,
      startTime,
      endTime,
    },
    warnings,
  };
};

export const createHallTicketProvider = ({
  getHallTicketsFn,
  getHallTicketFn,
  getSettingsFn,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const fetchHallTicketOptions = async ({
    search = "",
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await getHallTicketsFn({
      search: String(search || "").trim(),
      page,
      limit,
      status: "Active",
    });

    const payload = response?.data?.data || {};
    const rawTickets = Array.isArray(payload.hallTickets)
      ? payload.hallTickets
      : [];
    const rawPagination = payload.pagination || {};

    return {
      items: rawTickets
        .map(formatHallTicketOption)
        .filter((item) => item.id && item.status === "Active"),
      pagination: {
        page: Number(rawPagination.page) || 1,
        limit: Number(rawPagination.limit) || limit,
        total: Number(rawPagination.total) || 0,
        totalPages: Math.max(Number(rawPagination.totalPages) || 1, 1),
      },
    };
  };

  const loadHallTicketPreviewData = async (hallTicketId) => {
    const normalizedId = String(hallTicketId || "").trim();
    if (!normalizedId) {
      throw new Error("Select an Active hall ticket to load preview data.");
    }

    const [ticketResult, settingsResult] = await Promise.allSettled([
      getHallTicketFn(normalizedId),
      getSettingsFn(),
    ]);

    if (ticketResult.status === "rejected") {
      const reason = ticketResult.reason;
      const message =
        reason?.response?.data?.message ||
        reason?.message ||
        "Unable to load hall ticket details.";
      throw new Error(message);
    }

    const ticket = ticketResult.value?.data?.data ?? ticketResult.value?.data;
    if (!ticket || typeof ticket !== "object") {
      throw new Error("Hall ticket details were not returned by the server.");
    }

    const settings =
      settingsResult.status === "fulfilled"
        ? settingsResult.value?.data ?? settingsResult.value
        : null;

    const normalized = normalizeHallTicketPreviewData({
      hallTicket: ticket,
      instituteSettings: settings,
      resolveAssetUrlFn,
    });

    if (settingsResult.status === "rejected") {
      normalized.warnings.unshift(
        "Institute settings could not be loaded; institute branding fields use fallback values."
      );
    }

    return normalized;
  };

  return {
    fetchHallTicketOptions,
    loadHallTicketPreviewData,
  };
};
