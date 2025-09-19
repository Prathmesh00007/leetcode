import React, { useState, useEffect } from 'react'
import axios from 'axios'
import { useSocket } from '../contexts/SocketContext'
import { Trophy, Medal, Award } from 'lucide-react'

interface LeaderboardEntry {
  rank: number
  userId: string
  username: string
  totalPoints: number
  penaltyTimeMs: number
}

interface LeaderboardProps {
  contestId: string
}

const Leaderboard: React.FC<LeaderboardProps> = ({ contestId }) => {
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const { socket } = useSocket()

  useEffect(() => {
    fetchLeaderboard()
  }, [contestId])

  useEffect(() => {
    if (!socket) return

    // Listen for leaderboard updates
    const handleLeaderboardUpdate = (data: any) => {
      if (data.type === 'full_update') {
        setLeaderboard(data.data)
        setLastUpdated(new Date())
      } else if (data.type === 'incremental_update') {
        // Refresh leaderboard on any update for simplicity
        fetchLeaderboard()
      }
    }

    const handleTopLeaderboardUpdate = (data: any) => {
      // Update just the top entries for real-time feel
      setLeaderboard(prev => {
        const updated = [...prev]
        data.data.forEach((entry: LeaderboardEntry, index: number) => {
          if (updated[index]) {
            updated[index] = { ...entry, rank: index + 1 }
          }
        })
        return updated
      })
      setLastUpdated(new Date())
    }

    socket.on('leaderboard_update', handleLeaderboardUpdate)
    socket.on('top_leaderboard_update', handleTopLeaderboardUpdate)

    return () => {
      socket.off('leaderboard_update', handleLeaderboardUpdate)
      socket.off('top_leaderboard_update', handleTopLeaderboardUpdate)
    }
  }, [socket])

  const fetchLeaderboard = async () => {
    try {
      setLoading(true)
      const response = await axios.get(`http://localhost/api/leaderboard/${contestId}?limit=100`)
      setLeaderboard(response.data.leaderboard)
      setLastUpdated(new Date())
    } catch (error) {
      console.error('Failed to fetch leaderboard:', error)
    } finally {
      setLoading(false)
    }
  }

  const formatTime = (timeMs: number) => {
    const minutes = Math.floor(timeMs / (1000 * 60))
    return `${minutes}m`
  }

  const getRankIcon = (rank: number) => {
    if (rank === 1) return <Trophy className="text-yellow-500" size={20} />
    if (rank === 2) return <Medal className="text-gray-400" size={20} />
    if (rank === 3) return <Award className="text-amber-600" size={20} />
    return <span className="text-lg font-bold text-gray-600">{rank}</span>
  }

  if (loading && leaderboard.length === 0) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Live Leaderboard</h2>
        {lastUpdated && (
          <div className="text-sm text-gray-500">
            Last updated: {lastUpdated.toLocaleTimeString()}
          </div>
        )}
      </div>

      {leaderboard.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          No participants yet. Be the first to solve a problem!
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="px-6 py-4 text-left text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Rank
                  </th>
                  <th className="px-6 py-4 text-left text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Participant
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Points
                  </th>
                  <th className="px-6 py-4 text-center text-sm font-medium text-gray-500 uppercase tracking-wider">
                    Penalty Time
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {leaderboard.map((entry, index) => (
                  <tr 
                    key={entry.userId}
                    className={`hover:bg-gray-50 ${index < 3 ? 'bg-gradient-to-r from-yellow-50 to-transparent' : ''}`}
                  >
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center justify-center w-8">
                        {getRankIcon(entry.rank)}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <div className="flex-shrink-0 h-8 w-8 bg-blue-100 rounded-full flex items-center justify-center">
                          <span className="text-sm font-medium text-blue-800">
                            {entry.username.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <div className="ml-3">
                          <div className="text-sm font-medium text-gray-900">
                            {entry.username}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-center">
                      <div className="text-lg font-bold text-green-600">
                        {entry.totalPoints}
                      </div>
                    </td>
                    <td className="px-6 py-4 whitespace-nowrap text-center text-sm text-gray-500">
                      {formatTime(entry.penaltyTimeMs)}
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

export default Leaderboard
