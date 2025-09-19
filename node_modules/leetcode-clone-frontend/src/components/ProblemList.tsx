import React from 'react'
import { Link } from 'react-router-dom'
import { Clock, Star } from 'lucide-react'

interface Problem {
  id: string
  order: number
  points: number
  problem: {
    id: string
    title: string
    slug: string
    difficulty: 'EASY' | 'MEDIUM' | 'HARD'
    timeLimitMs?: number
    memoryLimitMb?: number
  }
}

interface ProblemListProps {
  problems: Problem[]
  contestId?: string
}

const ProblemList: React.FC<ProblemListProps> = ({ problems, contestId }) => {
  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case 'EASY': return 'bg-green-100 text-green-800'
      case 'MEDIUM': return 'bg-yellow-100 text-yellow-800'
      case 'HARD': return 'bg-red-100 text-red-800'
      default: return 'bg-gray-100 text-gray-800'
    }
  }

  const getProblemUrl = (problem: Problem) => {
    if (contestId) {
      return `/problems/${problem.problem.id}?contest=${contestId}`
    }
    return `/problems/${problem.problem.id}`
  }

  if (problems.length === 0) {
    return (
      <div className="text-center py-12 text-gray-500">
        <Star className="h-16 w-16 mx-auto mb-4 text-gray-400" />
        <p>No problems available</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {problems
        .sort((a, b) => a.order - b.order)
        .map((item) => (
          <Link
            key={item.problem.id}
            to={getProblemUrl(item)}
            className="block bg-white border rounded-lg p-6 hover:shadow-md transition-shadow"
          >
            <div className="flex items-start justify-between">
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-2">
                  <span className="bg-blue-100 text-blue-800 text-sm font-medium px-3 py-1 rounded-full">
                    {String.fromCharCode(65 + item.order - 1)}
                  </span>
                  <h3 className="text-lg font-semibold text-gray-900">
                    {item.problem.title}
                  </h3>
                  <span className={`px-3 py-1 rounded-full text-sm font-medium ${getDifficultyColor(item.problem.difficulty)}`}>
                    {item.problem.difficulty}
                  </span>
                </div>

                <div className="flex items-center gap-6 text-sm text-gray-600">
                  {contestId && (
                    <div className="flex items-center gap-1">
                      <Star size={16} className="text-yellow-500" />
                      <span>{item.points} points</span>
                    </div>
                  )}
                  
                  {item.problem.timeLimitMs && (
                    <div className="flex items-center gap-1">
                      <Clock size={16} />
                      <span>{item.problem.timeLimitMs}ms</span>
                    </div>
                  )}
                  
                  {item.problem.memoryLimitMb && (
                    <div className="flex items-center gap-1">
                      <Clock size={16} />
                      <span>{item.problem.memoryLimitMb}MB</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="text-right">
                <div className="text-sm text-gray-500">
                  Click to solve
                </div>
              </div>
            </div>
          </Link>
        ))
      }
    </div>
  )
}

export default ProblemList
