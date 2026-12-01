from fastapi import Depends
from app.auth import require_admin
from fastapi import APIRouter
from pathlib import Path
import sqlite3
import hashlib
import re

router = APIRouter(prefix="/api/data-quality", tags=["Data Quality", "Admin"], dependencies=[Depends(require_admin)])

# backend/data/civicpulse.db
BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "civicpulse.db"

VALID_STATUSES = {
    "Submitted",
    "Under Review",
    "In Progress",
    "Resolved",
    "Rejected",
}

# Common names used for the same fields in different database schemas.
FIELD_ALIASES = {
    "description": [
        "description",
        "complaint",
        "complaint_text",
        "details",
        "issue_description",
    ],
    "category": [
        "category",
        "complaint_category",
        "issue_type",
        "type",
    ],
    "status": [
        "status",
        "complaint_status",
    ],
    "created_at": [
        "created_at",
        "submitted_at",
        "created",
        "date_created",
    ],
    "location": [
        "location",
        "address",
        "area",
        "ward",
        "place",
    ],
}


def normalize_text(value):
    if value is None:
        return ""

    value = str(value).lower().strip()
    value = re.sub(r"\s+", " ", value)
    value = re.sub(r"[^\w\s]", "", value)

    return value


def find_column(columns, aliases):
    lower_columns = {
        column.lower(): column
        for column in columns
    }

    for alias in aliases:
        if alias.lower() in lower_columns:
            return lower_columns[alias.lower()]

    return None


def create_fingerprint(row, columns):
    description_column = find_column(
        columns,
        FIELD_ALIASES["description"],
    )

    category_column = find_column(
        columns,
        FIELD_ALIASES["category"],
    )

    location_column = find_column(
        columns,
        FIELD_ALIASES["location"],
    )

    description = normalize_text(
        row.get(description_column)
    ) if description_column else ""

    category = normalize_text(
        row.get(category_column)
    ) if category_column else ""

    location = normalize_text(
        row.get(location_column)
    ) if location_column else ""

    # Do not flag records without a meaningful description.
    if len(description) < 15:
        return None

    fingerprint_text = (
        category + "|" +
        description + "|" +
        location
    )

    return hashlib.sha256(
        fingerprint_text.encode("utf-8")
    ).hexdigest()


@router.get("/summary")
def get_data_quality_summary():
    if not DB_PATH.exists():
        return {
            "error": "Database file not found",
            "database_path": str(DB_PATH),
        }

    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        cursor = connection.cursor()

        # Confirm that the complaints table exists.
        cursor.execute("""
            SELECT name
            FROM sqlite_master
            WHERE type = 'table'
              AND name = 'complaints'
        """)

        if cursor.fetchone() is None:
            return {
                "error": "Complaints table not found",
            }

        cursor.execute("PRAGMA table_info(complaints)")
        columns = [
            column["name"]
            for column in cursor.fetchall()
        ]

        cursor.execute("SELECT * FROM complaints")
        records = [
            dict(row)
            for row in cursor.fetchall()
        ]

        missing_fields = []
        invalid_statuses = []
        duplicate_groups = {}

        total_records = len(records)

        # Find recognized fields in this database.
        recognized_columns = {}

        for field, aliases in FIELD_ALIASES.items():
            recognized_columns[field] = find_column(
                columns,
                aliases,
            )

        # Check missing data.
        for record in records:
            record_id = (
                record.get("id")
                or record.get("complaint_id")
                or "Unknown"
            )

            for field, column in recognized_columns.items():
                if not column:
                    continue

                value = record.get(column)

                if value is None or str(value).strip() == "":
                    missing_fields.append({
                        "complaint_id": record_id,
                        "field": field,
                    })

            # Check invalid statuses.
            status_column = recognized_columns["status"]

            if status_column:
                status = record.get(status_column)

                if status and str(status).strip() not in VALID_STATUSES:
                    invalid_statuses.append({
                        "complaint_id": record_id,
                        "status": str(status),
                    })

            # Detect possible duplicates.
            fingerprint = create_fingerprint(
                record,
                columns,
            )

            if fingerprint:
                duplicate_groups.setdefault(
                    fingerprint,
                    [],
                ).append(record_id)

        duplicate_examples = []

        for fingerprint, complaint_ids in duplicate_groups.items():
            if len(complaint_ids) > 1:
                duplicate_examples.append({
                    "complaint_ids": complaint_ids,
                    "duplicate_count": len(complaint_ids),
                })

        duplicate_records = sum(
            group["duplicate_count"] - 1
            for group in duplicate_examples
        )

        # Calculate overall data quality score.
        issue_count = (
            len(missing_fields)
            + len(invalid_statuses)
            + duplicate_records
        )

        if total_records == 0:
            quality_score = 100
        else:
            quality_score = max(
                0,
                round(
                    100 - (
                        issue_count / total_records
                    ) * 100,
                    2,
                ),
            )

        return {
            "total_records": total_records,
            "quality_score": quality_score,
            "missing_field_count": len(missing_fields),
            "invalid_status_count": len(invalid_statuses),
            "duplicate_record_count": duplicate_records,
            "missing_field_examples": missing_fields[:20],
            "invalid_status_examples": invalid_statuses[:20],
            "duplicate_examples": duplicate_examples[:20],
            "recognized_fields": {
                field: column
                for field, column in recognized_columns.items()
                if column
            },
        }

    finally:
        connection.close()
