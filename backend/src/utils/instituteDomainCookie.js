const COOKIE_NAME = "ems_institute_domain";
const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const cookieOptions = () => {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/api",
    maxAge: COOKIE_MAX_AGE,
  };
};

export const getInstituteDomainCookieName = () =>
  process.env.INSTITUTE_DOMAIN_COOKIE_NAME || COOKIE_NAME;

export const setInstituteDomainCookie = (res, domain) => {
  if (!domain) return;
  res.cookie(getInstituteDomainCookieName(), domain, cookieOptions());
};

export const clearInstituteDomainCookie = (res) => {
  const { maxAge, ...options } = cookieOptions();
  res.clearCookie(getInstituteDomainCookieName(), options);
};
