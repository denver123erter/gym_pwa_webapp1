const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Setup EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middleware
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Session setup
app.use(session({
  secret: 'apex-gym-super-secret-key-129847',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 1000 * 60 * 60 * 24, // 24 hours
    secure: false, // Set to true if using HTTPS
    httpOnly: true
  }
}));

// Flash message and user session middleware
app.use((req, res, next) => {
  res.locals.user = req.session.user || null;
  res.locals.success_msg = req.session.success_msg || req.query.success || null;
  res.locals.error_msg = req.session.error_msg || req.query.error || null;
  // Clear session flash messages
  delete req.session.success_msg;
  delete req.session.error_msg;
  next();
});

// Authentication Middleware
const requireAuth = (req, res, next) => {
  if (!req.session.user) {
    req.session.error_msg = 'Please log in to access this page.';
    return res.redirect('/login');
  }
  next();
};

const requireTrainer = (req, res, next) => {
  if (!req.session.user || req.session.user.role !== 'trainer') {
    req.session.error_msg = 'Access denied. Trainers only.';
    return res.redirect('/dashboard');
  }
  next();
};

const requireClient = (req, res, next) => {
  if (!req.session.user || req.session.user.role !== 'client') {
    req.session.error_msg = 'Access denied. Clients only.';
    return res.redirect('/dashboard');
  }
  next();
};

// --- AUTHENTICATION ROUTES ---

// GET /login
app.get('/login', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  res.render('login', { title: 'Sign In - ApexGym' });
});

// POST /login
app.post('/login', (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    req.session.error_msg = 'Please enter username and password.';
    return res.redirect('/login');
  }

  db.get("SELECT * FROM users WHERE username = ?", [username.toLowerCase().trim()], (err, user) => {
    if (err) {
      console.error(err);
      req.session.error_msg = 'Database error during login.';
      return res.redirect('/login');
    }
    if (!user) {
      req.session.error_msg = 'Invalid username or password.';
      return res.redirect('/login');
    }

    // Verify Password
    bcrypt.compare(password, user.password_hash, (err, isMatch) => {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Error comparing passwords.';
        return res.redirect('/login');
      }
      if (!isMatch) {
        req.session.error_msg = 'Invalid username or password.';
        return res.redirect('/login');
      }

      // Log in successful, store in session
      req.session.user = {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role
      };
      req.session.success_msg = `Welcome back, ${user.full_name}!`;
      res.redirect('/dashboard');
    });
  });
});

// GET /register
app.get('/register', (req, res) => {
  if (req.session.user) {
    return res.redirect('/dashboard');
  }
  res.render('register', { title: 'Create Account - ApexGym' });
});

// POST /register
app.post('/register', (req, res) => {
  const { username, password, full_name, role } = req.body;

  if (!username || !password || !full_name || !role) {
    req.session.error_msg = 'All fields are required.';
    return res.redirect('/register');
  }

  if (password.length < 6) {
    req.session.error_msg = 'Password must be at least 6 characters.';
    return res.redirect('/register');
  }

  if (!['trainer', 'client'].includes(role)) {
    req.session.error_msg = 'Invalid role selected.';
    return res.redirect('/register');
  }

  const cleanUsername = username.toLowerCase().trim();

  // Check if username already exists
  db.get("SELECT id FROM users WHERE username = ?", [cleanUsername], (err, row) => {
    if (err) {
      console.error(err);
      req.session.error_msg = 'Database error during registration.';
      return res.redirect('/register');
    }
    if (row) {
      req.session.error_msg = 'Username is already taken.';
      return res.redirect('/register');
    }

    // Hash password & save user
    bcrypt.genSalt(10, (err, salt) => {
      bcrypt.hash(password, salt, (err, hash) => {
        if (err) {
          console.error(err);
          req.session.error_msg = 'Encryption error.';
          return res.redirect('/register');
        }

        db.run(
          "INSERT INTO users (username, password_hash, full_name, role) VALUES (?, ?, ?, ?)",
          [cleanUsername, hash, full_name.trim(), role],
          function(err) {
            if (err) {
              console.error(err);
              req.session.error_msg = 'Failed to create user account.';
              return res.redirect('/register');
            }
            req.session.success_msg = 'Registration successful! Please log in.';
            res.redirect('/login');
          }
        );
      });
    });
  });
});

