require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const http = require('http');
const WebSocket = require('ws');
const jwt = require('jsonwebtoken');

// Import routes
const { router: authRoutes, users } = require('./routes/auth');
const { router: messagesRoutes, messages, chatRooms } = require('./routes/messages');
const whisperRoutes = require('./routes/whisper');

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3003;

// WebSocket Setup
const wss = new WebSocket.Server({ server });
const clients = new Map(); // Map userId -> ws

wss.on('connection', (ws, req) => {
  // Extract token from query string
  const url = new URL(req.url, `http://${req.headers.host}`);
  const token = url.searchParams.get('token');

  if (!token) {
    ws.close(1008, 'Token required');
    return;
  }

  try {
    const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev';
    const decoded = jwt.verify(token, JWT_SECRET);
    
    // Validate user exists
    const user = users.find(u => u.id === decoded.userId);
    if (!user) {
      ws.close(1008, 'User not found');
      return;
    }

    // Register client
    clients.set(user.id, ws);
    user.status = 'online';
    user.lastSeen = new Date().toISOString();

    // Broadcast status update
    broadcastStatus(user.id, 'online');

    ws.on('message', (message) => {
      try {
        const data = JSON.parse(message);
        
        if (data.type === 'typing') {
          // Broadcast typing status to room
          broadcastToRoom(data.roomId, {
            type: 'typing',
            userId: user.id,
            username: user.username,
            roomId: data.roomId
          });
        }
      } catch (e) {
        console.error('WS Error:', e);
      }
    });

    ws.on('close', () => {
      clients.delete(user.id);
      user.status = 'offline';
      user.lastSeen = new Date().toISOString();
      broadcastStatus(user.id, 'offline');
    });

  } catch (err) {
    ws.close(1008, 'Invalid token');
  }
});

function broadcastToRoom(roomId, data) {
  // Find members of the room
  const room = chatRooms.find(r => r.id === roomId);
  if (!room) return;

  const members = room.members;
  members.forEach(memberId => {
    const clientWs = clients.get(memberId);
    if (clientWs && clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(data));
    }
  });
}

function broadcastStatus(userId, status) {
  // Broadcast to all connected clients
  const message = JSON.stringify({
    type: 'status',
    userId,
    status
  });

  clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(message);
    }
  });
}

// Middleware to expose broadcast function to routes
app.use((req, res, next) => {
  req.broadcastToRoom = broadcastToRoom;
  next();
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Custom headers for puzzle hints
app.use((req, res, next) => {
  res.set({
    'X-Chat-Protocol': 'v1.0',
    'X-Message-Hint': 'whisper_endpoint_needs_decryption_key',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
  });
  next();
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/whisper', whisperRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// Serve static files
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// 404 handler
app.use('*', (req, res) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

// Error handler
app.use((error, req, res, next) => {
  console.error('Error:', error);
  res.status(500).json({ error: 'Internal server error' });
});

server.listen(PORT, () => {
  console.log(`💬 Assessment 3: Chat/Messaging API running on http://localhost:${PORT}`);
  console.log(`📋 View instructions: http://localhost:${PORT}`);
  console.log(`🔐 Real-time features and security challenges await!`);
});
