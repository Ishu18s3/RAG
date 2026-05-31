import React, { useState, useEffect, useRef } from 'react';
import { 
  MessageSquare, 
  FileText, 
  BarChart3, 
  Upload, 
  Send, 
  CheckCircle2, 
  AlertTriangle, 
  ShieldAlert, 
  Layers, 
  Clock, 
  Database, 
  Zap, 
  RefreshCw,
  ThumbsUp,
  ThumbsDown,
  ChevronRight,
  Info,
  Check,
  Search,
  BookOpen,
  Trash2
} from 'lucide-react';
import { 
  AreaChart, 
  Area, 
  XAxis, 
  YAxis, 
  Tooltip, 
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell
} from 'recharts';

interface LogEntry {
  agent: string;
  message: string;
  timestamp: string;
  data?: any;
}

interface Message {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  refinedQuery?: string;
  cacheHit?: boolean;
  executionTime?: number;
  safetyPassed?: boolean;
  logs?: LogEntry[];
  timestamp: string;
  feedback?: 'up' | 'down';
}

interface Document {
  id: number;
  filename: string;
  file_hash: string;
  chunk_count: number;
  file_size_bytes: number;
  created_at: string;
}

interface Metrics {
  total_queries: number;
  avg_latency_seconds: number;
  cache_hit_rate: number;
  safety_pass_rate: number;
  safety_violations_blocked: number;
  recent_latency: { query: string; latency: number; timestamp: string }[];
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'chat' | 'documents' | 'metrics'>('chat');
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 0,
      role: 'assistant',
      content: "Hello! I am your Multi-Agent RAG Assistant. Upload your documents in the **Documents Hub**, then submit a query here. I'll search the knowledge base using an advanced collaborative team of AI agents, check fact-grounding, filter hallucinations, and respond.",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      logs: []
    }
  ]);
  const [currentQuery, setCurrentQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [activeAgentIndex, setActiveAgentIndex] = useState(-1);
  const [selectedMessageLogs, setSelectedMessageLogs] = useState<LogEntry[] | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<number | null>(null);
  
  // Documents state
  const [documents, setDocuments] = useState<Document[]>([]);
  const [searchDocQuery, setSearchDocQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{ type: 'success' | 'error', text: string } | null>(null);

  // Metrics state
  const [metrics, setMetrics] = useState<Metrics>({
    total_queries: 0,
    avg_latency_seconds: 0,
    cache_hit_rate: 0,
    safety_pass_rate: 100,
    safety_violations_blocked: 0,
    recent_latency: []
  });

  const [systemStatus, setSystemStatus] = useState({
    api: 'connecting',
    postgres: 'connecting',
    redis: 'connecting',
    qdrant: 'connecting',
    llmProvider: 'mock'
  });

  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Agent Steps Definition for visualization
  const agentSteps = [
    { name: 'Query Parser', role: 'Cleans, refines, & classifies query intent' },
    { name: 'Vector Retriever', role: 'Fetches top chunks from Qdrant Vector DB' },
    { name: 'Semantic Re-ranker', role: 'Grades context relevance & filters noise' },
    { name: 'Response Generator', role: 'Formulates answer with prompt caching' },
    { name: 'Safety Guardrails', role: 'Scans for hallucinations & injections' }
  ];

  // Auto-scroll chat to bottom
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  // Fetch status, documents and metrics on load
  useEffect(() => {
    fetchSystemStatus();
    fetchDocuments();
    fetchMetrics();
    // Poll metrics occasionally
    const interval = setInterval(() => {
      fetchMetrics();
      fetchSystemStatus();
    }, 10000);
    return () => clearInterval(interval);
  }, []);

  // Simulate agent execution cycles during loading
  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (loading) {
      setActiveAgentIndex(0);
      const cycleAgents = () => {
        setActiveAgentIndex(prev => {
          if (prev < 4) return prev + 1;
          return 0; // Loop or hold
        });
      };
      timer = setInterval(cycleAgents, 1500);
    } else {
      setActiveAgentIndex(-1);
    }
    return () => clearInterval(timer);
  }, [loading]);

  const fetchSystemStatus = async () => {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = await res.json();
        setSystemStatus({
          api: 'online',
          postgres: 'online', // Derived from backend being up & running init_db
          redis: data.use_redis ? 'online' : 'offline',
          qdrant: data.use_qdrant ? 'online' : 'offline',
          llmProvider: data.llm_provider
        });
      } else {
        setSystemStatus(prev => ({ ...prev, api: 'offline' }));
      }
    } catch (e) {
      setSystemStatus({
        api: 'offline',
        postgres: 'offline',
        redis: 'offline',
        qdrant: 'offline',
        llmProvider: 'unknown'
      });
    }
  };

  const fetchDocuments = async () => {
    try {
      const res = await fetch('/api/documents');
      if (res.ok) {
        const data = await res.json();
        setDocuments(data);
      }
    } catch (e) {
      console.error("Error fetching docs:", e);
    }
  };

  const fetchMetrics = async () => {
    try {
      const res = await fetch('/api/metrics');
      if (res.ok) {
        const data = await res.json();
        setMetrics(data);
      }
    } catch (e) {
      console.error("Error fetching metrics:", e);
    }
  };

  const handleQuerySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentQuery.trim() || loading) return;

    const userQuery = currentQuery;
    setCurrentQuery('');
    setLoading(true);
    setSelectedMessageLogs(null);
    setSelectedMessageId(null);

    // Append User Message
    const userMsgId = Date.now();
    const newUserMsg: Message = {
      id: userMsgId,
      role: 'user',
      content: userQuery,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };
    setMessages(prev => [...prev, newUserMsg]);

    try {
      const response = await fetch('/api/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: userQuery })
      });

      if (!response.ok) {
        throw new Error("API responded with an error status.");
      }

      const data = await response.json();
      
      const assistantMsg: Message = {
        id: data.id,
        role: 'assistant',
        content: data.response,
        refinedQuery: data.refined_query,
        cacheHit: data.cache_hit,
        executionTime: data.execution_time_seconds,
        safetyPassed: data.safety_passed,
        logs: data.logs,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      
      setMessages(prev => [...prev, assistantMsg]);
      // Auto-focus logs for this response
      setSelectedMessageLogs(data.logs);
      setSelectedMessageId(data.id);
      fetchMetrics();
    } catch (error) {
      console.error("Query submit error:", error);
      setMessages(prev => [...prev, {
        id: Date.now(),
        role: 'assistant',
        content: "Error: I encountered a communication issue with the agent team backend. Please ensure the backend is running.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        safetyPassed: false,
        logs: []
      }]);
    } finally {
      setLoading(false);
    }
  };

  const handleFeedback = async (msgId: number, rating: 'up' | 'down') => {
    try {
      const response = await fetch(`/api/query/${msgId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rating, comment: "Submitted via console dashboard." })
      });
      if (response.ok) {
        setMessages(prev => prev.map(m => m.id === msgId ? { ...m, feedback: rating } : m));
      }
    } catch (e) {
      console.error("Feedback submission error:", e);
    }
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setUploadStatus(null);
    const formData = new FormData();
    formData.append('file', file);

    try {
      const res = await fetch('/api/ingest', {
        method: 'POST',
        body: formData
      });
      const data = await res.json();
      if (res.ok) {
        setUploadStatus({
          type: 'success',
          text: `Successfully ingested "${file.name}". Created ${data.chunk_count} vector chunks (${Math.round(data.file_size_bytes / 1024)} KB).`
        });
        fetchDocuments();
        fetchMetrics();
      } else {
        setUploadStatus({
          type: 'error',
          text: data.detail || `Failed to ingest file.`
        });
      }
    } catch (e) {
      setUploadStatus({
        type: 'error',
        text: 'Network error uploading file.'
      });
    } finally {
      setUploading(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  const clearSystemData = async () => {
    if (!confirm("Are you sure you want to clear the vector DB, PostgreSQL history log, and Redis cache?")) return;
    try {
      const res = await fetch('/api/clear-db', { method: 'POST' });
      if (res.ok) {
        setMessages([
          {
            id: 0,
            role: 'assistant',
            content: "System database, cache, and vector store reset successfully. System is fresh.",
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            logs: []
          }
        ]);
        setSelectedMessageLogs(null);
        setSelectedMessageId(null);
        fetchDocuments();
        fetchMetrics();
      }
    } catch (e) {
      alert("Reset failed.");
    }
  };

  // Filter docs list
  const filteredDocs = documents.filter(doc => 
    doc.filename.toLowerCase().includes(searchDocQuery.toLowerCase())
  );

  return (
    <div className="flex flex-col min-h-screen bg-[#030712] text-slate-200">
      {/* Top Banner Navigation */}
      <header className="sticky top-0 z-50 glass-panel border-b border-gray-800 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="bg-indigo-600 p-2 rounded-lg text-white glow-active">
            <Zap className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight bg-gradient-to-r from-indigo-400 via-purple-400 to-pink-400 bg-clip-text text-transparent">
              Nexus Multi-Agent RAG
            </h1>
            <p className="text-xs text-gray-400">Enterprise Orchestration & Analytics Console</p>
          </div>
        </div>

        {/* Tab Controls */}
        <div className="flex space-x-2 bg-gray-900/60 p-1 rounded-lg border border-gray-800">
          <button
            onClick={() => setActiveTab('chat')}
            className={`flex items-center space-x-2 px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
              activeTab === 'chat' 
                ? 'bg-indigo-600 text-white shadow-lg' 
                : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            <span>Agent Chat</span>
          </button>
          <button
            onClick={() => setActiveTab('documents')}
            className={`flex items-center space-x-2 px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
              activeTab === 'documents' 
                ? 'bg-indigo-600 text-white shadow-lg' 
                : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Documents Hub</span>
          </button>
          <button
            onClick={() => setActiveTab('metrics')}
            className={`flex items-center space-x-2 px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
              activeTab === 'metrics' 
                ? 'bg-indigo-600 text-white shadow-lg' 
                : 'text-gray-400 hover:text-white hover:bg-gray-800/50'
            }`}
          >
            <BarChart3 className="h-4 w-4" />
            <span>Performance Monitor</span>
          </button>
        </div>

        {/* Status Pills */}
        <div className="flex items-center space-x-3 text-xs">
          <div className="flex items-center space-x-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${systemStatus.postgres === 'online' ? 'bg-green-500' : 'bg-red-500'}`}></span>
            <span className="text-gray-400 font-medium">Postgres</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${systemStatus.redis === 'online' ? 'bg-green-500' : 'bg-red-500'}`}></span>
            <span className="text-gray-400 font-medium">Redis Cache</span>
          </div>
          <div className="flex items-center space-x-1.5">
            <span className={`h-2.5 w-2.5 rounded-full ${systemStatus.qdrant === 'online' ? 'bg-green-500' : 'bg-red-500'}`}></span>
            <span className="text-gray-400 font-medium">Qdrant Vector</span>
          </div>
          <div className="bg-gray-900 border border-gray-800 px-2 py-0.5 rounded text-[10px] text-indigo-400 font-semibold uppercase">
            LLM: {systemStatus.llmProvider}
          </div>
        </div>
      </header>

      {/* Main Console Workspace */}
      <main className="flex-1 flex overflow-hidden">
        
        {/* TAB 1: ACTIVE CHAT AND GRAPH MONITOR */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex overflow-hidden">
            {/* Chat Panel */}
            <div className="flex-1 flex flex-col bg-[#050b18]/45 relative border-r border-gray-900">
              {/* Message History */}
              <div className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
                {messages.map((msg) => (
                  <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[80%] flex flex-col space-y-1`}>
                      <div className={`text-[10px] text-gray-500 px-1 ${msg.role === 'user' ? 'text-right' : 'text-left'}`}>
                        {msg.role === 'user' ? 'You' : 'Nexus Core Coordinator'} • {msg.timestamp}
                      </div>
                      
                      <div className={`p-4 rounded-xl glass-panel ${
                        msg.role === 'user' 
                          ? 'bg-indigo-950/40 border-indigo-500/20 text-indigo-100' 
                          : 'bg-gray-900/60 border-gray-800 text-slate-200'
                      }`}>
                        <div className="text-sm leading-relaxed whitespace-pre-wrap">{msg.content}</div>
                        
                        {/* Assistant Extras */}
                        {msg.role === 'assistant' && msg.id > 0 && (
                          <div className="mt-4 pt-3 border-t border-gray-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                            {/* Tags */}
                            <div className="flex items-center space-x-2">
                              {msg.cacheHit ? (
                                <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-emerald-950/50 border border-emerald-500/20 text-emerald-400 text-[10px] font-semibold">
                                  <Zap className="h-3 w-3 fill-emerald-400" />
                                  <span>REDIS CACHE HIT</span>
                                </span>
                              ) : (
                                <span className="flex items-center space-x-1 px-2 py-0.5 rounded bg-indigo-950/50 border border-indigo-500/20 text-indigo-400 text-[10px] font-semibold">
                                  <Database className="h-3 w-3" />
                                  <span>LLM GENERATED ({msg.executionTime ? `${msg.executionTime.toFixed(1)}s` : 'N/A'})</span>
                                </span>
                              )}
                              
                              {msg.safetyPassed !== undefined && (
                                <span className={`flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-semibold ${
                                  msg.safetyPassed 
                                    ? 'bg-indigo-950/50 border border-indigo-500/20 text-indigo-400' 
                                    : 'bg-rose-950/50 border border-rose-500/20 text-rose-400'
                                }`}>
                                  {msg.safetyPassed ? <CheckCircle2 className="h-3 w-3 text-indigo-400" /> : <ShieldAlert className="h-3 w-3 text-rose-400" />}
                                  <span>{msg.safetyPassed ? 'GUARDRAILS PASSED' : 'VIOLATION FILTERED'}</span>
                                </span>
                              )}
                            </div>

                            {/* Actions / Inspect / Rating */}
                            <div className="flex items-center space-x-3">
                              {msg.logs && msg.logs.length > 0 && (
                                <button
                                  onClick={() => {
                                    setSelectedMessageLogs(msg.logs || null);
                                    setSelectedMessageId(msg.id);
                                  }}
                                  className={`flex items-center space-x-1 px-2.5 py-1 rounded border text-[11px] font-medium transition-all ${
                                    selectedMessageId === msg.id 
                                      ? 'bg-indigo-600 border-indigo-500 text-white shadow-lg shadow-indigo-600/20' 
                                      : 'border-gray-700 bg-gray-800/40 text-gray-300 hover:text-white hover:border-gray-600'
                                  }`}
                                >
                                  <Layers className="h-3.5 w-3.5" />
                                  <span>Inspect Team Graph</span>
                                </button>
                              )}
                              
                              {/* Rating widget */}
                              <div className="flex items-center space-x-1.5 border-l border-gray-800 pl-3">
                                <button
                                  onClick={() => handleFeedback(msg.id, 'up')}
                                  disabled={!!msg.feedback}
                                  className={`p-1 rounded transition-colors ${
                                    msg.feedback === 'up' 
                                      ? 'text-indigo-400 bg-indigo-950/50' 
                                      : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800'
                                  }`}
                                >
                                  <ThumbsUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => handleFeedback(msg.id, 'down')}
                                  disabled={!!msg.feedback}
                                  className={`p-1 rounded transition-colors ${
                                    msg.feedback === 'down' 
                                      ? 'text-rose-400 bg-rose-950/50' 
                                      : 'text-gray-500 hover:text-gray-300 hover:bg-gray-800'
                                  }`}
                                >
                                  <ThumbsDown className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
                
                {/* Agent In-Progress Loading Indicator */}
                {loading && (
                  <div className="flex justify-start">
                    <div className="max-w-[80%] flex flex-col space-y-1.5">
                      <div className="text-[10px] text-indigo-400 px-1 animate-pulse font-medium">
                        Orchestrating Agent Team Graph execution...
                      </div>
                      <div className="p-4 rounded-xl glass-panel bg-gray-900/40 border-gray-850 flex items-center space-x-4">
                        <div className="relative flex items-center justify-center">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-r-2 border-indigo-500"></div>
                          <Zap className="h-3 w-3 absolute text-indigo-400" />
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-slate-300">
                            {activeAgentIndex >= 0 ? agentSteps[activeAgentIndex].name : 'Orchestration Active'}
                          </div>
                          <div className="text-xs text-gray-500">
                            {activeAgentIndex >= 0 ? agentSteps[activeAgentIndex].role : 'Loading data packets...'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                <div ref={chatEndRef} />
              </div>

              {/* Chat Input form */}
              <div className="p-4 border-t border-gray-900 bg-gray-950/30">
                <form onSubmit={handleQuerySubmit} className="flex space-x-3 max-w-4xl mx-auto">
                  <input
                    type="text"
                    value={currentQuery}
                    onChange={(e) => setCurrentQuery(e.target.value)}
                    placeholder="Enter your enterprise query (e.g., 'What are our scaling policies?')..."
                    className="flex-1 px-4 py-3 rounded-lg glass-input text-slate-100 text-sm focus:outline-none"
                    disabled={loading}
                  />
                  <button
                    type="submit"
                    className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-3 rounded-lg font-medium text-sm flex items-center space-x-2 shadow-lg transition-all hover:scale-[1.01]"
                    disabled={loading || !currentQuery.trim()}
                  >
                    <span>Submit Query</span>
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </div>

            {/* Agent Visualization / Inspector Panel */}
            <div className="w-[450px] flex flex-col bg-gray-950/40 overflow-y-auto">
              <div className="p-5 border-b border-gray-900 bg-gray-950/60 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Layers className="text-indigo-400 h-5 w-5" />
                  <span className="font-semibold text-sm">Collaborative Agent Graph</span>
                </div>
                {selectedMessageId !== null && (
                  <button 
                    onClick={() => {
                      setSelectedMessageLogs(null);
                      setSelectedMessageId(null);
                    }}
                    className="text-xs text-gray-500 hover:text-gray-300"
                  >
                    Clear Focus
                  </button>
                )}
              </div>

              {/* Graphical State Visualizer */}
              <div className="p-6 border-b border-gray-900 bg-[#070e20]/25 flex flex-col items-center justify-center relative min-h-[340px]">
                
                {/* SVG Connecting Flow Lines */}
                <svg className="absolute inset-0 h-full w-full pointer-events-none" xmlns="http://www.w3.org/2000/svg">
                  {/* Parser to Retriever */}
                  <path d="M 225 60 L 225 105" stroke="#1f2937" strokeWidth="2" fill="none" />
                  {loading && activeAgentIndex === 0 && (
                    <path d="M 225 60 L 225 105" stroke="#6366f1" strokeWidth="2" fill="none" className="flow-connector" />
                  )}
                  
                  {/* Retriever to Re-ranker */}
                  <path d="M 225 135 L 225 180" stroke="#1f2937" strokeWidth="2" fill="none" />
                  {loading && activeAgentIndex === 1 && (
                    <path d="M 225 135 L 225 180" stroke="#6366f1" strokeWidth="2" fill="none" className="flow-connector" />
                  )}

                  {/* Re-ranker to Generator */}
                  <path d="M 225 210 L 225 255" stroke="#1f2937" strokeWidth="2" fill="none" />
                  {loading && activeAgentIndex === 2 && (
                    <path d="M 225 210 L 225 255" stroke="#6366f1" strokeWidth="2" fill="none" className="flow-connector" />
                  )}

                  {/* Generator to Safety */}
                  <path d="M 225 285 L 225 330" stroke="#1f2937" strokeWidth="2" fill="none" />
                  {loading && activeAgentIndex === 3 && (
                    <path d="M 225 285 L 225 330" stroke="#6366f1" strokeWidth="2" fill="none" className="flow-connector" />
                  )}
                </svg>

                {/* Node: Query Parser */}
                <div className={`z-10 w-64 p-3 rounded-lg border text-center transition-all ${
                  loading && activeAgentIndex === 0 
                    ? 'border-indigo-500 bg-indigo-950/40 text-white glow-active' 
                    : selectedMessageLogs && selectedMessageLogs.some(l => l.agent.includes("Parser"))
                    ? 'border-indigo-500/50 bg-indigo-950/20 text-indigo-200'
                    : 'border-gray-800 bg-gray-900/60 text-gray-400'
                }`}>
                  <div className="text-xs font-bold uppercase tracking-wider">Node 1: Query Parser</div>
                  <div className="text-[10px] opacity-80 mt-0.5">Strips noise, filters injection</div>
                </div>

                <div className="h-6"></div>

                {/* Node: Retriever */}
                <div className={`z-10 w-64 p-3 rounded-lg border text-center transition-all ${
                  loading && activeAgentIndex === 1 
                    ? 'border-indigo-500 bg-indigo-950/40 text-white glow-active' 
                    : selectedMessageLogs && selectedMessageLogs.some(l => l.agent.includes("Retriever"))
                    ? 'border-indigo-500/50 bg-indigo-950/20 text-indigo-200'
                    : 'border-gray-800 bg-gray-900/60 text-gray-400'
                }`}>
                  <div className="text-xs font-bold uppercase tracking-wider">Node 2: Vector Retriever</div>
                  <div className="text-[10px] opacity-80 mt-0.5">Searches indexing in Qdrant</div>
                </div>

                <div className="h-6"></div>

                {/* Node: Re-ranker */}
                <div className={`z-10 w-64 p-3 rounded-lg border text-center transition-all ${
                  loading && activeAgentIndex === 2 
                    ? 'border-indigo-500 bg-indigo-950/40 text-white glow-active' 
                    : selectedMessageLogs && selectedMessageLogs.some(l => l.agent.includes("Re-ranker"))
                    ? 'border-indigo-500/50 bg-indigo-950/20 text-indigo-200'
                    : 'border-gray-800 bg-gray-900/60 text-gray-400'
                }`}>
                  <div className="text-xs font-bold uppercase tracking-wider">Node 3: Semantic Re-ranker</div>
                  <div className="text-[10px] opacity-80 mt-0.5">Grades semantic alignment</div>
                </div>

                <div className="h-6"></div>

                {/* Node: Generator */}
                <div className={`z-10 w-64 p-3 rounded-lg border text-center transition-all ${
                  loading && activeAgentIndex === 3 
                    ? 'border-indigo-500 bg-indigo-950/40 text-white glow-active' 
                    : selectedMessageLogs && selectedMessageLogs.some(l => l.agent.includes("Generator"))
                    ? 'border-indigo-500/50 bg-indigo-950/20 text-indigo-200'
                    : 'border-gray-800 bg-gray-900/60 text-gray-400'
                }`}>
                  <div className="text-xs font-bold uppercase tracking-wider">Node 4: Response Generator</div>
                  <div className="text-[10px] opacity-80 mt-0.5">Redis Cached LLM completion</div>
                </div>

                <div className="h-6"></div>

                {/* Node: Safety Guardrails */}
                <div className={`z-10 w-64 p-3 rounded-lg border text-center transition-all ${
                  loading && activeAgentIndex === 4 
                    ? 'border-indigo-500 bg-indigo-950/40 text-white glow-active' 
                    : selectedMessageLogs && selectedMessageLogs.some(l => l.agent.includes("Safety"))
                    ? 'border-indigo-500/50 bg-indigo-950/20 text-indigo-200'
                    : 'border-gray-800 bg-gray-900/60 text-gray-400'
                }`}>
                  <div className="text-xs font-bold uppercase tracking-wider">Node 5: Safety Guardrails</div>
                  <div className="text-[10px] opacity-80 mt-0.5">Audits hallucination & injection</div>
                </div>

              </div>

              {/* Execution Audit Log Inspector */}
              <div className="flex-1 p-5 space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  {selectedMessageLogs ? 'Execution Logs for Query ID ' + selectedMessageId : 'Awaiting Graph Execution'}
                </h3>
                
                {selectedMessageLogs ? (
                  <div className="space-y-3.5">
                    {selectedMessageLogs.map((log, idx) => (
                      <div key={idx} className="p-3.5 rounded-lg glass-panel-light text-xs border border-gray-850">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="font-semibold text-indigo-400 flex items-center space-x-1.5">
                            <span className="h-1.5 w-1.5 rounded-full bg-indigo-400"></span>
                            <span>{log.agent}</span>
                          </span>
                          <span className="text-[10px] text-gray-500">
                            {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-gray-300 text-xs font-normal leading-relaxed">{log.message}</p>
                        
                        {/* Nested properties expansion */}
                        {log.data && Object.keys(log.data).length > 0 && (
                          <div className="mt-2.5 p-2 rounded bg-gray-950/50 border border-gray-900 font-mono text-[10px] text-gray-400 overflow-x-auto whitespace-pre">
                            {JSON.stringify(log.data, null, 2)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 text-center text-xs text-gray-500">
                    <Info className="h-8 w-8 text-gray-700 mb-2" />
                    <p>Click "Inspect Team Graph" on any query response to see detailed agent logs, semantic grading scores, and caching metrics.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DOCUMENT UPLOAD & INGESTION */}
        {activeTab === 'documents' && (
          <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-6xl mx-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">Knowledge Base Ingestion Hub</h2>
                <p className="text-sm text-gray-400">Upload PDF and TXT documents. The system will chunk, embed, and store them into Qdrant Vector database.</p>
              </div>
              <button 
                onClick={clearSystemData}
                className="px-3.5 py-1.5 rounded bg-rose-950/20 hover:bg-rose-900/30 border border-rose-500/20 hover:border-rose-500/40 text-rose-400 text-xs font-medium flex items-center space-x-1.5 transition-colors"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Reset Database</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Drag and Drop Upload Card */}
              <div className="md:col-span-1 flex flex-col space-y-4">
                <div 
                  onDragEnter={handleDrag}
                  onDragOver={handleDrag}
                  onDragLeave={handleDrag}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 text-center flex flex-col items-center justify-center cursor-pointer transition-all min-h-[250px] ${
                    dragActive 
                      ? 'border-indigo-500 bg-indigo-950/15' 
                      : 'border-gray-800 bg-gray-900/20 hover:bg-gray-900/40 hover:border-gray-700'
                  }`}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={(e) => e.target.files?.[0] && handleFileUpload(e.target.files[0])}
                    className="hidden"
                    accept=".pdf,.txt"
                  />
                  <div className="bg-indigo-950/50 p-3.5 rounded-full border border-indigo-500/10 text-indigo-400 mb-4">
                    <Upload className="h-7 w-7" />
                  </div>
                  <h3 className="text-sm font-semibold mb-1">Drag and Drop Document</h3>
                  <p className="text-xs text-gray-500 mb-2">Supports PDF and TXT up to 10MB</p>
                  
                  {uploading ? (
                    <div className="mt-4 flex items-center space-x-2 text-indigo-400 text-xs">
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      <span>Generating embeddings & indexing...</span>
                    </div>
                  ) : (
                    <button className="mt-2 text-xs bg-indigo-600 hover:bg-indigo-500 text-white px-3.5 py-1.5 rounded-md font-medium">
                      Browse Files
                    </button>
                  )}
                </div>

                {/* Upload Status Alert */}
                {uploadStatus && (
                  <div className={`p-4 rounded-lg border text-xs flex items-start space-x-2.5 ${
                    uploadStatus.type === 'success' 
                      ? 'bg-emerald-950/20 border-emerald-500/20 text-emerald-400' 
                      : 'bg-rose-950/20 border-rose-500/20 text-rose-400'
                  }`}>
                    {uploadStatus.type === 'success' ? (
                      <Check className="h-4.5 w-4.5 text-emerald-400 flex-shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="h-4.5 w-4.5 text-rose-400 flex-shrink-0 mt-0.5" />
                    )}
                    <p>{uploadStatus.text}</p>
                  </div>
                )}
              </div>

              {/* Ingested Documents List Card */}
              <div className="md:col-span-2 glass-panel rounded-xl p-6 flex flex-col space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2">
                    <BookOpen className="h-5 w-5 text-indigo-400" />
                    <h3 className="font-semibold text-sm">Indexed Source Documents</h3>
                  </div>
                  
                  {/* Search Bar */}
                  <div className="relative w-64">
                    <input
                      type="text"
                      placeholder="Filter documents..."
                      value={searchDocQuery}
                      onChange={(e) => setSearchDocQuery(e.target.value)}
                      className="w-full bg-gray-950/60 border border-gray-800 rounded px-8 py-1.5 text-xs focus:outline-none"
                    />
                    <Search className="h-3.5 w-3.5 text-gray-500 absolute left-2.5 top-2.5" />
                  </div>
                </div>

                {/* Table */}
                <div className="flex-1 overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-gray-850 text-gray-400">
                        <th className="py-3 px-2 font-semibold">Document Title</th>
                        <th className="py-3 px-2 font-semibold">File Size</th>
                        <th className="py-3 px-2 font-semibold text-center">Vector Chunks</th>
                        <th className="py-3 px-2 font-semibold">Ingestion Date</th>
                        <th className="py-3 px-2 font-semibold">Hash Mapping</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-850">
                      {filteredDocs.length > 0 ? (
                        filteredDocs.map((doc) => (
                          <tr key={doc.id} className="hover:bg-gray-900/25 transition-colors">
                            <td className="py-3 px-2 font-medium flex items-center space-x-2">
                              <FileText className="h-4 w-4 text-indigo-400" />
                              <span className="truncate max-w-[200px]">{doc.filename}</span>
                            </td>
                            <td className="py-3 px-2 text-gray-400">
                              {(doc.file_size_bytes / 1024).toFixed(1)} KB
                            </td>
                            <td className="py-3 px-2 text-center text-indigo-300 font-semibold">
                              {doc.chunk_count}
                            </td>
                            <td className="py-3 px-2 text-gray-400">
                              {new Date(doc.created_at).toLocaleDateString()}
                            </td>
                            <td className="py-3 px-2 font-mono text-[10px] text-gray-500">
                              {doc.file_hash.substring(0, 16)}...
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={5} className="py-12 text-center text-gray-500">
                            No documents indexed. Ingest a PDF or TXT to get started.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: PERFORMANCE METRICS */}
        {activeTab === 'metrics' && (
          <div className="flex-1 overflow-y-auto p-8 space-y-8 max-w-6xl mx-auto">
            <div>
              <h2 className="text-xl font-bold">System Performance Monitor</h2>
              <p className="text-sm text-gray-400">Live monitoring of RAG latencies, caching efficiency, safety logs, and service status.</p>
            </div>

            {/* Metrics cards grid */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              <div className="glass-panel p-5 rounded-xl flex items-center space-x-4">
                <div className="bg-indigo-950/50 border border-indigo-500/20 text-indigo-400 p-3 rounded-lg">
                  <MessageSquare className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs text-gray-500">Total Graph Executions</div>
                  <div className="text-2xl font-bold text-slate-100">{metrics.total_queries}</div>
                </div>
              </div>

              <div className="glass-panel p-5 rounded-xl flex items-center space-x-4">
                <div className="bg-indigo-950/50 border border-indigo-500/20 text-indigo-400 p-3 rounded-lg">
                  <Clock className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs text-gray-500">Avg Latency</div>
                  <div className="text-2xl font-bold text-slate-100">{metrics.avg_latency_seconds}s</div>
                </div>
              </div>

              <div className="glass-panel p-5 rounded-xl flex items-center space-x-4">
                <div className="bg-indigo-950/50 border border-indigo-500/20 text-indigo-400 p-3 rounded-lg">
                  <Zap className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs text-gray-500">Redis Cache Hit Rate</div>
                  <div className="text-2xl font-bold text-slate-100">{metrics.cache_hit_rate}%</div>
                </div>
              </div>

              <div className="glass-panel p-5 rounded-xl flex items-center space-x-4">
                <div className="bg-rose-950/30 border border-rose-500/20 text-rose-400 p-3 rounded-lg">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-xs text-gray-500">Safety Intercepts</div>
                  <div className="text-2xl font-bold text-slate-100">{metrics.safety_violations_blocked}</div>
                </div>
              </div>
            </div>

            {/* Performance charts and checklist grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              
              {/* Latency History Graph */}
              <div className="md:col-span-2 glass-panel p-6 rounded-xl space-y-4">
                <h3 className="font-semibold text-sm flex items-center space-x-2">
                  <Clock className="h-4.5 w-4.5 text-indigo-400" />
                  <span>Latency Trends (Recent 10 Queries)</span>
                </h3>
                
                <div className="h-72 w-full">
                  {metrics.recent_latency.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={metrics.recent_latency}
                        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="latencyGlow" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.4}/>
                            <stop offset="95%" stopColor="#6366f1" stopOpacity={0.0}/>
                          </linearGradient>
                        </defs>
                        <XAxis dataKey="timestamp" stroke="#6b7280" fontSize={10} />
                        <YAxis stroke="#6b7280" fontSize={10} unit="s" />
                        <Tooltip 
                          contentStyle={{ 
                            backgroundColor: '#111827', 
                            borderColor: '#374151',
                            borderRadius: '8px',
                            color: '#e5e7eb',
                            fontSize: '11px'
                          }} 
                        />
                        <Area 
                          type="monotone" 
                          dataKey="latency" 
                          stroke="#6366f1" 
                          strokeWidth={2}
                          fillOpacity={1} 
                          fill="url(#latencyGlow)" 
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="h-full flex items-center justify-center text-xs text-gray-500">
                      No query logs available yet to graph latency metrics.
                    </div>
                  )}
                </div>
              </div>

              {/* Service Health Checklist */}
              <div className="md:col-span-1 glass-panel p-6 rounded-xl space-y-5">
                <h3 className="font-semibold text-sm flex items-center space-x-2">
                  <Database className="h-4.5 w-4.5 text-indigo-400" />
                  <span>Infrastructure Nodes Status</span>
                </h3>
                
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 rounded-lg bg-gray-900/60 border border-gray-800">
                    <span className="text-xs font-semibold text-gray-300">FastAPI API Server</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      systemStatus.api === 'online' ? 'bg-emerald-950/50 border border-emerald-500/20 text-emerald-400' : 'bg-rose-950/50 border border-rose-500/20 text-rose-400'
                    }`}>
                      {systemStatus.api.toUpperCase()}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-lg bg-gray-900/60 border border-gray-800">
                    <span className="text-xs font-semibold text-gray-300">PostgreSQL (Relational Store)</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      systemStatus.postgres === 'online' ? 'bg-emerald-950/50 border border-emerald-500/20 text-emerald-400' : 'bg-rose-950/50 border border-rose-500/20 text-rose-400'
                    }`}>
                      {systemStatus.postgres.toUpperCase()}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-lg bg-gray-900/60 border border-gray-800">
                    <span className="text-xs font-semibold text-gray-300">Redis (Caching Memory)</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      systemStatus.redis === 'online' ? 'bg-emerald-950/50 border border-emerald-500/20 text-emerald-400' : 'bg-rose-950/50 border border-rose-500/20 text-rose-400'
                    }`}>
                      {systemStatus.redis.toUpperCase()}
                    </span>
                  </div>

                  <div className="flex items-center justify-between p-3.5 rounded-lg bg-gray-900/60 border border-gray-800">
                    <span className="text-xs font-semibold text-gray-300">Qdrant Vector DB</span>
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      systemStatus.qdrant === 'online' ? 'bg-emerald-950/50 border border-emerald-500/20 text-emerald-400' : 'bg-rose-950/50 border border-rose-500/20 text-rose-400'
                    }`}>
                      {systemStatus.qdrant.toUpperCase()}
                    </span>
                  </div>
                </div>

                <div className="pt-3">
                  <div className="p-3 bg-indigo-950/15 border border-indigo-500/15 rounded-lg text-[11px] text-gray-400 leading-relaxed">
                    <strong>Note:</strong> Prompts and completions are automatically cached in Redis by prompt key + document vector hashes to achieve sub-millisecond execution times.
                  </div>
                </div>
              </div>

            </div>
          </div>
        )}
      </main>
    </div>
  );
}
