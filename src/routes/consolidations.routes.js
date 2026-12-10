const express = require('express');
const router = express.Router();
const { protect } = require('../middleware/auth.middleware');
const { getDue, recordResult } = require('../controllers/consolidations.controller');

router.use(protect);

router.get('/due', getDue);
router.post('/:id/result', recordResult);

module.exports = router;
