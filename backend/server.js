import express from 'express';
import cors from 'cors';
import multer from 'multer';
import OpenAI from 'openai';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import os from 'os';
import { connectDB } from './db.js';
import Evaluation from './models/Evaluation.js';
import Contact from './models/Contact.js';
import User from './models/User.js';
import Feedback from './models/Feedback.js';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { OAuth2Client } from 'google-auth-library';

import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.join(__dirname, '.env') });


const app = express();
const port = process.env.PORT || 3001;
const getOpenAI = () => {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim().split('\n')[0].trim();
  return new OpenAI({ apiKey });
};

app.use(cors());
app.use(express.json());
app.use((req, res, next) => {
  console.log(`[Express Request] ${req.method} ${req.url}`);
  next();
});

// Serve screenshots statically (using temp directory on Vercel serverless)
const isVercel = Boolean(process.env.VERCEL);
const screenshotsDir = isVercel ? path.join(os.tmpdir(), 'screenshots') : path.resolve('screenshots');
const uploadsDir = isVercel ? path.join(os.tmpdir(), 'uploads') : path.resolve('uploads');
const dataDir = isVercel ? path.join(os.tmpdir(), 'data') : path.resolve('data');

if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
app.use('/screenshots', express.static(screenshotsDir));

// ─── Data Storage Helpers ───────────────────────────────────────────────────
const EVALUATIONS_FILE = path.join(dataDir, 'evaluations.json');
const CONTACTS_FILE = path.join(dataDir, 'contacts.json');
const USERS_FILE = path.join(dataDir, 'users.json');
const FEEDBACK_FILE = path.join(dataDir, 'feedback.json');

const loadJSON = (filepath) => {
  try {
    if (!fs.existsSync(filepath)) return [];
    return JSON.parse(fs.readFileSync(filepath, 'utf8'));
  } catch (err) {
    return [];
  }
};

const saveJSON = (filepath, data) => {
  try {
    fs.writeFileSync(filepath, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error(`Failed to save ${filepath}:`, err);
  }
};

const findUserByEmail = async (email) => {
  const cleanEmail = email.trim().toLowerCase();
  try {
    const db = await connectDB();
    if (db) {
      const u = await User.findOne({ email: cleanEmail }).lean();
      if (u) return u;
    }
  } catch (e) {
    console.warn('MongoDB User find error, using local fallback:', e.message);
  }
  const users = loadJSON(USERS_FILE);
  return users.find(u => u.email === cleanEmail) || null;
};

const findUserById = async (id) => {
  try {
    const db = await connectDB();
    if (db) {
      const u = await User.findOne({ id }).select('-password').lean();
      if (u) return u;
    }
  } catch (e) {
    console.warn('MongoDB User findById error, using local fallback:', e.message);
  }
  const users = loadJSON(USERS_FILE);
  const u = users.find(user => user.id === id);
  if (!u) return null;
  const { password, ...userWithoutPass } = u;
  return userWithoutPass;
};

const saveUserRecord = async (userRecord) => {
  try {
    const db = await connectDB();
    if (db) {
      const existing = await User.findOne({ email: userRecord.email });
      if (existing) {
        Object.assign(existing, userRecord);
        await existing.save();
      } else {
        await User.create(userRecord);
      }
    }
  } catch (e) {
    console.warn('MongoDB User save error, using local fallback:', e.message);
  }
  const users = loadJSON(USERS_FILE);
  const existingIdx = users.findIndex(u => u.email === userRecord.email || u.id === userRecord.id);
  if (existingIdx >= 0) {
    users[existingIdx] = { ...users[existingIdx], ...userRecord };
  } else {
    users.unshift(userRecord);
  }
  saveJSON(USERS_FILE, users);
  return userRecord;
};

const JWT_SECRET = process.env.JWT_SECRET || 'rate-my-ux-jwt-secret-key-2026';

const getUserFromReq = (req) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    return decoded || null;
  } catch (err) {
    return null;
  }
};

const getUserIdFromReq = (req) => {
  const u = getUserFromReq(req);
  return u ? u.id : null;
};

const authUser = (req, res, next) => {
  const user = getUserFromReq(req);
  if (!user || !user.id) {
    return res.status(401).json({ error: 'Unauthorized: Please log in' });
  }
  req.userId = user.id;
  req.userEmail = user.email ? user.email.toLowerCase().trim() : null;
  next();
};

// -------------------------------------------------------------
// USER AUTHENTICATION & USER DASHBOARD ENDPOINTS
// -------------------------------------------------------------
app.post(['/api/auth/register', '/auth/register'], async (req, res) => {
  try {
    const { name, email, password } = req.body;
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const existingUser = await findUserByEmail(cleanEmail);
    if (existingUser) {
      return res.status(400).json({ error: 'An account with this email already exists.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = 'usr_' + Date.now() + '_' + Math.random().toString(36).substr(2, 5);

    const newUserRecord = {
      id: userId,
      name: name.trim(),
      email: cleanEmail,
      password: hashedPassword,
      avatar: '',
      provider: 'email',
      createdAt: new Date().toISOString(),
    };

    await saveUserRecord(newUserRecord);

    const token = jwt.sign(
      { id: newUserRecord.id, email: newUserRecord.email, name: newUserRecord.name },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    return res.status(201).json({
      success: true,
      token,
      user: {
        id: newUserRecord.id,
        name: newUserRecord.name,
        email: newUserRecord.email,
        avatar: newUserRecord.avatar,
        provider: newUserRecord.provider,
      },
    });
  } catch (err) {
    console.error('Registration Error:', err);
    return res.status(500).json({ error: 'Server error during registration' });
  }
});

app.post(['/api/auth/login', '/auth/login'], async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const user = await findUserByEmail(cleanEmail);
    if (!user || !user.password) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        provider: user.provider,
      },
    });
  } catch (err) {
    console.error('Login Error:', err);
    return res.status(500).json({ error: 'Server error during login' });
  }
});

