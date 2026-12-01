
import os
from datetime import datetime, timedelta, timezone

import jwt
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel


# Load environment variables from backend/.env
BACKEND_DIR = os.path.dirname(
    os.path.dirname(os.path.abspath(__file__))
)

ENV_PATH = os.path.join(BACKEND_DIR, ".env")
load_dotenv(ENV_PATH)


ADMIN_USERNAME = os.getenv("ADMIN_USERNAME")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD")
JWT_SECRET = os.getenv("JWT_SECRET")

JWT_ALGORITHM = "HS256"
TOKEN_EXPIRY_MINUTES = 60


if not ADMIN_USERNAME or not ADMIN_PASSWORD or not JWT_SECRET:
    raise RuntimeError(
        "Missing ADMIN_USERNAME, ADMIN_PASSWORD, "
        "or JWT_SECRET in backend/.env"
    )


router = APIRouter(
    prefix="/api/auth",
    tags=["Authentication"],
)

security = HTTPBearer()


class LoginRequest(BaseModel):
    username: str
    password: str


def create_access_token(username: str):
    expires_at = datetime.now(timezone.utc) + timedelta(
        minutes=TOKEN_EXPIRY_MINUTES
    )

    payload = {
        "sub": username,
        "role": "admin",
        "exp": expires_at,
    }

    token = jwt.encode(
        payload,
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )

    return token


def require_admin(
    credentials: HTTPAuthorizationCredentials = Depends(security),
):
    token = credentials.credentials

    try:
        payload = jwt.decode(
            token,
            JWT_SECRET,
            algorithms=[JWT_ALGORITHM],
        )

        username = payload.get("sub")
        role = payload.get("role")

        if username != ADMIN_USERNAME or role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Admin access required",
            )

        return {
            "username": username,
            "role": role,
        }

    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=401,
            detail="Login session expired. Please log in again.",
        )

    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=401,
            detail="Invalid authentication token",
        )


@router.post("/login")
def login(payload: LoginRequest):
    if (
        payload.username != ADMIN_USERNAME
        or payload.password != ADMIN_PASSWORD
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect username or password",
        )

    token = create_access_token(payload.username)

    return {
        "access_token": token,
        "token_type": "bearer",
        "expires_in": TOKEN_EXPIRY_MINUTES * 60,
        "user": {
            "username": payload.username,
            "role": "admin",
        },
    }


@router.get("/me")
def get_current_admin(
    admin: dict = Depends(require_admin),
):
    return {
        "authenticated": True,
        "user": admin,
    }