// GET /logout
app.get('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) {
      console.error(err);
    }
    res.redirect('/login?success=You+have+been+successfully+logged+out.');
  });
});

// --- DASHBOARD ROUTING ---

// GET /
app.get('/', (req, res) => {
  if (req.session.user) {
    res.redirect('/dashboard');
  } else {
    res.redirect('/login');
  }
});

// GET /dashboard
app.get('/dashboard', requireAuth, (req, res) => {
  const user = req.session.user;
  
  if (user.role === 'trainer') {
    // 1. Fetch connected clients
    const getConnectedClients = new Promise((resolve, reject) => {
      db.all(`
        SELECT u.id, u.username, u.full_name, c.status, c.id AS connection_id
        FROM connections c
        JOIN users u ON c.client_id = u.id
        WHERE c.trainer_id = ?
      `, [user.id], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });

    getConnectedClients
      .then((clients) => {
        const activeClients = clients.filter(c => c.status === 'accepted');
        const pendingClients = clients.filter(c => c.status === 'pending');
        const declinedClients = clients.filter(c => c.status === 'declined');

        res.render('trainer_dashboard', {
          title: 'Trainer Dashboard - ApexGym',
          activeClients,
          pendingClients,
          declinedClients
        });
      })
      .catch((err) => {
        console.error(err);
        res.render('trainer_dashboard', {
          title: 'Trainer Dashboard - ApexGym',
          activeClients: [],
          pendingClients: [],
          declinedClients: [],
          error_msg: 'Failed to fetch clients.'
        });
      });

  } else {
    // Client role
    // 1. Fetch any pending requests from trainers
    const getPendingRequests = new Promise((resolve, reject) => {
      db.all(`
        SELECT c.id AS connection_id, u.full_name, u.username, u.id AS trainer_id
        FROM connections c
        JOIN users u ON c.trainer_id = u.id
        WHERE c.client_id = ? AND c.status = 'pending'
      `, [user.id], (err, rows) => {
        if (err) reject(err);
        else resolve(rows);
      });
    });

    // 2. Fetch active connected trainer (client can only have one trainer active)
    const getActiveTrainer = new Promise((resolve, reject) => {
      db.get(`
        SELECT c.id AS connection_id, u.id AS trainer_id, u.full_name, u.username
        FROM connections c
        JOIN users u ON c.trainer_id = u.id
        WHERE c.client_id = ? AND c.status = 'accepted'
      `, [user.id], (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });

    Promise.all([getPendingRequests, getActiveTrainer])
      .then(([pendingRequests, activeTrainer]) => {
        res.render('client_dashboard', {
          title: 'Client Dashboard - ApexGym',
          pendingRequests,
          activeTrainer
        });
      })
      .catch((err) => {
        console.error(err);
        res.render('client_dashboard', {
          title: 'Client Dashboard - ApexGym',
          pendingRequests: [],
          activeTrainer: null,
          error_msg: 'Failed to fetch trainer connection data.'
        });
      });
  }
});


// --- TRAINER CLIENT MANAGEMENT ---

// POST /trainer/add-client
app.post('/trainer/add-client', requireAuth, requireTrainer, (req, res) => {
  const { client_username } = req.body;
  const trainer_id = req.session.user.id;

  if (!client_username) {
    req.session.error_msg = 'Please enter a client username.';
    return res.redirect('/dashboard');
  }

  const cleanUsername = client_username.toLowerCase().trim();

  // Find user by username
  db.get("SELECT id, full_name, role FROM users WHERE username = ?", [cleanUsername], (err, client) => {
    if (err) {
      console.error(err);
      req.session.error_msg = 'Error searching for client.';
      return res.redirect('/dashboard');
    }
    if (!client) {
      req.session.error_msg = `No client found with username "${client_username}".`;
      return res.redirect('/dashboard');
    }
    if (client.role !== 'client') {
      req.session.error_msg = `User "${client_username}" is not registered as a client.`;
      return res.redirect('/dashboard');
    }

    // Check if connection already exists
    db.get(
      "SELECT status FROM connections WHERE trainer_id = ? AND client_id = ?",
      [trainer_id, client.id],
      (err, existingConn) => {
        if (err) {
          console.error(err);
          req.session.error_msg = 'Error verifying client relationship.';
          return res.redirect('/dashboard');
        }

        if (existingConn) {
          if (existingConn.status === 'pending') {
            req.session.error_msg = `A request is already pending with ${client.full_name}.`;
          } else if (existingConn.status === 'accepted') {
            req.session.success_msg = `${client.full_name} is already your active client.`;
          } else {
            // 'declined' - let's update it to 'pending' to retry
            db.run(
              "UPDATE connections SET status = 'pending', updated_at = CURRENT_TIMESTAMP WHERE trainer_id = ? AND client_id = ?",
              [trainer_id, client.id],
              (err) => {
                if (err) {
                  console.error(err);
                  req.session.error_msg = 'Failed to re-send client invitation.';
                } else {
                  req.session.success_msg = `Re-sent connection request to ${client.full_name}!`;
                }
                res.redirect('/dashboard');
              }
            );
            return;
          }
          res.redirect('/dashboard');
        } else {
          // Insert new request
          db.run(
            "INSERT INTO connections (trainer_id, client_id, status) VALUES (?, ?, 'pending')",
            [trainer_id, client.id],
            (err) => {
              if (err) {
                console.error(err);
                req.session.error_msg = 'Failed to send connection request.';
              } else {
                req.session.success_msg = `Connection request sent to ${client.full_name}!`;
              }
              res.redirect('/dashboard');
            }
          );
        }
      }
    );
  });
});

// POST /trainer/remove-client
app.post('/trainer/remove-client', requireAuth, requireTrainer, (req, res) => {
  const { client_id } = req.body;
  const trainer_id = req.session.user.id;

  db.run(
    "DELETE FROM connections WHERE trainer_id = ? AND client_id = ?",
    [trainer_id, client_id],
    function(err) {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Failed to disconnect client.';
      } else {
        req.session.success_msg = 'Successfully disconnected client.';
      }
      res.redirect('/dashboard');
    }
  );
});

// POST /trainer/cancel-request
app.post('/trainer/cancel-request', requireAuth, requireTrainer, (req, res) => {
  const { client_id } = req.body;
  const trainer_id = req.session.user.id;

  db.run(
    "DELETE FROM connections WHERE trainer_id = ? AND client_id = ? AND status = 'pending'",
    [trainer_id, client_id],
    function(err) {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Failed to cancel invitation.';
      } else {
        req.session.success_msg = 'Invitation cancelled successfully.';
      }
      res.redirect('/dashboard');
    }
  );
});


// --- CLIENT CONNECTION MANAGEMENT ---

// POST /client/accept-request
app.post('/client/accept-request', requireAuth, requireClient, (req, res) => {
  const { connection_id } = req.body;
  const client_id = req.session.user.id;

  // We should accept this request. However, to guarantee the client has at most one active trainer,
  // we first verify if they already have an accepted trainer.
  db.get(
    "SELECT id FROM connections WHERE client_id = ? AND status = 'accepted'",
    [client_id],
    (err, activeConn) => {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Database error verifying active connections.';
        return res.redirect('/dashboard');
      }

      if (activeConn) {
        req.session.error_msg = 'You already have an active trainer. Please disconnect them before accepting a new one.';
        return res.redirect('/dashboard');
      }

      // Update connection to accepted
      db.run(
        "UPDATE connections SET status = 'accepted', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND client_id = ?",
        [connection_id, client_id],
        function(err) {
          if (err) {
            console.error(err);
            req.session.error_msg = 'Failed to accept invitation.';
          } else {
            req.session.success_msg = 'Trainer request accepted! Welcome to your new coach.';
          }
          res.redirect('/dashboard');
        }
      );
    }
  );
});

