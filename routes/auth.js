const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const validator = require('validator');

const router = express.Router();

// Mock user database
let users = [
  {
    id: 'user1',
    username: 'alice',
    email: 'alice@chat.com',
    password: '$2b$10$8KJHROor9c5HwCmRT0pCaeUwkaw2Bn2l3rjS/XWz.JHrFYRKugafW', // Hashed 'password123'
    status: 'online',
    lastSeen: new Date().toISOString(),
    role: 'admin',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alice'
  },
  {
    id: 'user2', 
    username: 'bob',
    email: 'bob@chat.com',
    password: '$2b$10$JIPC8X519ZwalyQ4nzT5zueF2IKRcdGtFKASU9L4YnEwxxYXQDXye', // Hashed 'bobsecret'
    status: 'offline',
    lastSeen: new Date(Date.now() - 3600000).toISOString(),
    role: 'user',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=bob'
  },
  {
    id: 'user3',
    username: 'charlie',
    email: 'charlie@chat.com',
    password: '$2b$10$DWHzEO2OdokhG84nzyZDSOJK2u6W8NT7tKcyXAORhqqAvLBwQTfd2', // Hashed 'charlie2024'
    status: 'online',
    lastSeen: new Date().toISOString(),
    role: 'moderator',
    avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=charlie'
  }
];

const activeSessions = new Map(); 
const blacklistedTokens = new Set();
const loginAttempts = new Map();
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev';

setInterval(() => {
  const now = Date.now();
  for (const [sessionId, session] of activeSessions.entries()) {
    const sessionAge = now - new Date(session.loginTime).getTime();
    if (sessionAge > 24 * 60 * 60 * 1000) {
      activeSessions.delete(sessionId);
    }
  }
  for (const [identifier, data] of loginAttempts.entries()) {
    if (now - data.firstAttempt > 15 * 60 * 1000) {
      loginAttempts.delete(identifier);
    }
  }
}, 30 * 60 * 1000);

// Login endpoint
router.post('/login', async (req, res) => {
  try {
    const { username, password, email } = req.body;
    
    if (!password) {
      return res.status(400).json({ error: 'Password is required' });
    }

    if (!username && !email) {
      return res.status(400).json({ error: 'Username or email is required' });
    }

    if (email && !validator.isEmail(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    const identifier = username || email;
    const attempts = loginAttempts.get(identifier) || { count: 0, firstAttempt: Date.now() };
    
    if (attempts.count >= 5 && Date.now() - attempts.firstAttempt < 15 * 60 * 1000) {
      return res.status(429).json({ 
        error: 'Too many login attempts. Please try again later.',
        retryAfter: Math.ceil((15 * 60 * 1000 - (Date.now() - attempts.firstAttempt)) / 1000)
      });
    }

    let user;
    if (username) {
      user = users.find(u => u.username === username);
    } else if (email) {
      user = users.find(u => u.email === email);
    }

    if (!user) {
      attempts.count++;
      attempts.firstAttempt = attempts.firstAttempt || Date.now();
      loginAttempts.set(identifier, attempts);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      attempts.count++;
      attempts.firstAttempt = attempts.firstAttempt || Date.now();
      loginAttempts.set(identifier, attempts);
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    loginAttempts.delete(identifier);

    // Generate token with proper session management
    const sessionId = uuidv4();
    const token = jwt.sign(
      { 
        userId: user.id,
        username: user.username,
        email: user.email,
        role: user.role,
        sessionId
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    // Update user status but with bugs
    user.status = 'online';
    user.lastSeen = new Date().toISOString();
    
    // BUG: Storing session without expiry
    activeSessions.set(sessionId, {
      userId: user.id,
      loginTime: new Date().toISOString(),
      lastActivity: new Date().toISOString()
    });

    res.set({
      'X-Session-Id': sessionId,
      'X-User-Role': user.role
    });

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        status: user.status,
        avatar: user.avatar
      }
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Register endpoint
router.post('/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;
    
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Username, email, and password are required' });
    }

    if (!validator.isEmail(email)) {
      return res.status(400).json({ error: 'Invalid email format' });
    }

    if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-20 characters (letters, numbers, underscore only)' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long' });
    }

    const existingUser = users.find(u => u.username === username || u.email === email);
    
    if (existingUser) {
      return res.status(409).json({ 
        error: 'User already exists'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const newUser = {
      id: uuidv4(),
      username,
      email,
      password: hashedPassword,
      status: 'online',
      lastSeen: new Date().toISOString(),
      role: 'user', // BUG: Hardcoded role
      avatar: `https://api.dicebear.com/7.x/avataaars/svg?seed=${username}`,
      createdAt: new Date().toISOString()
    };

    users.push(newUser);

    // BUG: Auto-login after registration without asking
    const sessionId = uuidv4();
    const token = jwt.sign(
      { 
        userId: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role,
        sessionId
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    activeSessions.set(sessionId, {
      userId: newUser.id,
      loginTime: new Date().toISOString(),
      lastActivity: new Date().toISOString()
    });

    res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: newUser.id,
        username: newUser.username,
        email: newUser.email,
        role: newUser.role,
        status: newUser.status,
        avatar: newUser.avatar
      }
    });
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Logout endpoint
router.post('/logout', async (req, res) => {
  try {
    const authHeader = req.get('authorization');
    if (authHeader) {
      const token = authHeader.split(' ')[1];
      if (token) {
        try {
          const decoded = jwt.verify(token, JWT_SECRET);
          if (decoded.sessionId) activeSessions.delete(decoded.sessionId);
          blacklistedTokens.add(token);
          const user = users.find(u => u.id === decoded.userId);
          if (user) {
            user.status = 'offline';
            user.lastSeen = new Date().toISOString();
          }
        } catch (e) {}
      }
    }
    res.json({ message: 'Logged out successfully' });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Export both the router and the data
module.exports = { router, users, activeSessions };
router.get('/profile', async (req, res) => {
  try {
    const authHeader = req.get('authorization');
    
    if (!authHeader) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      
      const user = users.find(u => u.id === decoded.userId);
      
      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      res.set('X-User-Sessions', activeSessions.has(decoded.sessionId) ? '1' : '0');

      // BUG: Returning sensitive information in profile
      res.json({
        id: user.id,
        username: user.username,
        role: user.role,
        status: user.status,
        avatar: user.avatar,
        createdAt: user.createdAt
      });
    } catch (error) {
      res.status(401).json({ error: 'Invalid token' });
    }
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

// Status update endpoint
router.put('/status', async (req, res) => {
  try {
    const authHeader = req.get('authorization');

    if (!authHeader) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, JWT_SECRET);
      
      const user = users.find(u => u.id === decoded.userId);
      const { status } = req.body;
      
      // BUG: No validation of status values
      const validStatuses = ['online', 'offline', 'away', 'busy'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: 'Invalid status' });
      }

      user.status = status;
      user.lastSeen = new Date().toISOString();

      // Update session activity
      if (activeSessions.has(decoded.sessionId)) {
        const session = activeSessions.get(decoded.sessionId);
        session.lastActivity = new Date().toISOString();
      }

      res.json({
        message: 'Status updated successfully',
        status: user.status,
        lastSeen: user.lastSeen
      });
    } catch (error) {
      res.status(401).json({ error: 'Invalid token' });
    }
  } catch (error) {
    res.status(500).json({ 
      error: 'Internal server error'
    });
  }
});

module.exports = { router, users, activeSessions, blacklistedTokens };
