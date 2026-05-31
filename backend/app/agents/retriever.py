import logging
from datetime import datetime
from typing import Dict, Any
from backend.app.agents.state import AgentState
from backend.app.vector_store import vector_store

logger = logging.getLogger(__name__)

def retriever_node(state: AgentState) -> Dict[str, Any]:
    """
    Retriever Node: Calls Qdrant (or local fallback) to fetch top K matching 
    document chunks based on the refined search query.
    """
    refined_query = state.get("refined_query", "")
    if not refined_query:
        refined_query = state.get("query", "")
        
    logger.info(f"Retriever Node fetching docs for query: '{refined_query}'")
    
    try:
        # Search for top 6 chunks to allow re-ranking to filter
        docs = vector_store.search_documents(refined_query, top_k=6)
        logger.info(f"Retriever found {len(docs)} documents.")
    except Exception as e:
        logger.error(f"Error in Retriever Node: {e}")
        docs = []
        
    log_entry = {
        "agent": "Vector DB Retriever",
        "message": f"Successfully retrieved {len(docs)} document chunks matching search parameters.",
        "timestamp": datetime.utcnow().isoformat(),
        "data": {
            "retrieved_count": len(docs),
            "documents": [{"id": d["id"], "score": d["score"], "filename": d["filename"]} for d in docs]
        }
    }
    
    return {
        "raw_documents": docs,
        "logs": state.get("logs", []) + [log_entry]
    }
