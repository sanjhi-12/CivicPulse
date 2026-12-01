
from fastapi import APIRouter, Depends
from app.auth import require_admin
from pathlib import Path
import sqlite3
from datetime import datetime, timezone

# =========================================================
# DATABASE
# =========================================================

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "civicpulse.db"

router = APIRouter(dependencies=[Depends(require_admin)])


def get_connection():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    return connection


# =========================================================
# DATE HELPERS
# =========================================================

def parse_timestamp(value):
    if not value:
        return None

    try:
        parsed = datetime.fromisoformat(
            str(value).replace("Z", "+00:00")
        )

        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)

        return parsed

    except (ValueError, TypeError):
        return None


def hours_between(start, end):
    start_time = parse_timestamp(start)
    end_time = parse_timestamp(end)

    if start_time is None or end_time is None:
        return None

    difference = (
        end_time - start_time
    ).total_seconds() / 3600

    if difference < 0:
        return None

    return difference


def average(values):
    valid_values = [
        value for value in values
        if value is not None
    ]

    if not valid_values:
        return None

    return round(
        sum(valid_values) / len(valid_values),
        2,
    )


def percentage(numerator, denominator):
    if denominator <= 0:
        return 0

    return round(
        (numerator / denominator) * 100,
        2,
    )


def normalize_status(status):
    return str(status or "Unknown").strip()


def is_resolved(status):
    return normalize_status(status).lower() in {
        "resolved",
        "closed",
    }


def is_rejected(status):
    return normalize_status(status).lower() == "rejected"


def is_open(status):
    return not is_resolved(status) and not is_rejected(status)


def get_month_key(value):
    parsed = parse_timestamp(value)

    if parsed is None:
        return None

    return parsed.strftime("%Y-%m")


def get_month_label(month_key):
    try:
        parsed = datetime.strptime(
            month_key,
            "%Y-%m",
        )

        return parsed.strftime("%b %Y")

    except ValueError:
        return month_key


# =========================================================
# ANALYTICS SUMMARY API
# =========================================================

