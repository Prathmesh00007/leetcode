import React, { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { io, Socket } from 'socket.io-client'
import { useAuth } from './AuthContext'

interface SocketContextType {
  socket: Socket | null
  isConnected: boolean
  subscribeToLeaderboard: (contestId: string) => void
  subscribeToSubmission: (submissionId: string) => void
  unsubscribeFromLeaderboard: (contestId: string) => void
}

const SocketContext = createContext<SocketContextType | undefined>(undefined)

export const useSocket = () => {
  const context = useContext(SocketContext)
  if (context === undefined) {
    throw new Error('useSocket must be used within a SocketProvider')
  }
  return context
}

interface SocketProviderProps {
  children: ReactNode
}

export const SocketProvider: React.FC<SocketProviderProps> = ({ children }) => {
  const [socket, setSocket] = useState<Socket | null>(null)
  const [isConnected, setIsConnected] = useState(false)
  const { user } = useAuth()

  useEffect(() => {
    if (user) {
      // Initialize socket connection when user is authenticated
      const socketInstance = io('/', {
        path: '/socket.io',
        transports: ['websocket', 'polling']
      })

      socketInstance.on('connect', () => {
        setIsConnected(true)
        console.log('Connected to WebSocket server')
      })

      socketInstance.on('disconnect', () => {
        setIsConnected(false)
        console.log('Disconnected from WebSocket server')
      })

      socketInstance.on('error', (error) => {
        console.error('Socket error:', error)
      })

      setSocket(socketInstance)

      return () => {
        socketInstance.close()
      }
    } else {
      // Close socket when user logs out
      if (socket) {
        socket.close()
        setSocket(null)
        setIsConnected(false)
      }
    }
  }, [user])

  const subscribeToLeaderboard = (contestId: string) => {
    if (socket && user) {
      socket.emit('subscribe_leaderboard', { contestId, userId: user.id })
    }
  }

  const subscribeToSubmission = (submissionId: string) => {
    if (socket && user) {
      socket.emit('subscribe_submission', { submissionId, userId: user.id })
    }
  }

  const unsubscribeFromLeaderboard = (contestId: string) => {
    if (socket) {
      socket.emit('unsubscribe_leaderboard', { contestId })
    }
  }

  const value = {
    socket,
    isConnected,
    subscribeToLeaderboard,
    subscribeToSubmission,
    unsubscribeFromLeaderboard
  }

  return <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
}
