
from fastapi import Depends
from app.auth import require_admin
from app.auth import router as auth_router
from app.exports import router as export_router
from app.etl_fuzzy_review import router as fuzzy_review_router
from app.etl_fuzzy import router as fuzzy_router
from app.etl import router as etl_router
from app.data_quality import router as data_quality_router
from app.analytics import router as analytics_router

from pathlib import Path
import sqlite3
import uuid
from datetime import datetime, timezone
from typing import Optional
from contextlib import contextmanager

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles


# =========================================================
# PATHS AND DIRECTORIES
# =========================================================

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = BASE_DIR / "uploads"
DB_PATH = DATA_DIR / "civicpulse.db"

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)


# =========================================================
# FASTAPI APPLICATION
# =========================================================

app = FastAPI(
    title="CivicPulse API",
    version="0.4.0",
    description="Civic complaint management and analytics API",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5176",
        "http://127.0.0.1:5176",
    ],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =========================================================
# EXISTING ROUTERS
# =========================================================

app.include_router(analytics_router)
app.include_router(data_quality_router)
app.include_router(etl_router)
app.include_router(fuzzy_router)
app.include_router(fuzzy_review_router)
app.include_router(export_router)
app.include_router(auth_router)


# =========================================================
# STATIC PHOTO UPLOADS
# =========================================================

app.mount(
    "/uploads",
    StaticFiles(directory=str(UPLOAD_DIR)),
    name="uploads",
)


# =========================================================
# DATABASE CONNECTION
# =========================================================

@contextmanager
def get_connection():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row

    try:
        yield connection
        connection.commit()

    except Exception:
        connection.rollback()
        raise

    finally:
        connection.close()


# =========================================================
# DEPARTMENT MAPPING
# =========================================================

CATEGORY_DEPARTMENTS = {
    # Roads and transportation
    "Potholes / Damaged Roads": "Roads & Transportation",
    "Damaged Footpaths": "Roads & Transportation",
    "Traffic Signal Malfunction": "Roads & Transportation",
    "Missing / Damaged Road Signs": "Roads & Transportation",
    "Illegal Parking / Road Obstruction": "Roads & Transportation",

    # Waste and sanitation
    "Garbage Not Collected": "Waste & Sanitation",
    "Overflowing Public Dustbins": "Waste & Sanitation",
    "Illegal Dumping": "Waste & Sanitation",
    "Public Toilet Maintenance": "Waste & Sanitation",
    "Drain / Sewage Blockage": "Waste & Sanitation",

    # Public infrastructure
    "Streetlight Not Working": "Public Infrastructure",
    "Damaged Benches / Shelters": "Public Infrastructure",
    "Damaged Park Equipment": "Public Infrastructure",
    "Damaged Public Property": "Public Infrastructure",

    # Water and environment
    "Water Leakage": "Water & Environment",
    "Irregular Water Supply": "Water & Environment",
    "Waterlogging / Flooding": "Water & Environment",
    "Air Pollution / Excessive Dust": "Water & Environment",

    # Public safety
    "Fallen Tree / Dangerous Branches": "Public Safety",
    "Open Manhole / Uncovered Drain": "Public Safety",
    "Stray Animal Nuisance": "Public Safety",
    "Construction Debris Blocking Public Space": "Public Safety",

    # Civic services
    "Park / Garden Maintenance": "Civic Services",
    "Public Drainage / Stormwater Issue": "Civic Services",
    "Other Civic Issue": "Civic Services",

    # Older category labels for existing records
    "Roads & Potholes": "Roads & Transportation",
    "Garbage & Sanitation": "Waste & Sanitation",
    "Water Supply": "Water & Environment",
    "Streetlights": "Public Infrastructure",
    "Drainage": "Waste & Sanitation",
    "Public Safety": "Public Safety",
    "Other": "Civic Services",
}


