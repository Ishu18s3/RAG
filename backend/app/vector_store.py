import uuid
import logging
import numpy as np
from typing import List, Dict, Any, Optional
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, VectorParams, PointStruct
from fastembed import TextEmbedding
from backend.app.config import settings

logger = logging.getLogger(__name__)

COLLECTION_NAME = "rag_documents"

class VectorStoreManager:
    def __init__(self):
        self.qdrant_client = None
        self.use_qdrant = False
        self.embedding_dimension = 384  # Default BGE-small-en-v1.5 dimension

        # Load local embedding model (fastembed downloads model automatically on first run)
        try:
            logger.info("Initializing local FastEmbed model...")
            self.embedding_model = TextEmbedding()
            logger.info("FastEmbed model initialized.")
        except Exception as e:
            logger.error(f"Failed to initialize FastEmbed: {e}")
            self.embedding_model = None

        # Setup Qdrant Client
        try:
            self.qdrant_client = QdrantClient(url=settings.QDRANT_URL, timeout=5)
            # Check connection
            self.qdrant_client.get_collections()
            self.use_qdrant = True
            logger.info("Connected to Qdrant successfully.")
        except Exception as e:
            logger.warning(f"Could not connect to Qdrant at {settings.QDRANT_URL}: {e}. Using in-memory vector store fallback.")
            self.use_qdrant = False
            self.in_memory_vectors: List[Dict[str, Any]] = []

        # Initialize Collection
        self.init_collection()

    def init_collection(self) -> None:
        """Create Qdrant collection if it doesn't exist."""
        if not self.use_qdrant or not self.qdrant_client:
            return
            
        try:
            collections = self.qdrant_client.get_collections().collections
            collection_names = [col.name for col in collections]
            
            if COLLECTION_NAME not in collection_names:
                logger.info(f"Creating Qdrant collection: '{COLLECTION_NAME}'...")
                self.qdrant_client.create_collection(
                    collection_name=COLLECTION_NAME,
                    vectors_config=VectorParams(
                        size=self.embedding_dimension,
                        distance=Distance.COSINE
                    )
                )
                logger.info(f"Collection '{COLLECTION_NAME}' created.")
            else:
                logger.info(f"Qdrant collection '{COLLECTION_NAME}' already exists.")
        except Exception as e:
            logger.error(f"Error initializing Qdrant collection: {e}. Falling back to in-memory store.")
            self.use_qdrant = False
            self.in_memory_vectors = []

    def get_embedding(self, text: str) -> List[float]:
        """Generate embedding vector for text using FastEmbed."""
        if not self.embedding_model:
            # Fallback mock embedding if model failed to load
            rng = np.random.default_rng(hash(text) & 0xffffffff)
            vec = rng.standard_normal(self.embedding_dimension)
            vec = vec / np.linalg.norm(vec)
            return vec.tolist()
            
        try:
            embeddings_generator = self.embedding_model.embed([text])
            embeddings = list(embeddings_generator)
            return list(embeddings[0])
        except Exception as e:
            logger.error(f"Embedding error: {e}")
            # Mock fallback
            rng = np.random.default_rng(hash(text) & 0xffffffff)
            vec = rng.standard_normal(self.embedding_dimension)
            vec = vec / np.linalg.norm(vec)
            return vec.tolist()

    def ingest_document(self, filename: str, content: str) -> Dict[str, Any]:
        """Chunks, embeds, and indexes a document."""
        # Split text into chunks using simple Python sliding window text splitter
        chunk_size = 500
        chunk_overlap = 50
        chunks = []
        start = 0
        while start < len(content):
            end = min(start + chunk_size, len(content))
            chunks.append(content[start:end])
            if end == len(content):
                break
            start += chunk_size - chunk_overlap
        
        points = []
        doc_hash = hashlib_str = str(uuid.uuid5(uuid.NAMESPACE_DNS, content))
        
        logger.info(f"Ingesting file '{filename}', split into {len(chunks)} chunks.")
        
        for idx, chunk in enumerate(chunks):
            vector = self.get_embedding(chunk)
            chunk_id = str(uuid.uuid5(uuid.NAMESPACE_DNS, f"{doc_hash}_{idx}"))
            
            payload = {
                "filename": filename,
                "doc_hash": doc_hash,
                "chunk_index": idx,
                "text": chunk
            }
            
            if self.use_qdrant and self.qdrant_client:
                points.append(PointStruct(
                    id=chunk_id,
                    vector=vector,
                    payload=payload
                ))
            else:
                # Store in memory
                self.in_memory_vectors.append({
                    "id": chunk_id,
                    "vector": vector,
                    "payload": payload
                })
                
        if self.use_qdrant and self.qdrant_client and points:
            try:
                self.qdrant_client.upsert(
                    collection_name=COLLECTION_NAME,
                    points=points
                )
                logger.info(f"Upserted {len(points)} chunks to Qdrant successfully.")
            except Exception as e:
                logger.error(f"Failed to upsert to Qdrant: {e}. Storing in memory fallback instead.")
                # Transfer to in-memory fallback
                for p in points:
                    self.in_memory_vectors.append({
                        "id": p.id,
                        "vector": p.vector,
                        "payload": p.payload
                    })

        return {
            "filename": filename,
            "file_hash": doc_hash,
            "chunk_count": len(chunks)
        }

    def search_documents(self, query: str, top_k: int = 5) -> List[Dict[str, Any]]:
        """Retrieve most relevant chunks from vector store."""
        query_vector = self.get_embedding(query)
        results = []
        
        if self.use_qdrant and self.qdrant_client:
            try:
                search_results = self.qdrant_client.search(
                    collection_name=COLLECTION_NAME,
                    query_vector=query_vector,
                    limit=top_k
                )
                for res in search_results:
                    results.append({
                        "id": res.id,
                        "score": float(res.score),
                        "text": res.payload.get("text", ""),
                        "filename": res.payload.get("filename", ""),
                        "doc_hash": res.payload.get("doc_hash", "")
                    })
                return results
            except Exception as e:
                logger.error(f"Qdrant search error: {e}. Using in-memory store.")
                
        # In-memory cosine similarity search
        if not hasattr(self, 'in_memory_vectors') or not self.in_memory_vectors:
            return []
            
        logger.info(f"Searching {len(self.in_memory_vectors)} in-memory chunks...")
        similarities = []
        q_vec = np.array(query_vector)
        
        for doc in self.in_memory_vectors:
            d_vec = np.array(doc["vector"])
            # Cosine similarity
            dot_product = np.dot(q_vec, d_vec)
            norm_q = np.linalg.norm(q_vec)
            norm_d = np.linalg.norm(d_vec)
            similarity = dot_product / (norm_q * norm_d) if norm_q > 0 and norm_d > 0 else 0.0
            
            similarities.append((similarity, doc))
            
        # Sort by similarity descending
        similarities.sort(key=lambda x: x[0], reverse=True)
        
        for score, doc in similarities[:top_k]:
            results.append({
                "id": doc["id"],
                "score": float(score),
                "text": doc["payload"].get("text", ""),
                "filename": doc["payload"].get("filename", ""),
                "doc_hash": doc["payload"].get("doc_hash", "")
            })
            
        return results

    def clear_database(self) -> None:
        """Clears all vectors in Qdrant or in-memory."""
        if self.use_qdrant and self.qdrant_client:
            try:
                self.qdrant_client.delete_collection(COLLECTION_NAME)
                self.init_collection()
                logger.info("Qdrant collection cleared.")
            except Exception as e:
                logger.error(f"Error clearing Qdrant collection: {e}")
        
        if hasattr(self, 'in_memory_vectors'):
            self.in_memory_vectors.clear()
            logger.info("In-memory vectors cleared.")

# Singleton instance
vector_store = VectorStoreManager()
