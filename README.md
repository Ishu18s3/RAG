# Enterprise-Grade Multi-Agent RAG System

A production-ready, stateful Retrieval-Augmented Generation (RAG) system orchestrated using LangGraph, FastAPI, and a premium React-based management dashboard. 

The system utilizes a collaborative team of specialized AI agents to safely parse, retrieve, re-rank, generate, and verify fact-grounded responses with high predictability, speed, and safety parameters.

---

## ⚡ Key Features

1. **Multi-Agent LangGraph Workflow**:
   - **Query Parser Agent**: Refines user query intent, filters prompt injection attacks, and extracts keywords.
   - **Vector DB Retriever**: Fetches top contexts matching query embeddings.
   - **Semantic Re-Ranker Agent**: Grades context snippets and filters out off-topic information.
   - **Response Generator Agent**: Formulates answers using only grounded source material.
   - **Safety & Guardrails Agent**: Performs audit checks for hallucination grounding and compliance.
2. **Double Caching Layer**:
   - Query + Retrieved Context combinations are hashed and stored in **Redis**. Duplicate requests serve sub-millisecond responses without hitting the LLM.
   - Fallback in-memory cache guarantees seamless operations even if Redis is offline.
3. **Dual Embedding Mode**:
   - Local BGE embeddings generated via `FastEmbed` automatically run on CPU without requiring external keys.
   - Integrates with OpenAI/Gemini embedding options.
4. **Relational Trace & Log Storage**:
   - PostgreSQL logs all query executions, execution latency, cache hits, safety reports, and multi-agent thoughts.
5. **Interactive Console Dashboard**:
   - **Agent Chat**: Visualize state flow and step-by-step agent execution logs.
   - **Documents Hub**: Drag-and-drop file upload for text/PDF indexing.
   - **Performance Monitor**: Graph latencies and checklist database health states in real-time.

---

## 🏗️ Architecture Design

```
                     ┌──────────────────┐
                     │    User Query    │
                     └────────┬─────────┘
                              │
                    1. [Query Parser Agent]
                              │
                    2. [Vector DB Retriever] <───> [Qdrant Vector DB]
                              │
                    3. [Semantic Re-ranker]
                              │
                    ┌─────────┴─────────┐
             Yes    │  Redis Prompt     │
         ┌──────────┤   Cache Hit?      │
         │          └─────────┬─────────┘
         │                    │ No
         │          4. [Response Generator]  <───> [LLM Provider]
         │                    │
         └──────────> 5. [Safety Guardrails]
                              │
                    ┌─────────┴─────────┐
                    │ Grounding Audit?  │
                    └────┬──────────┬───┘
                    Pass │          │ Fail (Hallucinated facts)
                         │          ▼
                         │   [Retry Loop / Safe Fallback]
                         │          │
                         ▼          ▼
                     ┌──────────────────┐
                     │   Final Answer   │  ───> [PostgreSQL Logs]
                     └──────────────────┘
```

---

## 🚀 Quick Start (Docker Compose)

The easiest way to boot the complete system (Postgres, Redis, Qdrant, Backend, and Frontend Console) is using Docker Compose:

### 1. Configure Environment variables
Create a `.env` file from the example template:
```bash
cp .env.example .env
```
By default, `LLM_PROVIDER` is set to `mock`. This allows you to explore the entire multi-agent graph, ingestion pipeline, database persistence, caching hits, and UI dashboard offline **without requiring API keys**. 

To use real models, set:
```env
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_api_key_here
```

### 2. Boot Infrastructure
Run the following command to build and launch all services:
```bash
docker compose up --build
```

- **Frontend Console Dashboard**: `http://localhost:3000`
- **FastAPI Backend Server**: `http://localhost:8000`
- **Qdrant Dashboard Panel**: `http://localhost:6333/dashboard`

---

## 🛠️ Local Development Setup

If you prefer to run services locally outside of Docker containers, configure the databases (or let Docker compose spin them up) and proceed below.

### Backend Setup
1. Create and activate a Python virtual environment:
   ```bash
   python -m venv venv
   source venv/Scripts/activate  # Windows: venv\Scripts\activate
   ```
2. Install packages:
   ```bash
   pip install -r requirements.txt
   ```
3. Run the FastAPI development server:
   ```bash
   uvicorn backend.app.main:app --reload --port 8000
   ```

### Frontend Setup
1. Enter frontend folder and install npm packages:
   ```bash
   cd frontend
   npm install
   ```
2. Launch Vite React development server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000` in your web browser.

---

## 🛡️ Enterprise Security & Hallucination Guard

### Prompt Injection Shield
The Query Parser Node scans input syntax. Attempts to override instruction scopes (e.g. `ignore previous prompts`, `act as admin`) are categorized as security violations, bypassing downstream generators to output standard warnings.

### Hallucination Self-Correction
The Safety Guardrails Agent verifies if every sentence in the response is grounded in the retrieved sources. If fact leakage is found, LangGraph activates a retry loop back to the Generator, adjusting parameters to strip unsupported claims. If corrections fail a second time, the workflow terminates, serving a safe fallback error to the user.