def get_department_for_category(category: str) -> str:
    """
    Return the department for a complaint category.

    Uses an exact category match first, then keyword-based
    matching to support category labels that may differ slightly.
    """

    category = category.strip()

    if category in CATEGORY_DEPARTMENTS:
        return CATEGORY_DEPARTMENTS[category]

    value = category.lower()

    if any(word in value for word in [
        "road", "pothole", "footpath", "traffic",
        "parking", "sign"
    ]):
        return "Roads & Transportation"

    if any(word in value for word in [
        "garbage", "waste", "dustbin", "dumping",
        "toilet", "sewage", "sanitation"
    ]):
        return "Waste & Sanitation"

    if any(word in value for word in [
        "streetlight", "street light", "bench",
        "shelter", "park equipment", "public property"
    ]):
        return "Public Infrastructure"

    if any(word in value for word in [
        "water", "flood", "waterlogging",
        "pollution", "dust", "environment"
    ]):
        return "Water & Environment"

    if any(word in value for word in [
        "safety", "manhole", "animal",
        "fallen tree", "branch", "construction debris"
    ]):
        return "Public Safety"

    if any(word in value for word in [
        "park", "garden", "drainage", "stormwater"
    ]):
        return "Civic Services"

    return "Civic Services"


# =========================================================
# DATABASE INITIALIZATION AND MIGRATION
# =========================================================

