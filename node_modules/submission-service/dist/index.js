"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const zod_1 = require("zod");
const amqplib_1 = __importDefault(require("amqplib"));
const database_1 = require("@kk/shared-lib/database");
const auth_1 = require("@kk/shared-lib/auth");
const app = (0, express_1.default)();
app.use((0, cors_1.default)());
app.use(express_1.default.json());
// RabbitMQ connection - simplified
let channel = null;
async function initRabbitMQ() {
    try {
        const connection = await amqplib_1.default.connect(process.env.RABBITMQ_URL || 'amqp://admin:admin@rabbitmq:5672');
        channel = await connection.createChannel();
        await channel.assertQueue('judge_queue', {
            durable: true,
            arguments: { 'x-max-priority': 10 }
        });
        console.log('✅ Connected to RabbitMQ');
    }
    catch (error) {
        console.error('❌ RabbitMQ connection failed:', error);
        process.exit(1);
    }
}
// Initialize RabbitMQ
initRabbitMQ();
// Validation schemas
const submitCodeSchema = zod_1.z.object({
    problemId: zod_1.z.string(),
    contestId: zod_1.z.string().optional(),
    language: zod_1.z.string(),
    code: zod_1.z.string().min(1).max(50000),
});
// Helper function to enqueue job
async function enqueueJudgeJob(job, priority = 5) {
    if (!channel) {
        throw new Error('RabbitMQ channel is not initialized');
    }
    const message = Buffer.from(JSON.stringify(job));
    channel.sendToQueue('judge_queue', message, {
        persistent: true,
        priority,
    });
}
// Submit code
app.post('/', auth_1.authenticateUser, async (req, res) => {
    try {
        const data = submitCodeSchema.parse(req.body);
        // Validate problem exists
        const problem = await database_1.prisma.problem.findUnique({
            where: { id: data.problemId },
            select: {
                id: true,
                languages: true,
                timeLimitMs: true,
                memoryLimitMb: true
            }
        });
        if (!problem) {
            return res.status(404).json({ error: 'Problem not found' });
        }
        // Validate language
        if (!problem.languages.includes(data.language)) {
            return res.status(400).json({
                error: `Language ${data.language} not supported for this problem`
            });
        }
        // If contest submission, validate contest
        let contestProblem = null;
        if (data.contestId) {
            const contest = await database_1.prisma.contest.findUnique({
                where: { id: data.contestId },
                select: {
                    id: true,
                    startsAt: true,
                    endsAt: true,
                    problems: {
                        where: { problemId: data.problemId },
                        select: { points: true }
                    }
                }
            });
            if (!contest) {
                return res.status(404).json({ error: 'Contest not found' });
            }
            const now = new Date();
            if (now < contest.startsAt) {
                return res.status(400).json({ error: 'Contest has not started yet' });
            }
            if (now > contest.endsAt) {
                return res.status(400).json({ error: 'Contest has ended' });
            }
            if (contest.problems.length === 0) {
                return res.status(400).json({ error: 'Problem not part of this contest' });
            }
            contestProblem = contest.problems[0];
        }
        // Rate limiting: Check recent submissions
        const recentSubmissions = await database_1.prisma.submission.count({
            where: {
                userId: req.user.id,
                createdAt: {
                    gte: new Date(Date.now() - 60000) // Last minute
                }
            }
        });
        if (recentSubmissions >= 5) {
            return res.status(429).json({
                error: 'Too many submissions. Please wait before submitting again.'
            });
        }
        // Create submission record
        const submission = await database_1.prisma.submission.create({
            data: {
                userId: req.user.id,
                problemId: data.problemId,
                contestId: data.contestId,
                language: data.language,
                code: data.code,
                status: 'QUEUED'
            }
        });
        // Enqueue judge job
        const judgeJob = {
            submissionId: submission.id,
            problemId: data.problemId,
            userId: req.user.id,
            contestId: data.contestId,
            language: data.language,
            code: data.code,
            timeLimitMs: problem.timeLimitMs,
            memoryLimitMb: problem.memoryLimitMb,
            maxPoints: contestProblem?.points || 100
        };
        // Higher priority for contest submissions
        const priority = data.contestId ? 8 : 5;
        await enqueueJudgeJob(judgeJob, priority);
        res.status(201).json({
            submission: {
                id: submission.id,
                status: submission.status,
                createdAt: submission.createdAt
            }
        });
    }
    catch (error) {
        if (error instanceof zod_1.z.ZodError) {
            return res.status(400).json({ error: error.errors[0].message });
        }
        console.error('Submit code error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get submissions
app.get('/', auth_1.authenticateUser, async (req, res) => {
    try {
        const { problemId, contestId, status, limit = '20', offset = '0' } = req.query;
        const where = {
            userId: req.user.id
        };
        if (problemId)
            where.problemId = problemId;
        if (contestId)
            where.contestId = contestId;
        if (status)
            where.status = status;
        const submissions = await database_1.prisma.submission.findMany({
            where,
            select: {
                id: true,
                status: true,
                language: true,
                timeMs: true,
                memoryKb: true,
                score: true,
                createdAt: true,
                problem: {
                    select: {
                        id: true,
                        title: true,
                        slug: true
                    }
                },
                contest: {
                    select: {
                        id: true,
                        name: true
                    }
                }
            },
            orderBy: { createdAt: 'desc' },
            take: parseInt(limit),
            skip: parseInt(offset)
        });
        res.json({ submissions });
    }
    catch (error) {
        console.error('Get submissions error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get single submission
app.get('/:id', auth_1.authenticateUser, async (req, res) => {
    try {
        const submission = await database_1.prisma.submission.findFirst({
            where: {
                id: req.params.id,
                userId: req.user.id
            },
            include: {
                verdict: true,
                problem: {
                    select: {
                        id: true,
                        title: true,
                        slug: true
                    }
                },
                contest: {
                    select: {
                        id: true,
                        name: true
                    }
                }
            }
        });
        if (!submission) {
            return res.status(404).json({ error: 'Submission not found' });
        }
        res.json({ submission });
    }
    catch (error) {
        console.error('Get submission error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get submission statistics
app.get('/stats/user', auth_1.authenticateUser, async (req, res) => {
    try {
        const stats = await database_1.prisma.submission.groupBy({
            by: ['status'],
            where: {
                userId: req.user.id
            },
            _count: {
                status: true
            }
        });
        const totalSubmissions = await database_1.prisma.submission.count({
            where: { userId: req.user.id }
        });
        const acceptedProblems = await database_1.prisma.submission.groupBy({
            by: ['problemId'],
            where: {
                userId: req.user.id,
                status: 'ACCEPTED'
            },
            _count: {
                problemId: true
            }
        });
        res.json({
            statusDistribution: stats.reduce((acc, curr) => {
                acc[curr.status] = curr._count.status;
                return acc;
            }, {}),
            totalSubmissions,
            solvedProblems: acceptedProblems.length
        });
    }
    catch (error) {
        console.error('Get submission stats error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
const PORT = process.env.PORT || 3003;
app.listen(PORT, () => {
    console.log(`Submission service running on port ${PORT}`);
});
