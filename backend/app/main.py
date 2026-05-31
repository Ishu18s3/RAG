import os
import time
import logging
from typing import List
from fastapi import FastAPI, UploadFile, File, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from sqlalchemy.orm import Session
from pypdf import PdfReader

# App imports
from backend.app.config import settings
from backend.app.db import init_db, get_db, DocumentMetadata, AgentExecutionLog, QueryFeedback
from backend.app.cache import prompt_cache
from backend.app.vector_store import vector_store
from backend.app.agents.graph import compiled_graph

# Setup logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger("rag-app")

app = FastAPI(
    title="Enterprise Multi-Agent RAG API",
    description="Stateful retrieval-augmented generation backend utilizing LangGraph orchestrations.",
    version="1.0.0"
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Adjust for production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("startup")
def on_startup():
    logger.info("Starting up Enterprise Multi-Agent RAG API...")
    # Initialize SQL database tables
    init_db()

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "timestamp": time.time(),
        "llm_provider": settings.LLM_PROVIDER,
        "use_qdrant": vector_store.use_qdrant,
        "use_redis": prompt_cache.use_redis
    }

class QueryRequest(BaseModel):
    query: str

class QueryResponse(BaseModel):
    id: int
    query: str
    refined_query: str
    response: str
    cache_hit: bool
    execution_time_seconds: float
    safety_passed: bool
    logs: list

@app.post("/api/query", response_model=QueryResponse)
def execute_query(payload: QueryRequest, db: Session = Depends(get_db)):
    query_text = payload.query.strip()
    if not query_text:
        raise HTTPException(status_code=400, detail="Query cannot be empty.")
        
    start_time = time.time()
    logger.info(f"Received query request: '{query_text}'")
    
    # Initialize LangGraph state
    initial_state = {
        "query": query_text,
        "refined_query": "",
        "raw_documents": [],
        "relevant_documents": [],
        "generation": "",
        "safety_check": {},
        "cache_hit": False,
        "retry_count": 0,
        "logs": []
    }
    
    try:
        # Run LangGraph Orchestrator
        final_state = compiled_graph.invoke(initial_state)
        
        # Calculate execution time
        execution_time = time.time() - start_time
        
        # Extract properties
        refined_query = final_state.get("refined_query", "")
        response_text = final_state.get("generation", "")
        cache_hit = final_state.get("cache_hit", False)
        safety_check = final_state.get("safety_check", {})
        safety_passed = safety_check.get("is_safe", True)
        steps_logs = final_state.get("logs", [])
        
        # Save to database
        log_entry = AgentExecutionLog(
            query=query_text,
            refined_query=refined_query,
            response=response_text,
            cache_hit=cache_hit,
            execution_time_seconds=execution_time,
            safety_passed=safety_passed,
            safety_report=safety_check,
            steps_trace=steps_logs
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)
        
        return QueryResponse(
            id=log_entry.id,
            query=query_text,
            refined_query=refined_query,
            response=response_text,
            cache_hit=cache_hit,
            execution_time_seconds=execution_time,
            safety_passed=safety_passed,
            logs=steps_logs
        )
        
    except Exception as e:
        logger.exception("Error executing query workflow")
        raise HTTPException(
            status_code=500,
            detail=f"Agent workflow execution error: {str(e)}"
        )

