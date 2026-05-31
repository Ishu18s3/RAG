import logging
from datetime import datetime
from typing import Dict, Any
from langgraph.graph import StateGraph, END
from backend.app.agents.state import AgentState
from backend.app.agents.parser import parser_node
from backend.app.agents.retriever import retriever_node
from backend.app.agents.reranker import reranker_node
from backend.app.agents.generator import generator_node
from backend.app.agents.guardrails import safety_node

logger = logging.getLogger(__name__)

# Fallback node when safety checks fail continuously
def fallback_node(state: AgentState) -> Dict[str, Any]:
    log_entry = {
        "agent": "System Fallback Node",
        "message": "Maximum safety verification retries exceeded. Bypassing response to protect security & prevent hallucinations.",
        "timestamp": datetime.utcnow().isoformat(),
        "data": {}
    }
    return {
        "generation": "I apologize, but I could not formulate a response that satisfies our strict security and fact-grounding guardrails. The retrieved sources did not contain enough verified information.",
        "logs": state.get("logs", []) + [log_entry]
    }

# Increment retry counter
def increment_retry_node(state: AgentState) -> Dict[str, Any]:
    return {
        "retry_count": state.get("retry_count", 0) + 1
    }

# Conditional routing logic after safety audit
def route_after_safety(state: AgentState) -> str:
    safety_check = state.get("safety_check", {})
    if safety_check.get("is_safe", True):
        logger.info("Safety check passed. Routing to END.")
        return "end"
        
    retries = state.get("retry_count", 0)
    if retries < 1:  # Allow 1 correction retry
        logger.warning(f"Safety check failed. Retry count: {retries}. Routing to Generator for correction.")
        return "retry"
    else:
        logger.error(f"Safety check failed. Max retries reached. Routing to fallback.")
        return "fallback"

# Construct state graph
workflow = StateGraph(AgentState)

# Add Nodes
workflow.add_node("parser", parser_node)
workflow.add_node("retriever", retriever_node)
workflow.add_node("reranker", reranker_node)
workflow.add_node("generator", generator_node)
workflow.add_node("safety", safety_node)
workflow.add_node("increment_retry", increment_retry_node)
workflow.add_node("fallback", fallback_node)

# Define Transitions
workflow.set_entry_point("parser")
workflow.add_edge("parser", "retriever")
workflow.add_edge("retriever", "reranker")
workflow.add_edge("reranker", "generator")
workflow.add_edge("generator", "safety")

workflow.add_conditional_edges(
    "safety",
    route_after_safety,
    {
        "end": END,
        "retry": "increment_retry",
        "fallback": "fallback"
    }
)

workflow.add_edge("increment_retry", "generator")
workflow.add_edge("fallback", END)

# Compile graph workflow
compiled_graph = workflow.compile()
