const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const bcrypt = require('bcryptjs');

const dbPath = path.join(__dirname, 'gym.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
  // 1. Create Users table
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('trainer', 'client')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 2. Create Connections table
  db.run(`
    CREATE TABLE IF NOT EXISTS connections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trainer_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('pending', 'accepted', 'declined')),
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (trainer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(trainer_id, client_id)
    )
  `);

  // 3. Create Workout Charts table
  db.run(`
    CREATE TABLE IF NOT EXISTS workout_charts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trainer_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      day_of_week TEXT NOT NULL,
      exercise_name TEXT NOT NULL,
      sets TEXT,
      reps TEXT,
      weight TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (trainer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // 4. Create Diet Charts table
  db.run(`
    CREATE TABLE IF NOT EXISTS diet_charts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      trainer_id INTEGER NOT NULL,
      client_id INTEGER NOT NULL,
      day_of_week TEXT NOT NULL,
      meal_time TEXT NOT NULL,
      food_item TEXT NOT NULL,
      calories TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (trainer_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // 5. Create Messages table
  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);

  // Seed data if database is empty
  db.get("SELECT COUNT(*) as count FROM users", (err, row) => {
    if (err) {
      console.error("Error checking users count:", err);
      return;
    }
    if (row.count === 0) {
      console.log("Seeding sample users...");
      const salt = bcrypt.genSaltSync(10);
      const hash = bcrypt.hashSync('password123', salt);

      // Seed Trainers
      db.run("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", ['trainer1', hash, 'Trainer Arnold', 'trainer']);
      db.run("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", ['trainer2', hash, 'Trainer Ronnie', 'trainer']);

      // Seed Clients
      db.run("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", ['client1', hash, 'Client John', 'client']);
      db.run("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", ['client2', hash, 'Client Sarah', 'client']);
      db.run("INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)", ['client3', hash, 'Client Mike', 'client'], () => {
        console.log("Database successfully initialized and seeded!");
      });
    } else {
      console.log("Database tables verified. Seed data already exists.");
    }
  });
});

module.exports = db;