app.post(['/api/auth/forgot-password', '/auth/forgot-password'], async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.includes('@')) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const user = await findUserByEmail(cleanEmail);

    if (!user) {
      return res.json({
        success: true,
        resetSessionToken: '',
        message: 'If an account exists for that email, a reset code and link have been sent.',
      });
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    const codeHash = await bcrypt.hash(code, 8);
    const codeSessionToken = jwt.sign(
      { email: cleanEmail, purpose: 'password-reset-code', codeHash },
      JWT_SECRET,
      { expiresIn: '15m' }
    );
    const linkToken = jwt.sign(
      { email: cleanEmail, purpose: 'password-reset-link' },
      JWT_SECRET,
      { expiresIn: '15m' }
    );
    const origin = req.headers.origin || 'https://www.ratemyux.com';
    const resetUrl = `${origin}/reset-password?token=${encodeURIComponent(linkToken)}`;

    try {
      await smtpTransporter.sendMail({
        from: `"Rate My UX" <${process.env.SMTP_USER || 'hello@ratemyux.com'}>`,
        to: cleanEmail,
        subject: 'Reset your Rate My UX password',
        html: `
          <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
            <h2 style="margin:0 0 12px;color:#6c5ce7;">Reset Your Password</h2>
            <p style="font-size:14px;line-height:1.6;color:#475569;">
              Hi ${user.name || 'there'},<br/>
              We received a request to reset your Rate My UX password. Use the 6-digit verification code below or click the button to set a new password (valid for 15 minutes):
            </p>
            <div style="margin:20px 0;padding:16px;background:#f8fafc;border:1px dashed #cbd5e1;border-radius:8px;text-align:center;">
              <span style="font-size:28px;font-weight:800;letter-spacing:6px;color:#0f172a;">${code}</span>
            </div>
            <div style="text-align:center;margin:20px 0;">
              <a href="${resetUrl}" style="display:inline-block;padding:12px 24px;background:#6c5ce7;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;">
                Reset Password →
              </a>
            </div>
            <p style="font-size:12px;color:#94a3b8;margin-top:20px;">
              If you did not request this password reset, you can safely ignore this email.
            </p>
          </div>
        `,
      });
    } catch (mailErr) {
      console.error('Forgot Password Email Error:', mailErr.message);
      return res.status(500).json({ error: 'Unable to send reset email right now. Please try again later.' });
    }

    return res.json({
      success: true,
      resetSessionToken: codeSessionToken,
      message: 'A 6-digit reset code and link have been sent to your email.',
    });
  } catch (err) {
    console.error('Forgot Password Error:', err);
    return res.status(500).json({ error: 'Server error processing password reset request.' });
  }
});

app.post(['/api/auth/reset-password', '/auth/reset-password'], async (req, res) => {
  try {
    const { token, code, newPassword } = req.body;
    if (!token) {
      return res.status(400).json({ error: 'Reset token is missing or expired. Please request a new reset.' });
    }
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(400).json({ error: 'Reset link or code has expired. Please request a new one.' });
    }

    if (decoded.purpose === 'password-reset-code') {
      if (!code) {
        return res.status(400).json({ error: 'Please enter the 6-digit verification code from your email.' });
      }
      const isCodeValid = await bcrypt.compare(String(code).trim(), decoded.codeHash);
      if (!isCodeValid) {
        return res.status(400).json({ error: 'Invalid 6-digit verification code.' });
      }
    } else if (decoded.purpose !== 'password-reset-link') {
      return res.status(400).json({ error: 'Invalid reset token.' });
    }

    const user = await findUserByEmail(decoded.email);
    if (!user) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await saveUserRecord(user);

    return res.json({
      success: true,
      message: 'Your password has been reset successfully. You can now sign in.',
    });
  } catch (err) {
    console.error('Reset Password Error:', err);
    return res.status(500).json({ error: 'Server error resetting password.' });
  }
});

app.post(['/api/auth/google', '/auth/google'], async (req, res) => {
  try {
    const { credential, googleId, email, name, avatar } = req.body;
    let cleanEmail = email ? email.trim().toLowerCase() : '';
    let displayName = name || '';
    let userAvatar = avatar || '';
    let gId = googleId || '';

    if (credential) {
      const clientId = process.env.GOOGLE_CLIENT_ID;
      if (!clientId) {
        return res.status(500).json({ error: 'Google OAuth not configured on server.' });
      }
      try {
        const client = new OAuth2Client(clientId);
        const ticket = await client.verifyIdToken({
          idToken: credential,
          audience: clientId,
        });
        const payload = ticket.getPayload();
        cleanEmail = payload.email.toLowerCase();
        displayName = payload.name || cleanEmail.split('@')[0];
        userAvatar = payload.picture || '';
        gId = payload.sub;
        console.log('[Google Auth] Token verified for:', cleanEmail);
      } catch (verifyErr) {
        console.error('[Google Auth] Token verification failed:', verifyErr.message);
        return res.status(401).json({ error: 'Google token verification failed: ' + verifyErr.message });
      }
    }

    if (!cleanEmail) {
      return res.status(400).json({ error: 'Google authentication payload missing email.' });
    }

    let user = await findUserByEmail(cleanEmail);
    if (!user) {
      const userId = 'usr_g_' + Date.now();
      user = {
        id: userId,
        name: displayName || cleanEmail.split('@')[0],
        email: cleanEmail,
        googleId: gId,
        avatar: userAvatar,
        provider: 'google',
        createdAt: new Date().toISOString(),
      };
      await saveUserRecord(user);
    } else {
      user.googleId = gId || user.googleId;
      user.avatar = userAvatar || user.avatar;
      user.provider = user.provider || 'google';
      await saveUserRecord(user);
    }

    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name },
      JWT_SECRET,
      { expiresIn: '30d' }
    );

    return res.json({
      success: true,
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        avatar: user.avatar,
        provider: user.provider,
      },
    });
  } catch (err) {
    console.error('Google Auth Error:', err);
    return res.status(500).json({ error: 'Server error during Google login' });
  }
});

app.get(['/api/auth/me', '/auth/me'], authUser, async (req, res) => {
  try {
    const user = await findUserById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    let evalCount = 0;
    try {
      const db = await connectDB();
      if (db) {
        evalCount = await Evaluation.countDocuments({ userId: user.id });
      } else {
        const evaluations = loadJSON(EVALUATIONS_FILE);
        evalCount = evaluations.filter(e => e.userId === user.id).length;
      }
    } catch {
      const evaluations = loadJSON(EVALUATIONS_FILE);
      evalCount = evaluations.filter(e => e.userId === user.id).length;
    }

    return res.json({
      success: true,
      user: {
        ...user,
        evalCount,
      },
    });
  } catch (err) {
    console.error('Fetch Profile Error:', err);
    return res.status(500).json({ error: 'Server error fetching user profile' });
  }
});

