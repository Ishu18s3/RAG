import json
import logging
from datetime import datetime
from typing import Dict, Any, List
from sqlalchemy import create_engine, Column, Integer, String, Text, Boolean, DateTime, Float, JSON
from sqlalchemy.orm import declarative_base, sessionmaker
from backend.app.config import settings

# Setup logging
logger = logging.getLogger(__name__)

# SQLAlchemy setup
# We use standard synchronous database operations for safety and simplicity,
# but we can wrap them cleanly.
engine = create_engine(settings.DATABASE_URL)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

class DocumentMetadata(Base):
    __tablename__ = "document_metadata"

    id = Column(Integer, primary_key=True, index=True)
    filename = Column(String(255), nullable=False)
    file_hash = Column(String(64), unique=True, nullable=False, index=True)
    chunk_count = Column(Integer, default=0)
    file_size_bytes = Column(Integer, default=0)
    created_at = Column(DateTime, default=datetime.utcnow)

class AgentExecutionLog(Base):
    __tablename__ = "agent_execution_logs"

    id = Column(Integer, primary_key=True, index=True)
    query = Column(Text, nullable=False)
    refined_query = Column(Text)
    response = Column(Text)
    cache_hit = Column(Boolean, default=False)
    execution_time_seconds = Column(Float, default=0.0)
    safety_passed = Column(Boolean, default=True)
    safety_report = Column(JSON)  # Stores details of safety violation if any
    steps_trace = Column(JSON)    # Stores logs of intermediate nodes for visualization
    created_at = Column(DateTime, default=datetime.utcnow)

class QueryFeedback(Base):
    __tablename__ = "query_feedback"

    id = Column(Integer, primary_key=True, index=True)
    query_log_id = Column(Integer, nullable=False, index=True)
    rating = Column(String(10), nullable=False)  # 'up' or 'down'
    comment = Column(Text)
    created_at = Column(DateTime, default=datetime.utcnow)

def init_db():
    try:
        # Create all tables if they don't exist
        Base.metadata.create_all(bind=engine)
        logger.info("Database tables initialized successfully.")
        return True
    except Exception as e:
        logger.error(f"Error initializing database: {e}")
        return False

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
