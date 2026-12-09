import { useMemo, useState } from "react";
import { getDocumentFields } from "../../../../document-studio/registry/documentFieldRegistry";
import "./DynamicFieldLibrary.css";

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
    () => [
      "All",
      ...new Set(fields.map((field) => field.category)),
    ],
    [fields]
  );

  const filteredFields = useMemo(() => {
    const query = search.trim().toLowerCase();

    return fields.filter((field) => {
      const matchesCategory =
        activeCategory === "All" ||
        field.category === activeCategory;

      const matchesSearch =
        !query ||
        field.label.toLowerCase().includes(query) ||
        field.path.toLowerCase().includes(query) ||
        field.token.toLowerCase().includes(query);

      return matchesCategory && matchesSearch;
    });
  }, [fields, search, activeCategory]);

  return (
    <section className="de-dynamic-field-library">
      <div className="de-dynamic-field-heading">
        <h2>Dynamic fields</h2>
        <span>{fields.length}</span>
      </div>

      <p className="de-dynamic-field-description">
        Add reusable data placeholders to your document layout.
      </p>

      <input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search fields..."
        aria-label="Search dynamic fields"
        disabled={disabled || fields.length === 0}
      />

      {fields.length > 0 ? (
        <>
          <div className="de-dynamic-field-categories">
            {categories.map((category) => (
              <button
                type="button"
                key={category}
                className={
                  activeCategory === category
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
            {filteredFields.map((field) => (
              <button
                type="button"
                key={field.path}
                className="de-dynamic-field-item"
                onClick={() => onAddField?.(field)}
                disabled={disabled}
                title={`Insert ${field.label}`}
              >
                <span className="de-dynamic-field-item-main">
                  <strong>{field.label}</strong>
                  <small>{field.token}</small>
                </span>

                <span className="de-dynamic-field-kind">
                  {field.kind}
                </span>
              </button>
            ))}

            {filteredFields.length === 0 && (
              <p className="de-dynamic-field-empty">
                No matching fields found.
              </p>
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