app.post(['/api/auth/change-password', '/auth/change-password'], authUser, async (req, res) => {
  try {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters long.' });
    }

    const user = await findUserById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    user.password = hashedPassword;
    await saveUserRecord(user);

    return res.json({ success: true, message: 'Password updated successfully!' });
  } catch (err) {
    console.error('Change Password Error:', err);
    return res.status(500).json({ error: 'Server error updating password' });
  }
});

app.get(['/api/user/evaluations', '/user/evaluations'], authUser, async (req, res) => {
  try {
    const queryConditions = [{ userId: req.userId }];
    if (req.userEmail) {
      queryConditions.push({ userEmail: req.userEmail });
    }

    try {
      const db = await connectDB();
      if (db) {
        const evaluations = await Evaluation.find({ $or: queryConditions }, { 'screens.screenshotBase64': 0 })
          .sort({ createdAt: -1, timestamp: -1 })
          .lean();
        return res.json({ success: true, count: evaluations.length, evaluations });
      }
    } catch (e) {
      console.warn('MongoDB evaluation find error, using local fallback:', e.message);
    }
    const evaluations = loadJSON(EVALUATIONS_FILE);
    const userEvals = evaluations
      .filter(e => e.userId === req.userId || (req.userEmail && e.userEmail === req.userEmail))
      .map(e => ({
        ...e,
        screens: Array.isArray(e.screens) ? e.screens.map(s => ({ ...s, screenshotBase64: undefined })) : [],
      }));
    return res.json({ success: true, count: userEvals.length, evaluations: userEvals });
  } catch (err) {
    console.error('User Evaluations Error:', err);
    return res.status(500).json({ error: 'Server error fetching user evaluations' });
  }
});

app.post(['/api/user/evaluations/save', '/user/evaluations/save'], authUser, async (req, res) => {
  try {
    const { targetUrl, mode, screens, aggregate } = req.body;
    if (!Array.isArray(screens) || screens.length === 0) {
      return res.status(400).json({ error: 'No evaluation screens provided' });
    }
    const sanitizedScreens = screens.map(s => ({ ...s, screenshotBase64: undefined }));
    const evalRecord = {
      id: 'eval_' + Date.now(),
      userId: req.userId,
      userEmail: req.userEmail,
      timestamp: new Date().toISOString(),
      targetUrl: targetUrl || 'Uploaded Screenshots',
      mode: mode || 'url',
      screenCount: sanitizedScreens.length,
      overallScore: aggregate?.overallScore || sanitizedScreens[0]?.evaluation?.overallScore || 0,
      finalVerdict: aggregate?.finalVerdict || 'Good',
      productName: aggregate?.productName || 'Evaluated Product',
      productCategory: aggregate?.productCategory || 'General Web App',
      screens: sanitizedScreens,
      aggregate: aggregate || null,
    };
    const db = await connectDB();
    if (db) {
      await Evaluation.create(evalRecord);
    } else {
      const evaluations = loadJSON(EVALUATIONS_FILE);
      evaluations.unshift(evalRecord);
      saveJSON(EVALUATIONS_FILE, evaluations);
    }
    return res.json({ success: true, evaluation: evalRecord });
  } catch (err) {
    console.error('Save User Evaluation Error:', err);
    return res.status(500).json({ error: 'Failed to save evaluation' });
  }
});

// Helper for browser launch (supporting local Dev & Vercel serverless)
const launchBrowser = async () => {
  const puppeteerCore = (await import('puppeteer-core')).default;
  if (process.env.VERCEL) {
    const chromium = (await import('@sparticuz/chromium')).default;
    return await puppeteerCore.launch({
      args: [...chromium.args, '--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
      defaultViewport: chromium.defaultViewport || { width: 1440, height: 900 },
      executablePath: await chromium.executablePath(),
      headless: chromium.headless,
    });
  }

  // Local environments (macOS, Linux, Windows)
  const possiblePaths = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
  ];
  let executablePath = null;
  for (const p of possiblePaths) {
    if (fs.existsSync(p)) {
      executablePath = p;
      break;
    }
  }
  if (!executablePath) {
    try {
      const chromium = (await import('@sparticuz/chromium')).default;
      executablePath = await chromium.executablePath();
    } catch {}
  }
  return await puppeteerCore.launch({
    executablePath,
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-web-security', '--disable-features=IsolateOrigins,site-per-process']
  });
};

// ─── Prompts ──────────────────────────────────────────────────────────────────
const PER_SCREEN_PROMPT = `
You are a world-class UX Researcher and Design Critic (ex-Apple, Google, Airbnb, Stripe).
Evaluate this single screen/page screenshot and return a JSON object with exactly this structure:

{
  "pageTitle": "string — inferred name of this screen",
  "pageRole": "string — what this screen does in the user journey (e.g. Landing, Sign Up, Dashboard, Settings)",
  "firstImpression": { "score": 0-10, "strengths": ["string"], "weaknesses": ["string"] },
  "uiDesign": { "score": 0-10, "criticalIssues": ["string"], "recommendations": ["string"] },
  "uxAudit": { "score": 0-10, "confusingAreas": ["string"], "improvements": ["string"] },
  "accessibility": { "score": 0-10, "issues": ["string"], "fixes": ["string"] },
  "conversion": { "score": 0-10, "ctaEffectiveness": "string", "suggestions": ["string"] },
  "contentSuggestions": { "score": 0-10, "issues": ["string"], "improvements": ["string"] },
  "topPriority": "string — the single most important improvement for this screen",
  "overallScore": 0-100
}

Be brutally honest. Evidence-based. Reference specific UI elements visible in the screenshot, and evaluate against core Laws of UX (Hick's Law, Fitts's Law, Jakob's Law, Miller's Law, Law of Proximity, Von Restorff Effect) and Color Psychology (emotional mood, brand trust, CTA color urgency, and semantic color clarity).
`;

