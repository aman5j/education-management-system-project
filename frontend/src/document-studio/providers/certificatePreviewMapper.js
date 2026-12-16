export const EMPTY_FIELD_PLACEHOLDER = "—";
export const PREVIEW_VERIFICATION_CODE = "PREVIEW-ONLY";
export const PREVIEW_VERIFICATION_URL =
  "PREVIEW ONLY — Available after official issuance";
export const PREVIEW_VERIFICATION_QR_LABEL =
  "PREVIEW ONLY — NOT A REAL VERIFICATION QR";

const IMAGE_TOKEN_KEYS = [
  "{{institute.logo}}",
  "{{institute.controllerSignature}}",
  "{{institute.ownerSignature}}",
  "{{student.photo}}",
  "{{student.signature}}",
];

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

const isUsableAssetPath = (filePath) => {
  if (typeof filePath !== "string") return false;
  const trimmed = filePath.trim();
  if (!trimmed) return false;
  if (/^(javascript|vbscript):/i.test(trimmed)) return false;
  return true;
};

const defaultResolveAssetUrl = (filePath) => {
  if (!isUsableAssetPath(filePath)) return "";
  return filePath.trim();
};

const unwrapPayload = (response) =>
  response?.data?.data ?? response?.data ?? response ?? null;

export const formatCertificatePreviewDate = (
  value,
  fallback = EMPTY_FIELD_PLACEHOLDER
) => {
  if (!value) return fallback;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return safeText(value, fallback);
  }

  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
};

export const formatEligibleResultOption = (item = {}) => {
  const id = String(item?.resultId || item?._id || item?.id || "").trim();
  const student =
    item?.student && typeof item.student === "object" ? item.student : {};
  const course =
    item?.course && typeof item.course === "object" ? item.course : {};
  const exam = item?.exam && typeof item.exam === "object" ? item.exam : {};
  const result =
    item?.result && typeof item.result === "object" ? item.result : {};

  const percentageNumeric = Number(result.percentage);
  const percentage =
    result.percentage !== undefined &&
    result.percentage !== null &&
    result.percentage !== "" &&
    Number.isFinite(percentageNumeric)
      ? `${percentageNumeric}%`
      : "";

  return {
    id,
    resultId: id,
    studentName: safeText(student.name),
    rollNo: safeText(student.rollNo),
    email: safeText(student.email, ""),
    courseTitle: safeText(course.name, ""),
    courseDuration: safeText(course.duration, ""),
    obtainedMarks:
      result.obtainedMarks !== undefined && result.obtainedMarks !== null
        ? Number(result.obtainedMarks)
        : null,
    totalMarks:
      exam.totalMarks !== undefined && exam.totalMarks !== null
        ? Number(exam.totalMarks)
        : null,
    percentage,
    grade: safeText(result.grade, ""),
    passStatus: safeText(result.passStatus, ""),
    certificateType: safeText(item?.certificateType, ""),
  };
};