// POST /client/decline-request
app.post('/client/decline-request', requireAuth, requireClient, (req, res) => {
  const { connection_id } = req.body;
  const client_id = req.session.user.id;

  db.run(
    "UPDATE connections SET status = 'declined', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND client_id = ?",
    [connection_id, client_id],
    function(err) {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Failed to decline request.';
      } else {
        req.session.success_msg = 'Invitation declined.';
      }
      res.redirect('/dashboard');
    }
  );
});

// POST /client/disconnect
app.post('/client/disconnect', requireAuth, requireClient, (req, res) => {
  const { connection_id } = req.body;
  const client_id = req.session.user.id;

  db.run(
    "DELETE FROM connections WHERE id = ? AND client_id = ?",
    [connection_id, client_id],
    function(err) {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Failed to disconnect from trainer.';
      } else {
        req.session.success_msg = 'Disconnected from trainer.';
      }
      res.redirect('/dashboard');
    }
  );
});


// --- WORKOUT CHART PATHS ---

// Helper to check if trainer is connected to client
const verifyTrainerClientConnection = (trainerId, clientId) => {
  return new Promise((resolve, reject) => {
    db.get(
      "SELECT id FROM connections WHERE trainer_id = ? AND client_id = ? AND status = 'accepted'",
      [trainerId, clientId],
      (err, row) => {
        if (err) reject(err);
        else resolve(!!row);
      }
    );
  });
};

