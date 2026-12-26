import { memo } from "react";
import { FiArrowRight, FiCheckCircle } from "react-icons/fi";
import { useNavigate } from "react-router-dom";

const ACTION_ROUTE_MAP = {
  fees: "/admin/reports/pending-fees",
  payments: "/admin/payments",
};

const PendingActions = ({ actions = [] }) => {
  const navigate = useNavigate();

  const handleActionClick = (action) => {
    const target = action?.path || ACTION_ROUTE_MAP[action?.type];
    if (target) {
      navigate(target);
    }
  };

  return (
    <section className="dashboard-panel">
      <div className="panel-header">
        <div>
          <h3>Pending Actions</h3>
        </div>
      </div>

      <div className="pending-actions-list">
        {actions.length === 0 ? (
          <div className="dashboard-empty-state compact">
            <div className="empty-state-icon">
              <FiCheckCircle />
            </div>

            <strong>Nothing pending</strong>

            <span>Pending tasks will appear here.</span>
          </div>
        ) : (
          actions.map((action) => {
            const target = action?.path || ACTION_ROUTE_MAP[action?.type];

            return (
              <button
                type="button"
                className="pending-action-row db-action-button"
                key={action.id}
                onClick={() => handleActionClick(action)}
                disabled={!target}
              >
                <div className="pending-action-icon">{action.count}</div>

                <div className="pending-action-content">
                  <strong>{action.title}</strong>

                  <span>
                    {action.count} item
                    {action.count === 1 ? "" : "s"} pending
                  </span>
                </div>

                <FiArrowRight />
              </button>
            );
          })
        )}
      </div>
    </section>
  );
};

export default memo(PendingActions);
