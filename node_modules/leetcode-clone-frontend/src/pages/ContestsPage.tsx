import React, { useState, useEffect } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import axios from 'axios'
import { Trophy, Clock, Users, Calendar, Filter } from 'lucide-react'

interface Contest {
  id: string
  name: string
  description: string
  startsAt: string
  endsAt: string
  problems: Array<{
    problem: {
      difficulty: string
    }
  }>
  _count: {
    submissions: number
  }
}

const ContestsPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams()
  const [contests, setContests] = useState<Contest[]>([])
  const [loading, setLoading] = useState(true)
  const [activeFilter, setActiveFilter] = useState(searchParams.get('status') || 'all')

  useEffect(() => {
    fetchContests()
  }, [activeFilter])

  const fetchContests = async () => {
    try {
      setLoading(true)
      const params = activeFilter !== 'all' ? `?status=${activeFilter}` : ''
      const response = await axios.get(`http://localhost/api/contests${params}`)
      setContests(response.data.contests)
    } catch (error) {
      console.error('Failed to fetch contests:', error)
    } finally {
      setLoading(false)
    }
  }

  const getContestStatus = (contest: Contest) => {
    const now = new Date()
    const start = new Date(contest.startsAt)
    const end = new Date(contest.endsAt)

    if (now < start) return 'upcoming'
    if (now > end) return 'ended'
    return 'active'
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active': return 'bg-green-100 text-green-800'
      case 'upcoming': return 'bg-blue-100 text-blue-800'
      case 'ended': return 'bg-gray-100 text-gray-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const formatDuration = (start: string, end: string) => {
    const duration = new Date(end).getTime() - new Date(start).getTime()
    const hours = Math.floor(duration / (1000 * 60 * 60))
    const minutes = Math.floor((duration % (1000 * 60 * 60)) / (1000 * 60))
    
    if (hours >= 24) {
      const days = Math.floor(hours / 24)
      return `${days}d ${hours % 24}h`
    }
    return `${hours}h ${minutes}m`
  }

  const getDifficultyDistribution = (problems: Contest['problems']) => {
    const dist = { EASY: 0, MEDIUM: 0, HARD: 0 }
    problems.forEach(p => {
      dist[p.problem.difficulty as keyof typeof dist]++
    })
    return dist
  }

  const handleFilterChange = (filter: string) => {
    setActiveFilter(filter)
    if (filter === 'all') {
      setSearchParams({})
    } else {
      setSearchParams({ status: filter })
    }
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
      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Contests</h1>
          <p className="text-gray-600 mt-2">Compete with other programmers and improve your skills</p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="bg-white rounded-lg shadow-sm border mb-6">
        <div className="flex border-b">
          {[
            { key: 'all', label: 'All Contests', icon: Trophy },
            { key: 'active', label: 'Active', icon: Clock },
            { key: 'upcoming', label: 'Upcoming', icon: Calendar },
            { key: 'ended', label: 'Past', icon: Filter }
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => handleFilterChange(key)}
              className={`flex items-center gap-2 px-6 py-4 font-medium text-sm border-b-2 transition ${
                activeFilter === key
                  ? 'border-blue-500 text-blue-600 bg-blue-50'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Contests Grid */}
      {contests.length === 0 ? (
        <div className="bg-white rounded-lg border p-12 text-center">
          <Trophy className="h-16 w-16 text-gray-400 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-gray-900 mb-2">No contests found</h3>
          <p className="text-gray-500">
            {activeFilter === 'all' 
              ? 'There are no contests available at the moment.' 
              : `There are no ${activeFilter} contests at the moment.`
            }
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {contests.map((contest) => {
            const status = getContestStatus(contest)
            const diffDist = getDifficultyDistribution(contest.problems)
            
            return (
              <Link
                key={contest.id}
                to={`/contests/${contest.id}`}
                className="bg-white rounded-lg border shadow-sm hover:shadow-md transition-shadow"
              >
                <div className="p-6">
                  <div className="flex justify-between items-start mb-4">
                    <h3 className="text-xl font-semibold text-gray-900 line-clamp-2">
                      {contest.name}
                    </h3>
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${getStatusColor(status)}`}>
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </span>
                  </div>

                  {contest.description && (
                    <p className="text-gray-600 text-sm mb-4 line-clamp-2">
                      {contest.description}
                    </p>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Calendar size={16} />
                      <span>{new Date(contest.startsAt).toLocaleDateString()}</span>
                      <span className="text-gray-400">•</span>
                      <span>{formatDuration(contest.startsAt, contest.endsAt)}</span>
                    </div>

                    <div className="flex items-center gap-4 text-sm text-gray-600">
                      <div className="flex items-center gap-1">
                        <Users size={16} />
                        <span>{contest._count.submissions} participants</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Trophy size={16} />
                        <span>{contest.problems.length} problems</span>
                      </div>
                    </div>

                    {/* Difficulty Distribution */}
                    <div className="flex items-center gap-2 text-xs">
                      {diffDist.EASY > 0 && (
                        <span className="bg-green-100 text-green-800 px-2 py-1 rounded">
                          {diffDist.EASY} Easy
                        </span>
                      )}
                      {diffDist.MEDIUM > 0 && (
                        <span className="bg-yellow-100 text-yellow-800 px-2 py-1 rounded">
                          {diffDist.MEDIUM} Medium
                        </span>
                      )}
                      {diffDist.HARD > 0 && (
                        <span className="bg-red-100 text-red-800 px-2 py-1 rounded">
                          {diffDist.HARD} Hard
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </Link>
            )
          })}
        </div>
      )}
    </div>
  )
}

export default ContestsPage
