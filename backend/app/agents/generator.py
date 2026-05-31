import logging
from datetime import datetime
from typing import Dict, Any, List
from backend.app.config import settings
from backend.app.agents.state import AgentState
from backend.app.agents.llm import call_llm
from backend.app.cache import prompt_cache

logger = logging.getLogger(__name__)

def generator_node(state: AgentState) -> Dict[str, Any]:
    """
    Generator Agent: Formulates a precise, professional response using the 
    relevance-ranked document context. Includes Redis prompt caching to save tokens.
    """
    query = state.get("refined_query", "") or state.get("query", "")
    relevant_docs = state.get("relevant_documents", [])
    
    # 1. Gather document hashes for cache checking
    doc_hashes = [d.get("id", "") for d in relevant_docs]
    if not doc_hashes:
        # If no specific IDs, use document hashes
        doc_hashes = [d.get("doc_hash", "") for d in relevant_docs]
        
    # 2. Check Redis / In-memory Cache
    cached_response = prompt_cache.get(query, doc_hashes)
    if cached_response:
        logger.info("Cache hit in Generator node!")
        log_entry = {
            "agent": "Response Generator Agent",
            "message": "Prompt cache hit! Loaded response directly from Redis cache, bypassing LLM.",
            "timestamp": datetime.utcnow().isoformat(),
            "data": {
                "cache_hit": True,
                "context_used_count": len(relevant_docs)
            }
        }
        return {
            "generation": cached_response,
            "cache_hit": True,
            "logs": state.get("logs", []) + [log_entry]
        }
        
    # Cache Miss - Generate using LLM
    logger.info("Cache miss in Generator node. Invoking LLM...")
    
    context_str = ""
    if relevant_docs:
        context_parts = []
        for idx, doc in enumerate(relevant_docs):
            context_parts.append(
                f"[Document {idx+1}] File: {doc['filename']}\nContent: {doc['text']}"
            )
        context_str = "\n\n".join(context_parts)
    else:
        context_str = "No relevant source documentation was found in the knowledge base."
        
    system_instruction = (
        "You are an expert Response Generator Agent. Answer the user query using only "
        "the provided document contexts. Maintain a professional, executive tone. "
        "Cite the document sources (e.g. filename) in your response when referencing facts. "
        "If the document context is insufficient to answer the query, state that you cannot find "
        "the answer in the current knowledge base."
    )
    
    prompt = f"Context Documents:\n{context_str}\n\nQuery: {query}"
    
    try:
        generation = call_llm(
            prompt=prompt,
            system_instruction=system_instruction,
            json_mode=False
        )
        
        # Write to cache
        prompt_cache.set(query, doc_hashes, generation)
        
    except Exception as e:
        logger.error(f"Error in Generator Agent: {e}")
        generation = "I encountered an issue generating the response. Please try again or check the system logs."
        
    log_entry = {
        "agent": "Response Generator Agent",
        "message": f"Cache miss. Generated fresh response using LLM ({settings.LLM_PROVIDER.upper()}). Saved response to Redis cache.",
        "timestamp": datetime.utcnow().isoformat(),
        "data": {
            "cache_hit": False,
            "context_used_count": len(relevant_docs),
            "response_length_chars": len(generation)
        }
    }
    
    return {
        "generation": generation,
        "cache_hit": False,
        "logs": state.get("logs", []) + [log_entry]
    }
