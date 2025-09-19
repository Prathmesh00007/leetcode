import express from 'express'
import cors from 'cors'
import { z } from 'zod'
import { prisma } from '@kk/shared-lib/database'
import redis from '@kk/shared-lib/redis'
import { authenticateUser, requireAdmin } from '@kk/shared-lib/auth'

const app = express()

app.use(cors())
app.use(express.json())

// Validation schemas
const createContestSchema = z.object({
  name: z.string().min(1).max(200),
  description: z.string().optional(),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  isPublic: z.boolean().default(true),
  problems: z.array(z.object({
    problemId: z.string(),
    points: z.number().min(1).max(1000),
    order: z.number().min(1)
  })).optional()
})

const updateContestSchema = createContestSchema.partial()

// Create contest (Admin only)
app.post('/', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const data = createContestSchema.parse(req.body)
    
    // Validate date logic
    const startsAt = new Date(data.startsAt)
    const endsAt = new Date(data.endsAt)
    
    if (startsAt >= endsAt) {
      return res.status(400).json({ error: 'Contest must end after it starts' })
    }
    
    if (startsAt < new Date()) {
      return res.status(400).json({ error: 'Contest cannot start in the past' })
    }
    
    // Create contest
    const contest = await prisma.contest.create({
      data: {
        name: data.name,
        description: data.description,
        startsAt,
        endsAt,
        createdById: req.user.id,
        isPublic: data.isPublic
      }
    })
    
    // Add problems if provided
    if (data.problems && data.problems.length > 0) {
      const contestProblems = data.problems.map(p => ({
        contestId: contest.id,
        problemId: p.problemId,
        points: p.points,
        order: p.order
      }))
      
      await prisma.contestProblem.createMany({
        data: contestProblems
      })
    }
    
    // Cache active contests
    await cacheActiveContests()
    
    res.status(201).json({ contest })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message })
    }
    console.error('Create contest error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get all contests
app.get('/', async (req, res) => {
  try {
    const { status, limit = '20', offset = '0' } = req.query
    
    const where: any = { isPublic: true }
    const now = new Date()
    
    if (status === 'upcoming') {
      where.startsAt = { gt: now }
    } else if (status === 'active') {
      where.AND = [
        { startsAt: { lte: now } },
        { endsAt: { gte: now } }
      ]
    } else if (status === 'ended') {
      where.endsAt = { lt: now }
    }
    
    const contests = await prisma.contest.findMany({
      where,
      include: {
        problems: {
          include: {
            problem: {
              select: {
                id: true,
                title: true,
                slug: true,
                difficulty: true
              }
            }
          },
          orderBy: { order: 'asc' }
        },
        _count: {
          select: {
            submissions: true
          }
        }
      },
      orderBy: { startsAt: status === 'ended' ? 'desc' : 'asc' },
      take: parseInt(limit as string),
      skip: parseInt(offset as string)
    })
    
    res.json({ contests })
  } catch (error) {
    console.error('Get contests error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get single contest
app.get('/:id', async (req, res) => {
  try {
    const contest = await prisma.contest.findUnique({
      where: { id: req.params.id },
      include: {
        problems: {
          include: {
            problem: {
              select: {
                id: true,
                title: true,
                slug: true,
                difficulty: true,
                timeLimitMs: true,
                memoryLimitMb: true
              }
            }
          },
          orderBy: { order: 'asc' }
        },
        _count: {
          select: {
            submissions: true
          }
        }
      }
    })
    
    if (!contest) {
      return res.status(404).json({ error: 'Contest not found' })
    }
    
    if (!contest.isPublic) {
      return res.status(403).json({ error: 'Contest is private' })
    }
    
    res.json({ contest })
  } catch (error) {
    console.error('Get contest error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Update contest (Admin only)
app.put('/:id', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const data = updateContestSchema.parse(req.body)
    
    const contest = await prisma.contest.findUnique({
      where: { id: req.params.id }
    })
    
    if (!contest) {
      return res.status(404).json({ error: 'Contest not found' })
    }
    
    // Validate dates if provided
    if (data.startsAt || data.endsAt) {
      const startsAt = data.startsAt ? new Date(data.startsAt) : contest.startsAt
      const endsAt = data.endsAt ? new Date(data.endsAt) : contest.endsAt
      
      if (startsAt >= endsAt) {
        return res.status(400).json({ error: 'Contest must end after it starts' })
      }
    }
    
    const updatedContest = await prisma.contest.update({
      where: { id: req.params.id },
      data: {
        ...(data.name && { name: data.name }),
        ...(data.description !== undefined && { description: data.description }),
        ...(data.startsAt && { startsAt: new Date(data.startsAt) }),
        ...(data.endsAt && { endsAt: new Date(data.endsAt) }),
        ...(data.isPublic !== undefined && { isPublic: data.isPublic })
      },
      include: {
        problems: {
          include: {
            problem: true
          },
          orderBy: { order: 'asc' }
        }
      }
    })
    
    // Update cache
    await cacheActiveContests()
    
    res.json({ contest: updatedContest })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message })
    }
    console.error('Update contest error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Add problem to contest (Admin only)
app.post('/:id/problems', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const { problemId, points, order } = req.body
    
    if (!problemId || !points || !order) {
      return res.status(400).json({ error: 'problemId, points, and order are required' })
    }
    
    const contestProblem = await prisma.contestProblem.create({
      data: {
        contestId: req.params.id,
        problemId,
        points,
        order
      },
      include: {
        problem: true
      }
    })
    
    res.status(201).json({ contestProblem })
  } catch (error) {
    console.error('Add problem to contest error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Remove problem from contest (Admin only)
app.delete('/:id/problems/:problemId', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    await prisma.contestProblem.deleteMany({
      where: {
        contestId: req.params.id,
        problemId: req.params.problemId
      }
    })
    
    res.json({ message: 'Problem removed from contest' })
  } catch (error) {
    console.error('Remove problem from contest error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Helper function to cache active contests
async function cacheActiveContests() {
  try {
    const now = new Date()
    const activeContests = await prisma.contest.findMany({
      where: {
        AND: [
          { startsAt: { lte: now } },
          { endsAt: { gte: now } },
          { isPublic: true }
        ]
      },
      select: {
        id: true,
        name: true,
        startsAt: true,
        endsAt: true
      }
    })
    
    await redis.setex('active_contests', 300, JSON.stringify(activeContests)) // Cache for 5 minutes
  } catch (error) {
    console.error('Error caching active contests:', error)
  }
}

// Get active contests (cached)
app.get('/active/cached', async (req, res) => {
  try {
    const cached = await redis.get('active_contests')
    if (cached) {
      return res.json({ contests: JSON.parse(cached) })
    }
    
    // Fallback to database
    await cacheActiveContests()
    const freshCached = await redis.get('active_contests')
    res.json({ contests: freshCached ? JSON.parse(freshCached) : [] })
  } catch (error) {
    console.error('Get active contests error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const PORT = process.env.PORT || 3001
app.listen(PORT, () => {
  console.log(`Contest service running on port ${PORT}`)
})
