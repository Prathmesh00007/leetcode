import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { useAuth } from '../contexts/AuthContext'
import { CheckCircle, XCircle, AlertCircle, Clock, Code, Trophy } from 'lucide-react'

interface Submission {
  id: string
  status: string
  language: string
  timeMs: number | null
  memoryKb: number | null
  score: number
  createdAt: string
  problem: {
    id: string
    title: string
    slug: string
  }
  contest: {
    id: string
    name: string
  } | null
}

interface SubmissionStats {
  statusDistribution: Record<string, number>
  totalSubmissions: number
  solvedProblems: number
}

const SubmissionsPage: React.FC = () => {
  const { user } = useAuth()
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [stats, setStats] = useState<SubmissionStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')

  useEffect(() => {
    if (user) {
      fetchSubmissions()
      fetchStats()
    }
  }, [user, statusFilter])

  const fetchSubmissions = async () => {
    try {
      setLoading(true)
      const params = new URLSearchParams()
      if (statusFilter !== 'all') {
        params.append('status', statusFilter)
      }
      
      const response = await axios.get(`http://localhost/api/submissions?${params.toString()}&limit=50`)
      setSubmissions(response.data.submissions)
    } catch (error) {
      console.error('Failed to fetch submissions:', error)
    } finally {
      setLoading(false)
    }
  }

  const fetchStats = async () => {
    try {
      const response = await axios.get('http://localhost/api/submissions/stats/user')
      setStats(response.data)
    } catch (error) {
      console.error('Failed to fetch stats:', error)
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
      case 'ACCEPTED': return 'text-green-600 bg-green-50 border-green-200'
      case 'WRONG_ANSWER': return 'text-red-600 bg-red-50 border-red-200'
      case 'TIME_LIMIT_EXCEEDED': return 'text-orange-600 bg-orange-50 border-orange-200'
      case 'MEMORY_LIMIT_EXCEEDED': return 'text-purple-600 bg-purple-50 border-purple-200'
      case 'RUNTIME_ERROR': return 'text-red-600 bg-red-50 border-red-200'
      case 'COMPILATION_ERROR': return 'text-red-600 bg-red-50 border-red-200'
      case 'RUNNING': case 'QUEUED': return 'text-yellow-600 bg-yellow-50 border-yellow-200'
      default: return 'text-gray-600 bg-gray-50 border-gray-200'
    }
  }

  const getLanguageIcon = (language: string) => {
    const colors: Record<string, string> = {
      python: 'bg-blue-100 text-blue-800',
      javascript: 'bg-yellow-100 text-yellow-800',
      java: 'bg-red-100 text-red-800',
      cpp: 'bg-green-100 text-green-800',
      go: 'bg-cyan-100 text-cyan-800'
    }
    
    return colors[language] || 'bg-gray-100 text-gray-800'
  }

  if (!user) {
    return (
      <div className="bg-red-50 border border-red-200 rounded-lg p-6 text-center">
        <h2 className="text-lg font-semibold text-red-800 mb-2">Access Denied</h2>
        <p className="text-red-600">Please login to view your submissions.</p>
      </div>
    )
  }

  if (loading && submissions.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">My Submissions</h1>
        <p className="text-gray-600">Track your coding progress and submission history</p>
      </div>

      {/* Stats Overview */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <Code className="h-12 w-12 text-blue-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.totalSubmissions}</div>
            <div className="text-gray-600">Total Submissions</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <CheckCircle className="h-12 w-12 text-green-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.statusDistribution.ACCEPTED || 0}</div>
            <div className="text-gray-600">Accepted</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <Trophy className="h-12 w-12 text-yellow-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.solvedProblems}</div>
            <div className="text-gray-600">Problems Solved</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <div className="text-3xl font-bold text-gray-900">
              {stats.totalSubmissions > 0 
                ? Math.round((stats.statusDistribution.ACCEPTED || 0) / stats.totalSubmissions * 100)
                : 0}%
            </div>
            <div className="text-gray-600">Success Rate</div>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="bg-white rounded-lg shadow-sm border mb-6">
        <div className="flex border-b">
          {[
            { key: 'all', label: 'All' },
            { key: 'ACCEPTED', label: 'Accepted' },
            { key: 'WRONG_ANSWER', label: 'Wrong Answer' },
            { key: 'RUNTIME_ERROR', label: 'Runtime Error' },
            { key: 'COMPILATION_ERROR', label: 'Compile Error' }
          ].map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setStatusFilter(key)}
              className={`px-6 py-4 font-medium text-sm border-b-2 transition ${
                statusFilter === key
                  ? 'border-blue-500 text-blue-600 bg-blue-50'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              {label}
              {stats && key !== 'all' && stats.statusDistribution[key] && (
                <span className="ml-2 bg-gray-200 text-gray-700 px-2 py-1 rounded-full text-xs">
                  {stats.statusDistribution[key]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Submissions Table */}
      {submissions.length === 0 ? (
        <div className="bg-white rounded-lg border p-12 text-center">
          <Code className="h-16 w-16 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">No submissions found</h3>
          <p className="text-gray-500">
            {statusFilter === 'all' 
              ? 'Start solving problems to see your submissions here!' 
              : `No submissions with status "${statusFilter.replace('_', ' ').toLowerCase()}".`
            }
          </p>
          <Link
            to="/problems"
            className="inline-flex items-center gap-2 mt-4 bg-blue-600 text-white px-4 py-2 rounded font-medium hover:bg-blue-700"
          >
            <Code size={16} />
            Browse Problems
          </Link>
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow-sm border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Problem
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Status
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Language
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Time
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Memory
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Score
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Submitted
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {submissions.map((submission) => (
                  <tr key={submission.id} className="hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <div>
                        <Link
                          to={`/problems/${submission.problem.id}`}
                          className="text-blue-600 hover:text-blue-800 font-medium"
                        >
                          {submission.problem.title}
                        </Link>
                        {submission.contest && (
                          <div className="text-sm text-gray-500 mt-1">
                            Contest: {submission.contest.name}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <div className="flex items-center justify-center gap-2">
                        {getStatusIcon(submission.status)}
                        <span className={`px-3 py-1 rounded-full text-sm font-medium border ${getStatusColor(submission.status)}`}>
                          {submission.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={`px-3 py-1 rounded-full text-sm font-medium ${getLanguageIcon(submission.language)}`}>
                        {submission.language}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center text-sm text-gray-600">
                      {submission.timeMs ? (
                        <div className="flex items-center justify-center gap-1">
                          <Clock size={16} />
                          {submission.timeMs}ms
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-6 py-4 text-center text-sm text-gray-600">
                      {submission.memoryKb ? (
                        <div className="flex items-center justify-center gap-1">
                          <Clock size={16} />
                          {Math.round(submission.memoryKb / 1024)}MB
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-6 py-4 text-center">
                      <span className={`font-medium ${submission.score > 0 ? 'text-green-600' : 'text-gray-600'}`}>
                        {submission.score}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-center text-sm text-gray-600">
                      {new Date(submission.createdAt).toLocaleDateString()}<br/>
                      <span className="text-xs">
                        {new Date(submission.createdAt).toLocaleTimeString()}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

export default SubmissionsPage
