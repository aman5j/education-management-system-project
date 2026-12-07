
import { useMemo, useState } from "react";
import {
  FiSearch,
  FiPlus,
  FiUser,
  FiBookOpen,
  FiAward,
  FiBarChart2,
} from "react-icons/fi";

import "./DynamicCertificateFields.css";

const FIELD_GROUPS = [
  {
    title: "Student Details",
    icon: FiUser,
    fields: [
      {
        label: "Student Name",
        token: "{{student.name}}",
        description: "Full student name",
      },
      {
        label: "Roll Number",
        token: "{{student.rollNo}}",
        description: "Student roll number",
      },
      {
        label: "Student Photo",
        token: "{{student.photo}}",
        description: "Student photograph",
      },
      {
        label: "Student Signature",
        token: "{{student.signature}}",
        description: "Student signature image",
      },
    ],
  },
  {
    title: "Course Details",
    icon: FiBookOpen,
    fields: [
      {
        label: "Course Name",
        token: "{{course.name}}",
        description: "Course title",
      },
      {
        label: "Course Duration",
        token: "{{course.duration}}",
        description: "Course duration and unit",
      },
    ],
  },
  {
    title: "Certificate Details",
    icon: FiAward,
    fields: [
      {
        label: "Certificate Number",
        token: "{{certificate.number}}",
        description: "Unique certificate number",
      },
      {
        label: "Issue Date",
        token: "{{certificate.issueDate}}",
        description: "Certificate issue date",
      },
    ],
  },
  {
    title: "Result Details",
    icon: FiBarChart2,
    fields: [
      {
        label: "Total Marks",
        token: "{{result.totalMarks}}",
        description: "Maximum marks",
      },
      {
        label: "Obtained Marks",
        token: "{{result.obtainedMarks}}",
        description: "Student's obtained marks",
      },
      {
        label: "Percentage",
        token: "{{result.percentage}}",
        description: "Result percentage",
      },
      {
        label: "Grade",
        token: "{{result.grade}}",
        description: "Result grade",
      },
      {
        label: "Pass / Fail Status",
        token: "{{result.status}}",
        description: "Published result status",
      },
    ],
  },
];

export default function DynamicCertificateFields({
  onInsert,
  disabled = false,
}) {
  const [search, setSearch] = useState("");

  const filteredGroups = useMemo(() => {
    const query = search.trim().toLowerCase();

    if (!query) return FIELD_GROUPS;

    return FIELD_GROUPS
      .map((group) => ({
        ...group,
        fields: group.fields.filter((field) =>
          [
            field.label,
            field.token,
            field.description,
            group.title,
          ]
            .join(" ")
            .toLowerCase()
            .includes(query)
        ),
      }))
      .filter((group) => group.fields.length > 0);
  }, [search]);

  const handleInsert = (field) => {
    if (disabled || typeof onInsert !== "function") {
      return;
    }

    onInsert(field.token, field);
  };

  return (
    <section className="dcf-panel">
      <div className="dcf-heading">
        <div>
          <h3>Dynamic Fields</h3>
          <p>Insert automatic certificate values</p>
        </div>

        <span className="dcf-count">
          {FIELD_GROUPS.reduce(
            (total, group) => total + group.fields.length,
            0
          )}
        </span>
      </div>

      <div className="dcf-search">
        <FiSearch />

        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search dynamic fields..."
          aria-label="Search dynamic certificate fields"
        />
      </div>

      <div className="dcf-groups">
        {filteredGroups.length === 0 ? (
          <div className="dcf-empty">
            No matching fields found.
          </div>
        ) : (
          filteredGroups.map((group) => {
            const GroupIcon = group.icon;

            return (
              <div
                className="dcf-group"
                key={group.title}
              >
                <div className="dcf-group-title">
                  <GroupIcon />
                  <span>{group.title}</span>
                </div>

                <div className="dcf-fields">
                  {group.fields.map((field) => (
                    <button
                      type="button"
                      className="dcf-field"
                      key={field.token}
                      disabled={disabled}
                      onClick={() => handleInsert(field)}
                      title={`Insert ${field.token}`}
                    >
                      <span className="dcf-field-info">
                        <strong>{field.label}</strong>
                        <small>{field.token}</small>
                      </span>

                      <FiPlus className="dcf-add-icon" />
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="dcf-help">
        Select a field to insert its placeholder into the
        certificate canvas. You can move, resize and style it
        like normal text.
      </div>
    </section>
  );
}
