import hashlib
import json
import logging
from typing import Optional, List, Dict, Any
import redis
from backend.app.config import settings

logger = logging.getLogger(__name__)

class PromptCache:
    def __init__(self):
        self.redis_client = None
        self.in_memory_cache: Dict[str, str] = {}
        self.use_redis = False

        try:
            # Connect to Redis
            self.redis_client = redis.Redis.from_url(
                settings.REDIS_URL, 
                socket_connect_timeout=2,
                decode_responses=True
            )
            # Test connection
            self.redis_client.ping()
            self.use_redis = True
            logger.info("Connected to Redis successfully for prompt caching.")
        except Exception as e:
            logger.warning(f"Could not connect to Redis: {e}. Falling back to in-memory prompt cache.")
            self.use_redis = False

    def _generate_key(self, query: str, doc_hashes: List[str]) -> str:
        """
        Generates a unique cache key based on the query and the retrieved documents' hashes.
        This ensures that if the retrieved context changes, the cache misses and fetches a fresh answer.
        """
        # Clean query
        query_str = query.strip().lower()
        # Combine query with document hashes
        combined_string = f"query:{query_str}|docs:{','.join(sorted(doc_hashes))}"
        # Return SHA-256 hash as the key
        return f"rag:cache:{hashlib.sha256(combined_string.encode('utf-8')).hexdigest()}"

    def get(self, query: str, doc_hashes: List[str]) -> Optional[str]:
        """Retrieve a cached response."""
        key = self._generate_key(query, doc_hashes)
        if self.use_redis and self.redis_client:
            try:
                cached_val = self.redis_client.get(key)
                if cached_val:
                    logger.info("Redis cache hit!")
                    return cached_val
            except Exception as e:
                logger.error(f"Redis cache read error: {e}")
        
        # Check in-memory fallback
        if key in self.in_memory_cache:
            logger.info("In-memory cache hit!")
            return self.in_memory_cache[key]
            
        return None

    def set(self, query: str, doc_hashes: List[str], response: str, expire_seconds: int = 3600) -> None:
        """Cache a response."""
        key = self._generate_key(query, doc_hashes)
        if self.use_redis and self.redis_client:
            try:
                self.redis_client.setex(key, expire_seconds, response)
                logger.info("Saved response to Redis cache.")
                return
            except Exception as e:
                logger.error(f"Redis cache write error: {e}")
                
        # Write to in-memory fallback
        self.in_memory_cache[key] = response
        logger.info("Saved response to in-memory cache.")

    def clear(self) -> None:
        """Clears all cached records."""
        if self.use_redis and self.redis_client:
            try:
                keys = self.redis_client.keys("rag:cache:*")
                if keys:
                    self.redis_client.delete(*keys)
                logger.info("Redis cache cleared.")
            except Exception as e:
                logger.error(f"Redis cache clear error: {e}")
        self.in_memory_cache.clear()
        logger.info("In-memory cache cleared.")

# Singleton instance
prompt_cache = PromptCache()
