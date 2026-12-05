const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const config = require('./config');
const { connectDB, disconnectDB } = require('./config/database');
const { assertProductionDemoSafe } = require('./utils/demoGuard');

const server = http.createServer(app);

// Initialize Socket.IO
const io = new Server(server, {
  cors: {
    origin: config.cors.origin,
    methods: ['GET', 'POST']
  }
});

// Attach socket instance to app for real-time broadcasts
app.set('io', io);

io.on('connection', (socket) => {
  if (config.env !== 'test') {
    console.log(`[Socket.IO] Client connected: ${socket.id}`);
  }

  // Allow clients to subscribe to specific hospital or slot updates
  socket.on('subscribe_hospital', (hospitalId) => {
    socket.join(`hospital:${hospitalId}`);
  });

  socket.on('subscribe_doctor', (doctorId) => {
    socket.join(`doctor:${doctorId}`);
  });

  // WebRTC Teleconsultation Signaling Channels
  socket.on('join_teleconsult_room', ({ roomId, participantName, role, userId } = {}) => {
    if (!roomId) return;
    if (socket.teleconsultRoomId && socket.teleconsultRoomId !== roomId) {
      socket.leave(`teleconsult:${socket.teleconsultRoomId}`);
    }
    const roomKey = `teleconsult:${roomId}`;
    const existingPeers = Array.from(io.sockets.adapter.rooms.get(roomKey) || []).filter((id) => id !== socket.id);

    socket.join(roomKey);
    socket.teleconsultRoomId = roomId;
    socket.participantName = participantName;
    socket.participantRole = role;
    socket.teleconsultUserId = userId;
    if (config.env !== 'test') {
      console.log(`[Socket.IO] ${role || 'Participant'} ${participantName || socket.id} joined ${roomKey}`);
    }

    // Tell the newly joined socket about any peer already waiting in the room
    existingPeers.forEach((peerSocketId) => {
      const peerSocket = io.sockets.sockets.get(peerSocketId);
      if (peerSocket) {
        socket.emit('participant_joined', {
          socketId: peerSocketId,
          participantName: peerSocket.participantName,
          role: peerSocket.participantRole,
          userId: peerSocket.teleconsultUserId,
          alreadyPresent: true
        });
      }
    });

    // Notify other peers in this teleconsult room
    socket.to(roomKey).emit('participant_joined', {
      socketId: socket.id,
      participantName,
      role,
      userId
    });
  });

  socket.on('webrtc_ready', ({ roomId } = {}) => {
    if (!roomId) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('webrtc_ready', {
      socketId: socket.id,
      participantName: socket.participantName,
      role: socket.participantRole
    });
  });

  socket.on('webrtc_offer', ({ roomId, offer } = {}) => {
    if (!roomId || !offer) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('webrtc_offer', {
      socketId: socket.id,
      offer
    });
  });

  socket.on('webrtc_answer', ({ roomId, answer } = {}) => {
    if (!roomId || !answer) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('webrtc_answer', {
      socketId: socket.id,
      answer
    });
  });

  socket.on('webrtc_ice_candidate', ({ roomId, candidate } = {}) => {
    if (!roomId || !candidate) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('webrtc_ice_candidate', {
      socketId: socket.id,
      candidate
    });
  });

  socket.on('teleconsult_chat', ({ roomId, message } = {}) => {
    if (!roomId || !message) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('teleconsult_chat', message);
  });

  socket.on('teleconsult_end_call', ({ roomId } = {}) => {
    if (!roomId) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.to(roomKey).emit('teleconsult_ended', {
      roomId,
      endedBySocketId: socket.id,
      endedByRole: socket.participantRole,
      endedByName: socket.participantName
    });
    socket.leave(roomKey);
    if (socket.teleconsultRoomId === roomId) {
      socket.teleconsultRoomId = null;
      socket.participantName = null;
      socket.participantRole = null;
      socket.teleconsultUserId = null;
    }
  });

  socket.on('leave_teleconsult_room', ({ roomId } = {}) => {
    if (!roomId) return;
    const roomKey = `teleconsult:${roomId}`;
    socket.leave(roomKey);
    if (socket.teleconsultRoomId === roomId) {
      socket.teleconsultRoomId = null;
    }
    socket.to(roomKey).emit('participant_left', {
      socketId: socket.id,
      participantName: socket.participantName,
      role: socket.participantRole
    });
  });

  socket.on('disconnect', () => {
    if (socket.teleconsultRoomId) {
      const roomKey = `teleconsult:${socket.teleconsultRoomId}`;
      socket.to(roomKey).emit('participant_left', {
        socketId: socket.id,
        participantName: socket.participantName,
        role: socket.participantRole
      });
      socket.teleconsultRoomId = null;
    }
    if (config.env !== 'test') {
      console.log(`[Socket.IO] Client disconnected: ${socket.id}`);
    }
  });
});

async function startServer() {
  try {
    assertProductionDemoSafe();
    await connectDB(config.mongoUri);
    server.listen(config.port, () => {
      console.log(`[MediBridge Server] Running on port ${config.port} in ${config.env} mode.`);
    });
  } catch (err) {
    console.error('[MediBridge Server] Failed to start:', err);
    process.exit(1);
  }
}

// Graceful shutdown handling
function setupGracefulShutdown() {
  const shutdown = async (signal) => {
    console.log(`[MediBridge Server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      console.log('[MediBridge Server] HTTP server closed.');
      await disconnectDB();
      process.exit(0);
    });

    // Force shutdown after 10s timeout
    setTimeout(() => {
      console.error('[MediBridge Server] Forced shutdown due to timeout.');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

setupGracefulShutdown();

if (require.main === module) {
  startServer();
}

module.exports = { app, server, io, startServer };
