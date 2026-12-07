const users = require('../repositories/userRepository');
const ratings = require('../repositories/ratingRepository');

async function getProfile(userId) {
  const user = await users.findProfileById(userId);
  if (!user) return null;
  return { user, ratings: await ratings.listByUser(userId) };
}

module.exports = { getProfile };