// GET /trainer/client/:id/workout
app.get('/trainer/client/:id/workout', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. You must have an active connection with this client.';
        return res.redirect('/dashboard');
      }

      // Fetch client profile
      db.get("SELECT id, full_name, username FROM users WHERE id = ?", [client_id], (err, client) => {
        if (err || !client) {
          req.session.error_msg = 'Failed to retrieve client.';
          return res.redirect('/dashboard');
        }

        // Fetch workout items
        db.all(
          "SELECT * FROM workout_charts WHERE trainer_id = ? AND client_id = ? ORDER BY id ASC",
          [trainer_id, client_id],
          (err, workouts) => {
            if (err) {
              console.error(err);
              workouts = [];
            }
            res.render('workout_charts', {
              title: `Workout Chart - ${client.full_name}`,
              clientUser: client,
              workouts,
              isTrainer: true
            });
          }
        );
      });
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});

// POST /trainer/client/:id/workout/add
app.post('/trainer/client/:id/workout/add', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;
  const { day_of_week, exercise_name, sets, reps, weight, notes } = req.body;

  if (!day_of_week || !exercise_name) {
    req.session.error_msg = 'Day and Exercise name are required.';
    return res.redirect(`/trainer/client/${client_id}/workout`);
  }

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. Connection inactive.';
        return res.redirect('/dashboard');
      }

      db.run(
        `INSERT INTO workout_charts (trainer_id, client_id, day_of_week, exercise_name, sets, reps, weight, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [trainer_id, client_id, day_of_week, exercise_name.trim(), sets, reps, weight, notes.trim()],
        function(err) {
          if (err) {
            console.error(err);
            req.session.error_msg = 'Failed to add exercise to chart.';
          } else {
            req.session.success_msg = 'Exercise added successfully!';
          }
          res.redirect(`/trainer/client/${client_id}/workout`);
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});

// POST /trainer/client/:id/workout/delete/:item_id
app.post('/trainer/client/:id/workout/delete/:item_id', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;
  const { item_id } = req.params;

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. Connection inactive.';
        return res.redirect('/dashboard');
      }

      db.run(
        "DELETE FROM workout_charts WHERE id = ? AND trainer_id = ? AND client_id = ?",
        [item_id, trainer_id, client_id],
        function(err) {
          if (err) {
            console.error(err);
            req.session.error_msg = 'Failed to remove exercise.';
          } else {
            req.session.success_msg = 'Exercise removed successfully.';
          }
          res.redirect(`/trainer/client/${client_id}/workout`);
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});


// --- DIET CHART PATHS ---

// GET /trainer/client/:id/diet
app.get('/trainer/client/:id/diet', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. Connection inactive.';
        return res.redirect('/dashboard');
      }

      // Fetch client profile
      db.get("SELECT id, full_name, username FROM users WHERE id = ?", [client_id], (err, client) => {
        if (err || !client) {
          req.session.error_msg = 'Failed to retrieve client.';
          return res.redirect('/dashboard');
        }

        // Fetch diet items
        db.all(
          "SELECT * FROM diet_charts WHERE trainer_id = ? AND client_id = ? ORDER BY id ASC",
          [trainer_id, client_id],
          (err, diets) => {
            if (err) {
              console.error(err);
              diets = [];
            }
            res.render('diet_charts', {
              title: `Diet Chart - ${client.full_name}`,
              clientUser: client,
              diets,
              isTrainer: true
            });
          }
        );
      });
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});

// POST /trainer/client/:id/diet/add
app.post('/trainer/client/:id/diet/add', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;
  const { day_of_week, meal_time, food_item, calories, notes } = req.body;

  if (!day_of_week || !meal_time || !food_item) {
    req.session.error_msg = 'Day, Meal Time and Food Item are required.';
    return res.redirect(`/trainer/client/${client_id}/diet`);
  }

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. Connection inactive.';
        return res.redirect('/dashboard');
      }

      db.run(
        `INSERT INTO diet_charts (trainer_id, client_id, day_of_week, meal_time, food_item, calories, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [trainer_id, client_id, day_of_week, meal_time.trim(), food_item.trim(), calories, notes.trim()],
        function(err) {
          if (err) {
            console.error(err);
            req.session.error_msg = 'Failed to add meal to diet chart.';
          } else {
            req.session.success_msg = 'Meal added successfully!';
          }
          res.redirect(`/trainer/client/${client_id}/diet`);
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});

// POST /trainer/client/:id/diet/delete/:item_id
app.post('/trainer/client/:id/diet/delete/:item_id', requireAuth, requireTrainer, (req, res) => {
  const trainer_id = req.session.user.id;
  const client_id = req.params.id;
  const { item_id } = req.params;

  verifyTrainerClientConnection(trainer_id, client_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. Connection inactive.';
        return res.redirect('/dashboard');
      }

      db.run(
        "DELETE FROM diet_charts WHERE id = ? AND trainer_id = ? AND client_id = ?",
        [item_id, trainer_id, client_id],
        function(err) {
          if (err) {
            console.error(err);
            req.session.error_msg = 'Failed to remove meal.';
          } else {
            req.session.success_msg = 'Meal removed successfully.';
          }
          res.redirect(`/trainer/client/${client_id}/diet`);
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});


// --- CLIENT VIEW OF CHARTS ---

// GET /client/workout
app.get('/client/workout', requireAuth, requireClient, (req, res) => {
  const client_id = req.session.user.id;

  // Find active connection
  db.get(
    `SELECT c.trainer_id, u.full_name AS trainer_name
     FROM connections c
     JOIN users u ON c.trainer_id = u.id
     WHERE c.client_id = ? AND c.status = 'accepted'`,
    [client_id],
    (err, conn) => {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Database error.';
        return res.redirect('/dashboard');
      }
      if (!conn) {
        req.session.error_msg = 'You do not have an active trainer assigned.';
        return res.redirect('/dashboard');
      }

      db.all(
        "SELECT * FROM workout_charts WHERE client_id = ? AND trainer_id = ? ORDER BY id ASC",
        [client_id, conn.trainer_id],
        (err, workouts) => {
          if (err) {
            console.error(err);
            workouts = [];
          }
          res.render('workout_charts', {
            title: 'My Workout Chart - ApexGym',
            clientUser: req.session.user,
            workouts,
            isTrainer: false,
            trainerName: conn.trainer_name
          });
        }
      );
    }
  );
});

// GET /client/diet
app.get('/client/diet', requireAuth, requireClient, (req, res) => {
  const client_id = req.session.user.id;

  // Find active connection
  db.get(
    `SELECT c.trainer_id, u.full_name AS trainer_name
     FROM connections c
     JOIN users u ON c.trainer_id = u.id
     WHERE c.client_id = ? AND c.status = 'accepted'`,
    [client_id],
    (err, conn) => {
      if (err) {
        console.error(err);
        req.session.error_msg = 'Database error.';
        return res.redirect('/dashboard');
      }
      if (!conn) {
        req.session.error_msg = 'You do not have an active trainer assigned.';
        return res.redirect('/dashboard');
      }

      db.all(
        "SELECT * FROM diet_charts WHERE client_id = ? AND trainer_id = ? ORDER BY id ASC",
        [client_id, conn.trainer_id],
        (err, diets) => {
          if (err) {
            console.error(err);
            diets = [];
          }
          res.render('diet_charts', {
            title: 'My Diet Chart - ApexGym',
            clientUser: req.session.user,
            diets,
            isTrainer: false,
            trainerName: conn.trainer_name
          });
        }
      );
    }
  );
});


// --- CHAT SYSTEM AND APIS ---

// Helper to check connection between any two users (sender / receiver)
const verifyChatConnection = (user1, user2) => {
  return new Promise((resolve, reject) => {
    db.get(
      `SELECT status FROM connections 
       WHERE ((trainer_id = ? AND client_id = ?) OR (trainer_id = ? AND client_id = ?))
       AND status = 'accepted'`,
      [user1, user2, user2, user1],
      (err, row) => {
        if (err) reject(err);
        else resolve(!!row);
      }
    );
  });
};

// GET /chat/:other_user_id - Chat UI
app.get('/chat/:other_user_id', requireAuth, (req, res) => {
  const current_user_id = req.session.user.id;
  const other_user_id = req.params.other_user_id;

  verifyChatConnection(current_user_id, other_user_id)
    .then((connected) => {
      if (!connected) {
        req.session.error_msg = 'Access denied. You must have an active connection to chat.';
        return res.redirect('/dashboard');
      }

      // Retrieve other user's info
      db.get("SELECT id, username, full_name, role FROM users WHERE id = ?", [other_user_id], (err, otherUser) => {
        if (err || !otherUser) {
          req.session.error_msg = 'Unable to find chat partner.';
          return res.redirect('/dashboard');
        }

        res.render('chat', {
          title: `Chat with ${otherUser.full_name} - ApexGym`,
          otherUser
        });
      });
    })
    .catch((err) => {
      console.error(err);
      res.redirect('/dashboard');
    });
});

// GET /api/chat/:other_user_id/messages - Poll Endpoint
app.get('/api/chat/:other_user_id/messages', requireAuth, (req, res) => {
  const current_user_id = req.session.user.id;
  const other_user_id = req.params.other_user_id;

  verifyChatConnection(current_user_id, other_user_id)
    .then((connected) => {
      if (!connected) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      db.all(
        `SELECT id, sender_id, receiver_id, message, strftime('%Y-%m-%d %H:%M:%S', created_at) as timestamp 
         FROM messages
         WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         ORDER BY id ASC`,
        [current_user_id, other_user_id, other_user_id, current_user_id],
        (err, messages) => {
          if (err) {
            console.error(err);
            return res.status(500).json({ error: 'Database error.' });
          }
          res.json({ messages });
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Server error.' });
    });
});

// POST /api/chat/:other_user_id/send - Send Message via API (or page submission)
app.post('/api/chat/:other_user_id/send', requireAuth, (req, res) => {
  const current_user_id = req.session.user.id;
  const other_user_id = req.params.other_user_id;
  const { message } = req.body;

  if (!message || message.trim() === '') {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  verifyChatConnection(current_user_id, other_user_id)
    .then((connected) => {
      if (!connected) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      db.run(
        "INSERT INTO messages (sender_id, receiver_id, message) VALUES (?, ?, ?)",
        [current_user_id, other_user_id, message.trim()],
        function(err) {
          if (err) {
            console.error(err);
            return res.status(500).json({ error: 'Failed to send message.' });
          }
          res.json({ success: true, messageId: this.lastID });
        }
      );
    })
    .catch((err) => {
      console.error(err);
      res.status(500).json({ error: 'Server error.' });
    });
});


// Start server
app.listen(PORT, () => {
  console.log(`ApexGym app listening on port ${PORT}`);
});
