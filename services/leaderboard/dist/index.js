"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.leaderboardService = void 0;
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const ioredis_1 = __importDefault(require("ioredis"));
const database_1 = require("@kk/shared-lib/database");
const app = (0, express_1.default)();
const redis = new ioredis_1.default(process.env.REDIS_URL);
app.use((0, cors_1.default)());
app.use(express_1.default.json());
// Helper functions for leaderboard operations
class LeaderboardService {
    getLeaderboardKey(contestId) {
        return `leaderboard:${contestId}`;
    }
    getUserDetailsKey(contestId) {
        return `leaderboard:${contestId}:users`;
    }
    getEventsKey(contestId) {
        return `leaderboard:${contestId}:events`;
    }
    // Calculate composite score: points * 1e9 - penalty_time_ms
    calculateScore(points, penaltyTimeMs) {
        return points * 1000000000 - penaltyTimeMs;
    }
    async updateUserScore(contestId, userId, deltaPoints, submissionTimeMs, username) {
        const leaderboardKey = this.getLeaderboardKey(contestId);
        const userDetailsKey = this.getUserDetailsKey(contestId);
        const eventsKey = this.getEventsKey(contestId);
        const pipe = redis.pipeline();
        // Get current user data
        const currentData = await redis.hget(userDetailsKey, userId);
        let userData = currentData ? JSON.parse(currentData) : {
            username,
            totalPoints: 0,
            penaltyTimeMs: 0,
            lastSubmissionTime: submissionTimeMs
        };
        // Update points and penalty time
        userData.totalPoints += deltaPoints;
        userData.penaltyTimeMs = submissionTimeMs; // Use latest submission time as penalty
        userData.lastSubmissionTime = submissionTimeMs;
        // Calculate new composite score
        const newScore = this.calculateScore(userData.totalPoints, userData.penaltyTimeMs);
        // Update Redis
        pipe.hset(userDetailsKey, userId, JSON.stringify(userData));
        pipe.zadd(leaderboardKey, newScore, userId);
        // Set expiration for contest data (7 days after contest)
        pipe.expire(leaderboardKey, 7 * 24 * 60 * 60);
        pipe.expire(userDetailsKey, 7 * 24 * 60 * 60);
        await pipe.exec();
        // Publish update event
        const updateEvent = {
            userId,
            username,
            totalPoints: userData.totalPoints,
            penaltyTimeMs: userData.penaltyTimeMs,
            timestamp: Date.now()
        };
        await redis.publish(eventsKey, JSON.stringify(updateEvent));
    }
    async getTopN(contestId, n = 50) {
        const leaderboardKey = this.getLeaderboardKey(contestId);
        const userDetailsKey = this.getUserDetailsKey(contestId);
        // Get top N user IDs with scores
        const topUsers = await redis.zrevrange(leaderboardKey, 0, n - 1, 'WITHSCORES');
        if (topUsers.length === 0)
            return [];
        // Get user details
        const userIds = topUsers.filter((_, index) => index % 2 === 0);
        const scores = topUsers.filter((_, index) => index % 2 === 1).map(Number);
        const userDetails = await redis.hmget(userDetailsKey, ...userIds);
        return userIds.map((userId, index) => {
            const details = userDetails[index] ? JSON.parse(userDetails[index]) : null;
            return {
                rank: index + 1,
                userId,
                username: details?.username || 'Unknown',
                totalPoints: details?.totalPoints || 0,
                penaltyTimeMs: details?.penaltyTimeMs || 0,
                score: scores[index]
            };
        }).filter(user => user.totalPoints > 0); // Filter out users with 0 points
    }
    async getUserRank(contestId, userId) {
        const leaderboardKey = this.getLeaderboardKey(contestId);
        const rank = await redis.zrevrank(leaderboardKey, userId);
        return rank !== null ? rank + 1 : null;
    }
    async getAroundUser(contestId, userId, range = 5) {
        const rank = await this.getUserRank(contestId, userId);
        if (rank === null)
            return { rank: null, users: [] };
        const start = Math.max(0, rank - range - 1);
        const end = rank + range - 1;
        const users = await this.getTopN(contestId, end + 1);
        const aroundUsers = users.slice(start, end + 1);
        return {
            rank,
            users: aroundUsers
        };
    }
    async initializeLeaderboard(contestId) {
        // Initialize leaderboard from existing submissions
        const submissions = await database_1.prisma.submission.findMany({
            where: {
                contestId,
                status: 'ACCEPTED'
            },
            include: {
                user: {
                    select: {
                        username: true
                    }
                }
            },
            orderBy: {
                createdAt: 'asc'
            }
        });
        // Get contest problems with points
        const contestProblems = await database_1.prisma.contestProblem.findMany({
            where: {
                contestId
            },
            select: {
                problemId: true,
                points: true
            }
        });
        // Create a map for problem points
        const problemPointsMap = new Map();
        contestProblems.forEach((cp) => {
            problemPointsMap.set(cp.problemId, cp.points);
        });
        // Group by user and calculate scores
        const userScores = new Map();
        for (const submission of submissions) {
            const userId = submission.userId;
            const points = problemPointsMap.get(submission.problemId) || submission.score || 100;
            const submissionTime = submission.createdAt.getTime();
            if (!userScores.has(userId)) {
                userScores.set(userId, {
                    username: submission.user.username,
                    totalPoints: 0,
                    penaltyTimeMs: submissionTime,
                    problems: new Set()
                });
            }
            const userScore = userScores.get(userId);
            // Only count first AC for each problem
            if (!userScore.problems.has(submission.problemId)) {
                userScore.totalPoints += points;
                userScore.problems.add(submission.problemId);
                userScore.penaltyTimeMs = Math.max(userScore.penaltyTimeMs, submissionTime);
            }
        }
        // Update leaderboard
        for (const [userId, data] of userScores) {
            await this.updateUserScore(contestId, userId, data.totalPoints, data.penaltyTimeMs, data.username);
        }
    }
}
const leaderboardService = new LeaderboardService();
exports.leaderboardService = leaderboardService;
// Get contest leaderboard
app.get('/:contestId', async (req, res) => {
    try {
        const { contestId } = req.params;
        const { limit = '50' } = req.query;
        // Validate contest exists
        const contest = await database_1.prisma.contest.findUnique({
            where: { id: contestId },
            select: { id: true, name: true, startsAt: true, endsAt: true }
        });
        if (!contest) {
            return res.status(404).json({ error: 'Contest not found' });
        }
        const leaderboard = await leaderboardService.getTopN(contestId, parseInt(limit));
        res.json({
            contest,
            leaderboard,
            lastUpdated: Date.now()
        });
    }
    catch (error) {
        console.error('Get leaderboard error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get user rank in contest
app.get('/:contestId/rank/:userId', async (req, res) => {
    try {
        const { contestId, userId } = req.params;
        const rank = await leaderboardService.getUserRank(contestId, userId);
        res.json({ rank });
    }
    catch (error) {
        console.error('Get user rank error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get leaderboard around user
app.get('/:contestId/around/:userId', async (req, res) => {
    try {
        const { contestId, userId } = req.params;
        const { range = '5' } = req.query;
        const result = await leaderboardService.getAroundUser(contestId, userId, parseInt(range));
        res.json(result);
    }
    catch (error) {
        console.error('Get around user error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Initialize leaderboard for a contest (Admin endpoint, called by executor)
app.post('/:contestId/initialize', async (req, res) => {
    try {
        const { contestId } = req.params;
        await leaderboardService.initializeLeaderboard(contestId);
        res.json({ message: 'Leaderboard initialized successfully' });
    }
    catch (error) {
        console.error('Initialize leaderboard error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Update user score (Internal API - called by executor worker)
app.post('/:contestId/update', async (req, res) => {
    try {
        const { contestId } = req.params;
        const { userId, deltaPoints, submissionTimeMs, username } = req.body;
        if (!userId || deltaPoints === undefined || !submissionTimeMs || !username) {
            return res.status(400).json({
                error: 'userId, deltaPoints, submissionTimeMs, and username are required'
            });
        }
        await leaderboardService.updateUserScore(contestId, userId, deltaPoints, submissionTimeMs, username);
        res.json({ message: 'Score updated successfully' });
    }
    catch (error) {
        console.error('Update score error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Get contest statistics
app.get('/:contestId/stats', async (req, res) => {
    try {
        const { contestId } = req.params;
        const leaderboardKey = `leaderboard:${contestId}`;
        const totalParticipants = await redis.zcard(leaderboardKey);
        const topScore = await redis.zrevrange(leaderboardKey, 0, 0, 'WITHSCORES');
        res.json({
            totalParticipants,
            topScore: topScore.length > 0 ? parseFloat(topScore[1]) : 0,
            lastUpdated: Date.now()
        });
    }
    catch (error) {
        console.error('Get contest stats error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Health check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
const PORT = process.env.PORT || 3004;
app.listen(PORT, () => {
    console.log(`Leaderboard service running on port ${PORT}`);
});
