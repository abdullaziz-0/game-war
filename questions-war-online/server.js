/**
 * Questions War - Server (prototype)
 * Express + Socket.io with optional MongoDB or local JSON (lowdb) fallback.
 */

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const { Low, JSONFile } = require('lowdb');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change_this_secret';

const DATA_DIR = path.join(__dirname, 'data');
const QUESTIONS_FILE = path.join(DATA_DIR, 'questions.json');
const CARDS_FILE = path.join(DATA_DIR, 'cards.json');
const LOCAL_DB_FILE = path.join(DATA_DIR, 'db_local.json');

let dbClient = null;
let mongoDB = null;
let useMongo = false;

const adapter = new JSONFile(LOCAL_DB_FILE);
const lowdb = new Low(adapter);

const questions = JSON.parse(fs.readFileSync(QUESTIONS_FILE, 'utf8'));
const cards = JSON.parse(fs.readFileSync(CARDS_FILE, 'utf8'));

async function initLocalDb(){
  await lowdb.read();
  lowdb.data = lowdb.data || { users: [], used_questions: [], sessions: [] };
  await lowdb.write();
}

async function tryMongo() {
  const uri = process.env.MONGO_URI || null;
  if (!uri) return;
  try {
    dbClient = new MongoClient(uri);
    await dbClient.connect();
    mongoDB = dbClient.db(process.env.MONGO_DB_NAME || 'questions_war');
    useMongo = true;
    console.log('Using MongoDB');
  } catch (err) {
    console.warn('MongoDB connection failed, falling back to local JSON. Error:', err.message);
    useMongo = false;
  }
}

async function addUserLocal(user) {
  await lowdb.read();
  lowdb.data.users.push(user);
  await lowdb.write();
}
async function findUserLocalByUsername(username) {
  await lowdb.read();
  return lowdb.data.users.find(u => u.username === username);
}
async function markQuestionUsedForHostLocal(hostId, questionId) {
  await lowdb.read();
  lowdb.data.used_questions.push({ hostId, questionId, ts: Date.now() });
  await lowdb.write();
}
async function getUsedQuestionsForHostLocal(hostId) {
  await lowdb.read();
  return lowdb.data.used_questions.filter(u => u.hostId === hostId).map(u => u.questionId);
}

app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username/password required' });
  if (useMongo) {
    const exists = await mongoDB.collection('users').findOne({ username });
    if (exists) return res.status(400).json({ error: 'user exists' });
    const hash = await bcrypt.hash(password, 10);
    const result = await mongoDB.collection('users').insertOne({ username, password: hash });
    const user = { id: result.insertedId.toString(), username };
    const token = jwt.sign(user, JWT_SECRET);
    return res.json({ token, user });
  } else {
    await initLocalDb();
    const exists = await findUserLocalByUsername(username);
    if (exists) return res.status(400).json({ error: 'user exists' });
    const hash = await bcrypt.hash(password, 10);
    const user = { id: uuidv4(), username, password: hash };
    await addUserLocal(user);
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
    return res.json({ token, user: { id: user.id, username: user.username } });
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'username/password required' });
  if (useMongo) {
    const user = await mongoDB.collection('users').findOne({ username });
    if (!user) return res.status(400).json({ error: 'invalid' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'invalid' });
    const token = jwt.sign({ id: user._id.toString(), username }, JWT_SECRET);
    return res.json({ token, user: { id: user._id.toString(), username } });
  } else {
    await initLocalDb();
    const user = await findUserLocalByUsername(username);
    if (!user) return res.status(400).json({ error: 'invalid' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ error: 'invalid' });
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET);
    return res.json({ token, user: { id: user.id, username: user.username } });
  }
});

app.get('/api/meta', (req, res) => {
  res.json({ cardsCount: cards.length, questionsCount: questions.length });
});

