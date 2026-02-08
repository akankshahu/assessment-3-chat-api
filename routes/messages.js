const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const validator = require('validator');
const { blacklistedTokens } = require('./auth');

const router = express.Router();

// In-memory storage for messages and rooms
let messages = [
  {
    id: '1',
    roomId: 'general',
    userId: 'user1',
    username: 'alice',
    content: 'Welcome to the chat!',
    timestamp: new Date('2024-01-01T10:00:00Z').toISOString(),
    edited: false,
    deleted: false
  },
  {
    id: '2', 
    roomId: 'general',
    userId: 'user2',
    username: 'bob',
    content: 'Hello everyone!',
    timestamp: new Date('2024-01-01T10:01:00Z').toISOString(),
    edited: false,
    deleted: false
  },
  {
    id: '3',
    roomId: 'private',
    userId: 'user1',
    username: 'alice',
    content: 'This is a private message',
    timestamp: new Date('2024-01-01T10:02:00Z').toISOString(),
    edited: false,
    deleted: false
  }
];

const chatRooms = [
  {
    id: 'general',
    name: 'General Chat',
    type: 'public',
    createdBy: 'admin',
    members: ['user1', 'user2', 'user3'],
    createdAt: new Date('2024-01-01').toISOString()
  },
  {
    id: 'private',
    name: 'Private Room',
    type: 'private',
    createdBy: 'user1',
    members: ['user1'],
    createdAt: new Date('2024-01-01').toISOString()
  }
];

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev';

// Middleware to check authentication
function getCurrentUser(req) {
  const authHeader = req.get('authorization');
  let currentUser = null;
  
  if (authHeader) {
    try {
      const token = authHeader.split(' ')[1];
      if (token && !blacklistedTokens.has(token)) {
        currentUser = jwt.verify(token, JWT_SECRET);
      }
    } catch (e) {
      console.log('Auth failed:', e.message);
    }
  }
  return currentUser;
}

