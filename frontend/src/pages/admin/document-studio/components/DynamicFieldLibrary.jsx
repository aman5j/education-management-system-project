import { useMemo, useState } from "react";
import { FiImage, FiPlus, FiSearch } from "react-icons/fi";
import { getDocumentFields } from "../../../../document-studio/registry/documentFieldRegistry";
import "./DynamicFieldLibrary.css";
import { IoMdInformationCircle } from "react-icons/io";

const KIND_LABELS = {
  text: "Text",
  date: "Date",
  currency: "Currency",
  number: "Number",
  boolean: "Yes/No",
  image: "Image",
};

const DynamicFieldLibrary = ({
  documentType,
  onAddField,
  disabled = false,
}) => {
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");

  const fields = useMemo(
    () => getDocumentFields(documentType),
    [documentType]
  );

  const categories = useMemo(
    () => ["All", ...new Set(fields.map((field) => field.category))],
    [fields]
  );

  const resolvedCategory = categories.includes(activeCategory)
    ? activeCategory
    : "All";

  const filteredFields = useMemo(() => {
    const query = search.trim().toLowerCase();

    return fields.filter((field) => {
      const matchesCategory =
        resolvedCategory === "All" ||
        field.category === resolvedCategory;

      const matchesSearch =
        !query ||
        field.label.toLowerCase().includes(query) ||
        field.path.toLowerCase().includes(query) ||
        field.token.toLowerCase().includes(query) ||
        String(field.description || "")
          .toLowerCase()
          .includes(query);

      return matchesCategory && matchesSearch;
    });
  }, [fields, search, resolvedCategory]);

  const hasFilters = Boolean(search.trim()) || resolvedCategory !== "All";

  const handleResetFilters = () => {
    setSearch("");
    setActiveCategory("All");
  };

  return (
    <section
      className="de-dynamic-field-library"
      aria-label="Dynamic field library"
    >
     

       <div className="ds-flyout-heading">
                  <h2>Dynamic fields   <span
                                  className="infoicon"
                                 title="Click any field to insert a reusable placeholder. Preview and PDF
        replace placeholders with live institute data."
                                >
                                  <IoMdInformationCircle />
                                </span> </h2>
                  <span className="ds-count">{hasFilters
            ? `${filteredFields.length} / ${fields.length}`
            : fields.length}</span>
                </div>


      <div className="de-dynamic-search-wrap">
        <FiSearch className="de-dynamic-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search name, path, or {{token}}..."
          aria-label="Search dynamic fields"
          disabled={disabled || fields.length === 0}
        />
      </div>

      {fields.length > 0 ? (
        <>
          <div
            className="de-dynamic-field-categories"
            role="tablist"
            aria-label="Field categories"
          >
            {categories.map((category) => (
              <button
                type="button"
                role="tab"
                aria-selected={resolvedCategory === category}
                key={category}
                className={
                  resolvedCategory === category
                    ? "de-dynamic-category active"
                    : "de-dynamic-category"
                }
                onClick={() => setActiveCategory(category)}
                disabled={disabled}
              >
                {category}
              </button>
            ))}
          </div>

          <div className="de-dynamic-field-list">
            {filteredFields.map((field) => {
              const kind = field.kind || "text";
              const isImage = kind === "image";

              return (
                <button
                  type="button"
                  key={field.path}
                  className={`de-dynamic-field-item ${
                    isImage ? "de-dynamic-field-item-image" : ""
                  }`}
                  onClick={() => onAddField?.(field)}
                  disabled={disabled}
                  title={`Insert ${field.label} (${field.token})`}
                >
                  <span className="de-dynamic-field-item-main">
                    <span className="de-dynamic-field-title-row">
                      {isImage && (
                        <FiImage
                          className="de-dynamic-field-image-icon"
                          aria-hidden="true"
                        />
                      )}
                      <strong>{field.label}</strong>
                    </span>

                    <small className="de-dynamic-field-token">
                      {field.token}
                    </small>

                    {field.description && (
                      <span className="de-dynamic-field-meta">
                        {field.description}
                      </span>
                    )}
                  </span>

                  <span className="de-dynamic-field-side">
                    <span
                      className={`de-dynamic-field-kind de-kind-${kind}`}
                    >
                      {KIND_LABELS[kind] || kind}
                    </span>
                    <FiPlus
                      className="de-dynamic-field-add-icon"
                      aria-hidden="true"
                    />
                  </span>
                </button>
              );
            })}

            {filteredFields.length === 0 && (
              <div className="de-dynamic-field-empty-box">
                <p className="de-dynamic-field-empty">
                  No matching fields found for this filter.
                </p>
                {hasFilters && (
                  <button
                    type="button"
                    className="de-dynamic-reset-btn"
                    onClick={handleResetFilters}
                  >
                    Reset search & filters
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      ) : (
        <p className="de-dynamic-field-empty">
          No dynamic fields are configured for this document type yet.
        </p>
      )}
    </section>
  );
};

export default DynamicFieldLibrary;
