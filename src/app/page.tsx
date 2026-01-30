'use client';

import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  agent?: 'prd' | 'research' | 'prp';
  artifactId?: string;
  artifactType?: string;
  requiresApproval?: boolean;
}

interface Workflow {
  id: string;
  status: string;
  current_stage: string;
  user_input: string;
}

const suggestions = [
  {
    title: 'Build a SaaS product',
    desc: 'E-commerce platform with subscriptions',
  },
  {
    title: 'Mobile app idea',
    desc: 'Fitness tracker with AI coaching',
  },
  {
    title: 'Developer tool',
    desc: 'CLI tool for API testing',
  },
];

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [currentWorkflow, setCurrentWorkflow] = useState<Workflow | null>(null);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [pendingArtifactId, setPendingArtifactId] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input,
    };

    setMessages((prev) => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      // Create workflow
      const createRes = await fetch('/api/workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userInput: input }),
      });

      if (!createRes.ok) {
        throw new Error('Failed to create workflow');
      }

      const { workflow } = await createRes.json();
      setCurrentWorkflow(workflow);

      // Execute first stage (PRD)
      const executeRes = await fetch(`/api/workflows/${workflow.id}/execute`, {
        method: 'POST',
      });

      if (!executeRes.ok) {
        throw new Error('Failed to execute PRD agent');
      }

      const { artifact, message } = await executeRes.json();

      const assistantMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: artifact.content,
        agent: 'prd',
        artifactId: artifact.id,
        artifactType: 'prd',
        requiresApproval: true,
      };

      setMessages((prev) => [...prev, assistantMessage]);

      // Add system message about approval
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString() + '-info',
          role: 'assistant',
          content: message,
          agent: 'prd',
        },
      ]);
    } catch (error) {
      const errorMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: `Error: ${error instanceof Error ? error.message : 'Something went wrong'}`,
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApprove = async (artifactId: string) => {
    if (!currentWorkflow) return;
    setIsLoading(true);

    try {
      // Approve the artifact
      await fetch(`/api/workflows/${currentWorkflow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve', artifactId }),
      });

      // Get updated workflow
      const workflowRes = await fetch(`/api/workflows/${currentWorkflow.id}`);
      const { workflow } = await workflowRes.json();
      setCurrentWorkflow(workflow);

      // Check if workflow is completed
      if (workflow.status === 'completed') {
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            role: 'assistant',
            content: '🎉 **Workflow Complete!** All artifacts have been generated. You can download them using the buttons below each artifact.',
          },
        ]);
        return;
      }

      // Execute next stage
      const executeRes = await fetch(`/api/workflows/${currentWorkflow.id}/execute`, {
        method: 'POST',
      });

      if (!executeRes.ok) {
        throw new Error('Failed to execute next stage');
      }

      const result = await executeRes.json();

      if (result.stage === 'research') {
        const assistantMessage: Message = {
          id: Date.now().toString(),
          role: 'assistant',
          content: result.artifact.content,
          agent: 'research',
          artifactId: result.artifact.id,
          artifactType: 'research',
          requiresApproval: true,
        };
        setMessages((prev) => [...prev, assistantMessage]);
      } else if (result.stage === 'prp') {
        // Add all PRP stages
        for (const artifact of result.artifacts) {
          const prpMessage: Message = {
            id: artifact.id,
            role: 'assistant',
            content: artifact.content,
            agent: 'prp',
            artifactId: artifact.id,
            artifactType: artifact.artifact_type,
            requiresApproval: false,
          };
          setMessages((prev) => [...prev, prpMessage]);
        }

        // Mark as complete
        setMessages((prev) => [
          ...prev,
          {
            id: Date.now().toString(),
            role: 'assistant',
            content: '🎉 **All PRP prompts generated!** You can now download these artifacts and use them in Antigravity to build your product.',
          },
        ]);

        // Approve all PRPs to complete workflow
        await fetch(`/api/workflows/${currentWorkflow.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'approve', artifactId: result.artifacts[0]?.id }),
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString() + '-info',
          role: 'assistant',
          content: result.message,
          agent: result.stage,
        },
      ]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: `Error: ${error instanceof Error ? error.message : 'Failed to proceed'}`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestChanges = (artifactId: string) => {
    setPendingArtifactId(artifactId);
    setShowFeedbackModal(true);
  };

  const submitFeedback = async () => {
    if (!currentWorkflow || !pendingArtifactId || !feedbackText.trim()) return;
    setShowFeedbackModal(false);
    setIsLoading(true);

    try {
      // Submit feedback
      await fetch(`/api/workflows/${currentWorkflow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_changes',
          artifactId: pendingArtifactId,
          feedback: feedbackText,
        }),
      });

      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'user',
          content: `**Feedback:** ${feedbackText}`,
        },
      ]);

      // Re-execute the current stage
      const executeRes = await fetch(`/api/workflows/${currentWorkflow.id}/execute`, {
        method: 'POST',
      });

      if (!executeRes.ok) {
        throw new Error('Failed to regenerate');
      }

      const { artifact, message } = await executeRes.json();

      const assistantMessage: Message = {
        id: Date.now().toString(),
        role: 'assistant',
        content: artifact.content,
        agent: 'prd',
        artifactId: artifact.id,
        artifactType: 'prd',
        requiresApproval: true,
      };

      setMessages((prev) => [...prev, assistantMessage]);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString() + '-info',
          role: 'assistant',
          content: message,
          agent: 'prd',
        },
      ]);
    } catch (error) {
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: `Error: ${error instanceof Error ? error.message : 'Failed to process feedback'}`,
        },
      ]);
    } finally {
      setIsLoading(false);
      setFeedbackText('');
      setPendingArtifactId(null);
    }
  };

  const handleTerminate = async () => {
    if (!currentWorkflow) return;

    try {
      await fetch(`/api/workflows/${currentWorkflow.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'terminate' }),
      });

      setCurrentWorkflow(null);
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now().toString(),
          role: 'assistant',
          content: '❌ Workflow terminated. You can start a new workflow by entering a new product idea.',
        },
      ]);
    } catch (error) {
      console.error('Failed to terminate:', error);
    }
  };

  const downloadArtifact = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSuggestionClick = (suggestion: string) => {
    setInput(suggestion);
    textareaRef.current?.focus();
  };

  const getAgentName = (agent?: string) => {
    switch (agent) {
      case 'prd':
        return 'PRD Agent';
      case 'research':
        return 'Research Agent';
      case 'prp':
        return 'PRP Agent';
      default:
        return 'AI Solutions Architect';
    }
  };

  const getAgentInitials = (agent?: string) => {
    switch (agent) {
      case 'prd':
        return 'PRD';
      case 'research':
        return 'R';
      case 'prp':
        return 'PRP';
      default:
        return 'AI';
    }
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <h1 className="app-title">AI Solutions Architect</h1>
      </header>

      <main className="chat-container">
        {messages.length === 0 ? (
          <div className="welcome-screen">
            <div className="welcome-icon">🏗️</div>
            <h2 className="welcome-title">AI Solutions Architect</h2>
            <p className="welcome-subtitle">
              Transform your product ideas into development-ready plans. I&apos;ll create a PRD,
              research best practices, and generate optimized prompts for Antigravity.
            </p>
            <div className="suggestion-cards">
              {suggestions.map((s, i) => (
                <button
                  key={i}
                  className="suggestion-card"
                  onClick={() => handleSuggestionClick(`${s.title}: ${s.desc}`)}
                >
                  <div className="suggestion-card-title">{s.title}</div>
                  <div className="suggestion-card-desc">{s.desc}</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="messages-area">
            {messages.map((msg) => (
              <div key={msg.id} className={`message ${msg.role}`}>
                <div className={`message-avatar ${msg.role === 'user' ? 'user' : msg.agent || ''}`}>
                  {msg.role === 'user' ? 'U' : getAgentInitials(msg.agent)}
                </div>
                <div className="message-content">
                  <div className="message-header">
                    <span className="message-sender">
                      {msg.role === 'user' ? 'You' : getAgentName(msg.agent)}
                    </span>
                    {msg.agent && (
                      <span className={`agent-badge ${msg.agent}`}>
                        {msg.agent.toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div className="message-text markdown-content">
                    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
                      {msg.content}
                    </ReactMarkdown>
                  </div>

                  {msg.artifactType && (
                    <button
                      className="download-btn"
                      onClick={() => downloadArtifact(msg.content, `${msg.artifactType}.md`)}
                    >
                      <svg
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                        <polyline points="7 10 12 15 17 10" />
                        <line x1="12" y1="15" x2="12" y2="3" />
                      </svg>
                      Download {msg.artifactType}.md
                    </button>
                  )}

                  {msg.requiresApproval && msg.artifactId && !isLoading && (
                    <div className="approval-buttons">
                      <button
                        className="approval-btn approve"
                        onClick={() => handleApprove(msg.artifactId!)}
                      >
                        ✅ Approve & Continue
                      </button>
                      <button
                        className="approval-btn changes"
                        onClick={() => handleRequestChanges(msg.artifactId!)}
                      >
                        ✏️ Request Changes
                      </button>
                      <button className="approval-btn terminate" onClick={handleTerminate}>
                        ❌ Terminate
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="loading">
                <div className="loading-dots">
                  <span></span>
                  <span></span>
                  <span></span>
                </div>
                <span>Agent is working...</span>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        )}

        <div className="input-area">
          <form onSubmit={handleSubmit} className="input-container">
            <textarea
              ref={textareaRef}
              className="input-field"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Describe your product idea..."
              rows={1}
              disabled={isLoading || (currentWorkflow !== null && currentWorkflow.status !== 'completed' && currentWorkflow.status !== 'terminated')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
            />
            <button
              type="submit"
              className="send-btn"
              disabled={!input.trim() || isLoading}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="22" y1="2" x2="11" y2="13" />
                <polygon points="22 2 15 22 11 13 2 9 22 2" />
              </svg>
            </button>
          </form>
        </div>
      </main>

      {showFeedbackModal && (
        <div className="modal-overlay" onClick={() => setShowFeedbackModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Request Changes</h3>
            <textarea
              className="modal-textarea"
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
              placeholder="Describe what changes you'd like..."
              autoFocus
            />
            <div className="modal-actions">
              <button className="modal-btn secondary" onClick={() => setShowFeedbackModal(false)}>
                Cancel
              </button>
              <button className="modal-btn primary" onClick={submitFeedback}>
                Submit Feedback
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
