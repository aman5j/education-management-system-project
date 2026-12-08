
import { useCallback, useEffect, useRef, useState } from "react";
import { FaBell } from "react-icons/fa";
import { useNavigate } from "react-router-dom";
import { getUnreadNotificationCount } from "../../services/notificationService";
import "../../styles/NotificationBell.css";

const NotificationBell = () => {
  const navigate = useNavigate();
  const [unreadCount, setUnreadCount] = useState(0);
  const requestRef = useRef(false);
  const mountedRef = useRef(false);

  const loadUnreadCount = useCallback(async () => {
    if (requestRef.current) return;

    requestRef.current = true;

    try {
      const response = await getUnreadNotificationCount();

      if (!mountedRef.current) return;

      setUnreadCount(
        Number(response?.data?.data?.unreadCount || 0)
      );
    } catch (error) {
      // Notification count is non-critical UI data.
      // Do not interrupt the current page if it is unavailable.
      if (error?.code !== "ERR_CANCELED") {
        console.warn(
          "Unable to refresh notification count:",
          error?.message || error
        );
      }
    } finally {
      requestRef.current = false;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    loadUnreadCount();

    const interval = window.setInterval(
      loadUnreadCount,
      60000
    );

    return () => {
      mountedRef.current = false;
      window.clearInterval(interval);
    };
  }, [loadUnreadCount]);

  return (
    <button
      type="button"
      className="notification-bell"
      title="Notifications"
      aria-label={
        unreadCount > 0
          ? `Notifications, ${unreadCount} unread`
          : "Notifications"
      }
      onClick={() => navigate("/admin/notifications")}
    >
      <FaBell />

      {unreadCount > 0 && (
        <span className="notification-badge">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
};

export default NotificationBell;