const AGGREGATE_PROMPT = `
You are a world-class UX Director (ex-Apple, Google, Airbnb, Stripe, Linear).
Based on the per-screen evaluations provided, write an aggregate executive summary and return a JSON object:

{
  "productName": "string",
  "productCategory": "string",
  "targetAudience": "string",
  "coreValueProposition": "string",
  "overallScore": 0-100,
  "finalVerdict": "Exceptional" | "Strong" | "Good" | "Average" | "Below Standard" | "Needs Major Redesign",
  "breakdown": { "uiDesign": 0-100, "ux": 0-100, "accessibility": 0-100, "conversion": 0-100, "content": 0-100, "consistency": 0-100, "usability": 0-100 },
  "heuristicsCheck": [
    { "heuristic": "Visibility of system status", "passed": boolean, "notes": "string" },
    { "heuristic": "Match between system and the real world", "passed": boolean, "notes": "string" },
    { "heuristic": "User control and freedom", "passed": boolean, "notes": "string" },
    { "heuristic": "Consistency and standards", "passed": boolean, "notes": "string" },
    { "heuristic": "Error prevention", "passed": boolean, "notes": "string" },
    { "heuristic": "Recognition rather than recall", "passed": boolean, "notes": "string" },
    { "heuristic": "Flexibility and efficiency of use", "passed": boolean, "notes": "string" },
    { "heuristic": "Aesthetic and minimalist design", "passed": boolean, "notes": "string" },
    { "heuristic": "Help users recognize, diagnose, and recover from errors", "passed": boolean, "notes": "string" },
    { "heuristic": "Help and documentation", "passed": boolean, "notes": "string" }
  ],
  "uxLawsCheck": [
    { "law": "Hick's Law (Choice Complexity)", "passed": boolean, "notes": "string" },
    { "law": "Fitts's Law (Target Size & Distance)", "passed": boolean, "notes": "string" },
    { "law": "Jakob's Law (Familiar Conventions)", "passed": boolean, "notes": "string" },
    { "law": "Miller's Law (Information Chunking)", "passed": boolean, "notes": "string" },
    { "law": "Law of Proximity (Visual Grouping)", "passed": boolean, "notes": "string" },
    { "law": "Law of Prägnanz (Simplicity & Clarity)", "passed": boolean, "notes": "string" },
    { "law": "Peak-End Rule (Key Moments & Feedback)", "passed": boolean, "notes": "string" },
    { "law": "Tesler's Law (Complexity Management)", "passed": boolean, "notes": "string" },
    { "law": "Von Restorff Effect (Visual Distinction)", "passed": boolean, "notes": "string" },
    { "law": "Aesthetic-Usability Effect (Visual Polish)", "passed": boolean, "notes": "string" }
  ],
  "colorPsychology": {
    "score": 0-100,
    "dominantMood": "string",
    "emotionalAlignment": "string — how well the color palette aligns with the product category and target audience",
    "ctaContrastNotes": "string — psychological impact of primary CTA, accent, and semantic status colors",
    "recommendations": ["string"]
  },
  "crossScreenIssues": ["string"],
  "consistencyNotes": "string",
  "prioritizedRoadmap": {
    "critical": [{ "problem": "string", "affectedScreens": ["string"], "suggestedSolution": "string", "effort": "Low|Medium|High" }],
    "important": [{ "problem": "string", "affectedScreens": ["string"], "suggestedSolution": "string", "effort": "Low|Medium|High" }],
    "enhancements": [{ "problem": "string", "affectedScreens": ["string"], "suggestedSolution": "string", "effort": "Low|Medium|High" }]
  },
  "seniorDesignerAdvice": "string"
}
`;

// ─── Helpers ──────────────────────────────────────────────────────────────────
const isFigmaUrl = (u) => u && /figma\.com\/(proto|file|design)\//.test(u);
const toBase64 = (filepath) => Buffer.from(fs.readFileSync(filepath)).toString('base64');

async function evaluateScreen(base64Image, retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const response = await getOpenAI().chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: PER_SCREEN_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Evaluate this screen.' },
              { type: 'image_url', image_url: { url: `data:image/png;base64,${base64Image}` } }
            ]
          }
        ],
        response_format: { type: 'json_object' },
        max_tokens: 1500
      });
      return JSON.parse(response.choices[0].message.content);
    } catch (err) {
      if (i === retries) throw err;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
}

async function saveUploadedImage(file, index) {
  const ext = path.extname(file.originalname) || '.png';
  const filename = `upload-${index}-${Date.now()}${ext}`;
  const filepath = path.join(screenshotsDir, filename);
  fs.copyFileSync(file.path, filepath);
  try { fs.unlinkSync(file.path); } catch {}
  const base64 = toBase64(filepath);
  return { filepath, filename, base64 };
}

async function screenshotUrl(page, url, label) {
  const filename = `screen-${label}-${Date.now()}.png`;
  const filepath = path.join(screenshotsDir, filename);
  await page.goto(url, { waitUntil: 'networkidle2', timeout: 40000 });
  await new Promise(r => setTimeout(r, 1500));
  await page.screenshot({ path: filepath, fullPage: false });
  const base64 = toBase64(filepath);
  return { filepath, filename, base64, url };
}

// ─── Multer ───────────────────────────────────────────────────────────────────
const upload = multer({
  dest: uploadsDir,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = /\.(png|jpg|jpeg|webp|gif)$/i;
    if (allowed.test(file.originalname)) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

// ─── SMTP Transporter ─────────────────────────────────────────────────────────
const smtpTransporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'IN10.FASTWEBHOST.COM',
  port: parseInt(process.env.SMTP_PORT || '465'),
  secure: true, // SSL
  auth: {
    user: process.env.SMTP_USER || 'hello@ratemyux.com',
    pass: process.env.SMTP_PASS,
  },
  authMethod: 'LOGIN',
  tls: {
    rejectUnauthorized: false,
  },
});

// ─── Contact form endpoint ───────────────────────────────────────────────────
app.post(['/api/contact', '/contact'], async (req, res) => {
  try {
    const { name, email, subject, message } = req.body;

    if (!name || !email || !subject || !message) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    // Save contact record (MongoDB with JSON fallback)
    const contactRecord = {
      id: 'contact_' + Date.now(),
      timestamp: new Date().toISOString(),
      name,
      email,
      subject,
      message,
    };

    try {
      const db = await connectDB();
      if (db) {
        await Contact.create(contactRecord);
      } else {
        const contacts = loadJSON(CONTACTS_FILE);
        contacts.unshift(contactRecord);
        saveJSON(CONTACTS_FILE, contacts);
      }
    } catch (dbErr) {
      console.error('Failed to save contact to DB:', dbErr);
      const contacts = loadJSON(CONTACTS_FILE);
      contacts.unshift(contactRecord);
      saveJSON(CONTACTS_FILE, contacts);
    }

    await smtpTransporter.sendMail({
      from: `"Rate My UX Contact" <${process.env.SMTP_USER || 'hello@ratemyux.com'}>`,
      replyTo: email,
      to: 'hello@ratemyux.com',
      subject: `[Contact Form] ${subject}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #6c5ce7;">New Contact Form Submission</h2>
          <hr style="border: 1px solid #eee;" />
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Email:</strong> <a href="mailto:${email}">${email}</a></p>
          <p><strong>Subject:</strong> ${subject}</p>
          <hr style="border: 1px solid #eee;" />
          <h3>Message:</h3>
          <p style="white-space: pre-wrap;">${message}</p>
          <hr style="border: 1px solid #eee;" />
          <p style="color: #999; font-size: 12px;">Sent from Rate My UX Contact Form — ratemyux.com</p>
        </div>
      `,
    });

    res.json({ success: true, message: 'Email sent successfully.' });
  } catch (error) {
    console.error('Contact email error:', error);
    // If SMTP fails, still save inquiry so admin can view it!
    const contactRecord = {
      id: 'contact_' + Date.now(),
      timestamp: new Date().toISOString(),
      name: req.body?.name || 'Anonymous',
      email: req.body?.email || 'Unknown',
      subject: req.body?.subject || 'Contact Inquiry',
      message: req.body?.message || '',
    };
    const contacts = loadJSON(CONTACTS_FILE);
    if (!contacts.some(c => c.id === contactRecord.id)) {
      contacts.unshift(contactRecord);
      saveJSON(CONTACTS_FILE, contacts);
    }
    res.json({ success: true, message: 'Inquiry received and saved.' });
  }
});

