const bcrypt = require('bcryptjs');
const users = require('../repositories/userRepository');

async function register(username, email, password) {
  const passwordHash = await bcrypt.hash(password, 12);
  await users.createUser(username, email, passwordHash);
}

async function authenticate(email, password) {
  const user = await users.findByEmail(email.trim().toLowerCase());
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return null;
  return { user_id: user.user_id, username: user.username };
}

module.exports = { register, authenticate, getCurrentUser: users.findPublicById };
