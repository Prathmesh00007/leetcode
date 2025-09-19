import React, { useState, useEffect } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { Editor } from '@monaco-editor/react'
import { useAuth } from '../contexts/AuthContext'
import { useSocket } from '../contexts/SocketContext'
import { Clock, Play, Send, CheckCircle, XCircle, AlertCircle } from 'lucide-react'
import toast from 'react-hot-toast'

interface Problem {
  id: string
  title: string
  statementMd: string
  constraints: string
  examples: Array<{
    input: string
    output: string
    explanation?: string
  }>
  difficulty: string
  languages: string[]
  timeLimitMs: number
  memoryLimitMb: number
}

interface Submission {
  id: string
  status: string
  score: number
  timeMs: number
  memoryKb: number
  createdAt: string
}

const ProblemPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const [searchParams] = useSearchParams()
  const contestId = searchParams.get('contest')
  const { user } = useAuth()
  const { socket, subscribeToSubmission } = useSocket()

  const [problem, setProblem] = useState<Problem | null>(null)
  const [code, setCode] = useState('')
  const [language, setLanguage] = useState('python')
  const [submitting, setSubmitting] = useState(false)
  const [recentSubmissions, setRecentSubmissions] = useState<Submission[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (id) {
      fetchProblem()
      if (user) {
        fetchRecentSubmissions()
      }
    }
  }, [id, user])

  useEffect(() => {
    if (socket) {
      socket.on('submission_update', handleSubmissionUpdate)
      return () => {
        socket.off('submission_update', handleSubmissionUpdate)
      }
    }
  }, [socket])

  const fetchProblem = async () => {
    try {
      setLoading(true)
      const response = await axios.get(`http://localhost:3002/${id}`)
      const problemData = response.data.problem
      setProblem(problemData)
      
      // Set default language if available
      if (problemData.languages.length > 0) {
        setLanguage(problemData.languages.includes('python') ? 'python' : problemData.languages[0])
      }
    } catch (error: any) {
      toast.error(error.response?.data?.error || 'Failed to fetch problem')
    } finally {
      setLoading(false)
    }
  }

  const fetchRecentSubmissions = async () => {
    try {
      const params = new URLSearchParams({ problemId: id! })
      if (contestId) params.append('contestId', contestId)
      
      const response = await axios.get(`http://localhost/api/submissions?${params.toString()}&limit=5`)
      setRecentSubmissions(response.data.submissions)
    } catch (error) {
      console.error('Failed to fetch recent submissions:', error)
    }
  }

  const handleSubmissionUpdate = (data: any) => {
    setRecentSubmissions(prev => 
      prev.map(sub => 
        sub.id === data.submissionId 
          ? { ...sub, status: data.status, score: data.score, timeMs: data.timeMs, memoryKb: data.memoryKb }
          : sub
      )
    )
    
    if (data.status !== 'RUNNING' && data.status !== 'QUEUED') {
      setSubmitting(false)
      toast.success(`Submission completed: ${data.status}`)
    }
  }

  const handleSubmit = async () => {
    if (!user) {
      toast.error('Please login to submit solutions')
      return
    }

    if (!code.trim()) {
      toast.error('Please write some code before submitting')
      return
    }

    try {
      setSubmitting(true)
      
      const submitData: any = {
        problemId: id,
        language,
        code
      }
      
      if (contestId) {
        submitData.contestId = contestId
      }

      const response = await axios.post('http://localhost:3003', submitData)
      const submission = response.data.submission

      // Add to recent submissions
      const newSubmission = {
        id: submission.id,
        status: submission.status,
        score: 0,
        timeMs: 0,
        memoryKb: 0,
        createdAt: submission.createdAt
      }
      
      setRecentSubmissions(prev => [newSubmission, ...prev.slice(0, 4)])
      
      // Subscribe to submission updates
      subscribeToSubmission(submission.id)
      
      toast.success('Code submitted successfully!')
      
    } catch (error: any) {
      setSubmitting(false)
      toast.error(error.response?.data?.error || 'Failed to submit code')
    }
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'ACCEPTED':
        return <CheckCircle className="text-green-500" size={20} />
      case 'WRONG_ANSWER':
      case 'TIME_LIMIT_EXCEEDED':
      case 'MEMORY_LIMIT_EXCEEDED':
      case 'RUNTIME_ERROR':
      case 'COMPILATION_ERROR':
        return <XCircle className="text-red-500" size={20} />
      case 'RUNNING':
      case 'QUEUED':
        return <AlertCircle className="text-yellow-500 animate-spin" size={20} />
      default:
        return <AlertCircle className="text-gray-500" size={20} />
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'ACCEPTED': return 'text-green-600'
      case 'WRONG_ANSWER': return 'text-red-600'
      case 'TIME_LIMIT_EXCEEDED': return 'text-orange-600'
      case 'MEMORY_LIMIT_EXCEEDED': return 'text-purple-600'
      case 'RUNTIME_ERROR': return 'text-red-600'
      case 'COMPILATION_ERROR': return 'text-red-600'
      case 'RUNNING': case 'QUEUED': return 'text-yellow-600'
      default: return 'text-gray-600'
    }
  }

  const renderMarkdown = (markdown: string) => {
    // Simple markdown renderer - in production, use a proper markdown library
    return markdown
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.*?)\*/g, '<em>$1</em>')
      .replace(/`(.*?)`/g, '<code class="bg-gray-100 px-1 rounded">$1</code>')
      .replace(/\n/g, '<br>')
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    )
  }

  if (!problem) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <h2 className="text-lg font-semibold text-red-800 mb-2">Problem Not Found</h2>
        <p className="text-red-600">The requested problem could not be found.</p>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Problem Description */}
        <div className="bg-white rounded-lg shadow-sm border">
          <div className="p-6 border-b">
            <div className="flex items-center justify-between mb-4">
              <h1 className="text-2xl font-bold text-gray-900">{problem.title}</h1>
              <span className={`px-3 py-1 rounded-full text-sm font-medium ${
                problem.difficulty === 'EASY' ? 'bg-green-100 text-green-800' :
                problem.difficulty === 'MEDIUM' ? 'bg-yellow-100 text-yellow-800' :
                'bg-red-100 text-red-800'
              }`}>
                {problem.difficulty}
              </span>
            </div>
            
            <div className="flex items-center gap-6 text-sm text-gray-600">
              <div className="flex items-center gap-1">
                <Clock size={16} />
                <span>Time: {problem.timeLimitMs}ms</span>
              </div>
              <div className="flex items-center gap-1">
                <Clock size={16} />
                <span>Memory: {problem.memoryLimitMb}MB</span>
              </div>
            </div>
          </div>

          <div className="p-6 max-h-96 overflow-y-auto">
            {/* Problem Statement */}
            <div className="prose max-w-none mb-6">
              <div dangerouslySetInnerHTML={{ __html: renderMarkdown(problem.statementMd) }} />
            </div>

            {/* Examples */}
            <div className="mb-6">
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Examples</h3>
              {problem.examples.map((example, index) => (
                <div key={index} className="bg-gray-50 rounded-lg p-4 mb-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <h4 className="font-medium text-gray-700 mb-2">Input:</h4>
                      <pre className="bg-white p-2 rounded text-sm border">{JSON.stringify(example.input, null, 2)}</pre>
                    </div>
                    <div>
                      <h4 className="font-medium text-gray-700 mb-2">Output:</h4>
                      <pre className="bg-white p-2 rounded text-sm border">{JSON.stringify(example.output)}</pre>
                    </div>
                  </div>
                  {example.explanation && (
                    <div className="mt-3">
                      <h4 className="font-medium text-gray-700 mb-2">Explanation:</h4>
                      <p className="text-sm text-gray-600">{example.explanation}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Constraints */}
            <div>
              <h3 className="text-lg font-semibold text-gray-900 mb-3">Constraints</h3>
              <div className="bg-gray-50 rounded-lg p-4">
                <pre className="text-sm text-gray-700 whitespace-pre-wrap">{problem.constraints}</pre>
              </div>
            </div>
          </div>
        </div>

        {/* Code Editor and Submissions */}
        <div className="space-y-6">
          {/* Code Editor */}
          <div className="bg-white rounded-lg shadow-sm border">
            <div className="p-4 border-b">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-gray-900">Solution</h2>
                <div className="flex items-center gap-3">
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="border border-gray-300 rounded px-3 py-1 text-sm"
                  >
                    {problem.languages.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang.charAt(0).toUpperCase() + lang.slice(1)}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={handleSubmit}
                    disabled={submitting || !user}
                    className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded font-medium hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {submitting ? (
                      <>
                        <AlertCircle className="animate-spin" size={16} />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Send size={16} />
                        Submit
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            <div className="h-96">
              <Editor
                height="100%"
                language={language}
                value={code}
                onChange={(value) => setCode(value || '')}
                theme="vs-dark"
                options={{
                  minimap: { enabled: false },
                  fontSize: 14,
                  lineNumbers: 'on',
                  roundedSelection: false,
                  scrollBeyondLastLine: false,
                  automaticLayout: true
                }}
              />
            </div>
          </div>

          {/* Recent Submissions */}
          {user && recentSubmissions.length > 0 && (
            <div className="bg-white rounded-lg shadow-sm border">
              <div className="p-4 border-b">
                <h2 className="text-lg font-semibold text-gray-900">Recent Submissions</h2>
              </div>
              <div className="p-4">
                <div className="space-y-3">
                  {recentSubmissions.map((submission) => (
                    <div key={submission.id} className="flex items-center justify-between p-3 bg-gray-50 rounded">
                      <div className="flex items-center gap-3">
                        {getStatusIcon(submission.status)}
                        <span className={`font-medium ${getStatusColor(submission.status)}`}>
                          {submission.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-right text-sm text-gray-600">
                        <div>{new Date(submission.createdAt).toLocaleString()}</div>
                        {submission.timeMs > 0 && (
                          <div>{submission.timeMs}ms • {Math.round(submission.memoryKb / 1024)}MB</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default ProblemPage