@app.post("/api/ingest")
async def ingest_document(file: UploadFile = File(...), db: Session = Depends(get_db)):
    filename = file.filename
    content = ""
    
    # Verify file extension
    file_ext = os.path.splitext(filename)[1].lower()
    if file_ext not in [".txt", ".pdf"]:
        raise HTTPException(
            status_code=400, 
            detail="Unsupported file format. Only PDF and TXT documents are supported."
        )
        
    try:
        # Read content based on file type
        if file_ext == ".txt":
            content_bytes = await file.read()
            content = content_bytes.decode("utf-8", errors="ignore")
        elif file_ext == ".pdf":
            pdf_reader = PdfReader(file.file)
            text_parts = []
            for page in pdf_reader.pages:
                text_parts.append(page.extract_text() or "")
            content = "\n".join(text_parts)
            
        if not content.strip():
            raise HTTPException(status_code=400, detail="The uploaded document is empty.")
            
        # Ingest to vector database
        ingest_result = vector_store.ingest_document(filename, content)
        file_hash = ingest_result["file_hash"]
        chunk_count = ingest_result["chunk_count"]
        
        # Check if metadata already exists in DB
        existing = db.query(DocumentMetadata).filter(DocumentMetadata.file_hash == file_hash).first()
        if existing:
            # Update chunk count
            existing.chunk_count = chunk_count
            existing.file_size_bytes = len(content)
            db.commit()
            db.refresh(existing)
            doc_id = existing.id
        else:
            # Create new metadata entry
            metadata = DocumentMetadata(
                filename=filename,
                file_hash=file_hash,
                chunk_count=chunk_count,
                file_size_bytes=len(content)
            )
            db.add(metadata)
            db.commit()
            db.refresh(metadata)
            doc_id = metadata.id
            
        return {
            "status": "success",
            "document_id": doc_id,
            "filename": filename,
            "chunk_count": chunk_count,
            "file_size_bytes": len(content)
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Error ingesting file")
        raise HTTPException(
            status_code=500,
            detail=f"Failed to ingest file: {str(e)}"
        )

@app.get("/api/documents")
def get_documents(db: Session = Depends(get_db)):
    docs = db.query(DocumentMetadata).order_by(DocumentMetadata.created_at.desc()).all()
    return [
        {
            "id": d.id,
            "filename": d.filename,
            "file_hash": d.file_hash,
            "chunk_count": d.chunk_count,
            "file_size_bytes": d.file_size_bytes,
            "created_at": d.created_at.isoformat()
        } for d in docs
    ]

@app.get("/api/metrics")
def get_metrics(db: Session = Depends(get_db)):
    logs = db.query(AgentExecutionLog).all()
    total_queries = len(logs)
    
    if total_queries == 0:
        return {
            "total_queries": 0,
            "avg_latency_seconds": 0.0,
            "cache_hit_rate": 0.0,
            "safety_pass_rate": 100.0,
            "safety_violations_blocked": 0,
            "recent_latency": []
        }
        
    avg_latency = sum(l.execution_time_seconds for l in logs) / total_queries
    cache_hits = sum(1 for l in logs if l.cache_hit)
    safety_violations = sum(1 for l in logs if not l.safety_passed)
    
    # Get last 10 query latencies
    recent_logs = db.query(AgentExecutionLog).order_by(AgentExecutionLog.created_at.desc()).limit(10).all()
    recent_latency = [
        {
            "query": l.query[:30] + ("..." if len(l.query) > 30 else ""),
            "latency": round(l.execution_time_seconds, 2),
            "timestamp": l.created_at.strftime("%H:%M:%S")
        } for l in reversed(recent_logs)
    ]
    
    return {
        "total_queries": total_queries,
        "avg_latency_seconds": round(avg_latency, 2),
        "cache_hit_rate": round((cache_hits / total_queries) * 100, 1),
        "safety_pass_rate": round(((total_queries - safety_violations) / total_queries) * 100, 1),
        "safety_violations_blocked": safety_violations,
        "recent_latency": recent_latency
    }

class FeedbackRequest(BaseModel):
    rating: str
    comment: str = ""

@app.post("/api/query/{log_id}/feedback")
def submit_feedback(log_id: int, payload: FeedbackRequest, db: Session = Depends(get_db)):
    # Validate log exists
    log = db.query(AgentExecutionLog).filter(AgentExecutionLog.id == log_id).first()
    if not log:
        raise HTTPException(status_code=404, detail="Query log not found.")
        
    feedback = QueryFeedback(
        query_log_id=log_id,
        rating=payload.rating.lower(),
        comment=payload.comment
    )
    db.add(feedback)
    db.commit()
    return {"status": "success", "message": "Feedback submitted successfully."}

@app.post("/api/clear-db")
def clear_db(db: Session = Depends(get_db)):
    """Resets vectors, tables, and cache for clean demonstration."""
    try:
        # Clear vector database
        vector_store.clear_database()
        # Clear prompt cache
        prompt_cache.clear()
        
        # Truncate tables
        db.query(QueryFeedback).delete()
        db.query(AgentExecutionLog).delete()
        db.query(DocumentMetadata).delete()
        db.commit()
        
        return {"status": "success", "message": "System database, cache, and vector store reset successfully."}
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Reset failure: {str(e)}")
