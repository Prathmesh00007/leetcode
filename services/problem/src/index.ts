import express from 'express'
import cors from 'cors'
import multer from 'multer'
import { z } from 'zod'
import { Client as MinioClient } from 'minio'
import crypto from 'crypto'
import { prisma } from '@kk/shared-lib/database'
import { authenticateUser, requireAdmin } from '@kk/shared-lib/auth'

const app = express()
const upload = multer({ storage: multer.memoryStorage() })

app.use(cors({
    origin: 'http://localhost:5173',
    credentials: true // if you send cookies/auth headers
  }));
app.use(express.json())

// MinIO client setup
const minioClient = new MinioClient({
  endPoint: process.env.MINIO_ENDPOINT!.split(':')[0],
  port: parseInt(process.env.MINIO_ENDPOINT!.split(':')[1]) || 9000,
  useSSL: false,
  accessKey: process.env.MINIO_ACCESS_KEY!,
  secretKey: process.env.MINIO_SECRET_KEY!
})

const BUCKET_NAME = 'testcases'

// Initialize MinIO bucket
async function initializeBucket() {
  try {
    const exists = await minioClient.bucketExists(BUCKET_NAME)
    if (!exists) {
      await minioClient.makeBucket(BUCKET_NAME)
      console.log(`Bucket ${BUCKET_NAME} created`)
    }
  } catch (error) {
    console.error('Error initializing bucket:', error)
  }
}

initializeBucket()

// Validation schemas
const createProblemSchema = z.object({
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  title: z.string().min(1).max(200),
  statementMd: z.string().min(1),
  constraints: z.string(),
  examples: z.array(z.object({
    input: z.string(),
    output: z.string(),
    explanation: z.string().optional()
  })),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  languages: z.array(z.string()),
  timeLimitMs: z.number().min(100).max(10000),
  memoryLimitMb: z.number().min(16).max(1024)
})

const updateProblemSchema = createProblemSchema.partial()

// Helper function to upload file to MinIO
async function uploadToMinio(buffer: Buffer, fileName: string): Promise<string> {
  const objectName = `${Date.now()}-${crypto.randomUUID()}-${fileName}`
  await minioClient.putObject(BUCKET_NAME, objectName, buffer)
  return objectName
}