def initialize_database():
    with get_connection() as connection:

        # -------------------------------------------------
        # Main complaints table
        # -------------------------------------------------

        connection.execute("""
            CREATE TABLE IF NOT EXISTS complaints (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                category TEXT NOT NULL,
                location TEXT NOT NULL,
                citizen_name TEXT NOT NULL,
                citizen_email TEXT NOT NULL,
                photo_path TEXT,
                status TEXT NOT NULL DEFAULT 'Submitted',
                created_at TEXT NOT NULL,
                department TEXT NOT NULL DEFAULT 'Civic Services',
                latitude REAL,
                longitude REAL,
                resolved_at TEXT
            )
        """)
        
        # -------------------------------------------------
        # Resolution evidence submitted by department
        # -------------------------------------------------

        connection.execute("""
            CREATE TABLE IF NOT EXISTS resolution_evidence (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id TEXT NOT NULL,
                photo_path TEXT NOT NULL,
                description TEXT NOT NULL,
                uploaded_at TEXT NOT NULL,
                uploaded_by TEXT NOT NULL DEFAULT 'Admin',
                latitude REAL,
                longitude REAL,
                FOREIGN KEY (complaint_id)
                    REFERENCES complaints (complaint_id)
            )
        """)

        # -------------------------------------------------
        # Citizen feedback and resolution verification
        # -------------------------------------------------

        connection.execute("""
            CREATE TABLE IF NOT EXISTS citizen_feedback (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id TEXT NOT NULL UNIQUE,
                citizen_email TEXT NOT NULL,
                decision TEXT NOT NULL
                    CHECK (
                        decision IN (
                            'verified',
                            'reinspection_requested'
                        )
                    ),
                rating INTEGER
                    CHECK (
                        rating IS NULL OR
                        rating BETWEEN 1 AND 5
                    ),
                review TEXT,
                reason TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (complaint_id)
                    REFERENCES complaints (complaint_id)
            )
        """)
                # Add admin review fields to citizen_feedback safely.
        # Existing feedback records will be preserved.
        feedback_columns = {
            row["name"]
            for row in connection.execute(
                "PRAGMA table_info(citizen_feedback)"
            ).fetchall()
        }

        if "admin_action" not in feedback_columns:
            connection.execute(
                "ALTER TABLE citizen_feedback ADD COLUMN admin_action TEXT"
            )

        if "admin_note" not in feedback_columns:
            connection.execute(
                "ALTER TABLE citizen_feedback ADD COLUMN admin_note TEXT"
            )

        if "reviewed_at" not in feedback_columns:
            connection.execute(
                "ALTER TABLE citizen_feedback ADD COLUMN reviewed_at TEXT"
            )

        if "reviewed_by" not in feedback_columns:
            connection.execute(
                "ALTER TABLE citizen_feedback ADD COLUMN reviewed_by TEXT"
            )

        # -------------------------------------------------
        # Index for resolution evidence lookup
        # -------------------------------------------------

        connection.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_resolution_evidence_complaint
            ON resolution_evidence (complaint_id)
        """)


        # -------------------------------------------------
        # Safely add new fields to an existing database
        # -------------------------------------------------

        existing_columns = {
            row["name"]
            for row in connection.execute(
                "PRAGMA table_info(complaints)"
            ).fetchall()
        }

        migrations = {
            "department": (
                "ALTER TABLE complaints "
                "ADD COLUMN department TEXT "
                "NOT NULL DEFAULT 'Civic Services'"
            ),
            "latitude": (
                "ALTER TABLE complaints "
                "ADD COLUMN latitude REAL"
            ),
            "longitude": (
                "ALTER TABLE complaints "
                "ADD COLUMN longitude REAL"
            ),
            "resolved_at": (
                "ALTER TABLE complaints "
                "ADD COLUMN resolved_at TEXT"
            ),
        }

        for column_name, migration_sql in migrations.items():
            if column_name not in existing_columns:
                connection.execute(migration_sql)

        # -------------------------------------------------
        # Populate department for existing complaints
        # -------------------------------------------------

        complaints = connection.execute("""
            SELECT complaint_id, category
            FROM complaints
        """).fetchall()

        for complaint in complaints:
            department = get_department_for_category(
                complaint["category"]
            )

            connection.execute(
                """
                UPDATE complaints
                SET department = ?
                WHERE complaint_id = ?
                """,
                (
                    department,
                    complaint["complaint_id"],
                ),
            )

        # -------------------------------------------------
        # Preserve resolution timestamp for existing cases
        # -------------------------------------------------

        connection.execute("""
            UPDATE complaints
            SET resolved_at = created_at
            WHERE status = 'Resolved'
              AND resolved_at IS NULL
        """)

        # -------------------------------------------------
        # Complaint status history table
        # -------------------------------------------------

        connection.execute("""
            CREATE TABLE IF NOT EXISTS complaint_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                complaint_id TEXT NOT NULL,
                previous_status TEXT,
                new_status TEXT NOT NULL,
                changed_at TEXT NOT NULL,
                actor_type TEXT NOT NULL,
                actor_name TEXT,
                notes TEXT,
                FOREIGN KEY (complaint_id)
                    REFERENCES complaints (complaint_id)
            )
        """)

        # -------------------------------------------------
        # Index for faster history retrieval
        # -------------------------------------------------

        connection.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_complaint_events_complaint_id
            ON complaint_events (complaint_id)
        """)

        # -------------------------------------------------
        # Index for dashboard queries
        # -------------------------------------------------

        connection.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_complaints_department
            ON complaints (department)
        """)

        connection.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_complaints_status
            ON complaints (status)
        """)

        connection.execute("""
            CREATE INDEX IF NOT EXISTS
            idx_complaints_created_at
            ON complaints (created_at)
        """)

        # -------------------------------------------------
        # Add baseline history for existing complaints
        # without any status history
        # -------------------------------------------------

        connection.execute("""
            INSERT INTO complaint_events (
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                actor_type,
                actor_name,
                notes
            )
            SELECT
                c.complaint_id,
                NULL,
                c.status,
                c.created_at,
                'system',
                'System',
                'Baseline history entry for an existing complaint. '
                'Earlier status transitions are unavailable.'
            FROM complaints c
            WHERE NOT EXISTS (
                SELECT 1
                FROM complaint_events e
                WHERE e.complaint_id = c.complaint_id
            )
        """)


initialize_database()


# =========================================================
# REQUEST MODELS
# =========================================================

class StatusUpdate(BaseModel):
    status: str

class CitizenFeedback(BaseModel):
    citizen_email: str
    decision: str
    rating: Optional[int] = None
    review: Optional[str] = None
    reason: Optional[str] = None


# =========================================================
# VALID STATUSES
# =========================================================

