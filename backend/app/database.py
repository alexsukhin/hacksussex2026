from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker
from sqlalchemy.pool import QueuePool

from app.config import DATABASE_URL, DEMO

# Requests run on several threads, so each one gets its own connection. Sharing one SQLite
# connection between threads gives wrong answers and can crash Python.
options = {"connect_args": {"check_same_thread": False}} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, poolclass=QueuePool, **options)
if DEMO:
    keep_demo_alive = engine.raw_connection()  # SQLite drops an in-memory database when its last connection closes

SessionLocal = sessionmaker(autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    with SessionLocal() as db:
        yield db
