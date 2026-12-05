const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { User, sanitizeUser } = require('../models/User');
const { appEmitter } = require('../events/appEmitter');
const {
  extractTokenFromHeaders,
  verifyJwtToken,
} = require('../middleware/authMiddleware');

function signAccessToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET is not configured');
  }
  const expiresIn = process.env.JWT_EXPIRES_IN || '24h';
  return jwt.sign(
    {
      id: String(user._id),
      username: user.username,
      email: user.email,
      role: user.role || 'user',
    },
    secret,
    { expiresIn }
  );
}

function setTokenCookie(res, token) {
  res.cookie('token', token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 24 * 60 * 60 * 1000,
  });
}

async function signup(req, res, next) {
  try {
    const username = (req.body.username || '').trim();
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!username || username.length < 2) {
      return res.status(400).json({ message: 'Username must be at least 2 characters' });
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Please provide a valid email address' });
    }
    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ message: 'Email is already registered' });
    }

    const saltRounds = Number(process.env.BCRYPT_SALT_ROUNDS) || 10;
    const hashedPassword = await bcrypt.hash(password, saltRounds);

    const created = await User.create({
      username,
      email,
      password: hashedPassword,
      role: 'user',
    });

    const token = signAccessToken(created);
    setTokenCookie(res, token);

    appEmitter.emitDomainEvent('user:registered', {
      actorId: String(created._id),
      actorUsername: created.username,
      actorRole: created.role,
      summary: `New user registered: ${created.username} (${created.email})`,
      metadata: { email: created.email },
    });

    return res.status(201).json({
      message: 'User registered',
      id: String(created._id),
      username: created.username,
      email: created.email,
      role: created.role,
      token,
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email });
    if (!user) {
      appEmitter.emitDomainEvent('auth:login_failed', {
        summary: `Failed login attempt for unknown email ${email}`,
        metadata: { email },
      });
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      appEmitter.emitDomainEvent('auth:login_failed', {
        actorId: String(user._id),
        actorUsername: user.username,
        actorRole: user.role,
        summary: `Invalid password attempt for ${user.username}`,
        metadata: { email },
      });
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    const token = signAccessToken(user);
    setTokenCookie(res, token);

    appEmitter.emitDomainEvent('user:loggedIn', {
      actorId: String(user._id),
      actorUsername: user.username,
      actorRole: user.role,
      summary: `${user.username} authenticated via JWT`,
    });

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: sanitizeUser(user),
    });
  } catch (err) {
    return next(err);
  }
}

async function logout(req, res) {
  let actor = req.user;
  if (!actor) {
    const token = extractTokenFromHeaders(req.headers);
    if (token) {
      try {
        actor = verifyJwtToken(token);
      } catch {
        // Ignore expired/invalid token during logout
      }
    }
  }

  res.clearCookie('token');
  if (actor) {
    appEmitter.emitDomainEvent('user:loggedOut', {
      actorId: String(actor.id),
      actorUsername: actor.username,
      actorRole: actor.role || 'user',
      summary: `${actor.username} signed out`,
    });
  }
  return res.status(200).json({ message: 'Logged out successfully' });
}

async function getMe(req, res, next) {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: 'User account not found' });
    }
    return res.status(200).json({ user: sanitizeUser(user) });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  signup,
  login,
  logout,
  getMe,
};