VALID_STATUSES = [
    "Submitted",
    "Under Review",
    "In Progress",
    "Resolved",
    "Rejected",
]


# =========================================================
# HELPER: CURRENT UTC TIMESTAMP
# =========================================================

def get_current_timestamp():
    return datetime.now(timezone.utc).isoformat()


# =========================================================
# HEALTH CHECK
# =========================================================

@app.get("/")
def health_check():
    return {
        "message": "CivicPulse API is running",
        "status": "healthy",
    }


# =========================================================
# CREATE COMPLAINT
# =========================================================

@app.post("/api/complaints", status_code=201)
async def create_complaint(
    title: str = Form(...),
    description: str = Form(...),
    category: str = Form(...),
    location: str = Form(...),
    citizen_name: str = Form(...),
    citizen_email: str = Form(...),
    latitude: Optional[str] = Form(None),
    longitude: Optional[str] = Form(None),
    photo: Optional[UploadFile] = File(None),
):

    # -----------------------------------------------------
    # Clean input
    # -----------------------------------------------------

    title = title.strip()
    description = description.strip()
    category = category.strip()
    location = location.strip()
    citizen_name = citizen_name.strip()
    citizen_email = citizen_email.strip()

    if not all([
        title,
        description,
        category,
        location,
        citizen_name,
        citizen_email,
    ]):
        raise HTTPException(
            status_code=400,
            detail="Please fill in all required fields.",
        )

    # -----------------------------------------------------
    # Validate GPS coordinates
    # -----------------------------------------------------

    latitude_value = None
    longitude_value = None

    if latitude not in (None, ""):
        try:
            latitude_value = float(latitude)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=400,
                detail="Invalid latitude value.",
            )

        if not -90 <= latitude_value <= 90:
            raise HTTPException(
                status_code=400,
                detail="Latitude must be between -90 and 90.",
            )

    if longitude not in (None, ""):
        try:
            longitude_value = float(longitude)
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=400,
                detail="Invalid longitude value.",
            )

        if not -180 <= longitude_value <= 180:
            raise HTTPException(
                status_code=400,
                detail="Longitude must be between -180 and 180.",
            )

    if (
        latitude_value is not None
        and longitude_value is None
    ) or (
        latitude_value is None
        and longitude_value is not None
    ):
        raise HTTPException(
            status_code=400,
            detail="Both latitude and longitude must be provided together.",
        )

    # -----------------------------------------------------
    # Determine department
    # -----------------------------------------------------

    department = get_department_for_category(category)

    # -----------------------------------------------------
    # PHOTO UPLOAD
    # -----------------------------------------------------

    photo_path = None

    if photo and photo.filename:

        allowed_types = {
            "image/jpeg",
            "image/png",
            "image/webp",
        }

        if photo.content_type not in allowed_types:
            raise HTTPException(
                status_code=400,
                detail="Photo must be JPG, PNG, or WEBP.",
            )

        contents = await photo.read()

        if len(contents) > 5 * 1024 * 1024:
            raise HTTPException(
                status_code=400,
                detail="Photo must be 5 MB or smaller.",
            )

        extension = Path(photo.filename).suffix.lower()

        if extension not in {
            ".jpg",
            ".jpeg",
            ".png",
            ".webp",
        }:
            extension = (
                ".jpg"
                if photo.content_type == "image/jpeg"
                else ".png"
                if photo.content_type == "image/png"
                else ".webp"
            )

        saved_name = f"{uuid.uuid4().hex}{extension}"

        (UPLOAD_DIR / saved_name).write_bytes(contents)

        photo_path = f"/uploads/{saved_name}"

    # -----------------------------------------------------
    # COMPLAINT DETAILS
    # -----------------------------------------------------

    complaint_id = "CP-" + uuid.uuid4().hex[:8].upper()
    created_at = get_current_timestamp()

    initial_status = "Submitted"
    resolved_at = None

    # -----------------------------------------------------
    # SAVE COMPLAINT AND INITIAL EVENT
    # -----------------------------------------------------

    with get_connection() as connection:

        connection.execute(
            """
            INSERT INTO complaints (
                complaint_id,
                title,
                description,
                category,
                location,
                citizen_name,
                citizen_email,
                photo_path,
                status,
                created_at,
                department,
                latitude,
                longitude,
                resolved_at
            )
            VALUES (
                ?, ?, ?, ?, ?, ?, ?, ?, ?,
                ?, ?, ?, ?, ?
            )
            """,
            (
                complaint_id,
                title,
                description,
                category,
                location,
                citizen_name,
                citizen_email,
                photo_path,
                initial_status,
                created_at,
                department,
                latitude_value,
                longitude_value,
                resolved_at,
            ),
        )

        # Record initial complaint status
        connection.execute(
            """
            INSERT INTO complaint_events (
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                actor_type,
                actor_name,
                notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                complaint_id,
                None,
                initial_status,
                created_at,
                "citizen",
                citizen_name,
                "Complaint submitted",
            ),
        )

    return {
        "complaint_id": complaint_id,
        "title": title,
        "category": category,
        "department": department,
        "location": location,
        "latitude": latitude_value,
        "longitude": longitude_value,
        "status": initial_status,
        "created_at": created_at,
        "resolved_at": resolved_at,
        "photo_url": photo_path,
        "message": "Complaint submitted successfully.",
    }


# =========================================================
# LIST ALL COMPLAINTS
# =========================================================

@app.get(
    "/api/complaints",
    dependencies=[Depends(require_admin)],
)
def list_complaints():

    with get_connection() as connection:

        rows = connection.execute(
            """
            SELECT *
            FROM complaints
            ORDER BY id DESC
            """
        ).fetchall()

    return [dict(row) for row in rows]


# =========================================================
# GET SINGLE COMPLAINT
# =========================================================


# =========================================================
# GET SINGLE COMPLAINT - PUBLIC SAFE RESPONSE
# =========================================================

@app.get("/api/complaints/{complaint_id}")
def get_complaint(complaint_id: str):

    complaint_id = complaint_id.strip().upper()

    with get_connection() as connection:

        row = connection.execute(
            """
            SELECT
                complaint_id,
                title,
                description,
                category,
                location,
                status,
                created_at,
                resolved_at,
                department
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=404,
            detail="Complaint not found.",
        )

    return dict(row)


