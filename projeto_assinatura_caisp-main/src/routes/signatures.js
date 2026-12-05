const express = require('express');
const router = express.Router();

const signatureController = require('../controllers/signatureController');

router.post('/:docId/signers', signatureController.addSigners);
router.post('/:docId/apply', signatureController.applySignature);
router.post('/:docId/finalize', signatureController.finalize);
router.get('/:docId/status', signatureController.getStatus);

module.exports = router;