// ─── Health check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'ok', message: 'AI UX Expert backend is running.' });
});

// ─── Main evaluate endpoint ───────────────────────────────────────────────────
app.post(['/api/evaluate', '/evaluate'], upload.array('images', 20), async (req, res) => {
  const { url, maxScreens = 6 } = req.body;
  const uploadedFiles = req.files || [];
  let browser;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');

  const send = (type, data) => res.write(`data: ${JSON.stringify({ type, ...data })}\n\n`);

  const filePaths = [];
  const cleanup = () => filePaths.forEach(fp => { try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch {} });

  try {
    if (!url && uploadedFiles.length === 0) {
      send('error', { message: 'Please provide a URL or upload at least one design image.' });
      return res.end();
    }

    if (!process.env.OPENAI_API_KEY) {
      send('error', { message: 'OPENAI_API_KEY is missing in .env' });
      return res.end();
    }

    const userPayload = getUserFromReq(req);
    const userPlan = userPayload?.plan || 'free';
    const planMaxScreens = userPlan === 'team' ? 50 : userPlan === 'pro' ? 10 : 3;

    // Enforce uploaded image count against user plan
    if (uploadedFiles.length > planMaxScreens) {
      send('error', {
        message: `⚠️ Free Plan Limit Exceeded: You provided ${uploadedFiles.length} screens. The Free Plan allows up to ${planMaxScreens} screens per evaluation. Please select up to ${planMaxScreens} screens or upgrade to Pro.`
      });
      return res.end();
    }

    const screensData = [];

    // ── PATH A: Uploaded images ─────────────────────────────────────────────
    if (uploadedFiles.length > 0) {
      send('status', { message: `Processing ${uploadedFiles.length} uploaded image(s) (Free Plan limit: ${planMaxScreens})...` });
      send('total', { total: uploadedFiles.length });

      for (let i = 0; i < uploadedFiles.length; i++) {
        const file = uploadedFiles[i];
        const label = file.originalname.replace(/\.[^.]+$/, '') || `Screen ${i + 1}`;
        send('progress', { current: i + 1, total: uploadedFiles.length, screenName: label, url: label });

        const { filepath, filename, base64 } = await saveUploadedImage(file, i);
        filePaths.push(filepath);
        send('screenshot_preview', { screenshotBase64: `data:image/png;base64,${base64}` });

        send('status', { message: `Analyzing: ${label} (${i + 1}/${uploadedFiles.length})` });
        const evaluation = await evaluateScreen(base64);

        const screenData = {
          index: i + 1, url: label, title: label || evaluation.pageTitle,
          screenshotUrl: `http://localhost:${port}/screenshots/${filename}`,
          screenshotBase64: `data:image/png;base64,${base64}`,
          evaluation,
        };
        screensData.push(screenData);
        send('screen', screenData);
      }
    }

    // ── PATH B: Figma URL ────────────────────────────────────────────────────
    else if (isFigmaUrl(url)) {
      const isProto = /figma\.com\/proto\//.test(url);
      send('status', { message: `Figma ${isProto ? 'prototype' : 'design'} detected — extracting frame...` });
      send('total', { total: 1 });
      send('progress', { current: 1, total: 1, screenName: 'Figma Design', url });

      let screenshotResult = null;
      let figmaTitle = 'Figma Design';

      // Strategy 1: Fast, High-Fidelity direct Figma oEmbed extraction
      try {
        send('status', { message: 'Fetching Figma design metadata & frame...' });
        const oembedApiUrl = `https://www.figma.com/api/oembed?url=${encodeURIComponent(url)}`;
        const oembedRes = await fetch(oembedApiUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            'Accept': 'application/json'
          }
        });
        if (oembedRes.ok) {
          const oembedData = await oembedRes.json();
          if (oembedData.title) figmaTitle = oembedData.title;
          if (oembedData.thumbnail_url) {
            send('status', { message: `Extracting high-resolution frame: "${figmaTitle}"...` });
            const imgRes = await fetch(oembedData.thumbnail_url);
            if (imgRes.ok) {
              const arrayBuffer = await imgRes.arrayBuffer();
              const imgBuffer = Buffer.from(arrayBuffer);
              const filename = `figma-${Date.now()}.png`;
              const filepath = path.join(screenshotsDir, filename);
              try { fs.writeFileSync(filepath, imgBuffer); } catch {}
              const base64 = imgBuffer.toString('base64');
              screenshotResult = { filepath, filename, base64, url };
              filePaths.push(filepath);
              send('screenshot_preview', { screenshotBase64: `data:image/png;base64,${base64}` });
            }
          }
        }
      } catch (oembedErr) {
        console.warn('Figma oEmbed extraction failed, trying browser render:', oembedErr.message);
      }

      // Strategy 2: Headless Browser Fallback
      if (!screenshotResult) {
        try {
          send('status', { message: 'Rendering Figma design canvas via browser...' });
          browser = await launchBrowser();
          const page = await browser.newPage();
          await page.setViewport({ width: 1440, height: 900 });
          await page.setUserAgent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36');

          const embedUrl = `https://www.figma.com/embed?embed_host=share&url=${encodeURIComponent(url)}`;
          await page.goto(embedUrl, { waitUntil: 'domcontentloaded', timeout: 50000 });
          await new Promise(r => setTimeout(r, 8000));

          const filename = `figma-${Date.now()}.png`;
          const filepath = path.join(screenshotsDir, filename);
          await page.screenshot({ path: filepath, fullPage: false });
          const base64 = toBase64(filepath);
          screenshotResult = { filepath, filename, base64, url };
          filePaths.push(filepath);
          send('screenshot_preview', { screenshotBase64: `data:image/png;base64,${base64}` });
        } catch (figmaErr) {
          if (browser) { try { await browser.close(); } catch {} browser = null; }
          send('error', {
            message: `❌ Unable to access Figma design: ${figmaErr.message}\n\n` +
              `✅ Easy Fixes:\n` +
              `1. In Figma, click "Share" (top right) and ensure "Anyone with the link" is set to "Can view".\n` +
              `2. Or export your Figma frames (PNG/JPG) and drag-and-drop them into the "Upload Images" tab for an instant high-res audit.`
          });
          return res.end();
        } finally {
          if (browser) { try { await browser.close(); } catch {} browser = null; }
        }
      }

      send('status', { message: `Analyzing "${figmaTitle}" with Vision AI...` });
      const evaluation = await evaluateScreen(screenshotResult.base64);
      const screenData = {
        index: 1, url, title: figmaTitle,
        screenshotUrl: `http://localhost:${port}/screenshots/${screenshotResult.filename}`,
        screenshotBase64: `data:image/png;base64,${screenshotResult.base64}`,
        evaluation,
      };
      screensData.push(screenData);
      send('screen', screenData);
    }

    // ── PATH C: Regular URL ─────────────────────────────────────────────────
    else {
      send('status', { message: 'Launching browser...' });
      browser = await launchBrowser();
      const page = await browser.newPage();
      await page.setViewport({ width: 1440, height: 900 });

      send('status', { message: `Navigating to ${url}...` });
      await page.goto(url, { waitUntil: 'networkidle2', timeout: 35000 });
      const pageTitle = await page.title();
      const baseUrl = new URL(url).origin;

      send('status', { message: 'Discovering screens...' });
      const links = await page.evaluate((base) => {
        return Array.from(document.querySelectorAll('a[href]')).reduce((acc, a) => {
          try {
            const href = new URL(a.href, base).href;
            if (href.startsWith(base) && !acc.find(l => l.href === href) && !href.includes('#') && !href.match(/\.(pdf|zip|png|jpg|svg)$/i))
              acc.push({ href, text: a.innerText.trim().slice(0, 40) || href });
          } catch {}
          return acc;
        }, []);
      }, baseUrl);

      const requestedMax = Math.min(parseInt(maxScreens) || planMaxScreens, planMaxScreens);
      const allDiscovered = [{ href: url, text: pageTitle || 'Home' }, ...links.filter(l => l.href !== url)];
      const screensToVisit = allDiscovered.slice(0, requestedMax);
      if (allDiscovered.length > planMaxScreens && userPlan === 'free') {
        send('status', { message: `ℹ️ Discovered ${allDiscovered.length} pages. Free Tier evaluates the top ${planMaxScreens} screens (Upgrade to Pro for up to 10).` });
      } else {
        send('status', { message: `Found ${screensToVisit.length} screen(s). Evaluating...` });
      }
      send('total', { total: screensToVisit.length });

      for (let i = 0; i < screensToVisit.length; i++) {
        const screen = screensToVisit[i];
        send('progress', { current: i + 1, total: screensToVisit.length, screenName: screen.text, url: screen.href });
        try {
          const result = await screenshotUrl(page, screen.href, i);
          filePaths.push(result.filepath);
          send('screenshot_preview', { screenshotBase64: `data:image/png;base64,${result.base64}` });
          send('status', { message: `Analyzing screen ${i + 1}/${screensToVisit.length}: ${screen.text}...` });
          const evaluation = await evaluateScreen(result.base64);
          const screenData = {
            index: i + 1, url: result.url, title: screen.text || evaluation.pageTitle,
            screenshotUrl: `http://localhost:${port}/screenshots/${result.filename}`,
            screenshotBase64: `data:image/png;base64,${result.base64}`,
            evaluation,
          };
          screensData.push(screenData);
          send('screen', screenData);
        } catch (err) {
          send('screenError', { index: i + 1, url: screen.href, message: err.message });
        }
      }

      await browser.close(); browser = null;
    }

    // ── Aggregate ───────────────────────────────────────────────────────────
    let finalAggregate = null;
    if (screensData.length > 0) {
      send('status', { message: 'Generating aggregate report...' });
      const summaryInput = screensData.map(s => `Screen ${s.index} - "${s.title}":\n${JSON.stringify(s.evaluation, null, 2)}`).join('\n\n---\n\n');
      const aggResponse = await getOpenAI().chat.completions.create({
        model: 'gpt-4o',
        messages: [
          { role: 'system', content: AGGREGATE_PROMPT },
          { role: 'user', content: `Per-screen evaluations:\n\n${summaryInput}` }
        ],
        response_format: { type: 'json_object' },
        max_tokens: 2000
      });
      finalAggregate = JSON.parse(aggResponse.choices[0].message.content);
      send('aggregate', { aggregate: finalAggregate });
    }

    // Persist evaluation record (MongoDB with JSON fallback)
    let savedEvalId = null;
    try {
      const userPayload = getUserFromReq(req);
      const evalRecord = {
        id: 'eval_' + Date.now(),
        userId: userPayload ? userPayload.id : null,
        userEmail: userPayload && userPayload.email ? userPayload.email.toLowerCase().trim() : null,
        timestamp: new Date().toISOString(),
        targetUrl: url || 'Uploaded Screenshots',
        mode: url ? 'url' : 'upload',
        screenCount: screensData.length,
        overallScore: finalAggregate?.overallScore || (screensData[0]?.evaluation?.overallScore || 0),
        finalVerdict: finalAggregate?.finalVerdict || 'Good',
        productName: finalAggregate?.productName || 'Evaluated Product',
        productCategory: finalAggregate?.productCategory || 'General Web App',
        screens: screensData,
        aggregate: finalAggregate,
      };
      if (Buffer.byteLength(JSON.stringify(evalRecord), 'utf8') > 4 * 1024 * 1024) {
        evalRecord.screens = screensData.map(s => ({ ...s, screenshotBase64: undefined }));
      }

      const db = await connectDB();
      if (db) {
        await Evaluation.create(evalRecord);
      } else {
        const evaluations = loadJSON(EVALUATIONS_FILE);
        evaluations.unshift(evalRecord);
        saveJSON(EVALUATIONS_FILE, evaluations);
      }
      savedEvalId = evalRecord.id;
    } catch (saveErr) {
      console.error('Failed to persist evaluation record:', saveErr);
      try {
        const userPayload = getUserFromReq(req);
        const evalRecord = {
          id: 'eval_' + Date.now(),
          userId: userPayload ? userPayload.id : null,
          userEmail: userPayload && userPayload.email ? userPayload.email.toLowerCase().trim() : null,
          timestamp: new Date().toISOString(),
          targetUrl: url || 'Uploaded Screenshots',
          mode: url ? 'url' : 'upload',
          screenCount: screensData.length,
          overallScore: finalAggregate?.overallScore || (screensData[0]?.evaluation?.overallScore || 0),
          finalVerdict: finalAggregate?.finalVerdict || 'Good',
          productName: finalAggregate?.productName || 'Evaluated Product',
          productCategory: finalAggregate?.productCategory || 'General Web App',
          screens: screensData,
          aggregate: finalAggregate,
        };
        const evaluations = loadJSON(EVALUATIONS_FILE);
        evaluations.unshift(evalRecord);
        saveJSON(EVALUATIONS_FILE, evaluations);
      } catch {}
    }

    setTimeout(() => cleanup(), 300000);
    send('done', { message: 'Evaluation complete!', evaluationId: savedEvalId });
    res.end();

  } catch (error) {
    console.error('Evaluation Error:', error);
    if (browser) { try { await browser.close(); } catch {} }
    cleanup();
    send('error', { message: error.message || 'Evaluation failed.' });
    res.end();
  }
});

