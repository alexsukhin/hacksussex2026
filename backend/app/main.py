from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import CORS_ORIGINS, ROOT
from app.routers import farm, readings
from app.seed import prepare


@asynccontextmanager
async def lifespan(_: FastAPI):
    prepare()
    yield


app = FastAPI(title="GreenField", version="2.0.0", lifespan=lifespan)

# The dashboard is served from here, so no other site needs access unless you list it.
if CORS_ORIGINS:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=CORS_ORIGINS,
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Content-Type", "X-API-Key"],
    )


@app.middleware("http")
async def security_headers(request, call_next):
    response = await call_next(request)
    if not request.url.path.startswith(("/docs", "/openapi")):
        response.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Cache-Control"] = "no-cache"  # check for a newer file each time
    return response


app.include_router(readings.router)
app.include_router(farm.router)
app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="dashboard")