// Create problem (Admin only)
app.post('/', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const data = createProblemSchema.parse(req.body)
    
    // Check if slug already exists
    const existingProblem = await prisma.problem.findUnique({
      where: { slug: data.slug }
    })
    
    if (existingProblem) {
      return res.status(400).json({ error: 'Problem with this slug already exists' })
    }
    
    const problem = await prisma.problem.create({
      data: {
        ...data,
        createdById: req.user.id
      }
    })
    
    res.status(201).json({ problem })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message })
    }
    console.error('Create problem error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get all problems
app.get('/', async (req, res) => {
  try {
    const { difficulty, limit = '20', offset = '0', search } = req.query
    
    const where: any = {}
    
    if (difficulty) {
      where.difficulty = difficulty
    }
    
    if (search) {
      where.OR = [
        { title: { contains: search as string, mode: 'insensitive' } },
        { slug: { contains: search as string, mode: 'insensitive' } }
      ]
    }
    
    const problems = await prisma.problem.findMany({
      where,
      select: {
        id: true,
        slug: true,
        title: true,
        difficulty: true,
        timeLimitMs: true,
        memoryLimitMb: true,
        languages: true,
        createdAt: true,
        _count: {
          select: {
            submissions: true
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      take: parseInt(limit as string),
      skip: parseInt(offset as string)
    })
    
    res.json({ problems })
  } catch (error) {
    console.error('Get problems error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get single problem
app.get('/:identifier', async (req, res) => {
  try {
    const { identifier } = req.params
    
    // Try to find by ID first, then by slug
    const problem = await prisma.problem.findFirst({
      where: {
        OR: [
          { id: identifier },
          { slug: identifier }
        ]
      },
      include: {
        testcases: {
          where: { isSample: true },
          orderBy: { order: 'asc' },
          select: {
            id: true,
            order: true,
            isSample: true
          }
        },
        _count: {
          select: {
            submissions: true,
            testcases: true
          }
        }
      }
    })
    
    if (!problem) {
      return res.status(404).json({ error: 'Problem not found' })
    }
    
    res.json({ problem })
  } catch (error) {
    console.error('Get problem error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Update problem (Admin only)
app.put('/:id', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const data = updateProblemSchema.parse(req.body)
    
    const problem = await prisma.problem.findUnique({
      where: { id: req.params.id }
    })
    
    if (!problem) {
      return res.status(404).json({ error: 'Problem not found' })
    }
    
    // Check slug uniqueness if updating slug
    if (data.slug && data.slug !== problem.slug) {
      const existingProblem = await prisma.problem.findUnique({
        where: { slug: data.slug }
      })
      
      if (existingProblem) {
        return res.status(400).json({ error: 'Problem with this slug already exists' })
      }
    }
    
    const updatedProblem = await prisma.problem.update({
      where: { id: req.params.id },
      data,
      include: {
        testcases: {
          orderBy: { order: 'asc' }
        }
      }
    })
    
    res.json({ problem: updatedProblem })
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors[0].message })
    }
    console.error('Update problem error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Upload testcase (Admin only)
app.post('/:id/testcases', 
  authenticateUser, 
  requireAdmin, 
  upload.fields([
    { name: 'input', maxCount: 1 },
    { name: 'output', maxCount: 1 }
  ]), 
  async (req: any, res) => {
    try {
      const { isSample = 'false', order } = req.body
      const files = req.files as { [fieldname: string]: Express.Multer.File[] }
      
      if (!files.input || !files.output) {
        return res.status(400).json({ error: 'Both input and output files are required' })
      }
      
      if (!order) {
        return res.status(400).json({ error: 'Order is required' })
      }
      
      const problem = await prisma.problem.findUnique({
        where: { id: req.params.id }
      })
      
      if (!problem) {
        return res.status(404).json({ error: 'Problem not found' })
      }
      
      // Upload files to MinIO
      const inputPath = await uploadToMinio(files.input[0].buffer, 'input.txt')
      const outputPath = await uploadToMinio(files.output[0].buffer, 'output.txt')
      
      // Create testcase record
      const testcase = await prisma.testcase.create({
        data: {
          problemId: req.params.id,
          inputPath,
          outputPath,
          isSample: isSample === 'true',
          order: parseInt(order)
        }
      })
      
      res.status(201).json({ testcase })
    } catch (error) {
      console.error('Upload testcase error:', error)
      res.status(500).json({ error: 'Internal server error' })
    }
  }
)

// Get testcases for a problem (Admin only for non-sample cases)
app.get('/:id/testcases', authenticateUser, async (req: any, res) => {
  try {
    const problem = await prisma.problem.findUnique({
      where: { id: req.params.id }
    })
    
    if (!problem) {
      return res.status(404).json({ error: 'Problem not found' })
    }
    
    const where: any = { problemId: req.params.id }
    
    // Non-admin users can only see sample testcases
    if (req.user.role !== 'ADMIN') {
      where.isSample = true
    }
    
    const testcases = await prisma.testcase.findMany({
      where,
      orderBy: { order: 'asc' },
      select: {
        id: true,
        order: true,
        isSample: true,
        ...(req.user.role === 'ADMIN' && {
          inputPath: true,
          outputPath: true
        })
      }
    })
    
    res.json({ testcases })
  } catch (error) {
    console.error('Get testcases error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Get testcase file content (Admin only)
app.get('/:id/testcases/:testcaseId/:type', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const { testcaseId, type } = req.params
    
    if (type !== 'input' && type !== 'output') {
      return res.status(400).json({ error: 'Type must be input or output' })
    }
    
    const testcase = await prisma.testcase.findFirst({
      where: {
        id: testcaseId,
        problemId: req.params.id
      }
    })
    
    if (!testcase) {
      return res.status(404).json({ error: 'Testcase not found' })
    }
    
    const objectName = type === 'input' ? testcase.inputPath : testcase.outputPath
    
    try {
      const stream = await minioClient.getObject(BUCKET_NAME, objectName)
      res.setHeader('Content-Type', 'text/plain')
      stream.pipe(res)
    } catch (minioError) {
      return res.status(404).json({ error: 'File not found in storage' })
    }
  } catch (error) {
    console.error('Get testcase file error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

// Delete testcase (Admin only)
app.delete('/:id/testcases/:testcaseId', authenticateUser, requireAdmin, async (req: any, res) => {
  try {
    const testcase = await prisma.testcase.findFirst({
      where: {
        id: req.params.testcaseId,
        problemId: req.params.id
      }
    })
    
    if (!testcase) {
      return res.status(404).json({ error: 'Testcase not found' })
    }
    
    // Delete files from MinIO
    try {
      await minioClient.removeObject(BUCKET_NAME, testcase.inputPath)
      await minioClient.removeObject(BUCKET_NAME, testcase.outputPath)
    } catch (minioError) {
      console.error('Error deleting files from MinIO:', minioError)
      // Continue with database deletion even if MinIO deletion fails
    }
    
    // Delete from database
    await prisma.testcase.delete({
      where: { id: req.params.testcaseId }
    })
    
    res.json({ message: 'Testcase deleted successfully' })
  } catch (error) {
    console.error('Delete testcase error:', error)
    res.status(500).json({ error: 'Internal server error' })
  }
})

const PORT = process.env.PORT || 3002
app.listen(PORT, () => {
  console.log(`Problem service running on port ${PORT}`)
})
