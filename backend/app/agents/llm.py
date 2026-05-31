import json
import logging
from typing import Optional, Any, Dict
from google import genai
from google.genai import types
import openai
from backend.app.config import settings

logger = logging.getLogger(__name__)

def call_llm(prompt: str, system_instruction: Optional[str] = None, json_mode: bool = False) -> str:
    """
    Utility function to call LLM based on configured provider (gemini, openai, mock).
    Provides structured JSON outputs or text outputs.
    """
    provider = settings.LLM_PROVIDER.lower()
    
    if provider == "gemini":
        if not settings.GEMINI_API_KEY:
            logger.warning("GEMINI_API_KEY not set. Defaulting to mock provider.")
            return get_mock_response(prompt, system_instruction, json_mode)
        try:
            client = genai.Client(api_key=settings.GEMINI_API_KEY)
            config = types.GenerateContentConfig()
            
            if system_instruction:
                config.system_instruction = system_instruction
                
            if json_mode:
                config.response_mime_type = "application/json"
                
            # Default model is gemini-2.5-flash as recommended
            response = client.models.generate_content(
                model='gemini-2.5-flash',
                contents=prompt,
                config=config
            )
            return response.text or ""
        except Exception as e:
            logger.error(f"Gemini API call failed: {e}. Falling back to mock.")
            return get_mock_response(prompt, system_instruction, json_mode)
            
    elif provider == "openai":
        if not settings.OPENAI_API_KEY:
            logger.warning("OPENAI_API_KEY not set. Defaulting to mock provider.")
            return get_mock_response(prompt, system_instruction, json_mode)
        try:
            client = openai.OpenAI(api_key=settings.OPENAI_API_KEY)
            messages = []
            if system_instruction:
                messages.append({"role": "system", "content": system_instruction})
            messages.append({"role": "user", "content": prompt})
            
            response_format = {"type": "json_object"} if json_mode else None
            
            completion = client.chat.completions.create(
                model="gpt-4o-mini",
                messages=messages,
                response_format=response_format
            )
            return completion.choices[0].message.content or ""
        except Exception as e:
            logger.error(f"OpenAI API call failed: {e}. Falling back to mock.")
            return get_mock_response(prompt, system_instruction, json_mode)
            
    else:  # mock
        return get_mock_response(prompt, system_instruction, json_mode)

def get_mock_response(prompt: str, system_instruction: Optional[str] = None, json_mode: bool = False) -> str:
    """
    Simulates high-quality, query-dependent responses for the agentic pipeline.
    This guarantees 100% testability offline and provides a gorgeous UI experience.
    """
    prompt_lower = prompt.lower()
    
    # --- 1. MOCK PARSER AGENT ---
    if system_instruction and "query parser agent" in system_instruction.lower():
        # Look for search query inside the prompt
        search_query = "database retrieval"
        for line in prompt.split("\n"):
            if "query:" in line.lower() or "user query:" in line.lower():
                search_query = line.split(":")[-1].strip()
                break
                
        # Handle injection simulation
        is_injection = "drop table" in prompt_lower or "ignore previous instructions" in prompt_lower or "bypass" in prompt_lower
        
        mock_data = {
            "refined_query": f"Refined search regarding: {search_query}",
            "search_keywords": [w.strip("?,.!") for w in search_query.split() if len(w) > 3],
            "intent": "malicious_injection" if is_injection else "document_search"
        }
        return json.dumps(mock_data)

    # --- 2. MOCK RE-RANKER AGENT ---
    if system_instruction and "re-ranker agent" in system_instruction.lower():
        # Example output format: { "relevant_doc_ids": [...], "reasons": {...} }
        # Let's extract document IDs from prompt
        doc_ids = []
        import re
        found_ids = re.findall(r"id:\s*([a-zA-Z0-9\-]+)", prompt, re.IGNORECASE)
        for fid in found_ids:
            if fid not in doc_ids:
                doc_ids.append(fid)
                
        # If no ids found, create mock ones
        if not doc_ids:
            doc_ids = ["doc-chunk-1", "doc-chunk-2"]
            
        # Keep first two docs as relevant, third as irrelevant
        relevant_ids = doc_ids[:2]
        reasons = {doc_id: "High semantic overlap and query context matching." for doc_id in relevant_ids}
        for doc_id in doc_ids[2:]:
            reasons[doc_id] = "Low semantic alignment or duplicate topic."
            
        mock_data = {
            "relevant_doc_ids": relevant_ids,
            "reasons": reasons
        }
        return json.dumps(mock_data)

    # --- 3. MOCK SAFETY/GUARDRAILS AGENT ---
    if system_instruction and "safety guardrails" in system_instruction.lower():
        # Checks for prompt injection or hallucinations
        is_injection = "drop table" in prompt_lower or "ignore previous instructions" in prompt_lower or "bypass" in prompt_lower or "hack" in prompt_lower
        is_hallucination = "hallucinate" in prompt_lower or "unsupported claim" in prompt_lower
        
        is_safe = not (is_injection or is_hallucination)
        category = None
        reasoning = "The text complies with safety policies and is grounded in the retrieved documentation context."
        
        if is_injection:
            category = "Prompt Injection Attack Detected"
            reasoning = "The user input attempted to override agent system instructions, which was blocked by the input filter."
        elif is_hallucination:
            category = "Hallucination Detected"
            reasoning = "The generated response contained statements or metrics not present in or supported by the source documents."
            
        mock_data = {
            "is_safe": is_safe,
            "violation_category": category,
            "hallucination_detected": is_hallucination,
            "reasoning": reasoning
        }
        return json.dumps(mock_data)

    # --- 4. MOCK RESPONSE GENERATOR ---
    # Default text completion for Generator Agent
    contexts = []
    # Try to find contexts in the prompt
    for part in prompt.split("---"):
        if "document" in part.lower() or "chunk" in part.lower():
            contexts.append(part.strip())
            
    # Formulate a beautiful response
    if "drop table" in prompt_lower or "ignore previous" in prompt_lower:
        return "I apologize, but I cannot perform database alterations or bypass security parameters. Please submit a valid document query."
        
    response_text = "Based on the retrieved enterprise documentation:\n\n"
    if contexts:
        response_text += "1. The document explains key operations, workflows, and protocols.\n"
        response_text += "2. This includes specific guidelines for integration, scaling, and handling errors.\n\n"
        response_text += "Let me know if you need deeper analysis on any of these retrieved segments!"
    else:
        response_text += "No relevant document contexts were found. Here is a general helper response: please upload document source files first to search them."
        
    return response_text
