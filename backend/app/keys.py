"""One key per sensor. Only a hash is stored, so a copied database does not reveal any keys."""
import hashlib
import secrets

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models import Plot


def hash_key(key: str) -> str:
    # Keys are 256 random bits, so a plain hash is enough. Passwords would need a slow one.
    return hashlib.sha256(key.encode()).hexdigest()


def sensor_field(x_api_key: str = Header(min_length=20, max_length=100), db: Session = Depends(get_db)) -> Plot:
    plot = db.scalar(select(Plot).where(Plot.key_hash == hash_key(x_api_key)))
    if plot is None:
        raise HTTPException(401, "Unknown sensor key")
    return plot


def issue_key_for_field(position: int) -> str:
    from app.seed import prepare

    prepare()
    with SessionLocal() as db:
        plot = db.scalar(select(Plot).where(Plot.position == position))
        if plot is None:
            return f"There is no field {position}. Use 1 to 9."
        key = secrets.token_urlsafe(32)
        plot.key_hash = hash_key(key)
        db.commit()
        return (
            f"Sensor key for field {position}, {plot.name}:\n\n  {key}\n\n"
            "Put it in hardware/processing/secrets.h. It is not shown again, and any older key has stopped working."
        )