# =========================================================
# UPDATE COMPLAINT STATUS
# =========================================================


# =========================================================
# UPDATE COMPLAINT STATUS - VALIDATED
# =========================================================

@app.patch(
    "/api/complaints/{complaint_id}/status",
    dependencies=[Depends(require_admin)],
)
def update_complaint_status(
    complaint_id: str,
    status_update: StatusUpdate,
):

    complaint_id = complaint_id.strip().upper()
    new_status = status_update.status.strip()

    if new_status not in VALID_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=(
                "Invalid status. Choose from: "
                + ", ".join(VALID_STATUSES)
            ),
        )

    # Resolution must use the proof submission endpoint.
    if new_status == "Resolved":
        raise HTTPException(
            status_code=400,
            detail=(
                "To resolve a complaint, submit resolution proof "
                "using the resolution endpoint."
            ),
        )

    # Define permitted status transitions.
    allowed_transitions = {
        "Submitted": [
            "Under Review",
            "In Progress",
            "Rejected",
        ],
        "Under Review": [
            "In Progress",
            "Rejected",
        ],
        "In Progress": [
            "Under Review",
            "Rejected",
        ],
        "Resolved": [],
        "Rejected": [],
    }

    with get_connection() as connection:

        existing = connection.execute(
            """
            SELECT complaint_id, status
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        previous_status = existing["status"]

        # Do not create duplicate history.
        if previous_status == new_status:

            row = connection.execute(
                """
                SELECT *
                FROM complaints
                WHERE complaint_id = ?
                """,
                (complaint_id,),
            ).fetchone()

            return {
                "message": "Complaint status is already set to this value.",
                "complaint": dict(row),
            }

        # Validate the requested transition.
        if new_status not in allowed_transitions.get(
            previous_status, []
        ):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Status cannot be changed from "
                    f"{previous_status} to {new_status}."
                ),
            )

        changed_at = get_current_timestamp()

        connection.execute(
            """
            UPDATE complaints
            SET status = ?,
                resolved_at = NULL
            WHERE complaint_id = ?
            """,
            (
                new_status,
                complaint_id,
            ),
        )

        # Record status history.
        connection.execute(
            """
            INSERT INTO complaint_events (
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                actor_type,
                actor_name,
                notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                "admin",
                "Admin",
                f"Status changed from {previous_status} to {new_status}",
            ),
        )

        row = connection.execute(
            """
            SELECT *
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

    return {
        "message": "Complaint status updated successfully.",
        "complaint": dict(row),
    }


# =========================================================
# SUBMIT RESOLUTION PROOF
# =========================================================

@app.post(
    "/api/complaints/{complaint_id}/resolution",
    dependencies=[Depends(require_admin)],
)
async def submit_resolution_proof(
    complaint_id: str,
    description: str = Form(...),
    photo: UploadFile = File(...),
):
    complaint_id = complaint_id.strip().upper()
    description = description.strip()

    if not description:
        raise HTTPException(
            status_code=400,
            detail="Please describe the work completed.",
        )

    if not photo or not photo.filename:
        raise HTTPException(
            status_code=400,
            detail="A resolution proof photograph is required.",
        )

    allowed_types = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
    }

    if photo.content_type not in allowed_types:
        raise HTTPException(
            status_code=400,
            detail="Proof must be JPG, PNG, or WEBP.",
        )

    contents = await photo.read()

    if len(contents) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=400,
            detail="Proof photograph must be 5 MB or smaller.",
        )

    extension = allowed_types[photo.content_type]
    saved_name = f"resolution_{uuid.uuid4().hex}{extension}"
    saved_path = UPLOAD_DIR / saved_name

    with get_connection() as connection:

        existing = connection.execute(
            """
            SELECT complaint_id, status
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        if existing["status"] == "Rejected":
            raise HTTPException(
                status_code=400,
                detail="A rejected complaint cannot be resolved.",
            )

        previous_status = existing["status"]
        changed_at = get_current_timestamp()
        photo_path = f"/uploads/{saved_name}"

        # Save the evidence photograph
        saved_path.write_bytes(contents)

        # Store resolution evidence
        connection.execute(
            """
            INSERT INTO resolution_evidence (
                complaint_id,
                photo_path,
                description,
                uploaded_at,
                uploaded_by
            )
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                complaint_id,
                photo_path,
                description,
                changed_at,
                "Admin",
            ),
        )

        # Update complaint status
        connection.execute(
            """
            UPDATE complaints
            SET status = 'Resolved',
                resolved_at = ?
            WHERE complaint_id = ?
            """,
            (changed_at, complaint_id),
        )

        # Record the resolution in complaint history
        if previous_status != "Resolved":
            connection.execute(
                """
                INSERT INTO complaint_events (
                    complaint_id,
                    previous_status,
                    new_status,
                    changed_at,
                    actor_type,
                    actor_name,
                    notes
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    complaint_id,
                    previous_status,
                    "Resolved",
                    changed_at,
                    "admin",
                    "Admin",
                    "Resolution proof submitted: " + description,
                ),
            )

    return {
        "message": "Resolution proof submitted successfully.",
        "complaint_id": complaint_id,
        "status": "Resolved",
        "photo_url": photo_path,
        "description": description,
        "uploaded_at": changed_at,
    }

# =========================================================
# GET RESOLUTION EVIDENCE FOR CITIZEN TRACKING
# =========================================================

@app.get("/api/complaints/{complaint_id}/resolution")
def get_resolution_evidence(complaint_id: str):

    complaint_id = complaint_id.strip().upper()

    with get_connection() as connection:

        complaint = connection.execute(
            """
            SELECT complaint_id, status
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not complaint:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        rows = connection.execute(
            """
            SELECT
                photo_path,
                description,
                uploaded_at,
                uploaded_by
            FROM resolution_evidence
            WHERE complaint_id = ?
            ORDER BY id DESC
            """,
            (complaint_id,),
        ).fetchall()

    return {
        "complaint_id": complaint_id,
        "status": complaint["status"],
        "evidence": [dict(row) for row in rows],
    }

# =========================================================
# SUBMIT CITIZEN FEEDBACK
# =========================================================

@app.post("/api/complaints/{complaint_id}/feedback")
def submit_citizen_feedback(
    complaint_id: str,
    feedback: CitizenFeedback,
):

    complaint_id = complaint_id.strip().upper()
    citizen_email = feedback.citizen_email.strip().lower()
    decision = feedback.decision.strip().lower()
    review = (feedback.review or "").strip()
    reason = (feedback.reason or "").strip()

    if not citizen_email:
        raise HTTPException(
            status_code=400,
            detail="Registered email is required.",
        )
        
    # Basic email format validation.
    if (
        len(citizen_email) > 254
        or "@" not in citizen_email
        or citizen_email.startswith("@")
        or citizen_email.endswith("@")
        or "." not in citizen_email.split("@")[-1]
    ):
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid email address.",
        )

    # Limit feedback text lengths.
    if len(review) > 2000:
        raise HTTPException(
            status_code=400,
            detail="Review must be 2000 characters or fewer.",
        )

    if len(reason) > 2000:
        raise HTTPException(
            status_code=400,
            detail="Reinspection reason must be 2000 characters or fewer.",
        )


    if decision not in ["verified", "reinspection_requested"]:
        raise HTTPException(
            status_code=400,
            detail="Invalid feedback decision.",
        )

    if decision == "verified":
        if feedback.rating is None or not 1 <= feedback.rating <= 5:
            raise HTTPException(
                status_code=400,
                detail="Please provide a rating between 1 and 5.",
            )

    if decision == "reinspection_requested" and not reason:
        raise HTTPException(
            status_code=400,
            detail="Please explain why reinspection is needed.",
        )

    with get_connection() as connection:

        complaint = connection.execute(
            """
            SELECT complaint_id, citizen_email, status
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not complaint:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        if complaint["citizen_email"].strip().lower() != citizen_email:
            raise HTTPException(
                status_code=403,
                detail="The email does not match this complaint.",
            )

        if complaint["status"] != "Resolved":
            raise HTTPException(
                status_code=400,
                detail="Feedback is available only after resolution.",
            )

        created_at = get_current_timestamp()

        connection.execute(
            """
            INSERT INTO citizen_feedback (
                complaint_id,
                citizen_email,
                decision,
                rating,
                review,
                reason,
                created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(complaint_id) DO UPDATE SET
                citizen_email = excluded.citizen_email,
                decision = excluded.decision,
                rating = excluded.rating,
                review = excluded.review,
                reason = excluded.reason,
                created_at = excluded.created_at
            """,
            (
                complaint_id,
                citizen_email,
                decision,
                feedback.rating if decision == "verified" else None,
                review if decision == "verified" else None,
                reason if decision == "reinspection_requested" else None,
                created_at,
            ),
        )

    return {
        "message": (
            "Thank you for confirming the resolution."
            if decision == "verified"
            else "Your reinspection request has been submitted."
        ),
        "complaint_id": complaint_id,
        "decision": decision,
        "created_at": created_at,
    }

@app.get(
    "/api/admin/citizen-feedback",
    dependencies=[Depends(require_admin)],
)
def get_all_citizen_feedback():
    with get_connection() as connection:
        rows = connection.execute(
            """
            SELECT
                cf.complaint_id,
                c.title,
                c.location,
                c.department,
                c.status,
                cf.citizen_email,
                cf.decision,
                cf.rating,
                cf.review,
                cf.reason,
                cf.created_at,
                cf.admin_action,
                cf.admin_note,
                cf.reviewed_at,
                cf.reviewed_by
            FROM citizen_feedback cf
            JOIN complaints c
                ON c.complaint_id = cf.complaint_id
            ORDER BY cf.created_at DESC
            """
        ).fetchall()

    return {
        "total": len(rows),
        "feedback": [dict(row) for row in rows],
    }
@app.post(
    "/api/admin/complaints/{complaint_id}/reinspection",
    dependencies=[Depends(require_admin)],
)
def review_reinspection_request(
    complaint_id: str,
    action: str = Form(...),
    admin_note: str = Form(...),
):
    complaint_id = complaint_id.strip().upper()
    action = action.strip().lower()
    admin_note = admin_note.strip()

    if action not in ["reopen", "dismiss"]:
        raise HTTPException(
            status_code=400,
            detail="Action must be reopen or dismiss.",
        )

    if not admin_note:
        raise HTTPException(
            status_code=400,
            detail="Please provide an explanation for this action.",
        )

    with get_connection() as connection:
        complaint = connection.execute(
            """
            SELECT complaint_id, status
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not complaint:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        feedback = connection.execute(
            """
            SELECT decision, admin_action
            FROM citizen_feedback
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not feedback or feedback["decision"] != "reinspection_requested":
            raise HTTPException(
                status_code=400,
                detail="No reinspection request exists for this complaint.",
            )

        if feedback["admin_action"] is not None:
            raise HTTPException(
                status_code=400,
                detail="This reinspection request has already been reviewed.",
            )

        if complaint["status"] != "Resolved":
            raise HTTPException(
                status_code=400,
                detail="Only resolved complaints can be reviewed for reinspection.",
            )

        changed_at = get_current_timestamp()

        if action == "reopen":
            connection.execute(
                """
                UPDATE complaints
                SET status = 'In Progress',
                    resolved_at = NULL
                WHERE complaint_id = ?
                """,
                (complaint_id,),
            )

            connection.execute(
                """
                INSERT INTO complaint_events (
                    complaint_id,
                    previous_status,
                    new_status,
                    changed_at,
                    actor_type,
                    actor_name,
                    notes
                )
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    complaint_id,
                    "Resolved",
                    "In Progress",
                    changed_at,
                    "admin",
                    "Admin",
                    "Reinspection approved: " + admin_note,
                ),
            )

        connection.execute(
            """
            UPDATE citizen_feedback
            SET admin_action = ?,
                admin_note = ?,
                reviewed_at = ?,
                reviewed_by = ?
            WHERE complaint_id = ?
            """,
            (
                action,
                admin_note,
                changed_at,
                "Admin",
                complaint_id,
            ),
        )

    return {
        "message": (
            "Complaint reopened for reinspection."
            if action == "reopen"
            else "Reinspection request dismissed."
        ),
        "complaint_id": complaint_id,
        "action": action,
        "reviewed_at": changed_at,
    }

# =========================================================
# GET COMPLAINT STATUS HISTORY
# =========================================================

@app.get("/api/complaints/{complaint_id}/history")
def get_complaint_history(complaint_id: str):

    complaint_id = complaint_id.strip().upper()

    with get_connection() as connection:

        # Confirm complaint exists
        complaint = connection.execute(
            """
            SELECT complaint_id
            FROM complaints
            WHERE complaint_id = ?
            """,
            (complaint_id,),
        ).fetchone()

        if not complaint:
            raise HTTPException(
                status_code=404,
                detail="Complaint not found.",
            )

        # Retrieve all status events
        rows = connection.execute(
            """
            SELECT
                id,
                complaint_id,
                previous_status,
                new_status,
                changed_at,
                actor_type,
                actor_name,
                notes
            FROM complaint_events
            WHERE complaint_id = ?
            ORDER BY id ASC
            """,
            (complaint_id,),
        ).fetchall()

    return {
        "complaint_id": complaint_id,
        "total_events": len(rows),
        "history": [dict(row) for row in rows],
    }


