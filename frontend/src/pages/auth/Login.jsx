import { useEffect, useState } from "react";
import instituteSettingsService from "../../services/instituteSettingsService";
import { getAssetUrl } from "../../utils/assetUrl";
import { Link, useLocation, useNavigate } from "react-router-dom";
import defaultLogo from "../../assets/logo.png";
import notification from "../../utils/notification";
import {
  FiEye,
  FiEyeOff,
  FiLock,
  FiMail,
  FiShield,
  FiUsers,
  FiBookOpen,
  FiCheck,
  FiAlertCircle,
} from "react-icons/fi";

import { useAuth } from "../../context/AuthContext";
import { getRoleHomePath } from "../../constants/roles";

import "./login.css";

const DEFAULT_INSTITUTE_LOGO = "/Default%20Institute%20logo.png";
const SHARED_FRONTEND_HOST = "education-management-frontend.netlify.app";

const ROLES = [
  {
    value: "admin",
    label: "Admin",
    Icon: FiShield,
    hint: "Manage institute settings, staff and records.",
    placeholder: "admin@institute.com",
  },
  {
    value: "staff",
    label: "Staff",
    Icon: FiUsers,
    hint: "Take attendance, upload marks and message students.",
    placeholder: "staff@institute.com",
  },
  {
    value: "student",
    label: "Student",
    Icon: FiBookOpen,
    hint: "See your timetable, results and fee status.",
    placeholder: "student@institute.com",
  },
];

// Network: Admin, Staff and Student nodes connected to each other and to the institute (coordinates in a 320x320 box)
const POINTS = {
  admin: [160, 10],
  staff: [40, 250],
  student: [280, 250],
  logo: [160, 160],
};

const NODES = [
  { key: "admin", label: "Admin", Icon: FiShield, tone: "#f6b93b", delay: "0s" },
  { key: "staff", label: "Staff", Icon: FiUsers, tone: "#4cc9f0", delay: "1s" },
  { key: "student", label: "Student", Icon: FiBookOpen, tone: "#4fe0b0", delay: "2s" },
];

const LINKS = [
  ["admin", "staff"],
  ["staff", "student"],
  ["student", "admin"],
  ["admin", "logo"],
  ["staff", "logo"],
  ["student", "logo"],
];

const linePath = (a, b) =>
  `M${POINTS[a][0]} ${POINTS[a][1]} L${POINTS[b][0]} ${POINTS[b][1]}`;

// Data "signals" travelling along the links (some both ways)
const PULSES = LINKS.flatMap(([a, b], i) => [
  { id: `${a}-${b}`, d: linePath(a, b), begin: i * 0.55 },
  ...(i < 3 ? [{ id: `${b}-${a}`, d: linePath(b, a), begin: i * 0.55 + 1.5 }] : []),
]);

const TRUST = ["Secure sign-in", "Role-based access", "Real-time records"];