export const normalizeCertificatePreviewData = ({
  previewPayload = null,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const payload =
    previewPayload && typeof previewPayload === "object"
      ? previewPayload
      : null;

  if (!payload?.tokenValues || typeof payload.tokenValues !== "object") {
    throw new Error("The server did not return certificate preview values.");
  }

  const warnings = [];
  const rawTokens = payload.tokenValues;
  const values =
    payload.values && typeof payload.values === "object" ? payload.values : {};

  const resolveUrl = (path) => {
    if (!isUsableAssetPath(path)) return "";
    const resolved = resolveAssetUrlFn(path.trim());
    return typeof resolved === "string" ? resolved.trim() : "";
  };

  const tokenValues = {};
  for (const [token, val] of Object.entries(rawTokens)) {
    if (IMAGE_TOKEN_KEYS.includes(token)) {
      tokenValues[token] = resolveUrl(val);
    } else if (token === "{{certificate.issueDate}}") {
      tokenValues[token] = formatCertificatePreviewDate(val, "");
    } else if (val === null || val === undefined) {
      tokenValues[token] = "";
    } else {
      tokenValues[token] = String(val);
    }
  }

  // Ensure all image keys exist on tokenValues as resolved URLs or empty strings.
  for (const imageToken of IMAGE_TOKEN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(tokenValues, imageToken)) {
      tokenValues[imageToken] = "";
    }
  }

  // Map preview-only verification placeholders without issuing official QR/records.
  tokenValues["{{verification.qr}}"] = "";
  tokenValues["{{certificate.qr}}"] = PREVIEW_VERIFICATION_QR_LABEL;
  tokenValues["{{verification.code}}"] = PREVIEW_VERIFICATION_CODE;
  tokenValues["{{verification.url}}"] = PREVIEW_VERIFICATION_URL;
  tokenValues["{{certificate.verificationCode}}"] = PREVIEW_VERIFICATION_CODE;
  tokenValues["{{certificate.verificationUrl}}"] = PREVIEW_VERIFICATION_URL;

  if (!tokenValues["{{student.photo}}"]) {
    warnings.push(
      "Student photo is not uploaded; preview shows a fallback placeholder."
    );
  }

  if (!tokenValues["{{institute.logo}}"]) {
    warnings.push(
      "Institute logo is not configured; preview shows a fallback placeholder."
    );
  }

  const studentName = safeText(
    values?.student?.name || tokenValues["{{student.name}}"]
  );
  const rollNo = safeText(
    values?.student?.rollNo || tokenValues["{{student.rollNo}}"]
  );
  const courseTitle = safeText(
    values?.course?.name || tokenValues["{{course.name}}"],
    ""
  );
  const courseDuration = safeText(
    values?.course?.duration || tokenValues["{{course.duration}}"],
    ""
  );
  const totalMarks = tokenValues["{{result.totalMarks}}"];
  const obtainedMarks = tokenValues["{{result.obtainedMarks}}"];
  const marksDisplay =
    obtainedMarks !== "" && totalMarks !== ""
      ? `${obtainedMarks} / ${totalMarks}`
      : "";
  const rawPercentage = tokenValues["{{result.percentage}}"];
  const percentage = rawPercentage !== "" ? `${rawPercentage}%` : "";
  const grade = safeText(tokenValues["{{result.grade}}"], "");
  const passStatus = safeText(tokenValues["{{result.status}}"], "");
  const certificateNumber = safeText(
    tokenValues["{{certificate.number}}"],
    "PREVIEW-CERTIFICATE"
  );
  const issueDate = formatCertificatePreviewDate(
    values?.certificate?.issueDate || tokenValues["{{certificate.issueDate}}"],
    ""
  );

  return {
    previewOnly: true,
    resultId: String(payload.resultId || ""),
    values,
    tokenValues,
    summary: {
      studentName,
      rollNo,
      courseTitle,
      courseDuration,
      marksDisplay,
      percentage,
      grade,
      passStatus,
      certificateNumber,
      issueDate,
    },
    warnings,
  };
};

export const createCertificatePreviewProvider = ({
  getEligibleResultsFn,
  getPreviewDataFn,
  resolveAssetUrlFn = defaultResolveAssetUrl,
} = {}) => {
  const fetchCertificateOptions = async ({
    search = "",
    page = 1,
    limit = 10,
  } = {}) => {
    const response = await getEligibleResultsFn({
      search: String(search || "").trim(),
      page,
      limit,
    });

    const payload = unwrapPayload(response) || {};
    const rawResults = Array.isArray(payload.results) ? payload.results : [];
    const rawPagination = payload.pagination || {};

    return {
      items: rawResults
        .map(formatEligibleResultOption)
        .filter((item) => item.id),
      pagination: {
        page: Number(rawPagination.page) || 1,
        limit: Number(rawPagination.limit) || limit,
        total: Number(rawPagination.total) || 0,
        totalPages: Math.max(Number(rawPagination.totalPages) || 1, 1),
      },
    };
  };

  const loadCertificatePreviewData = async (resultId) => {
    const normalizedId = String(resultId || "").trim();
    if (!normalizedId) {
      throw new Error("Select an eligible student result to preview.");
    }

    const response = await getPreviewDataFn(normalizedId);
    const payload = unwrapPayload(response);

    return normalizeCertificatePreviewData({
      previewPayload: payload,
      resolveAssetUrlFn,
    });
  };

  return {
    fetchCertificateOptions,
    loadCertificatePreviewData,
  };
};
