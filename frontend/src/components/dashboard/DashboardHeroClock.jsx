import { memo, useEffect, useState } from "react";
import { FiCalendar } from "react-icons/fi";

const IST_TIME_ZONE = "Asia/Kolkata";

const formatDateTime = (date = new Date()) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: IST_TIME_ZONE,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);

const getGreeting = (date = new Date()) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: IST_TIME_ZONE,
      hour: "numeric",
      hour12: false,
    }).format(date)
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
};

const DashboardHeroClock = ({ instituteName }) => {
  const [now, setNow] = useState(() => new Date());

  // Keep date/time and greeting current in IST without re-rendering Dashboard.
  useEffect(() => {
    const interval = setInterval(() => {
      setNow(new Date());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <>
      <span className="db-date">
        <FiCalendar /> {formatDateTime(now)}
      </span>
      <h1>
        {getGreeting(now)}, {instituteName || "Your Institute"} 👋
      </h1>
    </>
  );
};

export default memo(DashboardHeroClock);
