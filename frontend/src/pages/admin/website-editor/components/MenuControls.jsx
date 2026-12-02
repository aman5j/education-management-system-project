import { useState } from "react";
import {
  FiPlus,
  FiTrash2,
  FiArrowUp,
  FiArrowDown,
  FiEye,
  FiEyeOff,
  FiMenu,
  FiLink,
  FiChevronDown,
  FiCornerDownRight,
  FiExternalLink,
  FiAlertCircle,
} from "react-icons/fi";

import "../menu.css";

const MAX_ITEMS = 25;
const MAX_CHILDREN = 15;

const createKey = (prefix = "menu") =>
  `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

/* Small on/off switch used for "Visible" and "Open in new tab". */
function Toggle({ checked, onChange, label }) {
  return (
    <label className="mc-toggle">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="mc-toggle-track" aria-hidden="true" />
      <span className="mc-toggle-text">{label}</span>
    </label>
  );
}

export default function MenuControls({ menu, onChange }) {
  const items = Array.isArray(menu?.items) ? menu.items : [];

  // Which menu cards are expanded (keyed by item key).
  const [openCards, setOpenCards] = useState({});

  const getId = (item, index) => item.key || `item-${index}`;

  const toggleCard = (id) =>
    setOpenCards((current) => ({ ...current, [id]: !current[id] }));

  const updateItems = (nextItems) => {
    onChange(nextItems);
  };

  const updateItem = (index, field, value) => {
    updateItems(
      items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, [field]: value } : item
      )
    );
  };

  const addItem = () => {
    if (items.length >= MAX_ITEMS) return;

    const key = createKey();

    updateItems([
      ...items,
      {
        key,
        label: "",
        url: "",
        isVisible: true,
        openInNewTab: false,
        children: [],
      },
    ]);

    // Open the new card so it can be filled in straight away.
    setOpenCards((current) => ({ ...current, [key]: true }));
  };

  const removeItem = (index) => {
    updateItems(items.filter((_, itemIndex) => itemIndex !== index));
  };

  const moveItem = (index, direction) => {
    const nextIndex = index + direction;

    if (nextIndex < 0 || nextIndex >= items.length) return;

    const nextItems = [...items];
    [nextItems[index], nextItems[nextIndex]] = [
      nextItems[nextIndex],
      nextItems[index],
    ];

    updateItems(nextItems);
  };

  const addChild = (index) => {
    const item = items[index];
    const children = item.children || [];

    if (children.length >= MAX_CHILDREN) return;

    updateItem(index, "children", [
      ...children,
      {
        key: createKey("submenu"),
        label: "",
        url: "",
        isVisible: true,
        openInNewTab: false,
      },
    ]);
  };

  const updateChild = (parentIndex, childIndex, field, value) => {
    const children = [...(items[parentIndex].children || [])];

    children[childIndex] = {
      ...children[childIndex],
      [field]: value,
    };

    updateItem(parentIndex, "children", children);
  };

  const removeChild = (parentIndex, childIndex) => {
    const children = (items[parentIndex].children || []).filter(
      (_, index) => index !== childIndex
    );

    updateItem(parentIndex, "children", children);
  };

  return (
    <div className="mc">
      {/* ---------- Intro + add button ---------- */}
      <div className="mc-intro">
        <div className="mc-intro-text">
          <h4>Navigation menu</h4>
          <p>Links shown in your website header. Use the arrows to reorder.</p>
        </div>

        <span className="mc-count">
          {items.length}/{MAX_ITEMS}
        </span>
      </div>

      <button
        type="button"
        className="mc-add-main"
        onClick={addItem}
        disabled={items.length >= MAX_ITEMS}
      >
        <FiPlus />
        Add menu item
      </button>

      {/* ---------- Empty state ---------- */}
      {items.length === 0 && (
        <div className="mc-empty">
          <span className="mc-empty-icon">
            <FiMenu />
          </span>
          <strong>No menu items yet</strong>
          <span>Add your first navigation link to get started.</span>
        </div>
      )}

      {/* ---------- Menu items ---------- */}
      <div className="mc-list">
        {items.map((item, index) => {
          const id = getId(item, index);
          const isOpen = Boolean(openCards[id]);
          const children = item.children || [];
          const isVisible = item.isVisible !== false;
          const isIncomplete = !item.label?.trim() || !item.url?.trim();

          return (
            <div
              className={`mc-card ${isOpen ? "is-open" : ""} ${
                isVisible ? "" : "is-hidden"
              }`}
              key={id}
            >
              {/* Card header (click to expand / collapse) */}
              <div
                className="mc-card-head"
                role="button"
                tabIndex={0}
                aria-expanded={isOpen}
                onClick={() => toggleCard(id)}
                onKeyDown={(event) => {
                  if (event.target !== event.currentTarget) return;

                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    toggleCard(id);
                  }
                }}
              >
                <span className="mc-number">{index + 1}</span>

                <div className="mc-card-info">
                  <strong className="mc-card-title">
                    {item.label?.trim() || `Menu item ${index + 1}`}
                  </strong>

                  <div className="mc-card-meta">
                    <span className="mc-card-url">
                      {item.url?.trim() || "No link set"}
                    </span>

                    {!isVisible && <span className="mc-tag">Hidden</span>}

                    {item.openInNewTab && (
                      <span className="mc-tag">
                        <FiExternalLink /> New tab
                      </span>
                    )}

                    {children.length > 0 && (
                      <span className="mc-tag">
                        {children.length} dropdown
                        {children.length > 1 ? "s" : ""}
                      </span>
                    )}

                    {!isOpen && isIncomplete && (
                      <span className="mc-tag mc-tag--warn">
                        <FiAlertCircle /> Incomplete
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="mc-actions"
                  onClick={(event) => event.stopPropagation()}
                >
                  <button
                    type="button"
                    className="mc-icon-btn"
                    title={isVisible ? "Hide from menu" : "Show in menu"}
                    aria-label={isVisible ? "Hide menu item" : "Show menu item"}
                    onClick={() => updateItem(index, "isVisible", !isVisible)}
                  >
                    {isVisible ? <FiEye /> : <FiEyeOff />}
                  </button>

                  <button
                    type="button"
                    className="mc-icon-btn"
                    title="Move up"
                    aria-label="Move menu item up"
                    disabled={index === 0}
                    onClick={() => moveItem(index, -1)}
                  >
                    <FiArrowUp />
                  </button>

                  <button
                    type="button"
                    className="mc-icon-btn"
                    title="Move down"
                    aria-label="Move menu item down"
                    disabled={index === items.length - 1}
                    onClick={() => moveItem(index, 1)}
                  >
                    <FiArrowDown />
                  </button>

                  <button
                    type="button"
                    className="mc-icon-btn mc-icon-btn--danger"
                    title="Delete menu item"
                    aria-label="Delete menu item"
                    onClick={() => removeItem(index)}
                  >
                    <FiTrash2 />
                  </button>
                </div>

                <FiChevronDown className="mc-chevron" aria-hidden="true" />
              </div>

              {/* Card body */}
              {isOpen && (
                <div className="mc-card-body">
                  <div className="mc-field">
                    <div className="mc-field-top">
                      <label htmlFor={`${id}-label`}>Menu label</label>
                      <span className="mc-counter">
                        {(item.label || "").length}/40
                      </span>
                    </div>

                    <input
                      id={`${id}-label`}
                      className="mc-input"
                      type="text"
                      value={item.label || ""}
                      maxLength={40}
                      placeholder="e.g. About Us"
                      onChange={(event) =>
                        updateItem(index, "label", event.target.value)
                      }
                    />
                  </div>

                  <div className="mc-field">
                    <div className="mc-field-top">
                      <label htmlFor={`${id}-url`}>Link (URL)</label>
                    </div>

                    <div className="mc-input-wrap">
                      <FiLink />
                      <input
                        id={`${id}-url`}
                        className="mc-input mc-input--icon"
                        type="text"
                        value={item.url || ""}
                        maxLength={500}
                        placeholder="e.g. /about"
                        onChange={(event) =>
                          updateItem(index, "url", event.target.value)
                        }
                      />
                    </div>
                  </div>

                  <div className="mc-toggles">
                    <Toggle
                      label="Visible"
                      checked={isVisible}
                      onChange={(value) =>
                        updateItem(index, "isVisible", value)
                      }
                    />

                    <Toggle
                      label="Open in new tab"
                      checked={Boolean(item.openInNewTab)}
                      onChange={(value) =>
                        updateItem(index, "openInNewTab", value)
                      }
                    />
                  </div>

                  {/* ---------- Dropdown items ---------- */}
                  <div className="mc-sub">
                    <div className="mc-sub-head">
                      <div className="mc-sub-title">
                        <strong>Dropdown items</strong>
                        <span className="mc-count mc-count--small">
                          {children.length}/{MAX_CHILDREN}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="mc-add-small"
                        onClick={() => addChild(index)}
                        disabled={children.length >= MAX_CHILDREN}
                      >
                        <FiPlus />
                        Add
                      </button>
                    </div>

                    {children.length === 0 && (
                      <p className="mc-sub-empty">
                        No dropdown items. Add one if this link should open a
                        submenu.
                      </p>
                    )}

                    {children.map((child, childIndex) => {
                      const childId = child.key || `${id}-child-${childIndex}`;

                      return (
                        <div className="mc-sub-card" key={childId}>
                          <span className="mc-sub-arrow" aria-hidden="true">
                            <FiCornerDownRight />
                          </span>

                          <div className="mc-sub-content">
                            <div className="mc-sub-card-head">
                              <strong>Submenu {childIndex + 1}</strong>

                              <button
                                type="button"
                                className="mc-icon-btn mc-icon-btn--danger mc-icon-btn--small"
                                title="Delete submenu"
                                aria-label="Delete submenu"
                                onClick={() => removeChild(index, childIndex)}
                              >
                                <FiTrash2 />
                              </button>
                            </div>

                            <div className="mc-field">
                              <label htmlFor={`${childId}-label`}>Label</label>
                              <input
                                id={`${childId}-label`}
                                className="mc-input"
                                type="text"
                                value={child.label || ""}
                                maxLength={40}
                                placeholder="e.g. Our Mission"
                                onChange={(event) =>
                                  updateChild(
                                    index,
                                    childIndex,
                                    "label",
                                    event.target.value
                                  )
                                }
                              />
                            </div>

                            <div className="mc-field">
                              <label htmlFor={`${childId}-url`}>
                                Link (URL)
                              </label>

                              <div className="mc-input-wrap">
                                <FiLink />
                                <input
                                  id={`${childId}-url`}
                                  className="mc-input mc-input--icon"
                                  type="text"
                                  value={child.url || ""}
                                  maxLength={500}
                                  placeholder="e.g. /about/mission"
                                  onChange={(event) =>
                                    updateChild(
                                      index,
                                      childIndex,
                                      "url",
                                      event.target.value
                                    )
                                  }
                                />
                              </div>
                            </div>

                            <div className="mc-toggles">
                              <Toggle
                                label="Visible"
                                checked={child.isVisible !== false}
                                onChange={(value) =>
                                  updateChild(
                                    index,
                                    childIndex,
                                    "isVisible",
                                    value
                                  )
                                }
                              />

                              <Toggle
                                label="Open in new tab"
                                checked={Boolean(child.openInNewTab)}
                                onChange={(value) =>
                                  updateChild(
                                    index,
                                    childIndex,
                                    "openInNewTab",
                                    value
                                  )
                                }
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="mc-note">
        Up to {MAX_ITEMS} menu items and {MAX_CHILDREN} dropdown items per
        link. Click <strong>Save Draft</strong> to keep your changes.
      </p>
    </div>
  );
}