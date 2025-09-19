"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const multer_1 = __importDefault(require("multer"));
const zod_1 = require("zod");
const minio_1 = require("minio");
const crypto_1 = __importDefault(require("crypto"));
const database_1 = require("@kk/shared-lib/database");
const auth_1 = require("@kk/shared-lib/auth");
const app = (0, express_1.default)();
const upload = (0, multer_1.default)({ storage: multer_1.default.memoryStorage() });
app.use((0, cors_1.default)());
app.use(express_1.default.json());
// MinIO client setup
const minioClient = new minio_1.Client({
    endPoint: process.env.MINIO_ENDPOINT.split(':')[0],
    port: parseInt(process.env.MINIO_ENDPOINT.split(':')[1]) || 9000,
    useSSL: false,
    accessKey: process.env.MINIO_ACCESS_KEY,
    secretKey: process.env.MINIO_SECRET_KEY
});
const BUCKET_NAME = 'testcases';
// Initialize MinIO bucket
async function initializeBucket() {
    try {
        const exists = await minioClient.bucketExists(BUCKET_NAME);
        if (!exists) {
            await minioClient.makeBucket(BUCKET_NAME);
            console.log(`Bucket ${BUCKET_NAME} created`);
        }
    }
    catch (error) {
        console.error('Error initializing bucket:', error);
    }
}
initializeBucket();
// Validation schemas
const createProblemSchema = zod_1.z.object({
    slug: zod_1.z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
    title: zod_1.z.string().min(1).max(200),
    statementMd: zod_1.z.string().min(1),
    constraints: zod_1.z.string(),
    examples: zod_1.z.array(zod_1.z.object({
        input: zod_1.z.string(),
        output: zod_1.z.string(),
        explanation: zod_1.z.string().optional()
    })),
    difficulty: zod_1.z.enum(['EASY', 'MEDIUM', 'HARD']),
    languages: zod_1.z.array(zod_1.z.string()),
    timeLimitMs: zod_1.z.number().min(100).max(10000),
    memoryLimitMb: zod_1.z.number().min(16).max(1024)
});
const updateProblemSchema = createProblemSchema.partial();
// Helper function to upload file to MinIO
async function uploadToMinio(buffer, fileName) {
    const objectName = `${Date.now()}-${crypto_1.default.randomUUID()}-${fileName}`;
    await minioClient.putObject(BUCKET_NAME, objectName, buffer);
    return objectName;
}
// Create problem (Admin only)
app.post('/', auth_1.authenticateUser, auth_1.requireAdmin, async (req, res) => {
    try {
        const data = createProblemSchema.parse(req.body);
        // Check if slug already exists
        const existingProblem = await database_1.prisma.problem.findUnique({
            where: { slug: data.slug }
        });
        if (existingProblem) {
            return res.status(400).json({ error: 'Problem with this slug already exists' });
        }
        const problem = await database_1.prisma.problem.create({
            data: {
                ...data,
                createdById: req.user.id
            }
        });
        res.status(201).json({ problem });
    }
    catch (error) {
        if (error instanceof zod_1.z.ZodError) {
            return res.status(400).json({ error: error.errors[0].message });
        }
        console.error('Create problem error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get all problems
app.get('/', async (req, res) => {
    try {
        const { difficulty, limit = '20', offset = '0', search } = req.query;
        const where = {};
        if (difficulty) {
            where.difficulty = difficulty;
        }
        if (search) {
            where.OR = [
                { title: { contains: search, mode: 'insensitive' } },
                { slug: { contains: search, mode: 'insensitive' } }
            ];
        }
        const problems = await database_1.prisma.problem.findMany({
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
            take: parseInt(limit),
            skip: parseInt(offset)
        });
        res.json({ problems });
    }
    catch (error) {
        console.error('Get problems error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get single problem
app.get('/:identifier', async (req, res) => {
    try {
        const { identifier } = req.params;
        // Try to find by ID first, then by slug
        const problem = await database_1.prisma.problem.findFirst({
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
        });
        if (!problem) {
            return res.status(404).json({ error: 'Problem not found' });
        }
        res.json({ problem });
    }
    catch (error) {
        console.error('Get problem error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Update problem (Admin only)
app.put('/:id', auth_1.authenticateUser, auth_1.requireAdmin, async (req, res) => {
    try {
        const data = updateProblemSchema.parse(req.body);
        const problem = await database_1.prisma.problem.findUnique({
            where: { id: req.params.id }
        });
        if (!problem) {
            return res.status(404).json({ error: 'Problem not found' });
        }
        // Check slug uniqueness if updating slug
        if (data.slug && data.slug !== problem.slug) {
            const existingProblem = await database_1.prisma.problem.findUnique({
                where: { slug: data.slug }
            });
            if (existingProblem) {
                return res.status(400).json({ error: 'Problem with this slug already exists' });
            }
        }
        const updatedProblem = await database_1.prisma.problem.update({
            where: { id: req.params.id },
            data,
            include: {
                testcases: {
                    orderBy: { order: 'asc' }
                }
            }
        });
        res.json({ problem: updatedProblem });
    }
    catch (error) {
        if (error instanceof zod_1.z.ZodError) {
            return res.status(400).json({ error: error.errors[0].message });
        }
        console.error('Update problem error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Upload testcase (Admin only)
app.post('/:id/testcases', auth_1.authenticateUser, auth_1.requireAdmin, upload.fields([
    { name: 'input', maxCount: 1 },
    { name: 'output', maxCount: 1 }
]), async (req, res) => {
    try {
        const { isSample = 'false', order } = req.body;
        const files = req.files;
        if (!files.input || !files.output) {
            return res.status(400).json({ error: 'Both input and output files are required' });
        }
        if (!order) {
            return res.status(400).json({ error: 'Order is required' });
        }
        const problem = await database_1.prisma.problem.findUnique({
            where: { id: req.params.id }
        });
        if (!problem) {
            return res.status(404).json({ error: 'Problem not found' });
        }
        // Upload files to MinIO
        const inputPath = await uploadToMinio(files.input[0].buffer, 'input.txt');
        const outputPath = await uploadToMinio(files.output[0].buffer, 'output.txt');
        // Create testcase record
        const testcase = await database_1.prisma.testcase.create({
            data: {
                problemId: req.params.id,
                inputPath,
                outputPath,
                isSample: isSample === 'true',
                order: parseInt(order)
            }
        });
        res.status(201).json({ testcase });
    }
    catch (error) {
        console.error('Upload testcase error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get testcases for a problem (Admin only for non-sample cases)
app.get('/:id/testcases', auth_1.authenticateUser, async (req, res) => {
    try {
        const problem = await database_1.prisma.problem.findUnique({
            where: { id: req.params.id }
        });
        if (!problem) {
            return res.status(404).json({ error: 'Problem not found' });
        }
        const where = { problemId: req.params.id };
        // Non-admin users can only see sample testcases
        if (req.user.role !== 'ADMIN') {
            where.isSample = true;
        }
        const testcases = await database_1.prisma.testcase.findMany({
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
        });
        res.json({ testcases });
    }
    catch (error) {
        console.error('Get testcases error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get testcase file content (Admin only)
app.get('/:id/testcases/:testcaseId/:type', auth_1.authenticateUser, auth_1.requireAdmin, async (req, res) => {
    try {
        const { testcaseId, type } = req.params;
        if (type !== 'input' && type !== 'output') {
            return res.status(400).json({ error: 'Type must be input or output' });
        }
        const testcase = await database_1.prisma.testcase.findFirst({
            where: {
                id: testcaseId,
                problemId: req.params.id
            }
        });
        if (!testcase) {
            return res.status(404).json({ error: 'Testcase not found' });
        }
        const objectName = type === 'input' ? testcase.inputPath : testcase.outputPath;
        try {
            const stream = await minioClient.getObject(BUCKET_NAME, objectName);
            res.setHeader('Content-Type', 'text/plain');
            stream.pipe(res);
        }
        catch (minioError) {
            return res.status(404).json({ error: 'File not found in storage' });
        }
    }
    catch (error) {
        console.error('Get testcase file error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Delete testcase (Admin only)
app.delete('/:id/testcases/:testcaseId', auth_1.authenticateUser, auth_1.requireAdmin, async (req, res) => {
    try {
        const testcase = await database_1.prisma.testcase.findFirst({
            where: {
                id: req.params.testcaseId,
                problemId: req.params.id
            }
        });
        if (!testcase) {
            return res.status(404).json({ error: 'Testcase not found' });
        }
        // Delete files from MinIO
        try {
            await minioClient.removeObject(BUCKET_NAME, testcase.inputPath);
            await minioClient.removeObject(BUCKET_NAME, testcase.outputPath);
        }
        catch (minioError) {
            console.error('Error deleting files from MinIO:', minioError);
            // Continue with database deletion even if MinIO deletion fails
        }
        // Delete from database
        await database_1.prisma.testcase.delete({
            where: { id: req.params.testcaseId }
        });
        res.json({ message: 'Testcase deleted successfully' });
    }
    catch (error) {
        console.error('Delete testcase error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
const PORT = process.env.PORT || 3002;
app.listen(PORT, () => {
    console.log(`Problem service running on port ${PORT}`);
});