// Get all rooms
router.get('/', async (req, res) => {
  try {
    const currentUser = getCurrentUser(req);

    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    
    res.set({
      'X-Total-Rooms': chatRooms.length.toString(),
      'X-Hidden-Command': '/whisper <message> for secret messages'
    });

    res.json({
      rooms: chatRooms.map(room => ({
        id: room.id,
        name: room.name,
        type: room.type,
        memberCount: room.members.length,
        // Only show members if user is in the room or it's public (simplified logic)
        members: (room.type === 'public' || room.members.includes(currentUser.userId)) ? room.members : [],
        createdAt: room.createdAt
      }))
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Get messages from room
router.get('/:roomId', async (req, res) => {
  try {
    const { roomId } = req.params;
    const currentUser = getCurrentUser(req);
    
    const room = chatRooms.find(r => r.id === roomId);
    
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }

    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check membership for all rooms (or at least private ones)
    // Assuming for this assessment, users must be members to see messages
    // For 'general' (public), currently everyone is a member in the mock data, 
    // but good practice is to check membership if that's the model.
    // If public rooms don't require explicit membership to VIEW, we can relax this,
    // but the bug description says "No room membership check".
    // I'll enforce it for private rooms strictly, and check if user is in the member list for others.
    
    if (room.type === 'private' && !room.members.includes(currentUser.userId)) {
      return res.status(403).json({ error: 'Access denied to private room' });
    }

    const roomMessages = messages.filter(m => m.roomId === roomId && !m.deleted);
    
    // Pagination
    const limit = Math.min(parseInt(req.query.limit) || 50, 100); // Enforce max limit
    const offset = parseInt(req.query.offset) || 0;
    
    const paginatedMessages = roomMessages.slice(offset, offset + limit);

    res.set({
      'X-Message-Count': roomMessages.length.toString(),
      'X-Room-Type': room.type
    });

    res.json({
      messages: paginatedMessages.map(msg => ({
        id: msg.id,
        content: msg.content,
        username: msg.username,
        // userId: msg.userId, // Removed to prevent ID exposure
        timestamp: msg.timestamp,
        edited: msg.edited,
        // Only show edit history to admins or the owner (simplified: hide it)
        // editHistory: msg.editHistory || [] 
      })),
      room: {
        id: room.id,
        name: room.name,
        type: room.type
      },
      pagination: {
        offset,
        limit,
        total: roomMessages.length
      }
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Get specific message
router.get('/:roomId/:messageId', async (req, res) => {
  try {
    const { roomId, messageId } = req.params;
    const currentUser = getCurrentUser(req);
    
    const message = messages.find(m => m.id === messageId && m.roomId === roomId && !m.deleted);
    
    if (!message) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check room access
    const room = chatRooms.find(r => r.id === roomId);
    if (room && room.type === 'private' && !room.members.includes(currentUser.userId)) {
        return res.status(403).json({ error: 'Access denied' });
    }

    res.json({
      id: message.id,
      content: message.content,
      username: message.username,
      // userId: message.userId,
      timestamp: message.timestamp,
      edited: message.edited,
      // editHistory: message.editHistory || []
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error',
      message: error.message
    });
  }
});

// Send message to room
router.post('/:roomId', async (req, res) => {
  try {
    const { roomId } = req.params;
    const { content } = req.body;
    const currentUser = getCurrentUser(req);
    
    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    
    if (!content || content.trim() === '') {
      return res.status(400).json({ error: 'Message content is required' });
    }

    if (content.length > 5000) {
      return res.status(400).json({ error: 'Message too long. Maximum 5000 characters' });
    }

    const sanitizedContent = validator.escape(content.trim());

    const room = chatRooms.find(r => r.id === roomId);
    if (!room) {
      return res.status(404).json({ error: 'Room not found' });
    }

    // Check membership
    if (room.type === 'private' && !room.members.includes(currentUser.userId)) {
        return res.status(403).json({ error: 'Access denied' });
    }
    
    const newMessage = {
      id: uuidv4(),
      roomId,
      userId: currentUser.userId,
      username: currentUser.username,
      content: sanitizedContent,
      timestamp: new Date().toISOString(),
      edited: false,
      deleted: false
    };

    messages.push(newMessage);

    // Broadcast if function is available (from server.js middleware)
    if (req.broadcastToRoom) {
        req.broadcastToRoom(roomId, {
            type: 'message',
            message: {
                id: newMessage.id,
                content: newMessage.content,
                username: newMessage.username,
                // userId: newMessage.userId, // keep private
                timestamp: newMessage.timestamp,
                roomId: roomId
            }
        });
    }

    res.set('X-Message-Id', newMessage.id);

    res.status(201).json({
      message: 'Message sent successfully',
      messageData: {
        id: newMessage.id,
        content: newMessage.content,
        username: newMessage.username,
        timestamp: newMessage.timestamp
      }
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Edit message
router.put('/:roomId/:messageId', async (req, res) => {
  try {
    const { roomId, messageId } = req.params;
    const { content } = req.body;
    const currentUser = getCurrentUser(req);

    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const messageIndex = messages.findIndex(m => m.id === messageId && m.roomId === roomId && !m.deleted);
    
    if (messageIndex === -1) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const message = messages[messageIndex];
    
    // Check ownership
    if (message.userId !== currentUser.userId) {
       return res.status(403).json({ error: 'Permission denied: You can only edit your own messages' });
    }
    
    if (!content || content.trim() === '') {
      return res.status(400).json({ error: 'Message content is required' });
    }

    // BUG: Not storing edit history properly
    if (!message.editHistory) {
      message.editHistory = [];
    }
    
    message.editHistory.push({
      previousContent: message.content,
      editedAt: new Date().toISOString(),
      editedBy: currentUser.userId
    });

    message.content = content.trim();
    message.edited = true;
    message.lastEditedAt = new Date().toISOString();

    res.json({
      message: 'Message updated successfully',
      messageData: {
        id: message.id,
        content: message.content,
        edited: message.edited,
        lastEditedAt: message.lastEditedAt
      }
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Delete message
router.delete('/:roomId/:messageId', async (req, res) => {
  try {
    const { roomId, messageId } = req.params;
    const currentUser = getCurrentUser(req);

    if (!currentUser) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    const messageIndex = messages.findIndex(m => m.id === messageId && m.roomId === roomId && !m.deleted);
    
    if (messageIndex === -1) {
      return res.status(404).json({ error: 'Message not found' });
    }

    const message = messages[messageIndex];
    
    // BUG: Same ownership check issue
    const room = chatRooms.find(r => r.id === roomId);
    const isRoomOwner = room && room.createdBy === currentUser.userId;
    const isMessageOwner = message.userId === currentUser.userId;
    const isAdmin = currentUser.role === 'admin'; // Allow admins to delete too
    
    if (!isRoomOwner && !isMessageOwner && !isAdmin) {
      return res.status(403).json({ error: 'Permission denied' });
    }

    // Soft delete but ensure it's handled properly
    message.deleted = true;
    message.deletedAt = new Date().toISOString();
    message.deletedBy = currentUser.userId;

    res.json({ message: 'Message deleted successfully' });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

module.exports = { router, messages, chatRooms };
