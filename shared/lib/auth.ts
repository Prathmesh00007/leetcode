import jwt from 'jsonwebtoken'
import bcrypt from 'bcryptjs'
import { Request, Response, NextFunction } from 'express'

export interface AuthUser {
  id: string
  email: string
  username: string
  role: 'USER' | 'ADMIN'
}

export const hashPassword = async (password: string): Promise<string> => {
  return bcrypt.hash(password, 12)
}

export const comparePassword = async (password: string, hashedPassword: string): Promise<boolean> => {
  return bcrypt.compare(password, hashedPassword)
}

export const generateToken = (user: AuthUser): string => {
  return jwt.sign(user, process.env.JWT_SECRET!, { expiresIn: '7d' })
}

export const verifyToken = (token: string): AuthUser | null => {
  try {
    return jwt.verify(token, process.env.JWT_SECRET!) as AuthUser
  } catch {
    return null
  }
}

export const authenticateUser = (req: Request & { user?: AuthUser }, res: Response, next: NextFunction) => {
  const token = req.headers.authorization?.replace('Bearer ', '')
  
  if (!token) {
    return res.status(401).json({ error: 'No token provided' })
  }
  
  const user = verifyToken(token)
  if (!user) {
    return res.status(401).json({ error: 'Invalid token' })
  }
  
  req.user = user
  next()
}

export const requireAdmin = (req: Request & { user?: AuthUser }, res: Response, next: NextFunction) => {
  if (!req.user || req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Admin access required' })
  }
  next()
}
