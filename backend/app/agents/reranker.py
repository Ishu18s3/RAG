import json
import logging
from datetime import datetime
from typing import Dict, Any, List
from backend.app.agents.state import AgentState
from backend.app.agents.llm import call_llm

logger = logging.getLogger(__name__)

def reranker_node(state: AgentState) -> Dict[str, Any]:
    """
    Re-ranker Agent: Grades raw retrieved document chunks for semantic relevance.
    Discards chunks that do not align with the query intent to prevent hallucinations 
    and save context window tokens.
    """
    query = state.get("refined_query", "") or state.get("query", "")
    raw_docs = state.get("raw_documents", [])
    
    if not raw_docs:
        logger.info("No raw documents found to re-rank.")
        return {
            "relevant_documents": [],
            "logs": state.get("logs", []) + [{
                "agent": "Semantic Re-ranker Agent",
                "message": "No documents retrieved to re-rank.",
                "timestamp": datetime.utcnow().isoformat(),
                "data": {"relevant_count": 0}
            }]
        }
        
    logger.info(f"Re-ranking {len(raw_docs)} documents against query: '{query}'")
    
    # Construct formatting list of documents for LLM to grade
    docs_to_grade = []
    for doc in raw_docs:
        docs_to_grade.append(f"ID: {doc['id']}\nSource: {doc['filename']}\nContent: {doc['text']}\n---")
        
    documents_str = "\n".join(docs_to_grade)
    
    system_instruction = (
        "You are an expert Re-ranker Agent. Grade the relevance of the retrieved document chunks "
        "against the user query. Identify which chunks are directly relevant and helpful "
        "for answering the query and which ones are off-topic or noisy. "
        "You must respond ONLY with a JSON object in this format:\n"
        "{\n"
        "  \"relevant_doc_ids\": [\"id-1\", \"id-2\"],\n"
        "  \"reasons\": {\n"
        "     \"id-1\": \"Directly covers the core question regarding XYZ\",\n"
        "     \"id-2\": \"Contains supplementary context supporting the solution\"\n"
        "  }\n"
        "}"
    )
    
    prompt = f"Query: {query}\n\nDocuments to Grade:\n{documents_str}"
    
    relevant_docs = []
    reasons = {}
    
    try:
        response_text = call_llm(
            prompt=prompt,
            system_instruction=system_instruction,
            json_mode=True
        )
        parsed_data = json.loads(response_text)
        relevant_ids = parsed_data.get("relevant_doc_ids", [])
        reasons = parsed_data.get("reasons", {})
        
        # Filter raw docs based on LLM decision
        for doc in raw_docs:
            if doc["id"] in relevant_ids:
                # Add re-ranker justification to the doc metadata
                doc_copy = doc.copy()
                doc_copy["relevance_reason"] = reasons.get(doc["id"], "Semantic relevance match.")
                relevant_docs.append(doc_copy)
                
    except Exception as e:
        logger.error(f"Error in Re-ranker Agent: {e}. Falling back to default scoring threshold.")
        # Fallback: keep documents with vector similarity score > 0.4
        relevant_docs = [doc for doc in raw_docs if doc.get("score", 1.0) >= 0.4]
        for doc in relevant_docs:
            doc["relevance_reason"] = "Fallback score-based threshold mapping."
            
    log_entry = {
        "agent": "Semantic Re-ranker Agent",
        "message": f"Evaluated {len(raw_docs)} documents. Retained {len(relevant_docs)} as highly relevant. Filtered out {len(raw_docs) - len(relevant_docs)} docs.",
        "timestamp": datetime.utcnow().isoformat(),
        "data": {
            "retained_count": len(relevant_docs),
            "reasons": reasons,
            "relevant_documents": [{"id": d["id"], "filename": d["filename"]} for d in relevant_docs]
        }
    }
    
    return {
        "relevant_documents": relevant_docs,
        "logs": state.get("logs", []) + [log_entry]
    }
