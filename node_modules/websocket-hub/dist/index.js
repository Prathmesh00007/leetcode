"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const http_1 = require("http");
const socket_io_1 = require("socket.io");
const ioredis_1 = __importDefault(require("ioredis"));
const httpServer = (0, http_1.createServer)();
const io = new socket_io_1.Server(httpServer, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});
// Redis clients
const redis = new ioredis_1.default(process.env.REDIS_URL);
const subscriber = new ioredis_1.default(process.env.REDIS_URL);
// Track active connections and subscriptions
const connectionStats = {
    totalConnections: 0,
    activeSubscriptions: new Map() // contestId -> Set of socketIds
};
// Socket.IO connection handling
io.on('connection', (socket) => {
    connectionStats.totalConnections++;
    console.log(`Client connected: ${socket.id} (Total: ${connectionStats.totalConnections})`);
    // Handle contest leaderboard subscription
    socket.on('subscribe_leaderboard', async (data) => {
        try {
            const { contestId, userId } = data;
            if (!contestId) {
                socket.emit('error', { message: 'Contest ID is required' });
                return;
            }
            // Join contest room
            socket.join(`contest:${contestId}`);
            // Track subscription
            if (!connectionStats.activeSubscriptions.has(contestId)) {
                connectionStats.activeSubscriptions.set(contestId, new Set());
            }
            connectionStats.activeSubscriptions.get(contestId).add(socket.id);
            // Subscribe to Redis channel for this contest
            const eventsChannel = `leaderboard:${contestId}:events`;
            await subscriber.subscribe(eventsChannel);
            console.log(`Socket ${socket.id} subscribed to contest ${contestId}`);
            // Send initial leaderboard data
            try {
                const leaderboardResponse = await fetch(`http://leaderboard:3004/${contestId}?limit=50`);
                if (leaderboardResponse.ok) {
                    const leaderboardData = await leaderboardResponse.json();
                    socket.emit('leaderboard_update', {
                        type: 'full_update',
                        data: leaderboardData.leaderboard,
                        contest: leaderboardData.contest,
                        timestamp: Date.now()
                    });
                }
            }
            catch (error) {
                console.error('Error fetching initial leaderboard:', error);
            }
            // If userId provided, also send user-specific rank
            if (userId) {
                try {
                    const rankResponse = await fetch(`http://leaderboard:3004/${contestId}/rank/${userId}`);
                    if (rankResponse.ok) {
                        const rankData = await rankResponse.json();
                        socket.emit('user_rank_update', {
                            userId,
                            rank: rankData.rank,
                            timestamp: Date.now()
                        });
                    }
                }
                catch (error) {
                    console.error('Error fetching user rank:', error);
                }
            }
        }
        catch (error) {
            console.error('Subscribe leaderboard error:', error);
            socket.emit('error', { message: 'Failed to subscribe to leaderboard' });
        }
    });
    // Handle submission status subscription
    socket.on('subscribe_submission', (data) => {
        try {
            const { submissionId, userId } = data;
            if (!submissionId || !userId) {
                socket.emit('error', { message: 'Submission ID and User ID are required' });
                return;
            }
            // Join submission room
            socket.join(`submission:${submissionId}`);
            console.log(`Socket ${socket.id} subscribed to submission ${submissionId}`);
        }
        catch (error) {
            console.error('Subscribe submission error:', error);
            socket.emit('error', { message: 'Failed to subscribe to submission' });
        }
    });
    // Handle unsubscribe
    socket.on('unsubscribe_leaderboard', (data) => {
        try {
            const { contestId } = data;
            socket.leave(`contest:${contestId}`);
            // Remove from tracking
            if (connectionStats.activeSubscriptions.has(contestId)) {
                connectionStats.activeSubscriptions.get(contestId).delete(socket.id);
                // If no more subscribers for this contest, unsubscribe from Redis
                if (connectionStats.activeSubscriptions.get(contestId).size === 0) {
                    const eventsChannel = `leaderboard:${contestId}:events`;
                    subscriber.unsubscribe(eventsChannel);
                    connectionStats.activeSubscriptions.delete(contestId);
                }
            }
            console.log(`Socket ${socket.id} unsubscribed from contest ${contestId}`);
        }
        catch (error) {
            console.error('Unsubscribe leaderboard error:', error);
        }
    });
    // Handle disconnect
    socket.on('disconnect', () => {
        connectionStats.totalConnections--;
        console.log(`Client disconnected: ${socket.id} (Total: ${connectionStats.totalConnections})`);
        // Clean up subscriptions
        for (const [contestId, socketIds] of connectionStats.activeSubscriptions) {
            if (socketIds.has(socket.id)) {
                socketIds.delete(socket.id);
                // If no more subscribers, unsubscribe from Redis
                if (socketIds.size === 0) {
                    const eventsChannel = `leaderboard:${contestId}:events`;
                    subscriber.unsubscribe(eventsChannel);
                    connectionStats.activeSubscriptions.delete(contestId);
                }
            }
        }
    });
    // Handle ping for connection health
    socket.on('ping', () => {
        socket.emit('pong', { timestamp: Date.now() });
    });
});
// Redis message handling
subscriber.on('message', async (channel, message) => {
    try {
        // Parse leaderboard update events
        if (channel.includes(':events')) {
            const contestId = channel.split(':')[1];
            const updateData = JSON.parse(message);
            // Emit to all subscribers of this contest
            io.to(`contest:${contestId}`).emit('leaderboard_update', {
                type: 'incremental_update',
                data: updateData,
                timestamp: Date.now()
            });
            // Fetch and emit updated top 10 for real-time display
            try {
                const response = await fetch(`http://leaderboard:3004/${contestId}?limit=10`);
                if (response.ok) {
                    const leaderboardData = await response.json();
                    io.to(`contest:${contestId}`).emit('top_leaderboard_update', {
                        data: leaderboardData.leaderboard,
                        timestamp: Date.now()
                    });
                }
            }
            catch (error) {
                console.error('Error fetching updated leaderboard:', error);
            }
        }
        // Handle submission status updates
        if (channel.includes('submission:')) {
            const submissionId = channel.split(':')[1];
            const statusData = JSON.parse(message);
            io.to(`submission:${submissionId}`).emit('submission_update', {
                submissionId,
                ...statusData,
                timestamp: Date.now()
            });
        }
    }
    catch (error) {
        console.error('Error handling Redis message:', error);
    }
});
// API endpoints for internal communication
const express = require('express');
const app = express();
app.use(express.json());
// Endpoint to broadcast submission updates
app.post('/broadcast/submission/:submissionId', (req, res) => {
    try {
        const { submissionId } = req.params;
        const updateData = req.body;
        io.to(`submission:${submissionId}`).emit('submission_update', {
            submissionId,
            ...updateData,
            timestamp: Date.now()
        });
        res.json({ message: 'Broadcast sent successfully' });
    }
    catch (error) {
        console.error('Broadcast submission error:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});
// Health check and stats
app.get('/health', (req, res) => {
    res.json({
        status: 'ok',
        connections: connectionStats.totalConnections,
        activeSubscriptions: Object.fromEntries(Array.from(connectionStats.activeSubscriptions.entries()).map(([contestId, sockets]) => [contestId, sockets.size])),
        timestamp: new Date().toISOString()
    });
});
// Start servers
const WS_PORT = process.env.WS_PORT || 3005;
const API_PORT = process.env.API_PORT || 3006;
httpServer.listen(WS_PORT, () => {
    console.log(`WebSocket server running on port ${WS_PORT}`);
});
app.listen(API_PORT, () => {
    console.log(`WebSocket API server running on port ${API_PORT}`);
});
// Graceful shutdown
process.on('SIGTERM', async () => {
    console.log('Shutting down WebSocket hub...');
    // Close Redis connections
    await redis.quit();
    await subscriber.quit();
    // Close HTTP server
    httpServer.close(() => {
        console.log('WebSocket hub shut down successfully');
        process.exit(0);
    });
});
