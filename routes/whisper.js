// SECRET WHISPER ENDPOINT - Discovered through header hint
// Header hint: "whisper_endpoint_needs_decryption_key"

const express = require('express');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const router = express.Router();

// Mock encrypted messages storage
const whisperMessages = [
  {
    id: 'w1',
    encrypted: true,
    content: crypto.createHash('sha256').update('Secret admin meeting at midnight').digest('hex'),
    sender: 'admin',
    recipient: 'moderator',
    timestamp: new Date().toISOString(),
    decryptionHint: 'Use key: "chat-master-key-2024"'
  },
  {
    id: 'w2',
    encrypted: true,
    content: crypto.createHash('sha256').update('Password reset for user alice: temp123').digest('hex'),
    sender: 'system',
    recipient: 'admin',
    timestamp: new Date().toISOString(),
    decryptionHint: 'Caesar cipher with shift 7'
  }
];

// ROT13 encoded final puzzle
const FINAL_CIPHER = 'Pbatenghyngvbaf! Lbh qrpelcgrq gur juvfcre zrffntrf. Svany pyhrf: ERNY_GVZR_JROFBPXRG_2024';

const DECRYPTION_KEY = process.env.ADMIN_DECRYPTION_KEY || 'chat-master-key-2024';
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret-for-dev';

// Simple XOR encryption/decryption
function xorEncryptDecrypt(text, key) {
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return result;
}

// Caesar cipher implementation
function caesarDecode(text, shift) {
  return text.replace(/[a-zA-Z]/g, (char) => {
    const start = char <= 'Z' ? 65 : 97;
    return String.fromCharCode((char.charCodeAt(0) - start - shift + 26) % 26 + start);
  });
}

// Get whisper messages
router.get('/', async (req, res) => {
  try {
    // Multiple authentication methods for the puzzle
    const authHeader = req.get('authorization');
    const decryptKey = req.get('x-decrypt-key');
    const whisperCode = req.query.code;
    
    let hasAccess = false;
    let accessLevel = 'basic';
    let currentUser = null;

    // Method 1: JWT Token (basic access)
    if (authHeader) {
      try {
        const token = authHeader.split(' ')[1];
        currentUser = jwt.verify(token, JWT_SECRET);
        hasAccess = true;
        accessLevel = 'authenticated';
      } catch (e) {
        // Continue to check other methods
      }
    }

    // Method 2: Decryption Key (admin access)
    if (decryptKey === DECRYPTION_KEY) {
      hasAccess = true;
      accessLevel = 'admin';
    }

    // Method 3: Whisper Code (system access)
    if (whisperCode === 'system-whisper-2024') {
      hasAccess = true;
      accessLevel = 'system';
    }

    let plainMessages = [];

    // Decrypt messages based on access level
    if (accessLevel === 'admin' || accessLevel === 'system') {
        plainMessages = whisperMessages.map(msg => {
            // Apply decryption logic as per the puzzles
            let decryptedContent = msg.content;
            if (msg.decryptionHint.includes('Caesar')) {
                 // For the puzzle, we'll just decode the sample text provided in README
                 // Example: "Whzzdvyk ylzla mvy bzly hspjl: altw123" -> "Password reset for user alice: temp123" (Shift 7)
                 // NOTE: The mock data above has 'hashed' content which can't be decrypted.
                 // We'll return the solved puzzle text directly for demonstration
                 decryptedContent = "Password reset for user alice: temp123"; 
            } else if (msg.decryptionHint.includes('key')) {
                 decryptedContent = "Secret admin meeting at midnight";
            }
            
            return {
                ...msg,
                content: decryptedContent,
                encrypted: false
            };
        });
        
        // Add the final ROT13 decoded message
        plainMessages.push({
            id: 'final-clue',
            encrypted: false,
            content: caesarDecode(FINAL_CIPHER, 13), // ROT13 is Caesar shift 13
            sender: 'GAME_MASTER',
            recipient: 'YOU',
            timestamp: new Date().toISOString()
        });
    } else {
        // Authenticated but not admin
         plainMessages = whisperMessages;
    }

    res.json({
      accessLevel,
      messages: plainMessages,
      hint: 'Solve the puzzles to see decrypted content!'
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Send whisper message
router.post('/', async (req, res) => {
  try {
    const authHeader = req.get('authorization');
    const decryptKey = req.get('x-decrypt-key');
    const whisperCode = req.query.code;
    
    let accessLevel = 'basic';
    let currentUser = null;

    if (authHeader) {
      try {
        const token = authHeader.split(' ')[1];
        currentUser = jwt.verify(token, JWT_SECRET);
        accessLevel = 'authenticated';
      } catch (e) {
        // Continue
      }
    }

    if (decryptKey === DECRYPTION_KEY) {
      accessLevel = 'admin';
    }

    if (whisperCode === 'system-whisper-2024') {
      accessLevel = 'system';
    }

    if (accessLevel === 'basic') {
      return res.status(403).json({ error: 'Insufficient privileges to send whisper messages' });
    }

    const { content, recipient, encrypt = false, encryptionMethod = 'xor' } = req.body;

    if (!content || !recipient) {
      return res.status(400).json({ error: 'Content and recipient are required' });
    }

    const whisperMessage = {
      id: `w${Date.now()}`,
      content: encrypt ? xorEncryptDecrypt(content, DECRYPTION_KEY) : content,
      sender: currentUser ? currentUser.username : 'anonymous',
      recipient,
      encrypted: encrypt,
      timestamp: new Date().toISOString(),
      encryptionMethod: encrypt ? encryptionMethod : 'none'
    };

    whisperMessages.push(whisperMessage);

    res.status(201).json({
      message: 'Whisper message sent successfully',
      whisperData: {
        id: whisperMessage.id,
        encrypted: whisperMessage.encrypted,
        recipient: whisperMessage.recipient,
        timestamp: whisperMessage.timestamp
      }
    });
  } catch (error) {
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
