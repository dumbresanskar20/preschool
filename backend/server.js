require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const path     = require('path');
const https    = require('https');
const connectDB = require('./config/db');

// Connect to MongoDB
connectDB();

const app = express();

// ─── Middleware ───────────────────────────────────────────────
app.use(cors({
  origin: '*', // Allow all origins
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-token']
}));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

// ─── Serve Frontend Static Files ─────────────────────────────
app.use(express.static(path.join(__dirname, '../frontend')));
// Serve uploaded images via /uploads/ (legacy + admin panel path)
app.use('/uploads', express.static(path.join(__dirname, '../frontend/uploads')));
// Also serve via /assets/uploads/ for the new assets folder structure
app.use('/assets/uploads', express.static(path.join(__dirname, '../frontend/assets/uploads')));

// ─── API Routes ───────────────────────────────────────────────
// Fast lightweight ping route for Render keep-alive / frontend wakeup
app.get('/api/ping', (req, res) => {
  res.status(200).json({ success: true, message: 'pong', timestamp: new Date() });
});

app.use('/api/auth',         require('./routes/auth'));
app.use('/api/registration', require('./routes/registration'));
app.use('/api/review',       require('./routes/review'));
app.use('/api/reviews',      require('./routes/review'));
app.use('/api/program',      require('./routes/program'));
app.use('/api/announcement', require('./routes/announcement'));
app.use('/api/content',      require('./routes/content'));
app.use('/api/contact',      require('./routes/contact'));
app.use('/api/gallery',      require('./routes/gallery'));
app.use('/api/instagram',    require('./routes/instagram'));
app.use('/api/upload',       require('./routes/upload'));

// ─── Admin Panel Route ────────────────────────────────────────
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/admin.html'));
});

// ─── Catch-all: serve frontend index ─────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// ─── Error Handler ────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ success: false, message: 'Internal Server Error.' });
});

// ─── Self-Ping (Render Keep-Alive) ────────────────────────────
function startSelfPing() {
  const pingUrl = 'https://preschool-u3e0.onrender.com/api/ping';
  console.log(`📡 Self-ping active: Keeping Render server awake at ${pingUrl}`);
  
  setInterval(() => {
    https.get(pingUrl, (res) => {
      console.log(`📡 Self-ping response status: ${res.statusCode}`);
    }).on('error', (err) => {
      console.error('❌ Self-ping failed:', err.message);
    });
  }, 10 * 60 * 1000); // Ping every 10 minutes
}

// ─── Start Server ─────────────────────────────────────────────
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🔑 Admin panel  → http://localhost:${PORT}/admin`);
  
  // Check for email credentials
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    console.warn('⚠️ WARNING: EMAIL_USER or EMAIL_PASS is not defined in environment variables!');
  } else {
    console.log('📧 Email service is configured and ready.');
  }

  // Start self-pinging to prevent Render free tier spin-down when on Render/Production
  if (process.env.RENDER || process.env.NODE_ENV === 'production') {
    startSelfPing();
  } else {
    console.log('📡 Self-ping inactive: Not running in production or Render environment.');
  }
});
