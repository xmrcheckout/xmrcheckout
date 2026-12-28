from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

from .config import DATABASE_URL

engine = create_engine(DATABASE_URL, pool_pre_ping=True, hide_parameters=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
        # Record only the reason after releasing the request's locks and
        # connection. A failed metrics write cannot change the HTTP result.
        reason = db.info.pop("admission_rejection", None)
        if reason:
            from sqlalchemy.exc import SQLAlchemyError
            from sqlalchemy import func
            from .models import AdmissionRejection
            try:
                with SessionLocal.begin() as metrics:
                    metrics.add(AdmissionRejection(kind=reason, created_at=func.now()))
            except SQLAlchemyError:
                import logging
                logging.getLogger(__name__).warning("Could not record admission rejection")
