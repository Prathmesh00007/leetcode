import React, { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import axios from 'axios'
import { useAuth } from '../contexts/AuthContext'
import { Trophy, BookOpen, Clock, Users, TrendingUp } from 'lucide-react'

interface Contest {
  id: string
  name: string
  startsAt: string
  endsAt: string
  _count: { submissions: number }
}

interface Stats {
  totalContests: number
  activeContests: number
  totalProblems: number
  totalUsers: number
}

const HomePage: React.FC = () => {
  const { user } = useAuth()
  const [activeContests, setActiveContests] = useState<Contest[]>([])
  const [upcomingContests, setUpcomingContests] = useState<Contest[]>([])
  const [stats, setStats] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetchHomeData()
  }, [])

  const fetchHomeData = async () => {
    try {
      setLoading(true)
      
      // Fetch active contests
      const activeResponse = await axios.get('http://localhost/api/contests?status=active&limit=3')
      setActiveContests(activeResponse.data.contests)
      
      // Fetch upcoming contests
      const upcomingResponse = await axios.get('http://localhost/api/contests?status=upcoming&limit=3')
      setUpcomingContests(upcomingResponse.data.contests)
      
      // Mock stats (you can create an actual stats endpoint)
      setStats({
        totalContests: 42,
        activeContests: activeResponse.data.contests.length,
        totalProblems: 156,
        totalUsers: 1250
      })
    } catch (error) {
      console.error('Failed to fetch home data:', error)
    } finally {
      setLoading(false)
    }
  }

  const getTimeUntilContest = (startsAt: string) => {
    const now = new Date()
    const start = new Date(startsAt)
    const diff = start.getTime() - now.getTime()
    
    const days = Math.floor(diff / (1000 * 60 * 60 * 24))
    const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60))
    
    if (days > 0) return `${days}d ${hours}h`
    return `${hours}h ${Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))}m`
  }

  const getTimeRemaining = (endsAt: string) => {
    const now = new Date()
    const end = new Date(endsAt)
    const diff = end.getTime() - now.getTime()
    
    const hours = Math.floor(diff / (1000 * 60 * 60))
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60))
    
    return `${hours}h ${minutes}m`
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto">
      {/* Hero Section */}
      <div className="text-center py-12 bg-gradient-to-r from-blue-600 to-purple-600 rounded-2xl text-white mb-8">
        <h1 className="text-5xl font-bold mb-4">Welcome to CodeJudge</h1>
        <p className="text-xl mb-8 max-w-2xl mx-auto">
          Practice coding problems, participate in contests, and improve your programming skills
        </p>
        <div className="flex justify-center gap-4">
          <Link
            to="/contests"
            className="bg-white text-blue-600 px-6 py-3 rounded-lg font-semibold hover:bg-gray-100 transition"
          >
            View Contests
          </Link>
          <Link
            to="/problems"
            className="bg-transparent border-2 border-white text-white px-6 py-3 rounded-lg font-semibold hover:bg-white hover:text-blue-600 transition"
          >
            Browse Problems
          </Link>
        </div>
      </div>

      {/* Stats Grid */}
      {stats && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <Trophy className="h-12 w-12 text-yellow-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.totalContests}</div>
            <div className="text-gray-600">Total Contests</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <Clock className="h-12 w-12 text-green-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.activeContests}</div>
            <div className="text-gray-600">Active Contests</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <BookOpen className="h-12 w-12 text-blue-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.totalProblems}</div>
            <div className="text-gray-600">Problems</div>
          </div>
          <div className="bg-white rounded-lg p-6 text-center border shadow-sm">
            <Users className="h-12 w-12 text-purple-500 mx-auto mb-3" />
            <div className="text-3xl font-bold text-gray-900">{stats.totalUsers}</div>
            <div className="text-gray-600">Users</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Active Contests */}
        <div className="bg-white rounded-lg border shadow-sm">
          <div className="p-6 border-b">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                <Trophy className="text-green-500" />
                Active Contests
              </h2>
              <Link to="/contests?status=active" className="text-blue-600 hover:text-blue-800">
                View All
              </Link>
            </div>
          </div>
          <div className="p-6">
            {activeContests.length === 0 ? (
              <p className="text-gray-500 text-center py-8">No active contests at the moment</p>
            ) : (
              <div className="space-y-4">
                {activeContests.map((contest) => (
                  <Link
                    key={contest.id}
                    to={`/contests/${contest.id}`}
                    className="block border rounded-lg p-4 hover:bg-gray-50 transition"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-semibold text-gray-900">{contest.name}</h3>
                        <div className="flex items-center gap-4 text-sm text-gray-500 mt-2">
                          <span className="flex items-center gap-1">
                            <Clock size={14} />
                            {getTimeRemaining(contest.endsAt)} remaining
                          </span>
                          <span className="flex items-center gap-1">
                            <Users size={14} />
                            {contest._count.submissions} participants
                          </span>
                        </div>
                      </div>
                      <span className="bg-green-100 text-green-800 px-3 py-1 rounded-full text-sm font-medium">
                        Live
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Upcoming Contests */}
        <div className="bg-white rounded-lg border shadow-sm">
          <div className="p-6 border-b">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
                <Clock className="text-blue-500" />
                Upcoming Contests
              </h2>
              <Link to="/contests?status=upcoming" className="text-blue-600 hover:text-blue-800">
                View All
              </Link>
            </div>
          </div>
          <div className="p-6">
            {upcomingContests.length === 0 ? (
              <p className="text-gray-500 text-center py-8">No upcoming contests scheduled</p>
            ) : (
              <div className="space-y-4">
                {upcomingContests.map((contest) => (
                  <Link
                    key={contest.id}
                    to={`/contests/${contest.id}`}
                    className="block border rounded-lg p-4 hover:bg-gray-50 transition"
                  >
                    <div className="flex justify-between items-start">
                      <div>
                        <h3 className="font-semibold text-gray-900">{contest.name}</h3>
                        <div className="text-sm text-gray-500 mt-2">
                          <div>Starts in {getTimeUntilContest(contest.startsAt)}</div>
                          <div className="mt-1">
                            {new Date(contest.startsAt).toLocaleDateString()} at{' '}
                            {new Date(contest.startsAt).toLocaleTimeString()}
                          </div>
                        </div>
                      </div>
                      <span className="bg-blue-100 text-blue-800 px-3 py-1 rounded-full text-sm font-medium">
                        Upcoming
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Getting Started Section for new users */}
      {!user && (
        <div className="mt-12 bg-gradient-to-r from-gray-50 to-blue-50 rounded-2xl p-8">
          <div className="text-center">
            <h2 className="text-3xl font-bold text-gray-900 mb-4">Ready to Start Coding?</h2>
            <p className="text-gray-600 mb-6 max-w-2xl mx-auto">
              Join thousands of developers improving their coding skills. Practice problems, 
              compete in contests, and track your progress.
            </p>
            <Link
              to="/login"
              className="inline-flex items-center gap-2 bg-blue-600 text-white px-8 py-3 rounded-lg font-semibold hover:bg-blue-700 transition"
            >
              <TrendingUp size={20} />
              Get Started Today
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

export default HomePage
