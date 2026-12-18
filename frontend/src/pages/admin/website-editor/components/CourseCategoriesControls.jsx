import { useMemo, useState } from "react";
import {
  FiImage,
  FiSearch,
  FiArrowUp,
  FiArrowDown,
  FiInfo,
  FiLock,
} from "react-icons/fi";

import { getAssetUrl } from "../../../../utils/assetUrl";
import "./CourseCategory.css"

const isActiveCategory = (category) => category.status === "Active";

function CategoryIcon({ icon, size = "md" }) {
  return (
    <span className={`we-course-category-icon ${size}`}>
      {icon ? (
        <img
          src={getAssetUrl(icon)}
          alt=""
          onError={(event) => {
            event.currentTarget.style.display = "none";
          }}
        />
      ) : (
        <FiImage />
      )}
    </span>
  );
}

export default function CourseCategoriesControls({
  categories = [],
  selectedCategoryIds = [],
  onChange,
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");

  const selectedSet = useMemo(
    () => new Set(selectedCategoryIds.map(String)),
    [selectedCategoryIds]
  );

  const activeCategories = useMemo(
    () => categories.filter(isActiveCategory),
    [categories]
  );

  const selectedCategories = useMemo(
    () =>
      selectedCategoryIds
        .map((id) =>
          activeCategories.find(
            (category) => String(category._id) === String(id)
          )
        )
        .filter(Boolean),
    [selectedCategoryIds, activeCategories]
  );

  const filteredCategories = useMemo(() => {
    const query = search.trim().toLowerCase();

    return categories.filter((category) => {
      if (filter === "selected" && !selectedSet.has(String(category._id))) {
        return false;
      }
      if (!query) return true;
      return category.categoryName?.toLowerCase().includes(query);
    });
  }, [categories, search, filter, selectedSet]);

  const toggleCategory = (category) => {
    if (!isActiveCategory(category)) return;

    const id = String(category._id);

    if (selectedSet.has(id)) {
      onChange(
        selectedCategoryIds.filter((selectedId) => String(selectedId) !== id)
      );
      return;
    }

    onChange([...selectedCategoryIds, id]);
  };

  const selectAllActive = () => {
    const keep = selectedCategories.map((category) => String(category._id));
    const added = activeCategories
      .filter((category) => !selectedSet.has(String(category._id)))
      .map((category) => String(category._id));

    onChange([...keep, ...added]);
  };

  const clearSelection = () => onChange([]);

  const moveSelected = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= selectedCategories.length) return;

    const next = selectedCategories.map((category) => String(category._id));
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];

    onChange(next);
  };

  const progress = activeCategories.length
    ? (selectedCategories.length / activeCategories.length) * 100
    : 0;

  return (
    <div className="we-course-category-controls">
      {/* Header */}
      <div className="we-course-category-intro">
        <div className="we-course-category-intro-row">
          <div>
            <h4>Popular Categories</h4>
            {/* <p>Choose what appears in the homepage Popular Category section.</p> */}
          </div>
          <span className="we-course-category-pill">
            {selectedCategories.length} / {activeCategories.length}
          </span>
        </div>

        <div className="we-course-category-progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
      </div>

      {/* Search + filter */}
      {/* <div className="we-course-category-search">
        <FiSearch />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search categories…"
          aria-label="Search categories"
        />
      </div> */}

      <div className="we-course-category-bar">
        <div className="we-course-category-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={filter === "all"}
            className={filter === "all" ? "active" : ""}
            onClick={() => setFilter("all")}
          >
            All
            <em>{categories.length}</em>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "selected"}
            className={filter === "selected" ? "active" : ""}
            onClick={() => setFilter("selected")}
          >
            Selected
            <em>{selectedCategories.length}</em>
          </button>
        </div>

        <div className="we-course-category-bulk">
          <button
            type="button"
            onClick={selectAllActive}
            disabled={
              !activeCategories.length ||
              selectedCategories.length === activeCategories.length
            }
          >
            Select all
          </button>
          <button
            type="button"
            onClick={clearSelection}
            disabled={!selectedCategoryIds.length}
          >
            Clear
          </button>
        </div>
      </div>

      {/* Tile grid */}
      {filteredCategories.length ? (
        <div className="we-course-category-grid">
          {filteredCategories.map((category) => {
            const id = String(category._id);
            const isActive = isActiveCategory(category);
            const isSelected = selectedSet.has(id);

            return (
              <label
                className={`we-course-category-tile${
                  isSelected ? " selected" : ""
                }${!isActive ? " inactive" : ""}`}
                key={id}
                title={isActive ? "" : "Inactive categories cannot be selected"}
              >
                <span className="we-course-category-tile-top">
                  <CategoryIcon icon={category.categoryIcon} />

                  <span className="we-switch">
                    <input
                      type="checkbox"
                      role="switch"
                      checked={isSelected}
                      disabled={!isActive}
                      onChange={() => toggleCategory(category)}
                      aria-label={`Show ${category.categoryName} on homepage`}
                    />
                    <span className="we-switch-track" />
                  </span>
                </span>

                <span className="we-course-category-tile-name">
                  <strong>{category.categoryName}</strong>
                  {!isActive && (
                    <small>
                      <FiLock /> Inactive
                    </small>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      ) : (
        <div className="we-course-category-empty">
          <FiImage />
          <strong>No categories found</strong>
          <span>Try another search or add one in Admin → Course Categories.</span>
        </div>
      )}

      {/* Display order */}
      <div className="we-course-category-order-section">
        <div className="we-course-category-order-heading">
          <h4>Display Order</h4>
          <p>Top to bottom is left to right on your website.</p>
        </div>

        {selectedCategories.length ? (
          <div className="we-course-category-order-list">
            {selectedCategories.map((category, index) => (
              <div className="we-course-category-order-item" key={category._id}>
                <span className="we-course-category-order">{index + 1}</span>

                <CategoryIcon icon={category.categoryIcon} size="sm" />

                <strong>{category.categoryName}</strong>

                <div className="we-course-category-reorder">
                  <button
                    type="button"
                    title="Move up"
                    aria-label={`Move ${category.categoryName} up`}
                    disabled={index === 0}
                    onClick={() => moveSelected(index, -1)}
                  >
                    <FiArrowUp />
                  </button>
                  <button
                    type="button"
                    title="Move down"
                    aria-label={`Move ${category.categoryName} down`}
                    disabled={index === selectedCategories.length - 1}
                    onClick={() => moveSelected(index, 1)}
                  >
                    <FiArrowDown />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="we-course-category-hint">
            <FiInfo />
            <span>
              Turn on at least one active category to show it on the website.
              Names and icons come from Admin → Course Categories.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}