const Login = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const requiresInstituteDomain =
    window.location.hostname.toLowerCase() === SHARED_FRONTEND_HOST;

  const [instituteLogo, setInstituteLogo] = useState("");
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  useEffect(() => {
    let mounted = true;

    const loadInstituteLogo = async () => {
      try {
        const branding = await instituteSettingsService.getPublicBranding();

        if (mounted) {
          setInstituteLogo(branding?.logoUrl || "");
          setLogoLoadFailed(false);
        }
      } catch (err) {
        console.error("Unable to load institute logo:", err);
      }
    };

    const handleLogoUpdated = (event) => {
      setInstituteLogo(event.detail?.logoUrl || "");
      setLogoLoadFailed(false);
    };

    loadInstituteLogo();
    window.addEventListener("ems:institute-logo-updated", handleLogoUpdated);

    return () => {
      mounted = false;
      window.removeEventListener(
        "ems:institute-logo-updated",
        handleLogoUpdated
      );
    };
  }, []);

  const displayedLogo =
    instituteLogo && !logoLoadFailed
      ? getAssetUrl(instituteLogo)
      : DEFAULT_INSTITUTE_LOGO;

  const { login, isAuthenticated, user } = useAuth();

  const [form, setForm] = useState({
    email: "",
    password: "",
    instituteDomain: "",
  });
  const [selectedRole, setSelectedRole] = useState("admin");
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const activeRoleIndex = ROLES.findIndex((r) => r.value === selectedRole);
  const activeRole = ROLES[activeRoleIndex] || ROLES[0];

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(getRoleHomePath(user.role), { replace: true });
    }
  }, [isAuthenticated, user, navigate]);

  const handleChange = (event) => {
    const { name, value } = event.target;
    setForm((previous) => ({ ...previous, [name]: value }));
  };

  const handlePasswordKey = (event) => {
    if (event.getModifierState) {
      setCapsLockOn(event.getModifierState("CapsLock"));
    }
  };

  
  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!form.email.trim() || !form.password) {
      notification.warning(
        "Enter your email and password to continue."
      );
      return;
    }

    if (requiresInstituteDomain && !form.instituteDomain.trim()) {
      notification.warning("Enter your registered institute domain to continue.");
      return;
    }

    setSubmitting(true);

    try {
      const loggedInUser = await login(
        form.email.trim(),
        form.password,
        selectedRole,
        form.instituteDomain.trim()
      );

      const destination =
        location.state?.from || getRoleHomePath(loggedInUser.role);

      navigate(destination, { replace: true });

      notification.success("Login successful!");

    } catch (loginError) {
      notification.error(
        loginError.message || "Unable to sign in. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };


  return (
    <main className="lg-page">
      {/* Animated background layers (pure CSS, no image) */}
      <div className="lg-overlay" aria-hidden="true" />
      <div className="lg-grid" aria-hidden="true" />
      <span className="lg-orb lg-orb--1" aria-hidden="true" />
      <span className="lg-orb lg-orb--2" aria-hidden="true" />
      <span className="lg-orb lg-orb--3" aria-hidden="true" />

      <section className="lg-shell">
        {/* ───────── Left: logo hero ───────── */}
        <aside className="lg-brand">
          <div className="lg-stage">
            <span className="lg-pulse lg-pulse--1" aria-hidden="true" />
            <span className="lg-pulse lg-pulse--2" aria-hidden="true" />

            <svg className="lg-net" viewBox="0 0 320 320" aria-hidden="true">
              {LINKS.map(([a, b]) => (
                <path
                  key={`${a}-${b}`}
                  className="lg-net__line"
                  d={linePath(a, b)}
                />
              ))}
              {PULSES.map(({ id, d, begin }) => (
                <circle key={id} r="4" className="lg-net__pulse">
                  <animateMotion
                    path={d}
                    dur="2.6s"
                    begin={`${begin}s`}
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="opacity"
                    values="0;1;1;0"
                    keyTimes="0;0.15;0.85;1"
                    dur="2.6s"
                    begin={`${begin}s`}
                    repeatCount="indefinite"
                  />
                </circle>
              ))}
            </svg>

            {NODES.map(({ key, label, Icon, tone, delay }) => (
              <div
                className="lg-node"
                key={key}
                style={{
                  "--x": `${(POINTS[key][0] / 320) * 100}%`,
                  "--y": `${(POINTS[key][1] / 320) * 100}%`,
                  "--tone": tone,
                  "--dl": delay,
                }}
              >
                <span className="lg-node__body">
                  <span className="lg-node__icon">
                    <Icon />
                  </span>
                  <span className="lg-node__label">{label}</span>
                </span>
              </div>
            ))}

            <div className="lg-logo">
              <span className="lg-logo__ring" aria-hidden="true" />
              <div className="lg-logo__tile">
                <img
                  src={displayedLogo}
                  alt="Institute logo"
                  onError={() => setLogoLoadFailed(true)}
                />
              </div>
            </div>
          </div>

          <div className="lg-copy">
            <h1>
              <span>Your institute,</span>
              <span>fully connected.</span>
            </h1>
            <p>One secure sign-in for admins, staff and students.</p>

            <ul className="lg-trust">
              {TRUST.map((item) => (
                <li key={item}>
                  <FiCheck aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </aside>

        {/* ───────── Right: form ───────── */}
        <div className="lg-panel">
          <div className="lg-card">
            <header className="lg-card__head lg-in" style={{ "--d": "0.15s" }}>
              <h2>Welcome back</h2>
              <p>Choose your portal and sign in.</p>
            </header>


            <form onSubmit={handleSubmit} noValidate>
              {requiresInstituteDomain && (
                <div className="lg-field lg-in" style={{ "--d": "0.3s" }}>
                  <label htmlFor="instituteDomain">Institute domain</label>
                  <div className="lg-input">
                    <input
                      id="instituteDomain"
                      name="instituteDomain"
                      type="text"
                      value={form.instituteDomain}
                      onChange={handleChange}
                      placeholder="academy.example.com"
                      autoComplete="off"
                      required
                    />
                  </div>
                  <small>Use the domain registered to your institute.</small>
                </div>
              )}

              <fieldset className="lg-roles lg-in" style={{ "--d": "0.25s" }}>
                <legend className="lg-sr">Choose your portal</legend>

                <div className="lg-roles__track" data-index={activeRoleIndex}>
                  <span className="lg-roles__thumb" aria-hidden="true" />

                  {ROLES.map(({ value, label, Icon }) => (
                    <label
                      key={value}
                      className={`lg-roles__item ${
                        selectedRole === value ? "is-active" : ""
                      }`}
                    >
                      <input
                        type="radio"
                        name="portalRole"
                        value={value}
                        checked={selectedRole === value}
                        onChange={() => {
                          setSelectedRole(value);
                        }}
                        aria-label={`${label} portal`}
                      />
                      <Icon aria-hidden="true" />
                      <span>{label}</span>
                    </label>
                  ))}
                </div>

                <p className="lg-roles__hint" key={selectedRole}>
                  {activeRole.hint}
                </p>
              </fieldset>

              <div className="lg-field lg-in" style={{ "--d": "0.35s" }}>
                <label htmlFor="email">Email address</label>
                <div className="lg-input">
                  <FiMail aria-hidden="true" />
                  <input
                    id="email"
                    name="email"
                    type="email"
                    value={form.email}
                    onChange={handleChange}
                    placeholder={activeRole.placeholder}
                    autoComplete="email"
                  />
                </div>
              </div>

              <div className="lg-field lg-in" style={{ "--d": "0.45s" }}>
                <div className="lg-field__row">
                  <label htmlFor="password">Password</label>
                  <Link to="/forgot-password">Forgot password?</Link>
                </div>
                <div className="lg-input">
                  <FiLock aria-hidden="true" />
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    value={form.password}
                    onChange={handleChange}
                    onKeyUp={handlePasswordKey}
                    onKeyDown={handlePasswordKey}
                    onBlur={() => setCapsLockOn(false)}
                    placeholder="Enter your password"
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="lg-input__toggle"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
                {capsLockOn && <p className="lg-caps">Caps Lock is on.</p>}
              </div>

              <button
                className="lg-submit lg-in"
                style={{ "--d": "0.55s" }}
                type="submit"
                disabled={submitting}
              >
                {submitting ? (
                  <span className="lg-submit__loading">
                    <span className="lg-spinner" aria-hidden="true" />
                    Signing you in...
                  </span>
                ) : (
                  `Sign in as ${activeRole.label}`
                )}
              </button>
            </form>

            <footer className="lg-powered lg-in" style={{ "--d": "0.65s" }}>
  <span>Powered by</span>|

   {/* Logo ho to ye line use kijiye (public folder me file rakhiye): */}
  <img src={defaultLogo} alt="India Tech Samadaan" className="lg-powered__logo" /> 
</footer>
          </div>

          <p className="lg-secure">
            <FiLock aria-hidden="true" /> Encrypted connection. Your data stays
            within your institute.
          </p>
        </div>
      </section>
    </main>
  );
};

export default Login;