@router.get("/api/analytics/summary")
def get_analytics_summary():

    with get_connection() as connection:

        # -------------------------------------------------
        # COMPLAINTS
        # -------------------------------------------------

        complaints = connection.execute(
            """
            SELECT *
            FROM complaints
            ORDER BY created_at ASC
            """
        ).fetchall()

        # -------------------------------------------------
        # STATUS EVENTS
        # -------------------------------------------------

        events = connection.execute(
            """
            SELECT
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                actor_type
            FROM complaint_events
            ORDER BY id ASC
            """
        ).fetchall()

    complaints = [
        dict(row) for row in complaints
    ]

    events = [
        dict(row) for row in events
    ]

    # -----------------------------------------------------
    # TOTAL AND STATUS COUNTS
    # -----------------------------------------------------

    total_complaints = len(complaints)

    status_counts = {}

    for complaint in complaints:

        status = normalize_status(
            complaint.get("status")
        )

        status_counts[status] = (
            status_counts.get(status, 0) + 1
        )

    resolved_complaints = [
        complaint
        for complaint in complaints
        if is_resolved(complaint.get("status"))
    ]

    rejected_complaints = [
        complaint
        for complaint in complaints
        if is_rejected(complaint.get("status"))
    ]

    open_complaints = [
        complaint
        for complaint in complaints
        if is_open(complaint.get("status"))
    ]

    open_backlog = len(open_complaints)

    resolved_count = len(resolved_complaints)
    rejected_count = len(rejected_complaints)

    resolution_rate = percentage(
        resolved_count,
        total_complaints,
    )

    # -----------------------------------------------------
    # EVENTS GROUPED BY COMPLAINT
    # -----------------------------------------------------

    events_by_complaint = {}

    for event in events:

        complaint_id = event.get("complaint_id")

        if complaint_id not in events_by_complaint:
            events_by_complaint[complaint_id] = []

        events_by_complaint[complaint_id].append(
            event
        )

    # -----------------------------------------------------
    # FIRST RESPONSE TIME
    # -----------------------------------------------------

    first_response_times = []

    for complaint in complaints:

        complaint_id = complaint.get("complaint_id")
        created_at = complaint.get("created_at")

        complaint_events = (
            events_by_complaint.get(
                complaint_id,
                [],
            )
        )

        admin_events = [
            event
            for event in complaint_events
            if str(
                event.get("actor_type", "")
            ).lower() == "admin"
            and normalize_status(
                event.get("new_status")
            ).lower() != "submitted"
        ]

        if not admin_events:
            continue

        first_admin_event = admin_events[0]

        response_hours = hours_between(
            created_at,
            first_admin_event.get("changed_at"),
        )

        if response_hours is not None:
            first_response_times.append(
                response_hours
            )

    average_first_response_hours = average(
        first_response_times
    )

    # -----------------------------------------------------
    # RESOLUTION TIME
    # -----------------------------------------------------

    resolution_times = []

    for complaint in resolved_complaints:

        created_at = complaint.get("created_at")

        # Prefer resolved_at from the complaints table.
        resolved_at = complaint.get("resolved_at")

        # If resolved_at is unavailable, use the latest
        # Resolved or Closed event from status history.
        if not resolved_at:

            complaint_id = complaint.get(
                "complaint_id"
            )

            complaint_events = (
                events_by_complaint.get(
                    complaint_id,
                    [],
                )
            )

            resolved_events = [
                event
                for event in complaint_events
                if normalize_status(
                    event.get("new_status")
                ).lower() in {
                    "resolved",
                    "closed",
                }
            ]

            if resolved_events:
                resolved_at = (
                    resolved_events[-1].get(
                        "changed_at"
                    )
                )

        resolution_hours = hours_between(
            created_at,
            resolved_at,
        )

        if resolution_hours is not None:
            resolution_times.append(
                resolution_hours
            )

    average_resolution_hours = average(
        resolution_times
    )

    # -----------------------------------------------------
    # REOPENED COMPLAINTS
    # -----------------------------------------------------

    reopened_complaint_ids = {
        event.get("complaint_id")
        for event in events
        if normalize_status(
            event.get("previous_status")
        ).lower() in {
            "resolved",
            "closed",
        }
        and normalize_status(
            event.get("new_status")
        ).lower() == "reopened"
    }

    reopened_complaints = len(
        reopened_complaint_ids
    )

    # -----------------------------------------------------
    # DEPARTMENT ANALYTICS
    # -----------------------------------------------------

    department_stats = {}

    for complaint in complaints:

        department = (
            complaint.get("department")
            or "Unassigned"
        )

        department = str(department).strip()

        if not department:
            department = "Unassigned"

        if department not in department_stats:

            department_stats[department] = {
                "department": department,
                "total_complaints": 0,
                "open_complaints": 0,
                "resolved_complaints": 0,
                "rejected_complaints": 0,
                "resolution_times": [],
            }

        stats = department_stats[department]

        stats["total_complaints"] += 1

        status = complaint.get("status")

        if is_open(status):
            stats["open_complaints"] += 1

        elif is_resolved(status):
            stats["resolved_complaints"] += 1

        elif is_rejected(status):
            stats["rejected_complaints"] += 1

        # Use the same resolution-time logic.
        if is_resolved(status):

            resolved_at = complaint.get(
                "resolved_at"
            )

            if not resolved_at:

                complaint_events = (
                    events_by_complaint.get(
                        complaint.get(
                            "complaint_id"
                        ),
                        [],
                    )
                )

                resolved_events = [
                    event
                    for event in complaint_events
                    if normalize_status(
                        event.get("new_status")
                    ).lower() in {
                        "resolved",
                        "closed",
                    }
                ]

                if resolved_events:
                    resolved_at = (
                        resolved_events[-1].get(
                            "changed_at"
                        )
                    )

            resolution_hours = hours_between(
                complaint.get("created_at"),
                resolved_at,
            )

            if resolution_hours is not None:
                stats["resolution_times"].append(
                    resolution_hours
                )

    department_breakdown = []

    for department, stats in department_stats.items():

        department_breakdown.append({
            "department": department,
            "total_complaints": (
                stats["total_complaints"]
            ),
            "open_complaints": (
                stats["open_complaints"]
            ),
            "resolved_complaints": (
                stats["resolved_complaints"]
            ),
            "rejected_complaints": (
                stats["rejected_complaints"]
            ),
            "resolution_rate": percentage(
                stats["resolved_complaints"],
                stats["total_complaints"],
            ),
            "average_resolution_hours": average(
                stats["resolution_times"]
            ),
            "resolution_sample_size": len(
                stats["resolution_times"]
            ),
        })

    department_breakdown.sort(
        key=lambda item: item[
            "total_complaints"
        ],
        reverse=True,
    )

    # -----------------------------------------------------
    # FASTEST DEPARTMENT
    # -----------------------------------------------------

    departments_with_resolution_data = [
        department
        for department in department_breakdown
        if department[
            "average_resolution_hours"
        ] is not None
    ]

    fastest_department = None

    if departments_with_resolution_data:

        fastest_department = min(
            departments_with_resolution_data,
            key=lambda item: item[
                "average_resolution_hours"
            ],
        )

    # -----------------------------------------------------
    # HIGHEST PENDING WORKLOAD
    # -----------------------------------------------------

    departments_with_open_work = [
        department
        for department in department_breakdown
        if department["open_complaints"] > 0
    ]

    highest_pending_department = None

    if departments_with_open_work:

        highest_pending_department = max(
            departments_with_open_work,
            key=lambda item: item[
                "open_complaints"
            ],
        )

    # -----------------------------------------------------
    # CATEGORY ANALYTICS
    # -----------------------------------------------------

    category_stats = {}

    for complaint in complaints:

        category = (
            complaint.get("category")
            or "Uncategorized"
        )

        category = str(category).strip()

        if not category:
            category = "Uncategorized"

        if category not in category_stats:

            category_stats[category] = {
                "category": category,
                "total_complaints": 0,
                "open_complaints": 0,
                "resolved_complaints": 0,
            }

        stats = category_stats[category]

        stats["total_complaints"] += 1

        if is_open(complaint.get("status")):
            stats["open_complaints"] += 1

        elif is_resolved(complaint.get("status")):
            stats["resolved_complaints"] += 1

    category_breakdown = list(
        category_stats.values()
    )

    category_breakdown.sort(
        key=lambda item: item[
            "total_complaints"
        ],
        reverse=True,
    )

    top_categories = category_breakdown[:10]

    # -----------------------------------------------------
    # MONTHLY COMPLAINT TREND
    # -----------------------------------------------------

    monthly_counts = {}

    for complaint in complaints:

        month_key = get_month_key(
            complaint.get("created_at")
        )

        if month_key is None:
            continue

        monthly_counts[month_key] = (
            monthly_counts.get(month_key, 0) + 1
        )

    # Include the latest 6 months, including months
    # with zero complaints.
    now = datetime.now(timezone.utc)

    month_cursor = datetime(
        now.year,
        now.month,
        1,
        tzinfo=timezone.utc,
    )

    month_keys = []

    for _ in range(6):

        month_keys.append(
            month_cursor.strftime("%Y-%m")
        )

        if month_cursor.month == 1:

            month_cursor = datetime(
                month_cursor.year - 1,
                12,
                1,
                tzinfo=timezone.utc,
            )

        else:

            month_cursor = datetime(
                month_cursor.year,
                month_cursor.month - 1,
                1,
                tzinfo=timezone.utc,
            )

    month_keys.reverse()

    monthly_trend = [
        {
            "month": month_key,
            "label": get_month_label(
                month_key
            ),
            "complaints": monthly_counts.get(
                month_key,
                0,
            ),
        }
        for month_key in month_keys
    ]

    # -----------------------------------------------------
    # RETURN ANALYTICS
    # -----------------------------------------------------

    return {
        # Existing dashboard fields
        "total_complaints": total_complaints,
        "open_backlog": open_backlog,
        "resolved_complaints": resolved_count,
        "rejected_complaints": rejected_count,
        "reopened_complaints": reopened_complaints,
        "status_counts": status_counts,

        "average_first_response_hours": (
            average_first_response_hours
        ),

        "average_resolution_hours": (
            average_resolution_hours
        ),

        "first_response_sample_size": len(
            first_response_times
        ),

        "resolution_sample_size": len(
            resolution_times
        ),

        # Additional summary metrics
        "resolution_rate": resolution_rate,

        "open_complaints": open_backlog,

        "total_open_complaints": open_backlog,

        "total_resolved_complaints": (
            resolved_count
        ),

        # Department insights
        "department_breakdown": (
            department_breakdown
        ),

        "fastest_department": (
            fastest_department
        ),

        "highest_pending_department": (
            highest_pending_department
        ),

        # Category insights
        "category_breakdown": (
            category_breakdown
        ),

        "top_categories": top_categories,

        # Monthly trend
        "monthly_trend": monthly_trend,
    }

