import React, { useState, useEffect } from 'react'
import { useParams } from 'react-router-dom'
import axios from 'axios'
import { useSocket } from '../contexts/SocketContext'
import { useAuth } from '../contexts/AuthContext'
import Leaderboard from '../components/Leaderboard'
import ProblemList from '../components/ProblemList'
import { Clock, Users, Trophy } from 'lucide-react'

interface Contest {
  id: string
  name: string
  description: string
  startsAt: string
  endsAt: string
  problems: Array<{
    id: string
    order: number
    points: number
    problem: {
      id: string
      title: string
      slug: string
      difficulty: 'EASY' | 'MEDIUM' | 'HARD'
    }
  }>
}

const ContestPage: React.FC = () => {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const { subscribeToLeaderboard, unsubscribeFromLeaderboard } = useSocket()
  
  const [contest, setContest] = useState<Contest | null>(null)
  const [activeTab, setActiveTab] = useState<'problems' | 'leaderboard'>('problems')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (id) {
      fetchContest()
    }
  }, [id])

  useEffect(() => {
    // Subscribe to leaderboard updates when switching to leaderboard tab
    if (contest && activeTab === 'leaderboard') {
      subscribeToLeaderboard(contest.id)
    }

    return () => {
      if (contest) {
        unsubscribeFromLeaderboard(contest.id)
      }
    }
  }, [contest, activeTab])

  const fetchContest = async () => {
    try {
      setLoading(true)
      const response = await axios.get(`http://localhost/api/contests/${id}`)
      setContest(response.data.contest)
    } catch (error: any) {
      setError(error.response?.data?.error || 'Failed to fetch contest')
    } finally {
      setLoading(false)
    }
  }

  const getContestStatus = () => {
    if (!contest) return 'unknown'
    
    const now = new Date()
    const startTime = new Date(contest.startsAt)
    const endTime = new Date(contest.endsAt)

    if (now < startTime) return 'upcoming'
    if (now > endTime) return 'ended'
    return 'active'
  }

  const formatTimeRemaining = () => {
    if (!contest) return ''
    
    const now = new Date()
    const endTime = new Date(contest.endsAt)
    const diff = endTime.getTime() - now.getTime()

    if (diff <= 0) return 'Contest ended'

    const hours = Math.floor(diff / (1000 * 60 * 60))
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))

    return `${hours}h ${minutes}m remaining`
  }

  if (loading) {
    return <div className="flex justify-center items-center h-64">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
    </div>
  }

  if (error) {
    return <div className="bg-red-50 border border-red-200 rounded-lg p-4">
      <p className="text-red-800">{error}</p>
    </div>
  }

  if (!contest) {
    return <div>Contest not found</div>
  }

  const status = getContestStatus()

  return (
    <div className="max-w-7xl mx-auto">
      {/* Contest Header */}
      <div className="bg-white rounded-lg shadow-sm border p-6 mb-6">
        <div className="flex justify-between items-start mb-4">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 mb-2">{contest.name}</h1>
            {contest.description && (
              <p className="text-gray-600">{contest.description}</p>
            )}
          </div>
          <div className={`px-4 py-2 rounded-full text-sm font-medium ${
            status === 'active' ? 'bg-green-100 text-green-800' :
            status === 'upcoming' ? 'bg-blue-100 text-blue-800' :
            'bg-gray-100 text-gray-800'
          }`}>
            {status.charAt(0).toUpperCase() + status.slice(1)}
          </div>
        </div>

        <div className="flex items-center gap-6 text-sm text-gray-600">
          <div className="flex items-center gap-2">
            <Clock size={16} />
            <span>
              {new Date(contest.startsAt).toLocaleString()} - {new Date(contest.endsAt).toLocaleString()}
            </span>
          </div>
          {status === 'active' && (
            <div className="flex items-center gap-2 text-orange-600 font-medium">
              <Trophy size={16} />
              <span>{formatTimeRemaining()}</span>
            </div>
          )}
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="bg-white rounded-lg shadow-sm border mb-6">
        <div className="border-b">
          <nav className="flex">
            <button
              onClick={() => setActiveTab('problems')}
              className={`px-6 py-4 font-medium text-sm border-b-2 ${
                activeTab === 'problems' 
                  ? 'border-blue-500 text-blue-600' 
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              Problems ({contest.problems.length})
            </button>
            <button
              onClick={() => setActiveTab('leaderboard')}
              className={`px-6 py-4 font-medium text-sm border-b-2 ${
                activeTab === 'leaderboard' 
                  ? 'border-blue-500 text-blue-600' 
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <div className="flex items-center gap-2">
                <Users size={16} />
                Leaderboard
              </div>
            </button>
          </nav>
        </div>

        <div className="p-6">
          {activeTab === 'problems' ? (
            <ProblemList problems={contest.problems} contestId={contest.id} />
          ) : (
            <Leaderboard contestId={contest.id} />
          )}
        </div>
      </div>
    </div>
  )
}

export default ContestPage
