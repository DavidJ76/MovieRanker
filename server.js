require('dotenv').config();

const express = require('express');
const path = require('path');
const session = require('express-session');

// All MySQL access belongs in repositories. This module also owns the
// MySQL-backed session store and the database connection health check.
const databaseRepository = require('./repositories/databaseRepository');

const authRoutes = require('./routes/auth');
const ratingsRoutes = require('./routes/ratings');
const moviesRoutes = require('./routes/movies');
const profileRoutes = require('./routes/profile');
const recommendationsRoutes = require('./routes/recommendations');
const tmdbRoutes = require('./routes/tmdb');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Keep the same session settings and MySQL store used before this refactor.
const sessionStore = databaseRepository.createSessionStore(session);
app.use(session({
  name: 'movieranker.sid',
  secret: process.env.SESSION_SECRET,
  store: sessionStore,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24,
  },
}));

// Authentication: POST /api/register, /api/login, /api/logout; GET /api/me.
app.use('/api', authRoutes);

// Keep rating-specific routes first; the generic /:id movie route comes next.
app.use('/api/movies', ratingsRoutes);
// GET /api/movies?search=...&sort=... and GET /api/movies/:id.
// Route -> movieService -> movieRepository -> MySQL.
app.use('/api/movies', moviesRoutes);

app.use('/api/profile', profileRoutes);
app.use('/api/recommendations', recommendationsRoutes);
app.use('/api/tmdb', tmdbRoutes);

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/hello', (req, res) => {
  res.json({ message: 'MovieRanker server is working!' });
});

app.get('/api/health', async (req, res) => {
  try {
    await databaseRepository.checkConnection();
    res.json({ server: 'working', database: 'connected' });
  } catch (error) {
    console.error('Database error:', error);
    res.status(500).json({ server: 'working', database: 'disconnected' });
  }
});

// Keep the existing unknown-API and error responses.
app.use('/api', (req, res) => {
  console.log('API route not found:', req.method, req.originalUrl);
  res.status(404).json({ error: 'API endpoint not found' });
});

app.use((error, req, res, next) => {
  console.error('Server error:', error);
  res.status(error.status || 500).json({
    error: error.status === 400 ? 'Invalid request data.' : 'Internal server error.',
  });
});

async function startServer() {
  try {
    await databaseRepository.checkConnection();
    await sessionStore.onReady();

    console.log('Connected to MySQL successfully!');
    app.listen(PORT, () => {
      console.log(`MovieRanker running at http://localhost:${PORT}`);
      console.log('Authentication, movies, ratings, profile, and AI routes loaded.');
    });
  } catch (error) {
    console.error('Server startup failed:', error.message);
    process.exit(1);
  }
}

startServer();
