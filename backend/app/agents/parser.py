import json
import logging
from datetime import datetime
from typing import Dict, Any
from backend.app.agents.state import AgentState
from backend.app.agents.llm import call_llm

logger = logging.getLogger(__name__)

def parser_node(state: AgentState) -> Dict[str, Any]:
    """
    Parser Agent: Parses the incoming user query, removes conversational noise, 
    refines spelling, expands query context, and categorizes intent.
    """
    query = state.get("query", "")
    logger.info(f"Parser Node executing for query: '{query}'")
    
    system_instruction = (
        "You are an expert Query Parser Agent. Your job is to parse incoming database queries, "
        "strip conversational filler, extract primary keywords, and identify query search intent. "
        "You must respond ONLY with a JSON object in this format:\n"
        "{\n"
        "  \"refined_query\": \"cleaned and search-optimized query\",\n"
        "  \"search_keywords\": [\"list\", \"of\", \"keywords\"],\n"
        "  \"intent\": \"informational\" | \"navigational\" | \"transactional\" | \"malicious_injection\"\n"
        "}"
    )
    
    prompt = f"User Query: {query}"
    
    try:
        response_text = call_llm(
            prompt=prompt,
            system_instruction=system_instruction,
            json_mode=True
        )
        # Parse JSON output
        parsed_data = json.loads(response_text)
        refined_query = parsed_data.get("refined_query", query)
        keywords = parsed_data.get("search_keywords", [])
        intent = parsed_data.get("intent", "informational")
    except Exception as e:
        logger.error(f"Error in Parser Agent: {e}")
        refined_query = query
        keywords = [w for w in query.split() if len(w) > 3]
        intent = "informational"
        
    log_entry = {
        "agent": "Query Parser Agent",
        "message": f"Refined query to: '{refined_query}' (Intent: {intent}). Keywords: {', '.join(keywords)}",
        "timestamp": datetime.utcnow().isoformat(),
        "data": {
            "refined_query": refined_query,
            "keywords": keywords,
            "intent": intent
        }
    }
    
    # Return updates to state
    return {
        "refined_query": refined_query,
        "logs": state.get("logs", []) + [log_entry]
    }
