const express   = require('express');
const router    = express.Router();
const ctrl      = require('../controllers/instagramController');
const adminAuth = require('../middleware/adminAuth');

// Public endpoints (never expose secrets)
router.get('/',      ctrl.getPublicFeed);
router.get('/image', ctrl.proxyImage);

// Admin endpoints
router.get('/settings',          adminAuth, ctrl.getSettings);
router.put('/settings',          adminAuth, ctrl.updateSettings);
router.post('/sync',             adminAuth, ctrl.syncNow);
router.post('/posts/pin',        adminAuth, ctrl.addPinnedPost);
router.delete('/posts/pin/:pinId', adminAuth, ctrl.removePinnedPost);
router.post('/disconnect',       adminAuth, ctrl.disconnectAccount);

module.exports = router;
