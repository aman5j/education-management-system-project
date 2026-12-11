import {
  FiRefreshCw,
  FiSearch,
} from "react-icons/fi";

const PaymentFilters = ({
  search,
  setSearch,
  status,
  setStatus,
  paymentMode,
  setPaymentMode,
  onReset,
}) => {
  return (
    <div className="common-card-filters">
      <div className="input-search">
        <FiSearch />

        <input
          type="text"
          value={search}
          onChange={(event) =>
            setSearch(event.target.value)
          }
          placeholder="Search receipt no, student name or roll no..."
        />
      </div>
 <div className="input-search">
      <select
        value={status}
        onChange={(event) =>
          setStatus(event.target.value)
        }
      >
        <option value="">
          All Status
        </option>

        <option value="Verified">
          Verified
        </option>

        <option value="Pending">
          Pending
        </option>

        <option value="Failed">
          Failed
        </option>

        <option value="Overdue">
          Overdue
        </option>
      </select>
</div>
 <div className="input-search">
      <select
        value={paymentMode}
        onChange={(event) =>
          setPaymentMode(event.target.value)
        }
      >
        <option value="">
          All Payment Modes
        </option>

        <option value="Cash">
          Cash
        </option>

        <option value="UPI">
          UPI
        </option>

        <option value="Card">
          Card
        </option>

        <option value="Bank Transfer">
          Bank Transfer
        </option>
      </select>
</div>
      <button
        type="button"
        className="themebtn themebtnline"
        onClick={onReset}
      >
        <FiRefreshCw />
        Reset
      </button>
    </div>
  );
};

export default PaymentFilters;