async function getUnusedQuestionForHost(hostId) {
  let usedIds = [];
  if (useMongo) {
    const used = await mongoDB.collection('used_questions').find({ hostId }).toArray();
    usedIds = used.map(u => u.questionId);
  } else {
    await initLocalDb();
    usedIds = await getUsedQuestionsForHostLocal(hostId);
  }
  const q = questions.find(q => !usedIds.includes(q.id || q._id || q.question));
  if (!q) return null;
  const qid = q.id || q._id || q.question;
  if (useMongo) {
    await mongoDB.collection('used_questions').insertOne({ hostId, questionId: qid, ts: Date.now() });
  } else {
    await markQuestionUsedForHostLocal(hostId, qid);
  }
  return q;
}

app.post('/api/create-session', async (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(401).json({ error: 'no token' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const hostId = payload.id || payload._id || payload;
    const sessionId = Math.random().toString(36).slice(2,8).toUpperCase();
    const session = { id: sessionId, hostId, createdAt: Date.now(), players: [], teams: [], state: 'waiting' };
    if (useMongo) {
      await mongoDB.collection('sessions').insertOne(session);
    } else {
      await initLocalDb();
      lowdb.data.sessions.push(session);
      await lowdb.write();
    }
    return res.json({ sessionId });
  } catch (err) {
    return res.status(401).json({ error: 'invalid token' });
  }
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

io.on('connection', (socket) => {
  console.log('connected', socket.id);

  socket.on('join-session', async ({ sessionId, username }, cb) => {
    try {
      socket.join(sessionId);
      socket.data.sessionId = sessionId;
      socket.data.username = username || 'Player';
      if (useMongo) {
        await mongoDB.collection('sessions').updateOne({ id: sessionId }, { $push: { players: { socketId: socket.id, username } } });
      } else {
        await initLocalDb();
        const session = lowdb.data.sessions.find(s => s.id === sessionId);
        if (session) session.players.push({ socketId: socket.id, username });
        await lowdb.write();
      }
      io.to(sessionId).emit('log', `${username} انضم للجلسة`);
      cb({ ok: true });
    } catch (err) {
      cb({ ok: false, error: err.message });
    }
  });

  socket.on('host-request-question', async ({ sessionId, token }, cb) => {
    try {
      if (!token) return cb({ ok:false, error:'no token' });
      const payload = jwt.verify(token, JWT_SECRET);
      const hostId = payload.id;
      const q = await getUnusedQuestionForHost(hostId);
      if (!q) return cb({ ok:false, error:'no more questions for this host' });
      io.to(sessionId).emit('new-question', { question: q.question, id: q.id || null });
      cb({ ok:true });
    } catch (err) {
      cb({ ok:false, error: err.message });
    }
  });

  socket.on('start-target-timer', ({ sessionId, attackerSocketId }) => {
    let time = 20;
    io.to(sessionId).emit('target-timer', { time });
    const t = setInterval(() => {
      time--;
      io.to(sessionId).emit('target-timer', { time });
      if (time <= 0) {
        clearInterval(t);
        io.to(sessionId).emit('target-timeout', { attackerSocketId });
      }
    }, 1000);
    socket.data._targetTimer = t;
  });

  socket.on('start-answer-timer', ({ sessionId, defenderSocketId }) => {
    let time = 30;
    io.to(sessionId).emit('answer-timer', { time });
    const t = setInterval(() => {
      time--;
      io.to(sessionId).emit('answer-timer', { time });
      if (time <= 0) {
        clearInterval(t);
        io.to(sessionId).emit('answer-timeout', { defenderSocketId });
      }
    }, 1000);
    socket.data._answerTimer = t;
  });

  socket.on('player-answer', ({ sessionId, username, answer }) => {
    io.to(sessionId).emit('player-answered', { username, answer });
  });

  socket.on('disconnect', () => {
    console.log('disconnect', socket.id);
  });
});

(async () => {
  await tryMongo();
  await initLocalDb();
  server.listen(PORT, () => console.log('Server running on port', PORT));
})();
