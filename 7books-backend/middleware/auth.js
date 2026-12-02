const jwt = require('jsonwebtoken');

function readToken(req) {
  const h = req.headers.authorization;
  return h && h.startsWith('Bearer ') ? h.split(' ')[1] : null;
}

// Requires a valid token.
function auth(req, res, next) {
  const token = readToken(req);
  if (!token) return res.status(401).json({ error: 'No token provided' });
  try {
    req.userId = String(jwt.verify(token, process.env.JWT_SECRET).id);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid token' });
  }
}

// Attaches req.userId when a valid token is present, otherwise carries on anonymously.
function optionalAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    try { req.userId = String(jwt.verify(token, process.env.JWT_SECRET).id); } catch { /* anonymous */ }
  }
  next();
}

module.exports = { auth, optionalAuth };