// ─── Shareable Public Report & Email Summary Endpoints ────────────────────────
app.get(['/api/evaluations/public/:id', '/evaluations/public/:id'], async (req, res) => {
  try {
    const evalId = req.params.id;
    let record = null;
    try {
      const db = await connectDB();
      if (db) {
        record = await Evaluation.findOne({ id: evalId }, { userId: 0, userEmail: 0, 'screens.screenshotBase64': 0 }).lean();
      }
    } catch (err) {
      console.warn('Public report DB error:', err.message);
    }

    if (!record) {
      const evaluations = loadJSON(EVALUATIONS_FILE);
      const found = evaluations.find(e => e.id === evalId);
      if (found) {
        record = {
          ...found,
          userId: undefined,
          userEmail: undefined,
          screens: Array.isArray(found.screens) ? found.screens.map(s => ({ ...s, screenshotBase64: undefined })) : [],
        };
      }
    }

    if (!record) {
      return res.status(404).json({ error: 'Audit report not found.' });
    }
    return res.json({ success: true, evaluation: record });
  } catch (err) {
    console.error('Public Report Fetch Error:', err);
    return res.status(500).json({ error: 'Failed to load public report.' });
  }
});

app.post(['/api/user/evaluations/email', '/user/evaluations/email'], authUser, async (req, res) => {
  try {
    const { evaluationId, productName, targetUrl, overallScore, finalVerdict, seniorDesignerAdvice } = req.body;
    const toEmail = req.userEmail;
    if (!toEmail) {
      return res.status(400).json({ error: 'No email address associated with your account.' });
    }

    const origin = req.headers.origin || 'https://www.ratemyux.com';
    const reportUrl = evaluationId ? `${origin}/report/${evaluationId}` : `${origin}/dashboard`;

    await smtpTransporter.sendMail({
      from: `"Rate My UX" <${process.env.SMTP_USER || 'hello@ratemyux.com'}>`,
      to: toEmail,
      subject: `Your UX Audit Report: ${productName || targetUrl || 'Evaluation'} (${overallScore || 0}/100)`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;color:#0f172a;">
          <h2 style="margin:0 0 8px;color:#6c5ce7;">Your Rate My UX Audit Summary</h2>
          <p style="font-size:14px;color:#475569;margin:0 0 18px;">
            Here are the headline results for <strong>${productName || targetUrl || 'your design'}</strong>:
          </p>
          <div style="padding:16px;background:#f8fafc;border-radius:10px;border:1px solid #e2e8f0;margin-bottom:18px;text-align:center;">
            <div style="font-size:32px;font-weight:800;color:#6c5ce7;">${overallScore || 0} / 100</div>
            <div style="font-size:13px;font-weight:700;color:#0f172a;margin-top:4px;">Verdict: ${finalVerdict || 'Good'}</div>
          </div>
          ${seniorDesignerAdvice ? `<p style="font-size:14px;line-height:1.6;color:#334155;font-style:italic;background:#f1f5f9;padding:12px 16px;border-radius:8px;">"${seniorDesignerAdvice}"</p>` : ''}
          <div style="text-align:center;margin:24px 0;">
            <a href="${reportUrl}" style="display:inline-block;padding:12px 24px;background:#6c5ce7;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;font-size:14px;">
              View Full Interactive Report →
            </a>
          </div>
          <p style="font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:14px;">
            Need help fixing the UX issues found in your audit? Visit <a href="https://devdesigns.net" style="color:#6c5ce7;font-weight:600;">DevDesigns.net</a>.
          </p>
        </div>
      `,
    });

    return res.json({ success: true, message: `Report summary sent to ${toEmail}` });
  } catch (err) {
    console.error('Email Report Error:', err);
    return res.status(500).json({ error: 'Unable to send report email right now.' });
  }
});

// ─── Admin Endpoints ────────────────────────────────────────────────────────
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Majid5426!@#';

const authAdmin = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.split(' ')[1];
  const customHeader = req.headers['x-admin-token'];
  if (token === 'admin-authenticated-token' || customHeader === 'admin-authenticated-token') {
    return next();
  }
  return res.status(401).json({ error: 'Unauthorized: Invalid Admin Token' });
};

app.post(['/api/admin/login', '/admin/login'], (req, res) => {
  const { password } = req.body;
  if (password === ADMIN_PASSWORD) {
    return res.json({ success: true, token: 'admin-authenticated-token' });
  }
  return res.status(401).json({ error: 'Incorrect admin password' });
});

app.get(['/api/admin/evaluations', '/admin/evaluations'], authAdmin, async (req, res) => {
  try {
    const db = await connectDB();
    if (db) {
      const evaluations = await Evaluation.find({}, { 'screens.screenshotBase64': 0 }).sort({ createdAt: -1 }).lean();
      return res.json({ success: true, count: evaluations.length, evaluations });
    }
  } catch (err) {
    console.error('MongoDB evaluations fetch error:', err);
  }
  const evaluations = loadJSON(EVALUATIONS_FILE).map(e => ({
    ...e,
    screens: Array.isArray(e.screens) ? e.screens.map(s => ({ ...s, screenshotBase64: undefined })) : [],
  }));
  res.json({ success: true, count: evaluations.length, evaluations });
});

app.get(['/api/admin/contacts', '/admin/contacts'], authAdmin, async (req, res) => {
  try {
    const db = await connectDB();
    if (db) {
      const contacts = await Contact.find().sort({ createdAt: -1 }).lean();
      return res.json({ success: true, count: contacts.length, contacts });
    }
  } catch (err) {
    console.error('MongoDB contacts fetch error:', err);
  }
  const contacts = loadJSON(CONTACTS_FILE);
  res.json({ success: true, count: contacts.length, contacts });
});

app.delete(['/api/admin/evaluations/:id', '/admin/evaluations/:id'], authAdmin, async (req, res) => {
  try {
    const db = await connectDB();
    if (db) {
      await Evaluation.deleteOne({ id: req.params.id });
    }
  } catch (err) {
    console.error('MongoDB evaluation delete error:', err);
  }
  let evaluations = loadJSON(EVALUATIONS_FILE);
  evaluations = evaluations.filter(e => e.id !== req.params.id);
  saveJSON(EVALUATIONS_FILE, evaluations);
  res.json({ success: true, message: 'Evaluation deleted' });
});

app.delete(['/api/admin/contacts/:id', '/admin/contacts/:id'], authAdmin, async (req, res) => {
  try {
    const db = await connectDB();
    if (db) {
      await Contact.deleteOne({ id: req.params.id });
    }
  } catch (err) {
    console.error('MongoDB contact delete error:', err);
  }
  let contacts = loadJSON(CONTACTS_FILE);
  contacts = contacts.filter(c => c.id !== req.params.id);
  saveJSON(CONTACTS_FILE, contacts);
  res.json({ success: true, message: 'Contact deleted' });
});

app.get(['/api/admin/users', '/admin/users'], authAdmin, async (req, res) => {
  try {
    let usersList = [];
    try {
      const db = await connectDB();
      if (db) {
        usersList = await User.find().select('-password').sort({ createdAt: -1 }).lean();
      }
    } catch (err) {
      console.warn('MongoDB users fetch error:', err);
    }
    if (!usersList || usersList.length === 0) {
      usersList = loadJSON(USERS_FILE).map(({ password, ...u }) => u);
    }
    const evaluations = loadJSON(EVALUATIONS_FILE);
    const usersWithCounts = usersList.map((u) => {
      const evalCount = evaluations.filter(e => e.userId === u.id).length;
      return { ...u, evalCount };
    });
    return res.json({ success: true, count: usersWithCounts.length, users: usersWithCounts });
  } catch (err) {
    console.error('Admin users error:', err);
    const usersList = loadJSON(USERS_FILE).map(({ password, ...u }) => u);
    return res.json({ success: true, count: usersList.length, users: usersList });
  }
});

app.delete(['/api/admin/users/:id', '/admin/users/:id'], authAdmin, async (req, res) => {
  try {
    try {
      const db = await connectDB();
      if (db) {
        await User.deleteOne({ id: req.params.id });
      }
    } catch (err) {
      console.error('MongoDB user delete error:', err);
    }
    let users = loadJSON(USERS_FILE);
    users = users.filter(u => u.id !== req.params.id);
    saveJSON(USERS_FILE, users);
    res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    res.status(500).json({ error: 'Failed to delete user' });
  }
});

// ─── Report Feedback Endpoints ────────────────────────────────────────────────
app.post(['/api/feedback', '/feedback'], async (req, res) => {
  try {
    const { rating, comment, tags, targetUrl, productName, overallScore } = req.body;
    const numericRating = Number(rating);
    if (!numericRating || numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
    }
    if (!comment || String(comment).trim().length < 3) {
      return res.status(400).json({ error: 'Please share a brief comment about your report.' });
    }

    const userPayload = getUserFromReq(req);
    const feedbackRecord = {
      id: 'fb_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      userId: userPayload?.id || null,
      userEmail: userPayload?.email ? userPayload.email.toLowerCase().trim() : null,
      userName: userPayload?.name || 'Guest',
      targetUrl: targetUrl || '',
      productName: productName || 'UX Evaluation',
      overallScore: Number(overallScore) || 0,
      rating: numericRating,
      tags: Array.isArray(tags) ? tags : [],
      comment: String(comment).trim(),
      timestamp: new Date().toISOString(),
    };

    try {
      const db = await connectDB();
      if (db) {
        await Feedback.create(feedbackRecord);
        return res.json({ success: true, feedback: feedbackRecord });
      }
    } catch (err) {
      console.warn('MongoDB feedback save error, using local fallback:', err.message);
    }

    const list = loadJSON(FEEDBACK_FILE);
    list.unshift(feedbackRecord);
    saveJSON(FEEDBACK_FILE, list);
    return res.json({ success: true, feedback: feedbackRecord });
  } catch (err) {
    console.error('Feedback Submit Error:', err);
    return res.status(500).json({ error: 'Failed to save feedback.' });
  }
});

app.get(['/api/admin/feedback', '/admin/feedback'], authAdmin, async (req, res) => {
  try {
    const db = await connectDB();
    if (db) {
      const feedback = await Feedback.find().sort({ createdAt: -1 }).lean();
      return res.json({ success: true, count: feedback.length, feedback });
    }
  } catch (err) {
    console.error('MongoDB feedback fetch error:', err);
  }
  const feedback = loadJSON(FEEDBACK_FILE);
  return res.json({ success: true, count: feedback.length, feedback });
});

app.delete(['/api/admin/feedback/:id', '/admin/feedback/:id'], authAdmin, async (req, res) => {
  try {
    try {
      const db = await connectDB();
      if (db) {
        await Feedback.deleteOne({ id: req.params.id });
      }
    } catch (err) {
      console.error('MongoDB feedback delete error:', err);
    }
    let list = loadJSON(FEEDBACK_FILE);
    list = list.filter(f => f.id !== req.params.id);
    saveJSON(FEEDBACK_FILE, list);
    return res.json({ success: true, message: 'Feedback deleted' });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete feedback' });
  }
});

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`AI UX Expert backend running at http://localhost:${port}`);
  });
}

export default app;

