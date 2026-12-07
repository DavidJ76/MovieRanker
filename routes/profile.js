const express = require('express');
const profiles = require('../services/profileService');
const router = express.Router();

router.get('/', async (req, res) => {
  if (!req.session.userId) return res.status(401).json({ error: 'You must log in to view your profile.' });
  try {
    const profile = await profiles.getProfile(req.session.userId);
    if (!profile) return res.status(404).json({ error: 'User not found.' });
    res.json(profile);
  } catch (error) {
    console.error('Profile error:', error);
    res.status(500).json({ error: 'Failed to load profile.' });
  }
});

module.exports = router;
